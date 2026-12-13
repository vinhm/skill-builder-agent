import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prepareCleanRoom } from "../../../src/adapters/runners/clean-room.js";

let workDir: string;
let skillDir: string;

beforeEach(async () => {
  workDir = await mkdtemp(path.join(os.tmpdir(), "sba-cleanroom-test-"));
  skillDir = path.join(workDir, "my-skill");
  await mkdir(path.join(skillDir, "references"), { recursive: true });
  await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: my-skill\n---\nbody\n", "utf8");
  await writeFile(path.join(skillDir, "references", "a.md"), "ref\n", "utf8");
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

async function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

describe("prepareCleanRoom", () => {
  it("copies the skill into .claude/skills/<name>/ for the with-skill arm", async () => {
    const workspace = await prepareCleanRoom({ id: "case-1", skillDir });

    try {
      expect(path.basename(workspace.dir).startsWith("sba-eval-case-1-")).toBe(true);
      expect(workspace.skillPath).toBe(path.join(workspace.dir, ".claude", "skills", "my-skill"));
      const skillMd = await readFile(path.join(workspace.skillPath ?? "", "SKILL.md"), "utf8");
      expect(skillMd).toContain("my-skill");
      expect(await exists(path.join(workspace.skillPath ?? "", "references", "a.md"))).toBe(true);
    } finally {
      await workspace.dispose();
    }
  });

  it("leaves the workspace empty for the no-skill arm", async () => {
    const workspace = await prepareCleanRoom({ id: "case-2", skillDir: null });

    try {
      expect(workspace.skillPath).toBeNull();
      expect(await exists(path.join(workspace.dir, ".claude", "skills"))).toBe(false);
      expect(await exists(path.join(workspace.dir, ".claude"))).toBe(true);
    } finally {
      await workspace.dispose();
    }
  });

  it("removes the temporary directory on dispose", async () => {
    const workspace = await prepareCleanRoom({ id: "case-3", skillDir });
    await workspace.dispose();
    expect(await exists(workspace.dir)).toBe(false);
  });

  it("sanitizes identifiers so the directory name stays safe", async () => {
    const workspace = await prepareCleanRoom({ id: "../evil case", skillDir: null });
    try {
      expect(path.basename(workspace.dir).startsWith("sba-eval-evil-case-")).toBe(true);
      expect(path.dirname(workspace.dir)).toBe(os.tmpdir());
    } finally {
      await workspace.dispose();
    }
  });
});
