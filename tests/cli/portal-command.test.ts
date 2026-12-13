import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startPortal } from "../../src/cli/commands/portal-command.js";
import { createCliContext, type CliCommandContext } from "../../src/cli/composition.js";
import { runCli } from "../../src/cli/index.js";
import { StateStore } from "../../src/core/pipeline/state-store.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  BaselineCacheSchema,
  EvalReportSchema,
  OptimizeHistorySchema,
  type EvalReport,
} from "../../src/core/schemas/artifacts.js";
import { SkillBuilderConfigSchema } from "../../src/core/config/schema.js";
import { createError } from "../../src/core/errors.js";
import type { PipelineOrchestrator } from "../../src/core/pipeline/orchestrator.js";
import type { PortalHandle } from "../../src/portal/server.js";
import { createTestIo } from "../fixtures/cli/io.js";

let projectDir: string;
let stateStore: StateStore;
let io: ReturnType<typeof createTestIo>;
let handle: PortalHandle | null;

function fakeOrchestrator(): PipelineOrchestrator {
  return {
    runBuild: async () => {
      throw createError("VALIDATION_ERROR", "not used in this test");
    },
    runEval: async () => {
      throw createError("VALIDATION_ERROR", "not used in this test");
    },
    runResume: async () => {
      throw createError("VALIDATION_ERROR", "not used in this test");
    },
  } as unknown as PipelineOrchestrator;
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-portal-cli-"));
  stateStore = new StateStore(projectDir);
  io = createTestIo();
  handle = null;
});

afterEach(async () => {
  await handle?.close();
  handle = null;
  await rm(projectDir, { recursive: true, force: true });
});

describe("startPortal", () => {
  it("starts on a free port with a token in the URL and serves the API", async () => {
    const ctx: CliCommandContext = await createCliContext(
      { cwd: projectDir, env: {}, io, stateStore, createOrchestrator: fakeOrchestrator },
      { json: true, autoApprove: false },
    );

    handle = await startPortal(ctx, { port: 0, open: false });

    expect(handle.port).toBeGreaterThan(0);
    expect(handle.url).toContain("token=");
    expect(handle.token.length).toBeGreaterThan(10);

    const origin = handle.url.split("/?")[0] as string;
    const health = await fetch(`${origin}/api/health`);
    expect(health.status).toBe(200);

    const unauthorized = await fetch(`${origin}/api/skills`);
    expect(unauthorized.status).toBe(401);

    const authorized = await fetch(`${origin}/api/skills`, {
      headers: { authorization: `Bearer ${handle.token}` },
    });
    expect(authorized.status).toBe(200);
    const body = (await authorized.json()) as { skills: unknown[] };
    expect(body.skills).toEqual([]);
  });

  it("closes cleanly and stops accepting connections", async () => {
    const ctx = await createCliContext(
      { cwd: projectDir, env: {}, io, stateStore, createOrchestrator: fakeOrchestrator },
      { json: true, autoApprove: false },
    );
    const first = await startPortal(ctx, { port: 0, open: false });
    const origin = first.url.split("/?")[0] as string;
    await first.close();

    await expect(fetch(`${origin}/api/health`)).rejects.toBeTruthy();
    handle = null;
  });
});

const evalReport: EvalReport = {
  schema_version: ARTIFACT_SCHEMA_VERSION,
  set: "holdout",
  harnessVersion: "claude-cli",
  repeats: 1,
  triggerPrecision: 1,
  triggerRecall: 0.8,
  triggerF1: 0.9,
  qualityWinRate: 0.72,
  score: 0.81,
  passed: true,
  onlyGeneratedTests: false,
  userCasesSummary: null,
  cases: [
    {
      caseId: "pos-1",
      set: "holdout",
      kind: "trigger-positive",
      origin: "generated",
      activated: true,
      qualityScore: null,
      judgeReason: null,
    },
    {
      caseId: "qual-1",
      set: "holdout",
      kind: "quality",
      origin: "generated",
      activated: false,
      qualityScore: 0.5,
      judgeReason: "tie",
    },
  ],
  tokenUsage: { input: 10, output: 5 },
  costUsd: 0,
};

async function seedScoredRun(): Promise<string> {
  const manifest = await stateStore.createRun({
    kind: "build",
    config: SkillBuilderConfigSchema.parse({}),
    cliVersions: {},
    gitSha: null,
    seed: 1,
    model: "claude-test",
  });
  await stateStore.writeArtifactJson(manifest.runId, "iterations/iter-00/eval.report.json", EvalReportSchema, {
    ...evalReport,
    set: "optimization",
  });
  await stateStore.writeArtifactJson(manifest.runId, "holdout.report.json", EvalReportSchema, evalReport);
  await stateStore.writeArtifactJson(manifest.runId, "baseline-cache.json", BaselineCacheSchema, {
    schema_version: ARTIFACT_SCHEMA_VERSION,
    modelId: "claude-test",
    harnessVersion: "claude-cli",
    entries: {
      "qual-1#0": {
        finalText: "baseline",
        usage: { inputTokens: 1, outputTokens: 1, costUsd: null },
        cachedAt: new Date().toISOString(),
      },
    },
  });
  await stateStore.writeArtifactJson(manifest.runId, "optimize.history.json", OptimizeHistorySchema, {
    schema_version: ARTIFACT_SCHEMA_VERSION,
    iterations: [
      {
        iteration: 0,
        scoreOptimization: 0.55,
        triggerF1: 0.5,
        qualityWinRate: 0.6,
        skillDir: "iterations/iter-00/skill",
        diffPath: null,
        reportPath: "iterations/iter-00/eval.report.json",
      },
      {
        iteration: 1,
        scoreOptimization: 0.81,
        triggerF1: 0.9,
        qualityWinRate: 0.72,
        skillDir: "iterations/iter-01/skill",
        diffPath: "iterations/iter-01/skill.diff",
        reportPath: "iterations/iter-01/eval.report.json",
      },
    ],
    bestIteration: 1,
    stoppedReason: "passed",
    holdoutEvalCount: 1,
    holdoutScores: [
      { iteration: 1, score: 0.81, passed: true, evaluatedAt: new Date().toISOString() },
    ],
  });
  await stateStore.updateManifest(manifest.runId, { state: "PASSED", currentStage: "package" });
  return manifest.runId;
}

describe("portal scoring view", () => {
  it("exposes promptfoo matrix scores, per-case results and the baseline cache", async () => {
    const runId = await seedScoredRun();
    const ctx = await createCliContext(
      { cwd: projectDir, env: {}, io, stateStore, createOrchestrator: fakeOrchestrator },
      { json: true, autoApprove: false },
    );
    handle = await startPortal(ctx, { port: 0, open: false });
    const origin = handle.url.split("/?")[0] as string;

    const response = await fetch(`${origin}/api/builds/${runId}`, {
      headers: { authorization: `Bearer ${handle.token}` },
    });
    expect(response.status).toBe(200);
    const detail = (await response.json()) as {
      evaluations: Array<{ source: string; score: number; cases: unknown[]; passed: boolean }>;
      baseline: { entries: number; modelId: string };
      metrics: unknown;
      optimize: {
        iterations: Array<{ iteration: number; score: number }>;
        bestIteration: number;
        stoppedReason: string;
        holdoutScores: Array<{ iteration: number; score: number; passed: boolean }>;
      } | null;
    };

    expect(detail.evaluations).toHaveLength(2);
    expect(detail.evaluations[0]?.source).toBe("iterations/iter-00/eval.report.json");
    expect(detail.evaluations[1]?.source).toBe("holdout.report.json");
    expect(detail.evaluations[1]?.score).toBeCloseTo(0.81, 5);
    expect(detail.evaluations[1]?.cases).toHaveLength(2);
    expect(detail.evaluations[1]?.passed).toBe(true);
    expect(detail.baseline).toEqual({ entries: 1, modelId: "claude-test" });
    expect(detail.optimize?.iterations.map((item) => item.iteration)).toEqual([0, 1]);
    expect(detail.optimize?.iterations[1]?.score).toBeCloseTo(0.81, 5);
    expect(detail.optimize?.bestIteration).toBe(1);
    expect(detail.optimize?.stoppedReason).toBe("passed");
    expect(detail.optimize?.holdoutScores).toEqual([
      { iteration: 1, score: 0.81, passed: true },
    ]);
  });
});

describe("portal CLI routing", () => {
  it("lists the portal command in help", async () => {
    const helpIo = createTestIo();
    expect(await runCli(["--help"], { cwd: projectDir, env: {}, io: helpIo })).toBe(0);
    expect(helpIo.output()).toContain("portal");
  });
});
