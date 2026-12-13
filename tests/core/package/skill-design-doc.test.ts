import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generateSkillDesignDoc } from "../../../src/core/package/skill-design-doc.js";

let workDir: string;
let skillDir: string;

beforeEach(async () => {
  workDir = await mkdtemp(path.join(os.tmpdir(), "sba-design-doc-test-"));
  skillDir = path.join(workDir, "demo-skill");
  await mkdir(path.join(skillDir, "references"), { recursive: true });
  await mkdir(path.join(skillDir, "scripts"), { recursive: true });
  await mkdir(path.join(skillDir, "assets"), { recursive: true });

  await writeFile(
    path.join(skillDir, "SKILL.md"),
    [
      "---",
      "name: demo-skill",
      "description: Demo skill for the design doc generator.",
      "---",
      "",
      "# Demo",
      "",
      "See [the guide](references/guide.md) for details.",
      "Also mentioned: references/second.md",
      "",
      "```mermaid",
      "flowchart LR",
      "```",
      "",
    ].join("\n"),
    "utf8",
  );
  await writeFile(path.join(skillDir, "references", "guide.md"), "guide\n", "utf8");
  await writeFile(path.join(skillDir, "references", "second.md"), "second\n", "utf8");
  await writeFile(path.join(skillDir, "references", "unreferenced.md"), "unused\n", "utf8");
  await writeFile(path.join(skillDir, "scripts", "run.sh"), "echo hi\n", "utf8");
  await writeFile(path.join(skillDir, "assets", "logo.svg"), "<svg/>\n", "utf8");
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe("generateSkillDesignDoc", () => {
  it("produces deterministic markdown with a three-phase Mermaid diagram", async () => {
    const first = await generateSkillDesignDoc(skillDir);
    const second = await generateSkillDesignDoc(skillDir);

    expect(first.markdown).toBe(second.markdown);
    expect(first.markdown).toContain("# Skill design: demo-skill");
    expect(first.markdown).toContain("Demo skill for the design doc generator.");
    expect(first.markdown).toContain("```mermaid");
    expect(first.markdown).toContain("Phase 1 - Discovery");
    expect(first.markdown).toContain("Phase 2 - Activation");
    expect(first.markdown).toContain("Phase 3 - Execution");
    expect(first.markdown).toContain("references/guide.md");
    expect(first.markdown).toContain("scripts/run.sh");
    expect(first.markdown).toContain("assets/logo.svg");
  });

  it("detects references through both markdown links and bare paths", async () => {
    const result = await generateSkillDesignDoc(skillDir);

    expect(result.referencedFiles).toEqual(["references/guide.md", "references/second.md"]);
    expect(result.unreferencedFiles).toContain("references/unreferenced.md");
    expect(result.unreferencedFiles).toContain("scripts/run.sh");
    expect(result.unreferencedFiles).toContain("assets/logo.svg");
  });

  it("warns when the SKILL.md body exceeds 500 lines", async () => {
    await writeFile(
      path.join(skillDir, "SKILL.md"),
      `---\nname: demo-skill\ndescription: long\n---\n${"line\n".repeat(520)}`,
      "utf8",
    );

    const result = await generateSkillDesignDoc(skillDir);
    expect(result.markdown).toContain("above the 500-line recommendation");
  });

  it("rejects a missing skill directory", async () => {
    await expect(generateSkillDesignDoc(path.join(workDir, "missing"))).rejects.toThrow(
      /does not exist/,
    );
  });
});
