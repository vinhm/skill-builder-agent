import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { validateSkillDir } from "../../../src/core/package/agentskills-validator.js";
import { createSecretRedactor } from "../../../src/core/security/secret-redactor.js";
import { createSecretlintScanner } from "../../../src/adapters/security/secretlint-scanner.js";

let workDir: string;
const redactor = createSecretRedactor(createSecretlintScanner());

function skillMd(frontmatter: string, body = "# Body\n\nText.\n"): string {
  return `---\n${frontmatter}\n---\n${body}`;
}

async function makeSkill(name: string, content: string, dirName = name): Promise<string> {
  const dir = path.join(workDir, dirName);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "SKILL.md"), content, "utf8");
  return dir;
}

beforeEach(async () => {
  workDir = await mkdtemp(path.join(os.tmpdir(), "sba-validator-test-"));
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe("validateSkillDir", () => {
  it("accepts a conformant skill", async () => {
    const dir = await makeSkill(
      "my-skill",
      skillMd("name: my-skill\ndescription: Does a useful thing."),
    );
    await mkdir(path.join(dir, "references"), { recursive: true });
    await writeFile(path.join(dir, "references", "guide.md"), "guide\n", "utf8");

    const result = await validateSkillDir(dir, redactor, { forbidAllowedTools: true });

    expect(result.ok).toBe(true);
    expect(result.skillName).toBe("my-skill");
    expect(result.issues).toEqual([]);
  });

  it("reports a missing SKILL.md as an error", async () => {
    const dir = path.join(workDir, "empty-skill");
    await mkdir(dir, { recursive: true });

    const result = await validateSkillDir(dir, redactor, { forbidAllowedTools: true });

    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.ruleId)).toContain("skill-md-exists");
  });

  it("rejects a SKILL.md without valid frontmatter", async () => {
    const dir = await makeSkill("no-front", "just body text\n");

    const result = await validateSkillDir(dir, redactor, { forbidAllowedTools: true });

    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.ruleId)).toContain("frontmatter-valid");
  });

  it("enforces kebab-case names, directory matching, and a description", async () => {
    const badName = await makeSkill(
      "Bad_Name",
      skillMd("name: Bad_Name\ndescription: x"),
    );
    const mismatched = await makeSkill(
      "other-name",
      skillMd("name: different-name\ndescription: x"),
    );
    const noDescription = await makeSkill("no-desc", skillMd("name: no-desc\ndescription: '   '"));

    const badNameRules = (await validateSkillDir(badName, redactor, { forbidAllowedTools: true })).issues.map(
      (issue) => issue.ruleId,
    );
    const mismatchRules = (
      await validateSkillDir(mismatched, redactor, { forbidAllowedTools: true })
    ).issues.map((issue) => issue.ruleId);
    const noDescRules = (
      await validateSkillDir(noDescription, redactor, { forbidAllowedTools: true })
    ).issues.map((issue) => issue.ruleId);

    expect(badNameRules).toContain("name-format");
    expect(mismatchRules).toContain("name-matches-dir");
    expect(noDescRules).toContain("description-required");
  });

  it("forbids allowed-tools only when the build pipeline generated the skill", async () => {
    const dir = await makeSkill(
      "with-tools",
      skillMd("name: with-tools\ndescription: x\nallowed-tools: Bash"),
    );

    const forbidden = await validateSkillDir(dir, redactor, { forbidAllowedTools: true });
    const permitted = await validateSkillDir(dir, redactor, { forbidAllowedTools: false });

    expect(forbidden.ok).toBe(false);
    expect(forbidden.issues.map((issue) => issue.ruleId)).toContain("allowed-tools-forbidden");
    expect(permitted.ok).toBe(true);
  });

  it("reports secrets without flagging ordinary hashes", async () => {
    const dir = await makeSkill("secret-skill", skillMd("name: secret-skill\ndescription: x"));
    await mkdir(path.join(dir, "references"), { recursive: true });
    await writeFile(
      path.join(dir, "references", "tokens.md"),
      `sha256: ${"a".repeat(64)}\nid: 123e4567-e89b-12d3-a456-426614174000\n`,
      "utf8",
    );

    const clean = await validateSkillDir(dir, redactor, { forbidAllowedTools: true });
    expect(clean.ok).toBe(true);

    await writeFile(
      path.join(dir, "references", "leak.md"),
      `token: ghp_${"aB12cD34eF56gH78iJ90kL12mN34oP56qR78"}\n`,
      "utf8",
    );
    const leaked = await validateSkillDir(dir, redactor, { forbidAllowedTools: true });

    expect(leaked.ok).toBe(false);
    const secretIssue = leaked.issues.find((issue) => issue.ruleId === "no-secrets");
    expect(secretIssue?.filePath).toContain("leak.md");
  });

  it("warns when the SKILL.md body exceeds 500 lines", async () => {
    const dir = await makeSkill(
      "long-body",
      skillMd("name: long-body\ndescription: x", `${"line\n".repeat(520)}`),
    );

    const result = await validateSkillDir(dir, redactor, { forbidAllowedTools: true });

    expect(result.ok).toBe(true);
    const warning = result.issues.find((issue) => issue.ruleId === "body-line-limit");
    expect(warning?.severity).toBe("warning");
  });

  it("uses expectedName for pipeline container directories", async () => {
    const dir = await makeSkill("skill", skillMd("name: container-skill\ndescription: x"), "skill");

    const withoutExpectation = await validateSkillDir(dir, redactor, { forbidAllowedTools: true });
    const withExpectation = await validateSkillDir(dir, redactor, {
      forbidAllowedTools: true,
      expectedName: "other-name",
    });

    expect(withoutExpectation.ok).toBe(true);
    expect(withExpectation.ok).toBe(false);
    expect(withExpectation.issues.map((issue) => issue.ruleId)).toContain("name-matches-dir");
  });

  it("rejects a non-directory path", async () => {
    const filePath = path.join(workDir, "file.txt");
    await writeFile(filePath, "x", "utf8");

    await expect(
      validateSkillDir(filePath, redactor, { forbidAllowedTools: true }),
    ).rejects.toMatchObject({ kind: "VALIDATION_ERROR" });
  });
});
