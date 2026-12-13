import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  generatePortalDocs,
  PORTAL_DOC_FILES,
  readPortalDocsFromRun,
  writePortalDocsToRun,
} from "../../../src/core/portal/docs.js";
import type { PortalSkillMetadata } from "../../../src/core/portal/metadata.js";
import { StateStore } from "../../../src/core/pipeline/state-store.js";
import { SkillBuilderConfigSchema } from "../../../src/core/config/schema.js";

const metadata: PortalSkillMetadata = {
  schema_version: "1.0",
  name: "sop-onboarding",
  description: "Quy trình onboarding cho team BrSE",
  functions: ["Tóm tắt SOP", "Sinh checklist"],
  structure: "SKILL.md · references/quy-trinh.md",
  usage: "Dùng khi cần onboarding nhân sự mới.",
  audience: "BrSE, QC",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
  updatedBy: "pm",
};

let projectDir: string;
let stateStore: StateStore;
let runId: string;

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-portal-docs-"));
  stateStore = new StateStore(projectDir);
  const manifest = await stateStore.createRun({
    kind: "build",
    config: SkillBuilderConfigSchema.parse({}),
    cliVersions: {},
    gitSha: null,
    seed: 1,
    model: null,
  });
  runId = manifest.runId;
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

describe("generatePortalDocs", () => {
  it("is deterministic and produces the three documents", () => {
    const first = generatePortalDocs(metadata);
    const second = generatePortalDocs(metadata);
    expect(first).toEqual(second);

    expect(first.usage).toContain("# Hướng dẫn sử dụng: sop-onboarding");
    expect(first.usage).toContain("Dùng khi cần onboarding nhân sự mới.");
    expect(first.functions).toContain("- Tóm tắt SOP");
    expect(first.structure).toContain("SKILL.md · references/quy-trinh.md");
    expect(first.structure).toContain("Progressive Disclosure");
  });

  it("includes the skill file listing when available", () => {
    const docs = generatePortalDocs(metadata, {
      skillFiles: ["SKILL.md", "references/guide.md"],
    });

    expect(docs.structure).toContain("```text");
    expect(docs.structure).toContain("references/guide.md");
  });

  it("handles empty optional fields without failing", () => {
    const docs = generatePortalDocs({
      ...metadata,
      functions: [],
      structure: "",
      usage: "",
      audience: "",
    });

    expect(docs.functions).toContain("Chưa khai báo chức năng");
    expect(docs.structure).toContain("Chưa mô tả cấu trúc");
    expect(docs.usage).toContain("Chưa có hướng dẫn chi tiết");
    expect(docs.usage).toContain("Dành cho:** (chưa khai báo)");
  });
});

describe("run docs persistence", () => {
  it("writes and reads docs/*.md inside the run", async () => {
    const docs = generatePortalDocs(metadata);
    const paths = await writePortalDocsToRun(stateStore, runId, docs);

    expect(paths).toEqual([
      `docs/${PORTAL_DOC_FILES.usage}`,
      `docs/${PORTAL_DOC_FILES.functions}`,
      `docs/${PORTAL_DOC_FILES.structure}`,
    ]);

    const read = await readPortalDocsFromRun(stateStore, runId);
    expect(Object.keys(read).sort()).toEqual(["FUNCTIONS.md", "STRUCTURE.md", "USAGE.md"]);
    expect(read["USAGE.md"]).toBe(docs.usage);
  });

  it("returns an empty map when the run has no docs", async () => {
    expect(await readPortalDocsFromRun(stateStore, runId)).toEqual({});
  });
});
