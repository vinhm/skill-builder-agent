import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { FIXED_OPTIMIZE_CONSTANTS, FIXED_QUALITY_FLOOR, type SkillBuilderConfig } from "../config/schema.js";
import { createError, isSkillBuilderError } from "../errors.js";
import type { BudgetTracker } from "../pipeline/budget-tracker.js";
import type { StateStore } from "../pipeline/state-store.js";
import type {
  AgentRunnerAdapter,
  EvalEngine,
  LlmProvider,
  PipelineEvent,
  SkillAuthor,
} from "../ports/interfaces.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  EvalSuiteSchema,
  OptimizeHistorySchema,
  type EvalCaseResult,
  type EvalReport,
  type EvalSuite,
  type HoldoutScoreRecord,
  type OptimizeHistory,
  type OptimizeIterationEntry,
} from "../schemas/artifacts.js";
import type { SecretRedactor } from "../security/secret-redactor.js";
import { snapshotDirectory } from "../utils/unified-diff.js";
import { runEvalStage } from "./eval.js";

const RUN_SKILL_DIR_NAME = "skill";
const ITERATIONS_DIR_NAME = "iterations";
const EVAL_SUITE_FILE_NAME = "04-eval.suite.yaml";
const REVISION_WORKSPACE_PREFIX = "sba-optimize-";
const OPTIMIZE_HISTORY_FILE_NAME = "optimize.history.json";
const OPTIMIZE_REPORT_FILE_NAME = "optimize-report.md";
const HOLDOUT_REPORT_FILE_NAME = "holdout.report.json";
const ALLOWED_REVISION_PATH = /^(?:SKILL\.md|references\/.+)$/;
const ALLOWED_TOOLS_FRONTMATTER_LINE = /^allowed-tools\s*:/m;

export interface OptimizeStageInput {
  readonly runId: string;
  readonly config: SkillBuilderConfig;
  readonly seed: number;
  readonly previousHoldoutScores?: readonly number[];
  readonly onEvent?: (event: PipelineEvent) => void | Promise<void>;
}

export interface OptimizeStageResult {
  readonly state: "PASSED" | "FAILED" | "BUDGET_EXCEEDED";
  readonly bestIteration: number;
  readonly holdoutReport: EvalReport | null;
  readonly history: OptimizeHistory;
  readonly optimizeReportPath: string | null;
}

export interface OptimizeStageDeps {
  readonly stateStore: StateStore;
  readonly evalEngine: EvalEngine;
  readonly runner: AgentRunnerAdapter;
  readonly llm: LlmProvider;
  readonly author: SkillAuthor;
  readonly redactor: SecretRedactor;
  readonly budget: BudgetTracker;
}

function iterationName(iteration: number): string {
  return `iter-${String(iteration).padStart(2, "0")}`;
}

async function pathExists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

async function readSuite(stateStore: StateStore, runId: string): Promise<EvalSuite> {
  const raw = await stateStore.readArtifactText(runId, EVAL_SUITE_FILE_NAME);
  const parsed = EvalSuiteSchema.safeParse(parseYaml(raw));
  if (!parsed.success) {
    throw createError("SCHEMA_MISMATCH", `Invalid eval suite at ${EVAL_SUITE_FILE_NAME}`, {
      context: { issues: parsed.error.issues },
    });
  }
  return parsed.data;
}

function estimateHoldoutCalls(suite: EvalSuite, repeats: number): number {
  const holdout = suite.cases.filter((item) => item.set === "holdout");
  const trigger = holdout.filter((item) => item.kind !== "quality").length;
  const quality = holdout.filter((item) => item.kind === "quality").length;
  // Each quality case costs two agent calls (both arms) plus one judge call.
  return repeats * (trigger + quality * 2 + quality);
}

async function stripAllowedTools(skillMdPath: string): Promise<boolean> {
  const raw = await readFile(skillMdPath, "utf8");
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  if (match === null) {
    return false;
  }
  const frontmatter = match[1] ?? "";
  if (!ALLOWED_TOOLS_FRONTMATTER_LINE.test(frontmatter)) {
    return false;
  }
  const cleaned = frontmatter
    .split(/\r?\n/)
    .filter((line) => !/^allowed-tools\s*:/.test(line))
    .join("\n");
  const body = raw.slice(match[0].length);
  await writeFile(skillMdPath, `---\n${cleaned}\n---${body}`, "utf8");
  return true;
}

export interface SanitizeRevisionResult {
  readonly warnings: readonly string[];
}

/**
 * Restores anything the revision touched outside `SKILL.md` / `references/**` and strips an
 * injected `allowed-tools` frontmatter field. Warnings are recorded in the run history.
 */
export async function sanitizeRevisionEdits(
  previousSkillDir: string,
  revisedSkillDir: string,
): Promise<SanitizeRevisionResult> {
  const warnings: string[] = [];
  const previous = await snapshotDirectory(previousSkillDir);
  const revised = await snapshotDirectory(revisedSkillDir);

  const writeRelative = async (relativePath: string, content: string): Promise<void> => {
    const target = path.join(revisedSkillDir, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, "utf8");
  };

  for (const [relativePath, content] of previous) {
    if (ALLOWED_REVISION_PATH.test(relativePath)) {
      continue;
    }
    const current = revised.get(relativePath);
    if (current === undefined || current !== content) {
      await writeRelative(relativePath, content);
      warnings.push(
        `restored ${relativePath}: the optimizer may only edit SKILL.md and references/**`,
      );
    }
  }

  for (const relativePath of revised.keys()) {
    if (ALLOWED_REVISION_PATH.test(relativePath) || previous.has(relativePath)) {
      continue;
    }
    await rm(path.join(revisedSkillDir, relativePath), { force: true });
    warnings.push(`removed ${relativePath}: the optimizer may not add files outside SKILL.md and references/**`);
  }

  const skillMdPath = path.join(revisedSkillDir, "SKILL.md");
  if (await pathExists(skillMdPath)) {
    if (await stripAllowedTools(skillMdPath)) {
      warnings.push("removed allowed-tools from SKILL.md frontmatter: not permitted for build skills");
    }
  }

  return { warnings };
}

function describeFailure(item: EvalCaseResult): { readonly group: string; readonly detail: string } | null {
  if (item.kind === "trigger-negative" && item.activated) {
    return { group: "false-positive", detail: `activated although it should not: ${item.caseId}` };
  }
  if (item.kind === "trigger-positive" && !item.activated) {
    return { group: "false-negative", detail: `did not activate: ${item.caseId}` };
  }
  if (item.kind === "quality" && (item.qualityScore === null || item.qualityScore < 0.5)) {
    const reason = item.judgeReason ?? (item.timedOut === true ? "timed out" : "lost against baseline");
    return { group: "quality-loss", detail: `${item.caseId}: ${reason}` };
  }
  return null;
}

async function writeFailureTraces(report: EvalReport, targetDir: string): Promise<string> {
  await mkdir(targetDir, { recursive: true });
  const failures: Array<{ caseId: string; kind: string; group: string; detail: string }> = [];
  for (const item of report.cases) {
    const described = describeFailure(item);
    if (described !== null) {
      failures.push({ caseId: item.caseId, kind: item.kind, ...described });
    }
  }

  const summary = {
    score: report.score,
    triggerF1: report.triggerF1,
    qualityWinRate: report.qualityWinRate,
    failures,
  };
  await writeFile(path.join(targetDir, "failures.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  await writeFile(
    path.join(targetDir, "failures.md"),
    failures.length === 0
      ? "All cases passed on the optimization set.\n"
      : `# Optimization failures\n\n${failures.map((item) => `- (${item.group}) ${item.detail}`).join("\n")}\n`,
    "utf8",
  );
  return targetDir;
}

function buildOptimizeReport(report: EvalReport): string {
  const groups = new Map<string, string[]>();
  for (const item of report.cases) {
    const described = describeFailure(item);
    if (described === null) {
      continue;
    }
    const bucket = groups.get(described.group) ?? [];
    bucket.push(described.detail);
    groups.set(described.group, bucket);
  }

  const sections = ["false-positive", "false-negative", "quality-loss"].map((group) => {
    const items = groups.get(group) ?? [];
    return `## ${group} (${items.length})\n\n${items.length === 0 ? "_none_" : items.map((line) => `- ${line}`).join("\n")}`;
  });

  return [
    "# Optimize report",
    "",
    `Holdout score: ${report.score.toFixed(4)} (triggerF1 ${report.triggerF1.toFixed(4)}, qualityWinRate ${report.qualityWinRate.toFixed(4)})`,
    "",
    ...sections,
    "",
  ].join("\n");
}

/**
 * Runs the anti-overfit optimization loop: evaluates the initial skill on the `optimization`
 * set, revises it under budget/plateau/max-iteration limits, filters out edits outside
 * `SKILL.md`/`references/**`, then scores `holdout` exactly once on the best iteration.
 */
export async function runOptimizeStage(
  input: OptimizeStageInput,
  deps: OptimizeStageDeps,
): Promise<OptimizeStageResult> {
  const runDir = deps.stateStore.getRunDir(input.runId);
  const runSkillDir = path.join(runDir, RUN_SKILL_DIR_NAME);
  const suite = await readSuite(deps.stateStore, input.runId);
  const repeats = input.config.eval.repeats;
  const maxIterations = input.config.optimize.maxIterations;
  const passThreshold = input.config.scoring.passThreshold;

  deps.budget.setHoldoutReserve(estimateHoldoutCalls(suite, repeats));

  const iterations: OptimizeIterationEntry[] = [];
  let stoppedReason: OptimizeHistory["stoppedReason"] = "max-iterations";
  let bestIteration = 0;
  let bestScore = -1;
  let plateauCount = 0;
  let holdoutReport: EvalReport | null = null;
  let budgetExceeded = false;

  const copyIterationSkill = async (sourceDir: string, iteration: number): Promise<string> => {
    const target = path.join(runDir, ITERATIONS_DIR_NAME, iterationName(iteration), RUN_SKILL_DIR_NAME);
    await rm(target, { recursive: true, force: true });
    await mkdir(path.dirname(target), { recursive: true });
    await cp(sourceDir, target, { recursive: true });
    return target;
  };

  const evaluate = async (
    skillDir: string,
    iteration: number,
    set: "optimization" | "holdout",
  ): Promise<EvalReport> =>
    runEvalStage(
      {
        runId: input.runId,
        skillDir,
        set,
        iterationIndex: iteration,
        config: input.config,
        seed: input.seed,
        isStandaloneEval: false,
      },
      {
        stateStore: deps.stateStore,
        evalEngine: deps.evalEngine,
        runner: deps.runner,
        llm: deps.llm,
        redactor: deps.redactor,
        budget: deps.budget,
        ...(input.onEvent !== undefined ? { onEvent: input.onEvent } : {}),
      },
    );

  await deps.stateStore.updateManifest(input.runId, {
    state: "RUNNING",
    currentStage: "optimize",
    reason: null,
  });

  try {
    await copyIterationSkill(runSkillDir, 0);
    let currentReport = await evaluate(runSkillDir, 0, "optimization");
    iterations.push({
      iteration: 0,
      scoreOptimization: currentReport.score,
      triggerF1: currentReport.triggerF1,
      qualityWinRate: currentReport.qualityWinRate,
      skillDir: `${ITERATIONS_DIR_NAME}/${iterationName(0)}/${RUN_SKILL_DIR_NAME}`,
      diffPath: null,
      reportPath: `${ITERATIONS_DIR_NAME}/${iterationName(0)}/eval.report.json`,
    });
    bestScore = currentReport.score;

    let iteration = 0;
    for (;;) {
      if (currentReport.score >= passThreshold && currentReport.qualityWinRate >= FIXED_QUALITY_FLOOR) {
        stoppedReason = "passed";
        break;
      }
      if (iteration >= maxIterations) {
        stoppedReason = "max-iterations";
        break;
      }

      const nextIteration = iteration + 1;
      const workspaceDir = await mkdtemp(path.join(os.tmpdir(), REVISION_WORKSPACE_PREFIX));
      const previousSkillDir = path.join(runDir, ITERATIONS_DIR_NAME, iterationName(iteration), RUN_SKILL_DIR_NAME);
      const workingSkillDir = path.join(workspaceDir, RUN_SKILL_DIR_NAME);

      try {
        await mkdir(path.dirname(workingSkillDir), { recursive: true });
        await cp(previousSkillDir, workingSkillDir, { recursive: true });
        const failureTracesDir = await writeFailureTraces(
          currentReport,
          path.join(workspaceDir, "failures"),
        );

        deps.budget.reserve("agent", false);
        const startedAt = Date.now();
        const revised = await deps.author.revise({
          workspaceDir,
          skillDir: workingSkillDir,
          failureTracesDir,
        });
        await deps.budget.record("agent", revised.usage, Math.max(0, Date.now() - startedAt));

        const sanitized = await sanitizeRevisionEdits(previousSkillDir, workingSkillDir);
        await copyIterationSkill(workingSkillDir, nextIteration);
        const diffPath = `${ITERATIONS_DIR_NAME}/${iterationName(nextIteration)}/skill.diff`;
        await deps.stateStore.writeArtifactText(
          input.runId,
          diffPath,
          [
            ...sanitized.warnings.map((warning) => `# WARNING: ${warning}`),
            revised.diff,
          ].join("\n"),
        );

        currentReport = await evaluate(
          path.join(runDir, ITERATIONS_DIR_NAME, iterationName(nextIteration), RUN_SKILL_DIR_NAME),
          nextIteration,
          "optimization",
        );
        iteration = nextIteration;

        iterations.push({
          iteration,
          scoreOptimization: currentReport.score,
          triggerF1: currentReport.triggerF1,
          qualityWinRate: currentReport.qualityWinRate,
          skillDir: `${ITERATIONS_DIR_NAME}/${iterationName(iteration)}/${RUN_SKILL_DIR_NAME}`,
          diffPath,
          reportPath: `${ITERATIONS_DIR_NAME}/${iterationName(iteration)}/eval.report.json`,
        });

        const improvement = currentReport.score - bestScore;
        if (currentReport.score > bestScore) {
          bestScore = currentReport.score;
          bestIteration = iteration;
        }
        plateauCount = improvement < FIXED_OPTIMIZE_CONSTANTS.minDelta ? plateauCount + 1 : 0;
        if (plateauCount >= FIXED_OPTIMIZE_CONSTANTS.plateauWindow) {
          stoppedReason = "plateau";
          break;
        }

      } finally {
        await rm(workspaceDir, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  } catch (error) {
    if (isSkillBuilderError(error) && error.kind === "BUDGET_EXCEEDED") {
      budgetExceeded = true;
      stoppedReason = "budget-exceeded";
    } else {
      throw error;
    }
  }

  const bestSkillDir = path.join(
    runDir,
    ITERATIONS_DIR_NAME,
    iterationName(bestIteration),
    RUN_SKILL_DIR_NAME,
  );
  if (await pathExists(bestSkillDir)) {
    await rm(runSkillDir, { recursive: true, force: true });
    await mkdir(path.dirname(runSkillDir), { recursive: true });
    await cp(bestSkillDir, runSkillDir, { recursive: true });
  }

  if (!budgetExceeded) {
    holdoutReport = await evaluate(runSkillDir, bestIteration, "holdout");
  }

  const previousHoldoutCount = input.previousHoldoutScores?.length ?? 0;
  const holdoutScores: HoldoutScoreRecord[] =
    holdoutReport === null
      ? []
      : [
          {
            iteration: bestIteration,
            score: holdoutReport.score,
            passed: holdoutReport.passed,
            evaluatedAt: new Date().toISOString(),
          },
        ];

  const history: OptimizeHistory = {
    schema_version: ARTIFACT_SCHEMA_VERSION,
    iterations,
    bestIteration,
    stoppedReason,
    holdoutEvalCount: previousHoldoutCount + (holdoutReport === null ? 0 : 1),
    holdoutScores,
  };

  await deps.stateStore.writeArtifactJson(
    input.runId,
    OPTIMIZE_HISTORY_FILE_NAME,
    OptimizeHistorySchema,
    history,
  );

  let optimizeReportPath: string | null = null;
  const state: OptimizeStageResult["state"] = budgetExceeded
    ? "BUDGET_EXCEEDED"
    : holdoutReport !== null && holdoutReport.passed
      ? "PASSED"
      : "FAILED";

  if (state === "FAILED" && holdoutReport !== null) {
    await deps.stateStore.writeArtifactText(
      input.runId,
      OPTIMIZE_REPORT_FILE_NAME,
      buildOptimizeReport(holdoutReport),
    );
    optimizeReportPath = OPTIMIZE_REPORT_FILE_NAME;
  }

  await deps.stateStore.updateManifest(input.runId, {
    state: state === "PASSED" ? "PASSED" : state === "FAILED" ? "FAILED" : "BUDGET_EXCEEDED",
    currentStage: "optimize",
    reason:
      state === "FAILED"
        ? `Holdout evaluation did not pass (score ${holdoutReport?.score.toFixed(4) ?? "n/a"})`
        : null,
  });

  return { state, bestIteration, holdoutReport, history, optimizeReportPath };
}

/** Re-exported so callers can build the same holdout report path without duplicating the name. */
export const OPTIMIZE_ARTIFACTS = {
  history: OPTIMIZE_HISTORY_FILE_NAME,
  report: OPTIMIZE_REPORT_FILE_NAME,
  holdout: HOLDOUT_REPORT_FILE_NAME,
} as const;
