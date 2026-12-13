import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SkillBuilderConfigSchema } from "../../../src/core/config/schema.js";
import { StateStore } from "../../../src/core/pipeline/state-store.js";
import { createSecretRedactor } from "../../../src/core/security/secret-redactor.js";
import { runPackageStage } from "../../../src/core/stages/package.js";

let projectDir: string;
let stateStore: StateStore;
let runId: string;
let config: ReturnType<typeof SkillBuilderConfigSchema.parse>;

async function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

async function seedRun(state: "PASSED" | "FAILED"): Promise<void> {
  config = SkillBuilderConfigSchema.parse({});
  const manifest = await stateStore.createRun({
    kind: "build",
    config,
    cliVersions: {},
    gitSha: null,
    seed: 1,
    model: null,
  });
  runId = manifest.runId;
  await stateStore.writeArtifactText(
    runId,
    "skill/SKILL.md",
    "---\nname: packaged-skill\ndescription: Ready to ship.\n---\n\nSee references/guide.md\n",
  );
  await stateStore.writeArtifactText(runId, "skill/references/guide.md", "guide\n");
  await stateStore.updateManifest(runId, { state });
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-package-test-"));
  stateStore = new StateStore(projectDir);
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

describe("runPackageStage", () => {
  it("writes SKILL_DESIGN.md outside the skill folder and installs the skill", async () => {
    await seedRun("PASSED");

    const result = await runPackageStage(
      { runId, projectRoot: projectDir, force: false },
      { stateStore, redactor: createSecretRedactor() },
    );

    const runDir = stateStore.getRunDir(runId);
    expect(result.designDocPath).toBe(path.join(runDir, "SKILL_DESIGN.md"));
    expect(await exists(path.join(runDir, "SKILL_DESIGN.md"))).toBe(true);
    // The design doc must not live inside the installable skill folder.
    expect(await exists(path.join(runDir, "skill", "SKILL_DESIGN.md"))).toBe(false);
    expect(await exists(path.join(runDir, "07-package.manifest.json"))).toBe(false);

    const installedDir = path.join(projectDir, ".claude", "skills", "packaged-skill");
    expect(result.installedSkillDir).toBe(installedDir);
    expect(await readFile(path.join(installedDir, "SKILL.md"), "utf8")).toContain("packaged-skill");
    expect(result.skippedReason).toBeNull();
  });

  it("keeps an existing installation when force is not set", async () => {
    await seedRun("PASSED");
    const installedDir = path.join(projectDir, ".claude", "skills", "packaged-skill");
    await mkdir(installedDir, { recursive: true });
    await writeFile(path.join(installedDir, "SKILL.md"), "old content\n", "utf8");

    const result = await runPackageStage(
      { runId, projectRoot: projectDir, force: false },
      { stateStore, redactor: createSecretRedactor() },
    );

    expect(result.installedSkillDir).toBeNull();
    expect(result.skippedReason).toContain("already exists");
    expect(await readFile(path.join(installedDir, "SKILL.md"), "utf8")).toBe("old content\n");
  });

  it("overwrites an existing installation when force is set", async () => {
    await seedRun("PASSED");
    const installedDir = path.join(projectDir, ".claude", "skills", "packaged-skill");
    await mkdir(installedDir, { recursive: true });
    await writeFile(path.join(installedDir, "SKILL.md"), "old content\n", "utf8");

    const result = await runPackageStage(
      { runId, projectRoot: projectDir, force: true },
      { stateStore, redactor: createSecretRedactor() },
    );

    expect(result.installedSkillDir).toBe(installedDir);
    expect(await readFile(path.join(installedDir, "SKILL.md"), "utf8")).toContain("packaged-skill");
  });

  it("refuses to package a run that did not pass", async () => {
    await seedRun("FAILED");

    await expect(
      runPackageStage(
        { runId, projectRoot: projectDir, force: false },
        { stateStore, redactor: createSecretRedactor() },
      ),
    ).rejects.toMatchObject({ kind: "VALIDATION_ERROR" });
  });

  it("refuses to package an invalid skill", async () => {
    await seedRun("PASSED");
    await stateStore.writeArtifactText(
      runId,
      "skill/SKILL.md",
      "---\nname: packaged-skill\ndescription: x\nallowed-tools: Bash\n---\nbody\n",
    );

    await expect(
      runPackageStage(
        { runId, projectRoot: projectDir, force: false },
        { stateStore, redactor: createSecretRedactor() },
      ),
    ).rejects.toMatchObject({ kind: "VALIDATION_ERROR" });
  });
});
