import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { isBinaryFile } from "isbinaryfile";
import { globby } from "globby";
import mammoth from "mammoth";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import { extractText, getDocumentProxy } from "unpdf";
import { createError } from "../../core/errors.js";
import type {
  IngestResult,
  PreflightStatus,
  SourceConnector,
  TokenUsage,
} from "../../core/ports/interfaces.js";
import type { DroppedSourceItem, NormalizedSourceItem } from "../../core/schemas/artifacts.js";
import { estimateTokens } from "../../core/utils/chunker.js";

const DOCX_EXT = ".docx";
const PDF_EXT = ".pdf";
const MAX_PREVIEW_CHARS = 120;

/**
 * Flattens multi-paragraph table cells so turndown's GFM plugin can emit single-line cells.
 * Word wraps every cell's text in `<p>` elements, which would otherwise break the table.
 */
function flattenCellParagraphs(html: string): string {
  return html.replace(
    /<t([dh])([^>]*)>([\s\S]*?)<\/t\1>/gi,
    (whole, tag: string, attrs: string, inner: string) => {
      const flattened = inner
        .replace(/<\/p>\s*<p[^>]*>/gi, "<br>")
        .replace(/<\/?p[^>]*>/gi, "")
        .trim();
      return `<t${tag}${attrs}>${flattened}</t${tag}>`;
    },
  );
}

/** Converts DOCX HTML to GFM Markdown while preserving table structure. */
export function normalizeDocxTables(html: string): string {
  return flattenCellParagraphs(html).replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (whole, inner: string) => {
    const hasHead = /<thead\b/i.test(inner) || /<th\b/i.test(inner);
    if (hasHead) {
      return whole;
    }
    const rowMatch = /<tr\b[^>]*>([\s\S]*?)<\/tr>/i.exec(inner);
    if (rowMatch === null) {
      return whole;
    }
    const headerRow = `<tr>${(rowMatch[1] ?? "")
      .replace(/<t[dh]\b/gi, "<th")
      .replace(/<\/t[dh]>/gi, "</th>")}</tr>`;
    const rest = inner.replace(rowMatch[0], "");
    return `<table><thead>${headerRow}</thead><tbody>${rest}</tbody></table>`;
  });
}

function createTurndown(): TurndownService {
  const service = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
  });
  service.use(gfm);
  return service;
}

/** Converts a DOCX file to Markdown, keeping tables as GFM tables. */
export async function docxToMarkdown(filePath: string): Promise<string> {
  const { value: html } = await mammoth.convertToHtml({ path: filePath });
  return createTurndown().turndown(normalizeDocxTables(html)).trim();
}

/** Extracts the text layer from a PDF; returns an empty string for scanned PDFs. */
export async function pdfToText(filePath: string): Promise<string> {
  const buffer = await readFile(filePath);
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: true });
  const merged = Array.isArray(text) ? text.join("\n") : text;
  return merged.trim();
}

function toSourceId(prefix: string, relativePath: string): string {
  const slug = relativePath
    .replace(/[\\/]+/g, "-")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/\.[A-Za-z0-9]+$/, "");
  return `${prefix}-${slug.length > 0 ? slug : "source"}`.slice(0, 80);
}

function preview(text: string): string {
  const single = text.replace(/\s+/g, " ").trim();
  return single.length > MAX_PREVIEW_CHARS ? `${single.slice(0, MAX_PREVIEW_CHARS)}…` : single;
}

function buildTreeSummary(rootDir: string, relativePaths: readonly string[]): string {
  const lines = [`# Directory tree: ${path.basename(rootDir)}`, "", "```text", `${path.basename(rootDir)}/`];
  for (const relativePath of relativePaths) {
    const depth = relativePath.split("/").length;
    lines.push(`${"  ".repeat(depth)}${relativePath.split("/").pop() ?? relativePath}`);
  }
  lines.push("```", "");
  return lines.join("\n");
}

/**
 * `SourceConnector` for local Markdown, source trees, DOCX and text-layer PDFs.
 * Binary files (other than DOCX/PDF) are skipped and recorded in `droppedItems`.
 */
export class LocalFileConnector implements SourceConnector {
  canHandle(uri: string): boolean {
    return !uri.startsWith("mcp:");
  }

  async preflight(): Promise<PreflightStatus> {
    return { ok: true, problems: [] };
  }

  async ingest(uri: string, options: { readonly maxInputTokens: number }): Promise<IngestResult> {
    void options.maxInputTokens;
    const resolvedPath = path.resolve(uri);
    const stats = await stat(resolvedPath).catch(() => null);
    if (stats === null) {
      throw createError("VALIDATION_ERROR", `Source path does not exist: ${resolvedPath}`, {
        filePath: resolvedPath,
      });
    }

    const items: NormalizedSourceItem[] = [];
    const droppedItems: DroppedSourceItem[] = [];

    if (stats.isFile()) {
      const item = await this.readOneFile(resolvedPath, path.basename(resolvedPath), uri, droppedItems);
      if (item !== null) {
        items.push(item);
      }
      return { items, droppedItems };
    }

    if (!stats.isDirectory()) {
      throw createError("VALIDATION_ERROR", `Source path is neither file nor directory: ${resolvedPath}`, {
        filePath: resolvedPath,
      });
    }

    const relativePaths = (
      await globby("**/*", {
        cwd: resolvedPath,
        gitignore: true,
        onlyFiles: true,
        dot: false,
        followSymbolicLinks: false,
      })
    ).sort((a, b) => a.localeCompare(b));

    const readable: string[] = [];
    for (const relativePath of relativePaths) {
      const fullPath = path.join(resolvedPath, relativePath);
      const item = await this.readOneFile(fullPath, relativePath, fullPath, droppedItems);
      if (item !== null) {
        items.push(item);
        readable.push(relativePath.split(path.sep).join("/"));
      }
    }

    if (readable.length > 0) {
      const tree = buildTreeSummary(resolvedPath, readable);
      items.unshift({
        id: toSourceId("tree", path.basename(resolvedPath)),
        uri,
        title: `${path.basename(resolvedPath)} (directory tree)`,
        markdown: tree,
        tokenCount: estimateTokens(tree),
        redactedCount: 0,
        provenance: { kind: "file" },
      });
    }

    return { items, droppedItems };
  }

  private async readOneFile(
    fullPath: string,
    relativePath: string,
    uri: string,
    droppedItems: DroppedSourceItem[],
  ): Promise<NormalizedSourceItem | null> {
    const extension = path.extname(relativePath).toLowerCase();
    const title = path.basename(relativePath);
    const id = toSourceId("src", relativePath.split(path.sep).join("/"));

    try {
      if (extension === DOCX_EXT) {
        const markdown = await docxToMarkdown(fullPath);
        if (markdown.trim().length === 0) {
          droppedItems.push({ uri, reason: "empty-document" });
          return null;
        }
        return this.toItem(id, uri, title, markdown);
      }

      if (extension === PDF_EXT) {
        const text = await pdfToText(fullPath);
        if (text.trim().length === 0) {
          droppedItems.push({ uri, reason: "scanned-pdf-no-text-layer" });
          return null;
        }
        return this.toItem(id, uri, title, text);
      }

      if (await isBinaryFile(fullPath)) {
        droppedItems.push({ uri, reason: "binary-file-skipped" });
        return null;
      }

      const content = await readFile(fullPath, "utf8");
      if (content.trim().length === 0) {
        droppedItems.push({ uri, reason: "empty-document" });
        return null;
      }
      return this.toItem(id, uri, title, content);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      droppedItems.push({ uri, reason: `unreadable-file: ${preview(message)}` });
      return null;
    }
  }

  private toItem(
    id: string,
    uri: string,
    title: string,
    markdown: string,
  ): NormalizedSourceItem {
    return {
      id,
      uri,
      title,
      markdown,
      tokenCount: estimateTokens(markdown),
      redactedCount: 0,
      provenance: { kind: "file" },
    };
  }
}

/** Convenience factory matching the other adapter factories. */
export function createLocalFileConnector(): SourceConnector {
  return new LocalFileConnector();
}

export type { TokenUsage };
