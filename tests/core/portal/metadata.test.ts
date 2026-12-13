import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PortalMetadataStore,
  PortalSkillMetadataSchema,
} from "../../../src/core/portal/metadata.js";
import { createSecretRedactor } from "../../../src/core/security/secret-redactor.js";

let projectDir: string;

function input(overrides: Record<string, unknown> = {}) {
  return {
    name: "sop-onboarding",
    description: "Quy trình onboarding cho team BrSE",
    functions: ["Tóm tắt SOP", "Sinh checklist"],
    structure: "SKILL.md · references/quy-trinh.md",
    usage: "Dùng khi cần onboarding nhân sự mới.",
    audience: "BrSE, QC",
    ...overrides,
  };
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-portal-metadata-"));
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

describe("PortalMetadataStore", () => {
  it("saves, reads, and lists metadata under .skillbuilder/portal/skills", async () => {
    const store = new PortalMetadataStore(projectDir);
    const saved = await store.save(input());

    expect(saved.schema_version).toBe("1.0");
    expect(saved.name).toBe("sop-onboarding");
    expect(saved.functions).toHaveLength(2);

    const raw = await readFile(
      path.join(projectDir, ".skillbuilder", "portal", "skills", "sop-onboarding.json"),
      "utf8",
    );
    expect(PortalSkillMetadataSchema.safeParse(JSON.parse(raw)).success).toBe(true);
    expect((await store.get("sop-onboarding"))?.description).toContain("onboarding");
    expect((await store.list()).map((item) => item.name)).toEqual(["sop-onboarding"]);
  });

  it("keeps createdAt and only moves updatedAt on the second save", async () => {
    const store = new PortalMetadataStore(projectDir);
    const first = await store.save(input());
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await store.save(input({ description: "Bản cập nhật" }));

    expect(second.createdAt).toBe(first.createdAt);
    expect(second.updatedAt >= first.updatedAt).toBe(true);
    expect(second.description).toBe("Bản cập nhật");
  });

  it("rejects names that are not kebab-case or try to escape the directory", async () => {
    const store = new PortalMetadataStore(projectDir);
    for (const name of ["../escape", "Bad Name", "a/b", "", "x".repeat(65)]) {
      await expect(store.save(input({ name }))).rejects.toMatchObject({ kind: "VALIDATION_ERROR" });
    }
    expect(await store.get("../escape")).toBeNull();
  });

  it("rejects invalid content with the offending field", async () => {
    const store = new PortalMetadataStore(projectDir);
    const error = await store
      .save(input({ description: "", functions: Array.from({ length: 21 }, () => "x") }))
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ kind: "VALIDATION_ERROR" });
    expect((error as Error).message).toContain("description");
  });

  it("redacts secrets before writing", async () => {
    const store = new PortalMetadataStore(projectDir, createSecretRedactor());
    await store.save(input({ usage: "token sk-ant-abcdefghijklmnopqrstuvwxyz012345" }));

    const saved = await store.get("sop-onboarding");
    expect(saved?.usage).not.toContain("sk-ant-abcdefghijklmnopqrstuvwxyz012345");
    expect(saved?.usage).toContain("[REDACTED:");
  });

  it("ignores corrupt or foreign files when listing", async () => {
    const store = new PortalMetadataStore(projectDir);
    await store.save(input());
    const dir = path.join(projectDir, ".skillbuilder", "portal", "skills");
    await writeFile(path.join(dir, "broken.json"), "{nope", "utf8");
    await writeFile(path.join(dir, "notes.txt"), "ignore me", "utf8");

    expect((await store.list()).map((item) => item.name)).toEqual(["sop-onboarding"]);
  });

  it("returns null for a missing skill", async () => {
    const store = new PortalMetadataStore(projectDir);
    expect(await store.get("missing-skill")).toBeNull();
  });
});
