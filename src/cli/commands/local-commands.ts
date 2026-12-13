import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { createError } from "../../core/errors.js";
import { MetricsSchema, EvalReportSchema, type EvalReport } from "../../core/schemas/artifacts.js";
import { InteractionStore } from "../../core/interaction/record.js";
import type { CliCommandContext } from "../composition.js";
import { EXIT_CODES, type ExitCode } from "../exit-codes.js";
import { writeJson, writeLines } from "./output.js";

const RUNS_DIR = path.join(".skillbuilder", "runs");
const LOCK_FILE = ".lock";
const DAY_MS = 24 * 60 * 60 * 1000;

async function listRunIds(projectRoot: string): Promise<string[]> {
  const runsDir = path.join(projectRoot, RUNS_DIR);
  const entries = await readdir(runsDir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => b.localeCompare(a));
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? (error as { readonly code?: unknown }).code
        : undefined;
    return code !== "ESRCH";
  }
}

async function readLiveLock(runDir: string): Promise<number | null> {
  const lockPath = path.join(runDir, LOCK_FILE);
  try {
    const raw = await readFileUtf8(lockPath);
    const parsed = JSON.parse(raw) as { readonly pid?: unknown };
    if (typeof parsed.pid === "number" && isPidAlive(parsed.pid)) {
      return parsed.pid;
    }
    return null;
  } catch {
    return null;
  }
}

async function readFileUtf8(target: string): Promise<string> {
  const { readFile } = await import("node:fs/promises");
  return readFile(target, "utf8");
}

export interface StatusCommandOptions {
  readonly runId?: string;
}

/** `status [run-id]`: newest run when no id is given, with metrics and the latest report. */
export async function runStatusCommand(
  ctx: CliCommandContext,
  options: StatusCommandOptions = {},
): Promise<ExitCode> {
  const runIds = await listRunIds(ctx.cwd);
  const runId = options.runId ?? runIds[0];
  if (runId === undefined) {
    throw createError("VALIDATION_ERROR", "No runs found in .skillbuilder/runs");
  }
  if (!runIds.includes(runId)) {
    throw createError("VALIDATION_ERROR", `Run "${runId}" was not found`, { context: { runId } });
  }

  const manifest = await ctx.stateStore.readManifest(runId);
  const interaction = await new InteractionStore(ctx.stateStore, runId).read();
  const metrics = await ctx.stateStore.readArtifactJson(runId, "metrics.json", MetricsSchema).catch(() => null);
  const report: EvalReport | null = await (
    manifest.kind === "build"
      ? ctx.stateStore.readArtifactJson(runId, "holdout.report.json", EvalReportSchema)
      : ctx.stateStore.readArtifactJson(runId, "iterations/iter-00/eval.report.json", EvalReportSchema)
  ).catch(() => null);

  if (ctx.json) {
    writeJson(ctx.io, {
      runId,
      kind: manifest.kind,
      state: manifest.state,
      currentStage: manifest.currentStage,
      reason: manifest.reason,
      updatedAt: manifest.updatedAt,
      metrics,
      report,
      interaction,
    });
    return EXIT_CODES.PASSED;
  }

  writeLines(ctx.io, [
    `run ${runId} (${manifest.kind})`,
    `state: ${manifest.state}`,
    `stage: ${manifest.currentStage}`,
    `updated: ${manifest.updatedAt}`,
    manifest.reason !== null ? `reason: ${manifest.reason}` : "reason: -",
    metrics !== null ? `agent calls: ${metrics.agentCalls}, llm calls: ${metrics.llmCalls}` : "metrics: (none)",
    report !== null
      ? `score ${report.score.toFixed(4)} (triggerF1 ${report.triggerF1.toFixed(4)}, qualityWinRate ${report.qualityWinRate.toFixed(4)})`
      : "report: (none)",
    interaction !== null
      ? `interaction: ${interaction.confirmations.length} confirmation(s)${interaction.postRun !== null ? `, post-run ${interaction.postRun.decision}` : ""}`
      : "interaction: (none)",
  ]);
  return EXIT_CODES.PASSED;
}

export interface CleanCommandOptions {
  readonly olderThanDays: number;
  readonly yes: boolean;
}

/** `clean --older-than <days>`: deletes stale runs, never a run whose lock is held by a live PID. */
export async function runCleanCommand(
  ctx: CliCommandContext,
  options: CleanCommandOptions,
): Promise<ExitCode> {
  if (!Number.isInteger(options.olderThanDays) || options.olderThanDays < 0) {
    throw createError("VALIDATION_ERROR", "--older-than must be a non-negative integer", {
      configKey: "clean.olderThan",
    });
  }

  const runIds = await listRunIds(ctx.cwd);
  const cutoff = Date.now() - options.olderThanDays * DAY_MS;
  const candidates: string[] = [];

  for (const runId of runIds) {
    const runDir = ctx.stateStore.getRunDir(runId);
    if ((await readLiveLock(runDir)) !== null) {
      continue;
    }
    const manifest = await ctx.stateStore.readManifest(runId).catch(() => null);
    const updatedAt = manifest !== null ? Date.parse(manifest.updatedAt) : Number.NaN;
    const timestamp = Number.isFinite(updatedAt)
      ? updatedAt
      : await stat(runDir).then(
          (stats) => stats.mtimeMs,
          () => Date.now(),
        );
    if (timestamp < cutoff) {
      candidates.push(runId);
    }
  }

  if (candidates.length === 0) {
    if (ctx.json) {
      writeJson(ctx.io, { deleted: [] });
    } else {
      writeLines(ctx.io, ["Nothing to clean."]);
    }
    return EXIT_CODES.PASSED;
  }

  if (!options.yes) {
    const isTty = Boolean(ctx.io.stdin.isTTY && ctx.io.stdout.isTTY);
    if (!isTty) {
      writeLines(ctx.io, [
        `Refusing to delete ${candidates.length} run(s) without confirmation; re-run with --yes.`,
      ]);
      return EXIT_CODES.ABORTED;
    }
    const readline = await import("node:readline/promises");
    const rl = readline.createInterface({ input: ctx.io.stdin, output: ctx.io.stdout });
    let answer = "";
    try {
      answer = await rl.question(`Delete ${candidates.length} run(s)? [y/N] `);
    } finally {
      rl.close();
    }
    if (!/^y(es)?$/i.test(answer.trim())) {
      writeLines(ctx.io, ["Aborted; nothing was deleted."]);
      return EXIT_CODES.ABORTED;
    }
  }

  for (const runId of candidates) {
    await rm(ctx.stateStore.getRunDir(runId), { recursive: true, force: true });
  }

  if (ctx.json) {
    writeJson(ctx.io, { deleted: candidates });
  } else {
    writeLines(ctx.io, [`Deleted ${candidates.length} run(s): ${candidates.join(", ")}`]);
  }
  return EXIT_CODES.PASSED;
}
