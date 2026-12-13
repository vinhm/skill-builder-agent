import { readdir } from "node:fs/promises";
import path from "node:path";
import type { StateStore } from "../pipeline/state-store.js";
import type { PortalSkillMetadata } from "./metadata.js";

/** The three business-facing documents generated for a skill. */
export interface PortalDocs {
  readonly usage: string;
  readonly functions: string;
  readonly structure: string;
}

/** File names used inside `runs/<run-id>/docs/`. */
export const PORTAL_DOC_FILES = {
  usage: "USAGE.md",
  functions: "FUNCTIONS.md",
  structure: "STRUCTURE.md",
} as const;

async function listSkillFiles(skillDir: string): Promise<string[]> {
  const files: string[] = [];

  const walk = async (current: string, prefix: string): Promise<void> => {
    const entries = await readdir(current, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymbolicLink() || entry.name === ".git") {
        continue;
      }
      const relative = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(path.join(current, entry.name), relative);
      } else if (entry.isFile()) {
        files.push(relative);
      }
    }
  };

  await walk(skillDir, "");
  return files;
}

function bulletList(items: readonly string[], fallback: string): string {
  const cleaned = items.map((item) => item.trim()).filter((item) => item.length > 0);
  return cleaned.length === 0 ? fallback : cleaned.map((item) => `- ${item}`).join("\n");
}

/**
 * Generates `USAGE.md`, `FUNCTIONS.md`, `STRUCTURE.md` deterministically from portal metadata
 * (plus the skill directory listing when available). Same input always yields the same output.
 */
export function generatePortalDocs(
  metadata: PortalSkillMetadata,
  options: { readonly skillDir?: string | null; readonly skillFiles?: readonly string[] } = {},
): PortalDocs {
  const files = [...(options.skillFiles ?? [])].sort((a, b) => a.localeCompare(b));
  const generatedAt = metadata.updatedAt;

  const usage = [
    `# Hướng dẫn sử dụng: ${metadata.name}`,
    "",
    metadata.description,
    "",
    metadata.audience.trim().length > 0 ? `**Dành cho:** ${metadata.audience.trim()}` : "**Dành cho:** (chưa khai báo)",
    "",
    "## Khi nào dùng skill này",
    "",
    metadata.description,
    "",
    "## Cách dùng",
    "",
    metadata.usage.trim().length > 0
      ? metadata.usage.trim()
      : "_Chưa có hướng dẫn chi tiết. Bổ sung trong portal để tài liệu đầy đủ hơn._",
    "",
    "## Liên hệ & cập nhật",
    "",
    `- Cập nhật lần cuối: ${generatedAt}`,
    `- Người cập nhật: ${metadata.updatedBy}`,
    `- Chỉnh sửa tại portal: \`skillbuilder portal\``,
    "",
  ].join("\n");

  const functions = [
    `# Chức năng: ${metadata.name}`,
    "",
    metadata.description,
    "",
    "## Danh sách chức năng",
    "",
    bulletList(metadata.functions, "_Chưa khai báo chức năng nào._"),
    "",
    "## Ghi chú",
    "",
    "Mỗi chức năng nên tương ứng với một nhánh quy trình trong `SKILL.md`; nếu một chức năng cần nhiều bước,",
    "hãy tách tài liệu chi tiết vào `references/` của skill.",
    "",
  ].join("\n");

  const structureLines = [
    `# Cấu trúc: ${metadata.name}`,
    "",
    metadata.description,
    "",
    "## Mô tả cấu trúc",
    "",
    metadata.structure.trim().length > 0
      ? metadata.structure.trim()
      : "_Chưa mô tả cấu trúc. Portal có thể sinh từ thư mục skill sau lần build đầu tiên._",
    "",
  ];

  if (files.length > 0) {
    structureLines.push("## Tệp trong skill", "", "```text", ...files, "```", "");
  }

  structureLines.push(
    "## Ba pha nạp ngữ cảnh (Progressive Disclosure)",
    "",
    "1. **Discovery** — chỉ YAML frontmatter (`name`, `description`) được nạp khi khởi động.",
    "2. **Activation** — thân `SKILL.md` được đọc khi mô tả khớp prompt.",
    "3. **Execution** — `references/` và `scripts/` chỉ được đọc/chạy khi cần.",
    "",
  );

  return { usage, functions, structure: structureLines.join("\n") };
}

/** Writes the three documents into `runs/<runId>/docs/` and returns the relative paths. */
export async function writePortalDocsToRun(
  stateStore: StateStore,
  runId: string,
  docs: PortalDocs,
): Promise<readonly string[]> {
  const paths = [
    `docs/${PORTAL_DOC_FILES.usage}`,
    `docs/${PORTAL_DOC_FILES.functions}`,
    `docs/${PORTAL_DOC_FILES.structure}`,
  ];
  await stateStore.writeArtifactText(runId, paths[0] as string, docs.usage);
  await stateStore.writeArtifactText(runId, paths[1] as string, docs.functions);
  await stateStore.writeArtifactText(runId, paths[2] as string, docs.structure);
  return paths;
}

/** Reads whatever docs a run already has (`docs/*.md`), newest content wins. */
export async function readPortalDocsFromRun(
  stateStore: StateStore,
  runId: string,
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const fileName of Object.values(PORTAL_DOC_FILES)) {
    const content = await stateStore
      .readArtifactText(runId, `docs/${fileName}`)
      .catch(() => null);
    if (content !== null) {
      result[fileName] = content;
    }
  }
  return result;
}

/** Lists the skill directory files for structure generation (empty when unavailable). */
export async function listSkillFilesSafely(skillDir: string | null): Promise<string[]> {
  if (skillDir === null) {
    return [];
  }
  return listSkillFiles(skillDir).catch(() => []);
}
