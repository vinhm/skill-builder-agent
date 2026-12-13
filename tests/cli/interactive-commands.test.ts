import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runCli } from "../../src/cli/index.js";
import { runAgentInstallCommand } from "../../src/cli/commands/agent-command.js";
import { createCliContext } from "../../src/cli/composition.js";
import { StateStore } from "../../src/core/pipeline/state-store.js";
import { SkillBuilderConfigSchema } from "../../src/core/config/schema.js";
import { INTERACTION_SCHEMA_VERSION } from "../../src/core/interaction/types.js";
import { createTestIo } from "../fixtures/cli/io.js";

let projectDir: string;
let stateStore: StateStore;
let io: ReturnType<typeof createTestIo>;
const config = SkillBuilderConfigSchema.parse({});
const assetsRoot = path.resolve("assets", "claude");

async function seedRun(): Promise<string> {
  const manifest = await stateStore.createRun({
    kind: "build",
    config,
    cliVersions: {},
    gitSha: null,
    seed: 1,
    model: null,
  });
  return manifest.runId;
}

async function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-interactive-cli-"));
  stateStore = new StateStore(projectDir);
  io = createTestIo();
  await writeFile(path.join(projectDir, "skillbuilder.config.json"), "{}", "utf8");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(path.join(projectDir, "docs", "sop"), { recursive: true });
  await writeFile(path.join(projectDir, "docs", "sop", "index.md"), "# SOP\n", "utf8");
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

describe("plan command", () => {
  it("prints a read-only plan as JSON", async () => {
    const code = await runCli(
      ["plan", "--source", "./docs/sop", "--name", "sop-onboarding", "--hitl-review", "--json"],
      { cwd: projectDir, env: {}, io },
    );

    expect(code).toBe(0);
    const plan = JSON.parse(io.output()) as {
      planId: string;
      ok: boolean;
      skillName: string;
      flags: { hitlReview: boolean };
      sources: { kind: string }[];
    };
    expect(plan.ok).toBe(true);
    expect(plan.skillName).toBe("sop-onboarding");
    expect(plan.flags.hitlReview).toBe(true);
    expect(plan.sources[0]?.kind).toBe("directory");
    expect(await exists(path.join(projectDir, ".skillbuilder"))).toBe(false);
  });

  it("renders a human summary without --json", async () => {
    const code = await runCli(["plan", "--source", "./docs/sop"], {
      cwd: projectDir,
      env: {},
      io,
    });
    expect(code).toBe(0);
    expect(io.output()).toContain("Plan ");
    expect(io.output()).toContain("generated-skill");
  });

  it("fails with exit 2 when --source is missing", async () => {
    expect(await runCli(["plan"], { cwd: projectDir, env: {}, io })).toBe(2);
  });
});

describe("decide command", () => {
  it("records a publish decision in interaction.json and prints JSON", async () => {
    const runId = await seedRun();
    const code = await runCli(
      ["decide", runId, "--decision", "publish", "--note", "điểm đạt", "--json"],
      { cwd: projectDir, env: {}, io, stateStore },
    );

    expect(code).toBe(0);
    const printed = JSON.parse(io.output()) as { decision: string; actor: string };
    expect(printed.decision).toBe("publish");
    expect(printed.actor).toBe("claude-code");

    const record = JSON.parse(
      await readFile(path.join(stateStore.getRunDir(runId), "interaction.json"), "utf8"),
    ) as { postRun: { decision: string; note: string }; schema_version: string };
    expect(record.schema_version).toBe(INTERACTION_SCHEMA_VERSION);
    expect(record.postRun).toMatchObject({ decision: "publish", note: "điểm đạt" });
  });

  it("rejects an unknown run or an invalid decision", async () => {
    expect(
      await runCli(["decide", "20260101-000000-abcdef", "--decision", "approve"], {
        cwd: projectDir,
        env: {},
        io,
        stateStore,
      }),
    ).toBe(2);

    const runId = await seedRun();
    const badIo = createTestIo();
    expect(
      await runCli(["decide", runId, "--decision", "maybe"], {
        cwd: projectDir,
        env: {},
        io: badIo,
        stateStore,
      }),
    ).toBe(2);
  });
});

describe("agent install command", () => {
  it("copies the skill and the subagent into .claude/", async () => {
    const ctx = await createCliContext(
      { cwd: projectDir, env: {}, io, stateStore },
      { json: true, autoApprove: false },
    );
    const code = await runAgentInstallCommand(ctx, { force: false, assetsRoot });

    expect(code).toBe(0);
    expect(
      await exists(path.join(projectDir, ".claude", "skills", "skillbuilder-build", "SKILL.md")),
    ).toBe(true);
    expect(
      await exists(path.join(projectDir, ".claude", "agents", "skillbuilder-build.md")),
    ).toBe(true);
    const printed = JSON.parse(io.output()) as { installed: string[]; skipped: string[] };
    expect(printed.installed).toContain(".claude/skills/skillbuilder-build");
    expect(printed.skipped).toEqual([]);
  });

  it("keeps existing files without --force and overwrites with it", async () => {
    const ctx = await createCliContext(
      { cwd: projectDir, env: {}, io, stateStore },
      { json: true, autoApprove: false },
    );
    await runAgentInstallCommand(ctx, { force: false, assetsRoot });

    const skillPath = path.join(projectDir, ".claude", "skills", "skillbuilder-build", "SKILL.md");
    await writeFile(skillPath, "local edit\n", "utf8");

    const skippedIo = createTestIo();
    const skipCtx = await createCliContext(
      { cwd: projectDir, env: {}, io: skippedIo, stateStore },
      { json: true, autoApprove: false },
    );
    await runAgentInstallCommand(skipCtx, { force: false, assetsRoot });
    expect(await readFile(skillPath, "utf8")).toBe("local edit\n");
    expect(JSON.parse(skippedIo.output()).skipped).toContain(".claude/skills/skillbuilder-build");

    const forceIo = createTestIo();
    const forceCtx = await createCliContext(
      { cwd: projectDir, env: {}, io: forceIo, stateStore },
      { json: true, autoApprove: false },
    );
    await runAgentInstallCommand(forceCtx, { force: true, assetsRoot });
    expect(await readFile(skillPath, "utf8")).toContain("skillbuilder-build");
  });

  it("fails when the bundled assets are missing", async () => {
    const ctx = await createCliContext(
      { cwd: projectDir, env: {}, io, stateStore },
      { json: true, autoApprove: false },
    );

    await expect(
      runAgentInstallCommand(ctx, { force: false, assetsRoot: path.join(projectDir, "nope") }),
    ).rejects.toMatchObject({ kind: "VALIDATION_ERROR" });
  });
});

describe("command registration", () => {
  it("lists plan, decide, and agent install in help", async () => {
    const helpIo = createTestIo();
    expect(await runCli(["--help"], { cwd: projectDir, env: {}, io: helpIo })).toBe(0);
    expect(helpIo.output()).toContain("plan");
    expect(helpIo.output()).toContain("decide");
    expect(helpIo.output()).toContain("agent");
  });
});
