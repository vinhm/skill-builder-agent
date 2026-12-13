import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createError } from "../../core/errors.js";
import { buildInteractionPlan } from "../../core/interaction/planner.js";
import { InteractionStore } from "../../core/interaction/record.js";
import type { PostRunDecision } from "../../core/interaction/types.js";
import { generatePortalDocs, readPortalDocsFromRun } from "../../core/portal/docs.js";
import { PortalMetadataStore, type PortalSkillMetadata } from "../../core/portal/metadata.js";
import {
  BaselineCacheSchema,
  EvalReportSchema,
  MetricsSchema,
  OptimizeHistorySchema,
  type EvalReport,
  type RunState,
} from "../../core/schemas/artifacts.js";
import type { PipelineEvent } from "../../core/ports/interfaces.js";
import type { CliCommandContext } from "../composition.js";
import { publishRun } from "../commands/registry-commands.js";
import { EXIT_CODES, type ExitCode } from "../exit-codes.js";
import { writeJson, writeLines, writeWarning } from "../commands/output.js";
import {
  startPortalServer,
  type BaselineView,
  type EvaluationView,
  type OptimizeView,
  type PortalDeps,
  type PortalHandle,
  type RunDetail,
  type RunSummary,
} from "../../portal/server.js";

const DEFAULT_PORT = 4173;
const HOLDout_REPORT = "holdout.report.json";
const EVAL_REPORT = "iterations/iter-00/eval.report.json";

export interface PortalCommandOptions {
  readonly port?: number;
  readonly host?: string;
  readonly token?: string;
  readonly open?: boolean;
}

function resolveAssetsDir(): string {
  const candidates = [
    path.join(process.cwd(), "assets", "portal"),
    path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "assets", "portal"),
  ];
  return candidates[0] as string;
}

function openBrowser(url: string): void {
  const platform = process.platform;
  const command = platform === "win32" ? "cmd" : platform === "darwin" ? "open" : "xdg-open";
  const args = platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.unref();
  } catch {
    // Mở trình duyệt là best-effort; URL vẫn được in ra.
  }
}

async function listRunIds(projectRoot: string): Promise<string[]> {
  const runsDir = path.join(projectRoot, ".skillbuilder", "runs");
  const entries = await readdir(runsDir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => b.localeCompare(a));
}

function toEvaluationView(source: string, iteration: number | null, report: EvalReport): EvaluationView {
  return {
    source,
    iteration,
    set: report.set,
    score: report.score,
    triggerF1: report.triggerF1,
    triggerPrecision: report.triggerPrecision,
    triggerRecall: report.triggerRecall,
    qualityWinRate: report.qualityWinRate,
    passed: report.passed,
    onlyGeneratedTests: report.onlyGeneratedTests,
    repeats: report.repeats,
    harnessVersion: report.harnessVersion,
    cases: report.cases.map((item) => ({
      caseId: item.caseId,
      kind: item.kind,
      activated: item.activated,
      qualityScore: item.qualityScore,
      judgeReason: item.judgeReason ?? null,
      timedOut: item.timedOut === true,
    })),
  };
}

/** Collects every `eval.report.json` (iterations, then holdout) plus the baseline summary. */
async function collectEvaluations(
  stateStore: CliCommandContext["stateStore"],
  runId: string,
): Promise<{ evaluations: EvaluationView[]; baseline: BaselineView | null }> {
  const evaluations: EvaluationView[] = [];

  const iterationsDir = path.join(stateStore.getRunDir(runId), "iterations");
  const entries = await readdir(iterationsDir, { withFileTypes: true }).catch(() => []);
  const iterationNames = entries
    .filter((entry) => entry.isDirectory() && /^iter-\d+$/.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  for (const name of iterationNames) {
    const iteration = Number(name.replace("iter-", ""));
    const report = await stateStore
      .readArtifactJson(runId, `iterations/${name}/eval.report.json`, EvalReportSchema)
      .catch(() => null);
    if (report !== null) {
      evaluations.push(toEvaluationView(`iterations/${name}/eval.report.json`, iteration, report));
    }
  }

  const holdout = await stateStore
    .readArtifactJson(runId, HOLDout_REPORT, EvalReportSchema)
    .catch(() => null);
  if (holdout !== null) {
    evaluations.push(toEvaluationView(HOLDout_REPORT, null, holdout));
  }

  const cache = await stateStore
    .readArtifactJson(runId, "baseline-cache.json", BaselineCacheSchema)
    .catch(() => null);
  return {
    evaluations,
    baseline:
      cache === null ? null : { modelId: cache.modelId, entries: Object.keys(cache.entries).length },
  };
}

/** Reads the optimisation loop history for the score-per-iteration chart. */
async function readOptimizeView(
  stateStore: CliCommandContext["stateStore"],
  runId: string,
): Promise<OptimizeView | null> {
  const history = await stateStore
    .readArtifactJson(runId, "optimize.history.json", OptimizeHistorySchema)
    .catch(() => null);
  if (history === null) {
    return null;
  }
  return {
    iterations: history.iterations.map((item) => ({
      iteration: item.iteration,
      score: item.scoreOptimization,
      triggerF1: item.triggerF1,
      qualityWinRate: item.qualityWinRate,
    })),
    bestIteration: history.bestIteration,
    stoppedReason: history.stoppedReason,
    holdoutScores: history.holdoutScores.map((item) => ({
      iteration: item.iteration,
      score: item.score,
      passed: item.passed,
    })),
  };
}

function buildDeps(
  ctx: CliCommandContext,
  events: { subscribe: PortalDeps["subscribe"]; emit: (event: PipelineEvent) => void },
): PortalDeps {
  const metadata = new PortalMetadataStore(ctx.cwd, ctx.redactor);
  let activeBuild: string | null = null;

  const readReport = async (runId: string, kind: "build" | "eval") =>
    ctx.stateStore
      .readArtifactJson(runId, kind === "build" ? HOLDout_REPORT : EVAL_REPORT, EvalReportSchema)
      .catch(() => null);

  const deps: PortalDeps = {
    projectRoot: ctx.cwd,
    stateStore: ctx.stateStore,
    metadata,
    docs: async (record: PortalSkillMetadata) => {
      const docs = generatePortalDocs(record);
      return {
        "USAGE.md": docs.usage,
        "FUNCTIONS.md": docs.functions,
        "STRUCTURE.md": docs.structure,
      };
    },
    plan: async (input) =>
      buildInteractionPlan({
        cwd: ctx.cwd,
        sources: input.sources,
        ...(input.skillName !== undefined ? { skillName: input.skillName } : {}),
        hitlReview: input.hitlReview,
        autoApprove: false,
        forceOverwrite: false,
        allowScripts: false,
        config: ctx.config,
        mcpGateEnabled: false,
      }),

    startBuild: async (input) => {
      if (activeBuild !== null) {
        throw createError(
          "LOCK_CONFLICT",
          `Đang có build chạy (${activeBuild}); đợi xong rồi chạy tiếp`,
        );
      }
      if (input.sources.length === 0) {
        throw createError("VALIDATION_ERROR", "Cần ít nhất một nguồn (--source)");
      }

      const orchestrator = ctx.createOrchestrator(events.emit);
      let resolveRunId: (runId: string) => void = () => undefined;
      const runIdPromise = new Promise<string>((resolve) => {
        resolveRunId = resolve;
      });

      const sources = input.sources.map((source) =>
        source.startsWith("mcp:") ? source : path.resolve(ctx.cwd, source),
      );

      void orchestrator
        .runBuild({
          sources,
          ...(input.skillName !== undefined ? { skillName: input.skillName } : {}),
          ...(input.hitlReview ? { hitlReview: true } : {}),
          autoApprove: input.autoApprove,
          config: ctx.config,
          onRunCreated: (runId) => {
            activeBuild = runId;
            resolveRunId(runId);
          },
        })
        .catch(() => undefined)
        .finally(() => {
          activeBuild = null;
        });

      const runId = await runIdPromise;
      return { runId };
    },

    resumeBuild: async (runId) => {
      const orchestrator = ctx.createOrchestrator(events.emit);
      const result = await orchestrator.runResume({
        runId,
        autoApprove: true,
        config: ctx.config,
      });
      return { state: result.state };
    },

    decide: async (runId, decision: PostRunDecision, note?: string) => {
      await ctx.stateStore.readManifest(runId).catch((error: unknown) => {
        throw createError("VALIDATION_ERROR", `Không tìm thấy run "${runId}"`, { cause: error });
      });
      const store = new InteractionStore(ctx.stateStore, runId, ctx.redactor);
      if ((await store.read()) === null) {
        await store.initialize({ request: null, plan: null, decisions: null, changes: [] });
      }
      const record = await store.setPostRun({
        decision,
        ...(note !== undefined ? { note } : {}),
        actor: "portal",
      });
      events.emit({
        type: "interaction-decided",
        runId,
        stage: "interaction",
        timestamp: new Date().toISOString(),
      });
      return record.postRun;
    },

    publish: async (runId, repo, bump) => {
      const result = await publishRun(ctx, {
        runId,
        bump: bump ?? "patch",
        ...(repo !== undefined ? { repo } : {}),
      });
      return { prUrl: result.prUrl, version: result.version };
    },

    listRuns: async (): Promise<readonly RunSummary[]> => {
      const runIds = await listRunIds(ctx.cwd);
      const summaries: RunSummary[] = [];
      for (const runId of runIds.slice(0, 30)) {
        const manifest = await ctx.stateStore.readManifest(runId).catch(() => null);
        if (manifest === null) {
          continue;
        }
        const report = await readReport(runId, manifest.kind);
        summaries.push({
          runId,
          kind: manifest.kind,
          state: manifest.state,
          currentStage: manifest.currentStage,
          updatedAt: manifest.updatedAt,
          score: report?.score ?? null,
        });
      }
      return summaries;
    },

    readRun: async (runId): Promise<RunDetail> => {
      const manifest = await ctx.stateStore.readManifest(runId).catch(() => null);
      if (manifest === null) {
        throw createError("VALIDATION_ERROR", `Không tìm thấy run "${runId}"`);
      }
      const [metrics, report, interaction, docs, scoreboard, optimize] = await Promise.all([
        ctx.stateStore.readArtifactJson(runId, "metrics.json", MetricsSchema).catch(() => null),
        readReport(runId, manifest.kind),
        new InteractionStore(ctx.stateStore, runId).read(),
        readPortalDocsFromRun(ctx.stateStore, runId),
        collectEvaluations(ctx.stateStore, runId),
        readOptimizeView(ctx.stateStore, runId),
      ]);

      const order = ["ingest", "design", "test-gen", "eval", "optimize", "package"];
      const currentIndex = order.indexOf(manifest.currentStage);
      const stages = order.map((id, index) => ({
        id,
        status:
          id === manifest.currentStage
            ? ("active" as const)
            : index < (currentIndex < 0 ? order.length : currentIndex) ||
                manifest.state === "PASSED"
              ? ("done" as const)
              : ("pending" as const),
      }));

      return {
        runId,
        kind: manifest.kind,
        state: manifest.state,
        currentStage: manifest.currentStage,
        updatedAt: manifest.updatedAt,
        score: report?.score ?? null,
        manifest,
        metrics,
        report,
        interaction,
        docs,
        stages,
        evaluations: scoreboard.evaluations,
        baseline: scoreboard.baseline,
        optimize,
      };
    },

    subscribe: events.subscribe,
    version: "0.1.0",
  };

  return deps;
}

/** Builds the portal deps and starts the HTTP server (used by tests and the CLI). */
export async function startPortal(
  ctx: CliCommandContext,
  options: PortalCommandOptions = {},
): Promise<PortalHandle> {
  const listeners = new Set<(event: PipelineEvent) => void>();
  const events = {
    emit: (event: PipelineEvent) => {
      for (const listener of listeners) {
        listener(event);
      }
    },
    subscribe: (listener: (event: PipelineEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  const token = options.token ?? randomBytes(24).toString("base64url");
  const host = options.host ?? "127.0.0.1";
  const deps = buildDeps(ctx, events);

  if (host !== "127.0.0.1" && host !== "localhost") {
    writeWarning(ctx.io, `Portal đang bind ${host} — mọi máy trong mạng có thể truy cập.`);
  }

  let lastError: unknown = null;
  for (const port of [options.port ?? DEFAULT_PORT, 0]) {
    try {
      return await startPortalServer(deps, {
        token,
        assetsDir: resolveAssetsDir(),
        host,
        port,
      });
    } catch (error) {
      lastError = error;
    }
  }
  throw createError(
    "INFRA_ERROR",
    `Không mở được cổng portal: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
  );
}

/**
 * `skillbuilder portal`: starts the local portal, prints the URL with its session token, opens the
 * browser (best-effort), and waits for Ctrl+C.
 */
export async function runPortalCommand(
  ctx: CliCommandContext,
  options: PortalCommandOptions = {},
): Promise<ExitCode> {
  const handle = await startPortal(ctx, options);

  if (ctx.json) {
    writeJson(ctx.io, { url: handle.url, port: handle.port, token: handle.token });
  } else {
    writeLines(ctx.io, [
      `Portal đang chạy tại: ${handle.url}`,
      `Token phiên: ${handle.token} (chỉ in ra lần này)`,
      "Nhấn Ctrl+C để dừng.",
    ]);
  }

  if (options.open !== false) {
    openBrowser(handle.url);
  }

  await new Promise<void>((resolve) => {
    const stop = (): void => {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      resolve();
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });

  await handle.close();
  return EXIT_CODES.PASSED;
}

/** Ensures the portal asset directory exists (fail fast with a clear message). */
export async function assertPortalAssets(assetsDir: string): Promise<void> {
  const stats = await stat(path.join(assetsDir, "index.html")).catch(() => null);
  if (stats === null || !stats.isFile()) {
    throw createError("VALIDATION_ERROR", `Không tìm thấy giao diện portal tại ${assetsDir}`);
  }
  await mkdir(assetsDir, { recursive: true });
}

export type { RunState };
