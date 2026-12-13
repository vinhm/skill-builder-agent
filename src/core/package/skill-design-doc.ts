import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { parse as parseYaml } from "yaml";

const SKILL_MD = "SKILL.md";
const REFERENCE_DIRS = ["references", "scripts", "assets"] as const;
const MAX_BODY_LINES = 500;

export interface SkillDesignDocResult {
  readonly markdown: string;
  readonly referencedFiles: readonly string[];
  readonly unreferencedFiles: readonly string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function listRelativeFiles(dir: string): Promise<string[]> {
  const results: string[] = [];

  const walk = async (current: string, prefix: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymbolicLink()) {
        continue;
      }
      const relative = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(path.join(current, entry.name), relative);
      } else if (entry.isFile()) {
        results.push(relative);
      }
    }
  };

  for (const dirName of REFERENCE_DIRS) {
    await walk(path.join(dir, dirName), dirName);
  }

  return results.sort((a, b) => a.localeCompare(b));
}

function extractReferencedFiles(body: string, files: readonly string[]): string[] {
  const referenced = new Set<string>();

  for (const match of body.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    const target = match[1]?.trim();
    if (target === undefined) {
      continue;
    }
    const normalized = target.replace(/^\.\//, "").split("#")[0] ?? "";
    for (const file of files) {
      if (normalized === file || normalized.endsWith(`/${file}`)) {
        referenced.add(file);
      }
    }
  }

  for (const file of files) {
    if (body.includes(file)) {
      referenced.add(file);
    }
  }

  return [...referenced].sort((a, b) => a.localeCompare(b));
}

function buildMermaid(bodyLineCount: number, references: readonly string[], scripts: readonly string[]): string {
  const lines = [
    "flowchart LR",
    '    D["Phase 1 - Discovery<br/>YAML frontmatter only"]',
    '    A["Phase 2 - Activation<br/>SKILL.md body"]',
    '    E["Phase 3 - Execution<br/>references and scripts"]',
    "    D --> A",
    "    A --> E",
  ];
  if (references.length > 0) {
    lines.push(`    E --> R["references files: ${references.length}"]`);
  }
  if (scripts.length > 0) {
    lines.push(`    E --> S["scripts files: ${scripts.length}"]`);
  }
  if (bodyLineCount > MAX_BODY_LINES) {
    lines.push(`    A -.-> W["warning: body has ${bodyLineCount} lines"]`);
  }
  return lines.join("\n");
}

function phaseFor(file: string): string {
  if (file.startsWith("references/")) {
    return "Phase 3 — read on demand";
  }
  if (file.startsWith("scripts/")) {
    return "Phase 3 — executed on demand";
  }
  return "Phase 3 — loaded as an asset";
}

/**
 * Generates `SKILL_DESIGN.md` deterministically from the final skill directory:
 * frontmatter summary, three-phase Mermaid diagram, and a per-file loading table.
 */
export async function generateSkillDesignDoc(skillDir: string): Promise<SkillDesignDocResult> {
  const resolved = path.resolve(skillDir);
  let dirStats;
  try {
    dirStats = await stat(resolved);
  } catch (error) {
    throw new Error(`Skill directory does not exist: ${resolved} (${String(error)})`);
  }
  if (!dirStats.isDirectory()) {
    throw new Error(`Skill path is not a directory: ${resolved}`);
  }

  const rawSkillMd = await readFile(path.join(resolved, SKILL_MD), "utf8");
  const frontmatterMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(rawSkillMd);
  const body = frontmatterMatch === null ? rawSkillMd : rawSkillMd.slice(frontmatterMatch[0].length);

  let parsedFrontmatter: Record<string, unknown> = {};
  if (frontmatterMatch !== null) {
    try {
      const parsed = parseYaml(frontmatterMatch[1] ?? "");
      if (isRecord(parsed)) {
        parsedFrontmatter = parsed;
      }
    } catch {
      parsedFrontmatter = {};
    }
  }

  const files = await listRelativeFiles(resolved);
  const referenced = extractReferencedFiles(body, files);
  const unreferenced = files.filter((file) => !referenced.includes(file));
  const references = files.filter((file) => file.startsWith("references/"));
  const scripts = files.filter((file) => file.startsWith("scripts/"));
  const bodyLineCount = body.split(/\r?\n/).length;

  const name = typeof parsedFrontmatter["name"] === "string" ? parsedFrontmatter["name"] : path.basename(resolved);
  const description =
    typeof parsedFrontmatter["description"] === "string"
      ? parsedFrontmatter["description"]
      : "(no description)";

  const tableRows =
    files.length === 0
      ? ["| _none_ | — | — | — |"]
      : files.map((file) => {
          const loaded = referenced.includes(file) ? "yes" : "no";
          return `| \`${file}\` | ${phaseFor(file)} | ${loaded} | ${loaded === "yes" ? "Explicitly referenced" : "Not referenced from SKILL.md"} |`;
        });

  const markdown = [
    `# Skill design: ${name}`,
    "",
    description,
    "",
    "## Loading phases",
    "",
    "```mermaid",
    buildMermaid(bodyLineCount, references, scripts),
    "```",
    "",
    "| File | Phase | Referenced | Notes |",
    "| --- | --- | --- | --- |",
    ...tableRows,
    "",
    "## Structure summary",
    "",
    `- SKILL.md body: ${bodyLineCount} line(s)${bodyLineCount > MAX_BODY_LINES ? " (above the 500-line recommendation)" : ""}`,
    `- references/: ${references.length} file(s)`,
    `- scripts/: ${scripts.length} file(s)`,
    `- other assets: ${files.length - references.length - scripts.length} file(s)`,
    "",
    "## Loading order",
    "",
    "1. **Discovery** — only the YAML frontmatter (`name`, `description`) is read at startup.",
    "2. **Activation** — the `SKILL.md` body is read when the description matches the prompt.",
    "3. **Execution** — individual `references/` files and `scripts/` are read or run on demand.",
    "",
  ].join("\n");

  return { markdown, referencedFiles: referenced, unreferencedFiles: unreferenced };
}
