import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  LocalFileConnector,
  docxToMarkdown,
  normalizeDocxTables,
  pdfToText,
} from "../../../src/adapters/ingest/local-file-connector.js";
import { buildDocx, buildScannedPdf, buildTextPdf } from "../../fixtures/sources/build-fixtures.js";

let workDir: string;
const connector = new LocalFileConnector();

beforeEach(async () => {
  workDir = await mkdtemp(path.join(os.tmpdir(), "sba-local-ingest-test-"));
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe("LocalFileConnector.canHandle", () => {
  it("accepts local paths and rejects MCP URIs", () => {
    expect(connector.canHandle("./docs")).toBe(true);
    expect(connector.canHandle("C:\\docs\\a.md")).toBe(true);
    expect(connector.canHandle("mcp:notion:https://example.com")).toBe(false);
  });
});

describe("LocalFileConnector.ingest (single file)", () => {
  it("returns one normalized item for a markdown file", async () => {
    const filePath = path.join(workDir, "note.md");
    await writeFile(filePath, "# Note\n\nbody\n", "utf8");

    const result = await connector.ingest(filePath, { maxInputTokens: 10_000 });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.title).toBe("note.md");
    expect(result.items[0]?.markdown).toContain("# Note");
    expect(result.items[0]?.provenance.kind).toBe("file");
    expect(result.droppedItems).toEqual([]);
  });

  it("rejects a missing path", async () => {
    await expect(
      connector.ingest(path.join(workDir, "missing.md"), { maxInputTokens: 100 }),
    ).rejects.toMatchObject({ kind: "VALIDATION_ERROR" });
  });
});

describe("LocalFileConnector.ingest (directory)", () => {
  it("respects .gitignore, skips binaries, and adds a tree summary first", async () => {
    await mkdir(path.join(workDir, "nested"), { recursive: true });
    await writeFile(path.join(workDir, "a.md"), "# A\n", "utf8");
    await writeFile(path.join(workDir, "nested", "b.md"), "# B\n", "utf8");
    await writeFile(path.join(workDir, "ignored.md"), "# Ignored\n", "utf8");
    await writeFile(path.join(workDir, ".gitignore"), "ignored.md\n", "utf8");
    await writeFile(path.join(workDir, "image.bin"), Buffer.from([0x00, 0x01, 0x02, 0x03]));

    const result = await connector.ingest(workDir, { maxInputTokens: 10_000 });
    const titles = result.items.map((item) => item.title);

    expect(titles[0]).toContain("directory tree");
    expect(titles).toContain("a.md");
    expect(titles).toContain("b.md");
    expect(titles).not.toContain("ignored.md");
    expect(titles).not.toContain("image.bin");

    const binaryDrop = result.droppedItems.find((item) => item.reason === "binary-file-skipped");
    expect(binaryDrop).toBeDefined();
  });

  it("converts DOCX tables to GFM markdown", async () => {
    const docxPath = path.join(workDir, "table.docx");
    await writeFile(
      docxPath,
      buildDocx({
        paragraphs: ["Overview paragraph."],
        table: [
          ["Step", "Action"],
          ["1", "Read the doc"],
          ["2", "Apply it"],
        ],
      }),
    );

    const result = await connector.ingest(docxPath, { maxInputTokens: 10_000 });
    const markdown = result.items[0]?.markdown ?? "";

    expect(markdown).toContain("Overview paragraph.");
    expect(markdown).toContain("| Step | Action |");
    expect(markdown).toContain("| 1 | Read the doc |");
  });

  it("extracts the text layer of a PDF and drops a scanned PDF", async () => {
    const pdfPath = path.join(workDir, "text.pdf");
    await writeFile(pdfPath, buildTextPdf("Hello Phase One"));

    const textResult = await connector.ingest(pdfPath, { maxInputTokens: 10_000 });
    expect(textResult.items[0]?.markdown).toContain("Hello Phase One");

    const scannedPath = path.join(workDir, "scanned.pdf");
    await writeFile(scannedPath, buildScannedPdf());

    const scannedResult = await connector.ingest(scannedPath, { maxInputTokens: 10_000 });
    expect(scannedResult.items).toHaveLength(0);
    expect(scannedResult.droppedItems[0]?.reason).toBe("scanned-pdf-no-text-layer");
  });
});

describe("DOCX normalization helpers", () => {
  it("turns a header-less first row into a thead header row", () => {
    const html = "<table><tr><td>A</td><td>B</td></tr><tr><td>1</td><td>2</td></tr></table>";
    const normalized = normalizeDocxTables(html);

    expect(normalized).toContain("<thead><tr><th>A</th><th>B</th></tr></thead>");
    expect(normalized).toContain("<tbody><tr><td>1</td><td>2</td></tr></tbody>");
  });

  it("leaves a table that already has a header row untouched", () => {
    const html = "<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>";
    expect(normalizeDocxTables(html)).toBe(html);
  });

  it("converts a docx file and extracts text from a PDF through the exported helpers", async () => {
    const docxPath = path.join(workDir, "helper.docx");
    await writeFile(docxPath, buildDocx({ paragraphs: ["Helper paragraph."] }));
    expect(await docxToMarkdown(docxPath)).toContain("Helper paragraph.");

    const pdfPath = path.join(workDir, "helper.pdf");
    await writeFile(pdfPath, buildTextPdf("Helper PDF"));
    expect(await pdfToText(pdfPath)).toContain("Helper PDF");
  });
});
