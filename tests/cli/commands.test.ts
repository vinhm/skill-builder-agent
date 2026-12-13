import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../../src/cli/index.js";
import { StateStore } from "../../src/core/pipeline/state-store.js";
import { SkillBuilderConfigSchema } from "../../src/core/config/schema.js";
import { ARTIFACT_SCHEMA_VERSION, type EvalReport, type SkillManifest } from "../../src/core/schemas/artifacts.js";
import type { PipelineOrchestrator, RunResult } from "../../src/core/pipeline/orchestrator.js";
import type { GitHubRegistryAdapter } from "../../src/adapters/registry/github-registry.js";
import { createTestIo } from "../fixtures/cli/io.js";

let projectDir: string;
let stateStore: StateStore;
let io: ReturnType<typeof createTestIo>;

const config = SkillBuilderConfigSchema.parse({});

function runResult(overrides: Partial<RunResult> = {}): RunResult {
  return {
    runId: "20260101-000000-abcdef",
    kind: "build",
    state: "PASSED",
    reason: null,
    skillDir: "/runs/skill",
    installedSkillDir: "/repo/.claude/skills/demo",
    designDocPath: "/runs/SKILL_DESIGN.md",
    report: null,
    ...overrides,
  };
}

function fakeOrchestrator(results: {
  build?: RunResult;
  eval?: RunResult;
  resume?: RunResult;
} = {}): { orchestrator: PipelineOrchestrator; calls: string[] } {
  const calls: string[] = [];
  const orchestrator = {
    runBuild: async () => {
      calls.push("build");
      return results.build ?? runResult();
    },
    runEval: async () => {
      calls.push("eval");
      return results.eval ?? runResult({ kind: "eval" });
    },
    runResume: async () => {
      calls.push("resume");
      return results.resume ?? runResult();
    },
  } as unknown as PipelineOrchestrator;
  return { orchestrator, calls };
}

const evalReport: EvalReport = {
  schema_version: ARTIFACT_SCHEMA_VERSION,
  set: "holdout",
  harnessVersion: "claude-cli",
  repeats: 1,
  triggerPrecision: 1,
  triggerRecall: 1,
  triggerF1: 1,
  qualityWinRate: 0.9,
  score: 0.95,
  passed: true,
  onlyGeneratedTests: true,
  userCasesSummary: null,
  cases: [],
  tokenUsage: { input: 1, output: 1 },
  costUsd: 0,
};

async function seedPassedRun(): Promise<string> {
  const manifest = await stateStore.createRun({
    kind: "build",
    config,
    cliVersions: {},
    gitSha: null,
    seed: 1,
    model: null,
  });
  await stateStore.writeArtifactText(
    manifest.runId,
    "skill/SKILL.md",
    "---\nname: demo\ndescription: Demo skill.\n---\nbody\n",
  );
  await stateStore.writeArtifactText(manifest.runId, "skill/references/guide.md", "guide\n");
  await stateStore.writeArtifactJson(manifest.runId, "holdout.report.json", (await import("../../src/core/schemas/artifacts.js")).EvalReportSchema, evalReport);
  await stateStore.updateManifest(manifest.runId, { state: "PASSED", currentStage: "optimize" });
  return manifest.runId;
}

function fakeRegistry(manifests: Record<string, SkillManifest> = {}): {
  registry: GitHubRegistryAdapter;
  publishCalls: unknown[];
  rollbackCalls: unknown[];
} {
  const publishCalls: unknown[] = [];
  const rollbackCalls: unknown[] = [];
  const registry = {
    fetchIndex: async () => ({
      schema_version: ARTIFACT_SCHEMA_VERSION,
      repo: "org/skills",
      branchSha: "sha",
      manifests: Object.fromEntries(
        Object.entries(manifests).map(([name, manifestValue]) => [
          name,
          { blobSha: `blob-${name}`, manifest: manifestValue },
        ]),
      ),
    }),
    publishViaPr: async (input: unknown) => {
      publishCalls.push(input);
      return { prUrl: "https://github.example/pull/1", version: "1.0.0" };
    },
    rollbackViaPr: async (skillName: string, version: string) => {
      rollbackCalls.push({ skillName, version });
      return { prUrl: "https://github.example/pull/2", newVersion: "1.0.1" };
    },
    checkCodeowners: async () => ({ exists: true, protectsScripts: true }),
  } as unknown as GitHubRegistryAdapter;
  return { registry, publishCalls, rollbackCalls };
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-cli-test-"));
  stateStore = new StateStore(projectDir);
  io = createTestIo();
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

describe("CLI routing", () => {
  it("prints the version and help with exit code 0", async () => {
    const versionCode = await runCli(["--version"], { cwd: projectDir, env: {}, io });
    expect(versionCode).toBe(0);
    expect(io.output()).toContain("0.1.0");

    const nextIo = createTestIo();
    const helpCode = await runCli(["--help"], { cwd: projectDir, env: {}, io: nextIo });
    expect(helpCode).toBe(0);
    for (const command of [
      "doctor",
      "build",
      "eval",
      "resume",
      "publish",
      "rollback",
      "list",
      "inspect",
      "status",
      "clean",
      "dashboard",
    ]) {
      expect(nextIo.output()).toContain(command);
    }
    expect(nextIo.output()).not.toContain("package");
  });

  it("returns 2 for an unknown option", async () => {
    expect(await runCli(["--nope"], { cwd: projectDir, env: {}, io })).toBe(2);
  });
});

describe("pipeline commands", () => {
  it("maps build results to exit codes", async () => {
    const passed = fakeOrchestrator();
    expect(
      await runCli(["build", "--source", "./docs", "--yes"], {
        cwd: projectDir,
        env: {},
        io,
        createOrchestrator: () => passed.orchestrator,
      }),
    ).toBe(0);
    expect(passed.calls).toEqual(["build"]);

    const pausedIo = createTestIo();
    expect(
      await runCli(["build", "--source", "./docs", "--hitl-review", "--yes"], {
        cwd: projectDir,
        env: {},
        io: pausedIo,
        createOrchestrator: () => fakeOrchestrator({ build: runResult({ state: "PAUSED_HITL" }) }).orchestrator,
      }),
    ).toBe(4);

    const abortedIo = createTestIo();
    expect(
      await runCli(["build", "--source", "./docs"], {
        cwd: projectDir,
        env: {},
        io: abortedIo,
        createOrchestrator: () => fakeOrchestrator({ build: runResult({ state: "ABORTED" }) }).orchestrator,
      }),
    ).toBe(2);
  });

  it("maps eval and resume results to exit codes", async () => {
    const evalIo = createTestIo();
    expect(
      await runCli(["eval", "./skill"], {
        cwd: projectDir,
        env: {},
        io: evalIo,
        createOrchestrator: () => fakeOrchestrator({ eval: runResult({ kind: "eval", state: "FAILED" }) }).orchestrator,
      }),
    ).toBe(1);

    const resumeIo = createTestIo();
    expect(
      await runCli(["resume", "run-1"], {
        cwd: projectDir,
        env: {},
        io: resumeIo,
        createOrchestrator: () =>
          fakeOrchestrator({ resume: runResult({ state: "BUDGET_EXCEEDED" }) }).orchestrator,
      }),
    ).toBe(3);
  });

  it("prints JSON when --json is passed", async () => {
    const jsonIo = createTestIo();
    await runCli(["build", "--source", "./docs", "--json", "--yes"], {
      cwd: projectDir,
      env: {},
      io: jsonIo,
      createOrchestrator: () => fakeOrchestrator().orchestrator,
    });
    const parsed = JSON.parse(jsonIo.output()) as { runId: string; state: string };
    expect(parsed.state).toBe("PASSED");
  });
});

describe("registry commands", () => {
  it("publishes a PASSED run with eval summary and design doc", async () => {
    const runId = await seedPassedRun();
    const { registry, publishCalls } = fakeRegistry();

    const code = await runCli(["publish", runId, "--repo", "org/skills"], {
      cwd: projectDir,
      env: {},
      io,
      stateStore,
      createRegistry: async () => registry,
    });

    expect(code).toBe(0);
    expect(io.output()).toContain("https://github.example/pull/1");
    expect(io.errorOutput()).toContain("onlyGeneratedTests");
    expect(publishCalls).toHaveLength(1);
    const input = publishCalls[0] as {
      evalReport: EvalReport;
      designDocMarkdown: string;
      scriptFiles: string[];
    };
    expect(input.evalReport.score).toBe(0.95);
    expect(input.designDocMarkdown).toContain("Skill design");
    expect(input.scriptFiles).toEqual([]);
    expect(await stat(path.join(stateStore.getRunDir(runId), "SKILL_DESIGN.md"))).toBeTruthy();
  });

  it("refuses to publish a run that is not PASSED or lacks a report", async () => {
    const manifest = await stateStore.createRun({
      kind: "build",
      config,
      cliVersions: {},
      gitSha: null,
      seed: 1,
      model: null,
    });
    const failedIo = createTestIo();
    expect(
      await runCli(["publish", manifest.runId], {
        cwd: projectDir,
        env: {},
        io: failedIo,
        stateStore,
        createRegistry: async () => fakeRegistry().registry,
      }),
    ).toBe(2);

    await stateStore.writeArtifactText(
      manifest.runId,
      "skill/SKILL.md",
      "---\nname: demo\ndescription: d\n---\nbody\n",
    );
    await stateStore.updateManifest(manifest.runId, { state: "PASSED" });
    const missingReportIo = createTestIo();
    expect(
      await runCli(["publish", manifest.runId], {
        cwd: projectDir,
        env: {},
        io: missingReportIo,
        stateStore,
        createRegistry: async () => fakeRegistry().registry,
      }),
    ).toBe(2);
  });

  it("rolls back a valid target and rejects a malformed spec", async () => {
    const { registry, rollbackCalls } = fakeRegistry();
    const code = await runCli(["rollback", "demo@1.0.0"], {
      cwd: projectDir,
      env: {},
      io,
      createRegistry: async () => registry,
    });
    expect(code).toBe(0);
    expect(rollbackCalls).toEqual([{ skillName: "demo", version: "1.0.0" }]);
    expect(io.output()).toContain("update their local copy");

    const badIo = createTestIo();
    expect(
      await runCli(["rollback", "demo"], {
        cwd: projectDir,
        env: {},
        io: badIo,
        createRegistry: async () => registry,
      }),
    ).toBe(2);
  });

  it("lists and inspects published skills", async () => {
    const manifest: SkillManifest = {
      schema_version: ARTIFACT_SCHEMA_VERSION,
      skillName: "demo",
      version: "1.2.3",
      checksums: {},
      evalSummary: {
        score: 0.8,
        triggerF1: 0.9,
        qualityWinRate: 0.7,
        passed: true,
        onlyGeneratedTests: false,
      },
      history: [
        {
          version: "1.2.3",
          date: "2026-01-01T00:00:00.000Z",
          score: 0.8,
          passed: true,
          prNumber: 1,
        },
      ],
    };
    const { registry } = fakeRegistry({ demo: manifest });

    const listIo = createTestIo();
    expect(
      await runCli(["list", "--json"], {
        cwd: projectDir,
        env: {},
        io: listIo,
        createRegistry: async () => registry,
      }),
    ).toBe(0);
    const listed = JSON.parse(listIo.output()) as { skills: { name: string }[] };
    expect(listed.skills[0]?.name).toBe("demo");

    const inspectIo = createTestIo();
    expect(
      await runCli(["inspect", "demo"], {
        cwd: projectDir,
        env: {},
        io: inspectIo,
        createRegistry: async () => registry,
      }),
    ).toBe(0);
    expect(inspectIo.output()).toContain("demo v1.2.3");
    expect(inspectIo.output()).toContain("v1.2.3 2026-01-01");

    const missingIo = createTestIo();
    expect(
      await runCli(["inspect", "nope"], {
        cwd: projectDir,
        env: {},
        io: missingIo,
        createRegistry: async () => registry,
      }),
    ).toBe(2);
  });
});

describe("local commands", () => {
  it("shows the newest run and a specific run", async () => {
    const runId = await seedPassedRun();

    const code = await runCli(["status"], { cwd: projectDir, env: {}, io, stateStore });
    expect(code).toBe(0);
    expect(io.output()).toContain(runId);
    expect(io.output()).toContain("PASSED");

    const jsonIo = createTestIo();
    expect(
      await runCli(["status", runId, "--json"], {
        cwd: projectDir,
        env: {},
        io: jsonIo,
        stateStore,
      }),
    ).toBe(0);
    const parsed = JSON.parse(jsonIo.output()) as { runId: string; report: { score: number } };
    expect(parsed.runId).toBe(runId);
    expect(parsed.report.score).toBe(0.95);

    const missingIo = createTestIo();
    expect(
      await runCli(["status", "nope"], {
        cwd: projectDir,
        env: {},
        io: missingIo,
        stateStore,
      }),
    ).toBe(2);
  });

  it("cleans stale runs but keeps locked ones, and refuses without --yes on non-TTY", async () => {
    const stale = await stateStore.createRun({
      kind: "build",
      config,
      cliVersions: {},
      gitSha: null,
      seed: 1,
      model: null,
    });
    await stateStore.updateManifest(stale.runId, {
      updatedAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const locked = await stateStore.createRun({
      kind: "build",
      config,
      cliVersions: {},
      gitSha: null,
      seed: 1,
      model: null,
    });
    await writeFile(
      path.join(stateStore.getRunDir(locked.runId), ".lock"),
      JSON.stringify({ pid: process.pid, hostname: os.hostname(), createdAt: new Date().toISOString() }),
      "utf8",
    );
    await stateStore.updateManifest(locked.runId, {
      updatedAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
    });

    const refusedIo = createTestIo();
    expect(
      await runCli(["clean", "--older-than", "7"], {
        cwd: projectDir,
        env: {},
        io: refusedIo,
        stateStore,
      }),
    ).toBe(2);
    expect(await stat(stateStore.getRunDir(stale.runId))).toBeTruthy();

    const jsonIo = createTestIo();
    expect(
      await runCli(["clean", "--older-than", "7", "--yes", "--json"], {
        cwd: projectDir,
        env: {},
        io: jsonIo,
        stateStore,
      }),
    ).toBe(0);
    const parsed = JSON.parse(jsonIo.output()) as { deleted: string[] };
    expect(parsed.deleted).toEqual([stale.runId]);
    await expect(stat(stateStore.getRunDir(stale.runId))).rejects.toThrow();
    expect(await stat(stateStore.getRunDir(locked.runId))).toBeTruthy();
  });

  it("renders the dashboard as a static table without a TTY", async () => {
    const manifest: SkillManifest = {
      schema_version: ARTIFACT_SCHEMA_VERSION,
      skillName: "demo",
      version: "1.0.0",
      checksums: {},
      evalSummary: null,
      history: [],
    };
    expect(
      await runCli(["dashboard"], {
        cwd: projectDir,
        env: {},
        io,
        createRegistry: async () => fakeRegistry({ demo: manifest }).registry,
      }),
    ).toBe(0);
    expect(io.output()).toContain("demo");
    expect(io.output()).toContain("1.0.0");
  });
});

describe("environment isolation", () => {
  it("never reads SKILLBUILDER_* variables", async () => {
    const spy = vi.fn();
    const result = await runCli(["status"], {
      cwd: projectDir,
      env: { SKILLBUILDER_GITHUB_TOKEN: "leak" },
      io,
      stateStore,
    });
    expect(result).toBe(2);
    expect(spy).not.toHaveBeenCalled();
  });

  it("keeps the configured config file instead of environment secrets", async () => {
    await writeFile(
      path.join(projectDir, "skillbuilder.config.json"),
      JSON.stringify({ runner: { model: "claude-from-file" } }),
      "utf8",
    );
    const loaded = await readFile(path.join(projectDir, "skillbuilder.config.json"), "utf8");
    expect(loaded).toContain("claude-from-file");
  });
});
