import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SkillCreatorAuthor } from "../../../src/adapters/authoring/skill-creator-author.js";
import type {
  AgentRunnerAdapter,
  PreflightStatus,
  RunnerInput,
  RunnerOutput,
} from "../../../src/core/ports/interfaces.js";

let workDir: string;
let pinnedDir: string;

function output(input: RunnerInput): RunnerOutput {
  return {
    finalText: "done",
    trace: {
      schema_version: "1.0",
      caseId: input.caseId,
      arm: input.arm,
      activated: false,
      activationEvidence: null,
      referencesRead: [],
      scriptsRun: [],
    },
    toolResults: [],
    usage: { inputTokens: 3, outputTokens: 2, costUsd: 0.01 },
    transcriptJsonl: "",
    timedOut: false,
    modelUsed: "claude-test",
  };
}

class RecordingRunner implements AgentRunnerAdapter {
  readonly name = "recording";
  readonly calls: RunnerInput[] = [];
  private readonly onRun: (input: RunnerInput) => Promise<void>;

  constructor(onRun: (input: RunnerInput) => Promise<void>) {
    this.onRun = onRun;
  }

  async preflight(): Promise<PreflightStatus> {
    return { ok: true, problems: [] };
  }

  async runPrompt(input: RunnerInput): Promise<RunnerOutput> {
    this.calls.push(input);
    await this.onRun(input);
    return output(input);
  }
}

async function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

beforeEach(async () => {
  workDir = await mkdtemp(path.join(os.tmpdir(), "sba-author-test-"));
  pinnedDir = path.join(workDir, "pinned", "skill-creator");
  await mkdir(pinnedDir, { recursive: true });
  await writeFile(
    path.join(pinnedDir, "SKILL.md"),
    "---\nname: skill-creator\nversion: 9.9.9\ndescription: Authoring helper.\n---\nbody\n",
    "utf8",
  );
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe("SkillCreatorAuthor", () => {
  it("stages the pinned skill-creator, keeps Bash off by default, and records its version", async () => {
    const workspaceDir = path.join(workDir, "workspace");
    await mkdir(path.join(workspaceDir, "01-sources"), { recursive: true });
    await writeFile(path.join(workspaceDir, "01-sources", "doc.md"), "source content\n", "utf8");

    const runner = new RecordingRunner(async (input) => {
      const target = path.join(input.workspaceDir ?? "", "skill", "demo-skill");
      await mkdir(target, { recursive: true });
      await writeFile(
        path.join(target, "SKILL.md"),
        "---\nname: demo-skill\ndescription: demo\n---\nbody\n",
        "utf8",
      );
    });

    const author = new SkillCreatorAuthor(runner, {
      pinnedSkillCreatorPath: pinnedDir,
      allowScripts: false,
      allowScriptGeneration: false,
      skillCreatorCompatibleWithPrintMode: true,
      timeoutMs: 1_000,
      denySkillbuilderPathFlag: ["--disallowedTools", "Read(.skillbuilder/**)"],
    });

    const result = await author.draft({
      workspaceDir,
      targetSkillDir: path.join(workspaceDir, "skill", "demo-skill"),
      skillName: "demo-skill",
    });

    expect(result.skillDir).toBe(path.join(workspaceDir, "skill", "demo-skill"));
    expect(await exists(path.join(workspaceDir, ".claude", "skills", "skill-creator", "SKILL.md"))).toBe(true);
    expect(author.skillCreatorVersion).toBe("9.9.9");

    const [call] = runner.calls;
    expect(call?.allowedTools).not.toContain("Bash");
    expect(call?.extraArgs).toEqual(["--disallowedTools", "Read(.skillbuilder/**)"]);
    expect(call?.prompt).toContain("Use the pinned");
    expect(call?.prompt).toContain("source content");
  });

  it("falls back to the internal authoring prompt when the pinned mode is unavailable", async () => {
    const workspaceDir = path.join(workDir, "workspace-fallback");
    await mkdir(path.join(workspaceDir, "01-sources"), { recursive: true });

    const runner = new RecordingRunner(async (input) => {
      const target = path.join(input.workspaceDir ?? "", "skill", "fb-skill");
      await mkdir(target, { recursive: true });
      await writeFile(
        path.join(target, "SKILL.md"),
        "---\nname: fb-skill\ndescription: fallback\n---\nbody\n",
        "utf8",
      );
    });

    const author = new SkillCreatorAuthor(runner, {
      pinnedSkillCreatorPath: pinnedDir,
      allowScripts: true,
      allowScriptGeneration: true,
      skillCreatorCompatibleWithPrintMode: false,
      timeoutMs: 1_000,
    });

    await author.draft({
      workspaceDir,
      targetSkillDir: path.join(workspaceDir, "skill", "fb-skill"),
      skillName: "fb-skill",
    });

    const [call] = runner.calls;
    expect(call?.prompt).toContain("Author a complete Claude Agent Skill");
    expect(call?.allowedTools).toContain("Bash");
    expect(call?.skillDir).toBeNull();
    expect(await exists(path.join(workspaceDir, ".claude", "skills", "skill-creator"))).toBe(false);
  });

  it("adopts a skill the agent wrote under .claude/skills when the target dir stays empty", async () => {
    const workspaceDir = path.join(workDir, "workspace-adopt");
    await mkdir(path.join(workspaceDir, "01-sources"), { recursive: true });

    const runner = new RecordingRunner(async (input) => {
      const produced = path.join(input.workspaceDir ?? "", ".claude", "skills", "adopted-skill");
      await mkdir(produced, { recursive: true });
      await writeFile(
        path.join(produced, "SKILL.md"),
        "---\nname: adopted-skill\ndescription: adopted\n---\nbody\n",
        "utf8",
      );
    });

    const author = new SkillCreatorAuthor(runner, {
      pinnedSkillCreatorPath: null,
      allowScripts: false,
      allowScriptGeneration: false,
      skillCreatorCompatibleWithPrintMode: true,
      timeoutMs: 1_000,
    });

    const result = await author.draft({
      workspaceDir,
      targetSkillDir: path.join(workspaceDir, "skill", "adopted-skill"),
      skillName: "adopted-skill",
    });

    expect(await exists(path.join(result.skillDir, "SKILL.md"))).toBe(true);
  });

  it("throws when no skill directory is produced", async () => {
    const workspaceDir = path.join(workDir, "workspace-empty");
    await mkdir(path.join(workspaceDir, "01-sources"), { recursive: true });

    const author = new SkillCreatorAuthor(new RecordingRunner(async () => undefined), {
      pinnedSkillCreatorPath: null,
      allowScripts: false,
      allowScriptGeneration: false,
      skillCreatorCompatibleWithPrintMode: true,
      timeoutMs: 1_000,
    });

    await expect(
      author.draft({
        workspaceDir,
        targetSkillDir: path.join(workspaceDir, "skill", "missing"),
      }),
    ).rejects.toMatchObject({ kind: "INFRA_ERROR" });
  });

  it("returns a deterministic diff and reads failure traces during revise", async () => {
    const workspaceDir = path.join(workDir, "workspace-revise");
    const skillDir = path.join(workspaceDir, "skill");
    const failuresDir = path.join(workspaceDir, "failures");
    await mkdir(skillDir, { recursive: true });
    await mkdir(failuresDir, { recursive: true });
    await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: r\ndescription: d\n---\nold\n", "utf8");
    await writeFile(path.join(failuresDir, "failures.md"), "false-negative: case-1\n", "utf8");

    const runner = new RecordingRunner(async (input) => {
      const target = path.join(input.workspaceDir ?? "", "skill", "SKILL.md");
      await writeFile(target, "---\nname: r\ndescription: d\n---\nnew\n", "utf8");
    });

    const author = new SkillCreatorAuthor(runner, {
      pinnedSkillCreatorPath: null,
      allowScripts: false,
      allowScriptGeneration: false,
      skillCreatorCompatibleWithPrintMode: true,
      timeoutMs: 1_000,
    });

    const first = await author.revise({ workspaceDir, skillDir, failureTracesDir: failuresDir });

    expect(first.diff).toContain("-old");
    expect(first.diff).toContain("+new");
    expect(runner.calls[0]?.prompt).toContain("false-negative: case-1");

    // The second revision starts from the already-revised tree, so it produces no diff.
    const second = await author.revise({ workspaceDir, skillDir, failureTracesDir: failuresDir });
    expect(second.diff).toBe("");
  });
});
