import { cp, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import type { SkillBuilderConfig } from "../config/schema.js";
import { createError, isSkillBuilderError } from "../errors.js";
import type { BudgetTracker } from "../pipeline/budget-tracker.js";
import type { StateStore } from "../pipeline/state-store.js";
import type {
  AgentRunnerAdapter,
  EvalEngine,
  EvalRunOptions,
  LlmGenerateOptions,
  LlmProvider,
  LlmStructuredResult,
  PipelineEvent,
  PromptName,
  RunnerInput,
  RunnerOutput,
} from "../ports/interfaces.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  EvalReportSchema,
  EvalSuiteSchema,
  TriggerTraceSchema,
  type EvalCaseResult,
  type EvalReport,
  type EvalSuite,
  type TriggerTrace,
} from "../schemas/artifacts.js";
import { computeEvalReport } from "../scoring/scorer.js";
import type { SecretRedactor } from "../security/secret-redactor.js";

const DEFAULT_SUITE_FILE_NAME = "04-eval.suite.yaml";
const SKILL_COPY_DIR_NAME = "skill";
const TRIGGER_TRACE_FILE_NAME = "trigger-trace.json";
const ROOT_EVAL_REPORT_FILE_NAME = "eval.report.json";
const HOLDOUT_REPORT_FILE_NAME = "holdout.report.json";
const MIN_INFRA_ERROR_COUNT = 2;
const MAX_INFRA_ERROR_RATE = 0.1;

/**
 * Schema for the run-level `trigger-trace.json` artifact wrapping redacted per-case traces.
 */
export const TriggerTraceBundleSchema = z.object({
  schema_version: z.literal(ARTIFACT_SCHEMA_VERSION),
  traces: z.array(TriggerTraceSchema),
});

export type TriggerTraceBundle = z.infer<typeof TriggerTraceBundleSchema>;

/**
 * Inputs controlling execution of the quantitative evaluation stage (`eval`).
 */
export interface EvalStageInput {
  readonly runId: string;
  readonly skillDir: string;
  readonly suitePath?: string;
  readonly set: "optimization" | "holdout" | "all";
  readonly iterationIndex: number;
  readonly config: SkillBuilderConfig;
  readonly seed: number;
  readonly isStandaloneEval: boolean;
}

/**
 * Hexagonal dependencies injected into `runEvalStage`.
 */
export interface EvalStageDeps {
  readonly stateStore: StateStore;
  readonly evalEngine: EvalEngine;
  readonly runner: AgentRunnerAdapter;
  readonly llm: LlmProvider;
  readonly redactor: SecretRedactor;
  readonly budget: BudgetTracker;
  readonly onEvent?: (event: PipelineEvent) => void | Promise<void>;
}

/**
 * Returns `true` when infrastructure errors exceed BOTH the percentage rate (> 10%)
 * AND the minimum absolute count (>= 2) simultaneously.
 */
export function isInfraErrorThresholdExceeded(
  infraErrorCount: number,
  totalCaseCount: number,
): boolean {
  if (totalCaseCount <= 0 || infraErrorCount < MIN_INFRA_ERROR_COUNT) {
    return false;
  }
  return infraErrorCount / totalCaseCount > MAX_INFRA_ERROR_RATE;
}

async function emitEvent(
  onEvent: EvalStageDeps["onEvent"],
  event: PipelineEvent,
): Promise<void> {
  if (onEvent !== undefined) {
    await onEvent(event);
  }
}

async function assertValidDirectory(dirPath: string, messagePrefix: string): Promise<string> {
  const resolved = path.resolve(dirPath);
  let stats: Awaited<ReturnType<typeof stat>>;
  try {
    stats = await stat(resolved);
  } catch (error) {
    throw createError("VALIDATION_ERROR", `${messagePrefix}: ${resolved}`, {
      filePath: resolved,
      cause: error,
    });
  }
  if (!stats.isDirectory()) {
    throw createError("VALIDATION_ERROR", `Skill path is not a directory: ${resolved}`, {
      filePath: resolved,
    });
  }
  return resolved;
}

function isNestedPath(parentDir: string, candidatePath: string): boolean {
  const rel = path.relative(parentDir, candidatePath);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

async function copySkillToRunWorkspace(
  stateStore: StateStore,
  runId: string,
  sourceSkillDir: string,
): Promise<string> {
  const runSkillDir = path.resolve(stateStore.getRunDir(runId), SKILL_COPY_DIR_NAME);
  if (sourceSkillDir === runSkillDir) {
    return runSkillDir;
  }
  if (isNestedPath(sourceSkillDir, runSkillDir)) {
    throw createError(
      "VALIDATION_ERROR",
      `Run workspace skill directory cannot be inside source skill directory: ${runSkillDir}`,
      { filePath: runSkillDir },
    );
  }

  await rm(runSkillDir, { recursive: true, force: true });
  await cp(sourceSkillDir, runSkillDir, { recursive: true });
  return runSkillDir;
}

async function readSuiteText(
  stateStore: StateStore,
  runId: string,
  suitePath?: string,
): Promise<{ readonly rawText: string; readonly resolvedPath: string }> {
  if (suitePath === undefined) {
    const resolvedPath = path.join(stateStore.getRunDir(runId), DEFAULT_SUITE_FILE_NAME);
    const rawText = await stateStore.readArtifactText(runId, DEFAULT_SUITE_FILE_NAME);
    return { rawText, resolvedPath };
  }

  const runDir = stateStore.getRunDir(runId);
  const candidateInRun = !path.isAbsolute(suitePath) ? path.resolve(runDir, suitePath) : null;
  let targetPath = path.resolve(suitePath);

  if (candidateInRun !== null && isNestedPath(runDir, candidateInRun)) {
    try {
      await stat(candidateInRun);
      targetPath = candidateInRun;
    } catch {
      targetPath = path.resolve(suitePath);
    }
  }

  try {
    const rawText = await readFile(targetPath, "utf8");
    return { rawText, resolvedPath: targetPath };
  } catch (error) {
    throw createError("SCHEMA_MISMATCH", `Unable to read eval suite at ${targetPath}`, {
      filePath: targetPath,
      cause: error,
    });
  }
}

async function loadValidatedSuite(
  stateStore: StateStore,
  runId: string,
  suitePath?: string,
): Promise<EvalSuite> {
  const { rawText, resolvedPath } = await readSuiteText(stateStore, runId, suitePath);

  let parsedYaml: unknown;
  try {
    parsedYaml = parseYaml(rawText);
  } catch (error) {
    throw createError("SCHEMA_MISMATCH", `Invalid YAML in eval suite: ${resolvedPath}`, {
      filePath: resolvedPath,
      cause: error,
    });
  }

  const parsed = EvalSuiteSchema.safeParse(parsedYaml);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Schema validation failed";
    throw createError(
      "SCHEMA_MISMATCH",
      `Eval suite schema mismatch at ${resolvedPath}: ${firstIssue}`,
      {
        filePath: resolvedPath,
        context: {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.map(String).join("."),
            message: issue.message,
          })),
        },
      },
    );
  }

  return parsed.data;
}

function toTranscriptRelativePath(key: string): string {
  const normalized = key
    .replace(/\.jsonl$/i, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^\.+/, "");
  const safeName = normalized.length > 0 ? normalized : "transcript";
  return `transcripts/${safeName}.jsonl`;
}

async function redactStringArray(
  items: readonly string[],
  redactor: SecretRedactor,
): Promise<string[]> {
  return Promise.all(items.map(async (item) => (await redactor.redact(item)).sanitized));
}

async function redactTraces(
  traces: readonly TriggerTrace[],
  redactor: SecretRedactor,
): Promise<TriggerTrace[]> {
  return Promise.all(
    traces.map(async (trace) => ({
      ...trace,
      caseId: (await redactor.redact(trace.caseId)).sanitized,
      referencesRead: await redactStringArray(trace.referencesRead, redactor),
      scriptsRun: await redactStringArray(trace.scriptsRun, redactor),
    })),
  );
}

async function redactCaseResults(
  cases: readonly EvalCaseResult[],
  redactor: SecretRedactor,
): Promise<EvalCaseResult[]> {
  return Promise.all(
    cases.map(async (item) => ({
      ...item,
      caseId: (await redactor.redact(item.caseId)).sanitized,
      ...(item.judgeReason !== undefined
        ? {
            judgeReason:
              item.judgeReason === null
                ? null
                : (await redactor.redact(item.judgeReason)).sanitized,
          }
        : {}),
    })),
  );
}

function formatIterationReportPath(iterationIndex: number): string {
  return `iterations/iter-${String(iterationIndex).padStart(2, "0")}/${ROOT_EVAL_REPORT_FILE_NAME}`;
}

/**
 * Orchestrates quantitative skill evaluation, enforcing CUJ 5 standalone invariants,
 * minimum case coverage, infrastructure error thresholds, secret redaction,
 * centralized budget accounting, and atomic artifact persistence.
 */
export async function runEvalStage(
  input: EvalStageInput,
  deps: EvalStageDeps,
): Promise<EvalReport> {
  if (!Number.isInteger(input.iterationIndex) || input.iterationIndex < 0) {
    throw createError("VALIDATION_ERROR", "iterationIndex must be a non-negative integer", {
      context: { iterationIndex: input.iterationIndex },
    });
  }

  const manifest = await deps.stateStore.readManifest(input.runId);
  const standalone = input.isStandaloneEval || manifest.kind === "eval";
  const effectiveSet: "optimization" | "holdout" | "all" = standalone ? "all" : input.set;
  const effectiveIterationIndex = standalone ? 0 : input.iterationIndex;
  const isHoldout = !standalone && effectiveSet === "holdout";

  try {
    const resolvedSkillDir = await assertValidDirectory(
      input.skillDir,
      "Skill directory does not exist",
    );

    await deps.stateStore.updateManifest(input.runId, {
      ...(standalone ? { kind: "eval" as const } : {}),
      state: "RUNNING",
      currentStage: "eval",
      reason: null,
    });

    await emitEvent(deps.onEvent, {
      type: "stage-started",
      runId: input.runId,
      stage: "eval",
      iteration: effectiveIterationIndex,
      timestamp: new Date().toISOString(),
    });

    const suite = await loadValidatedSuite(deps.stateStore, input.runId, input.suitePath);
    const targetCases =
      effectiveSet === "all" ? suite.cases : suite.cases.filter((c) => c.set === effectiveSet);

    const positiveCount = targetCases.filter((c) => c.kind === "trigger-positive").length;
    const negativeCount = targetCases.filter((c) => c.kind === "trigger-negative").length;
    if (positiveCount === 0 || negativeCount === 0) {
      throw createError(
        "CONFIG_INVALID",
        "Evaluation suite must include at least one trigger-positive and one trigger-negative case",
        {
          configKey: "eval.suite",
          context: { set: effectiveSet, positiveCount, negativeCount },
        },
      );
    }

    const effectiveSkillDir = standalone
      ? await copySkillToRunWorkspace(deps.stateStore, input.runId, resolvedSkillDir)
      : resolvedSkillDir;

    let wrappedCallCount = 0;

    const wrappedRunner: AgentRunnerAdapter = {
      name: deps.runner.name,
      preflight: () => deps.runner.preflight(),
      async runPrompt(runnerInput: RunnerInput): Promise<RunnerOutput> {
        deps.budget.reserve("agent", isHoldout);
        wrappedCallCount += 1;
        const startMs = Date.now();
        const result = await deps.runner.runPrompt(runnerInput);
        const durationMs = Math.max(0, Date.now() - startMs);
        await deps.budget.record("agent", result.usage, durationMs);
        return result;
      },
    };

    const wrappedLlm: LlmProvider = {
      async generateStructured<T>(
        promptName: PromptName,
        vars: Readonly<Record<string, string>>,
        schema: z.ZodType<T>,
        opts?: LlmGenerateOptions,
      ): Promise<LlmStructuredResult<T>> {
        deps.budget.reserve("llm", isHoldout);
        wrappedCallCount += 1;
        const startMs = Date.now();
        const result = await deps.llm.generateStructured(promptName, vars, schema, opts);
        const durationMs = Math.max(0, Date.now() - startMs);
        await deps.budget.record("llm", result.usage, durationMs);
        return result;
      },
    };

    const evalOpts: EvalRunOptions = {
      runId: input.runId,
      set: effectiveSet,
      repeats: input.config.eval.repeats,
      concurrency: input.config.eval.concurrency,
      seed: input.seed,
      ...(input.config.runner.model !== null ? { model: input.config.runner.model } : {}),
      ...(input.config.runner.judgeModel !== null
        ? { judgeModel: input.config.runner.judgeModel }
        : {}),
      passThreshold: input.config.scoring.passThreshold,
      allowedToolsWithSkill: [...input.config.execution.toolAllowlist],
      allowedToolsNoSkill: input.config.execution.toolAllowlist.filter((tool) => tool !== "Skill"),
      timeoutMs: input.config.execution.timeoutMs,
    };

    const evalStartMs = Date.now();
    const output = await deps.evalEngine.runSuite(
      effectiveSkillDir,
      { ...suite, cases: [...targetCases] },
      wrappedRunner,
      wrappedLlm,
      evalOpts,
    );
    const evalDurationMs = Math.max(0, Date.now() - evalStartMs);

    if (
      wrappedCallCount === 0 &&
      (output.report.tokenUsage.input > 0 ||
        output.report.tokenUsage.output > 0 ||
        (output.report.costUsd ?? 0) > 0)
    ) {
      deps.budget.reserve("agent", isHoldout);
      await deps.budget.record(
        "agent",
        {
          inputTokens: output.report.tokenUsage.input,
          outputTokens: output.report.tokenUsage.output,
          costUsd: output.report.costUsd,
        },
        evalDurationMs,
      );
    }

    for (const [key, rawTranscript] of Object.entries(output.transcripts)) {
      const redacted = await deps.redactor.redact(rawTranscript);
      await deps.stateStore.writeArtifactText(
        input.runId,
        toTranscriptRelativePath(key),
        redacted.sanitized,
      );
    }

    const redactedTraces = await redactTraces(output.traces, deps.redactor);
    await deps.stateStore.writeArtifactJson(
      input.runId,
      TRIGGER_TRACE_FILE_NAME,
      TriggerTraceBundleSchema,
      {
        schema_version: ARTIFACT_SCHEMA_VERSION,
        traces: redactedTraces,
      },
    );

    const totalCaseCount = output.totalCaseCount > 0 ? output.totalCaseCount : targetCases.length;
    if (isInfraErrorThresholdExceeded(output.infraErrorCount, totalCaseCount)) {
      throw createError(
        "INFRA_ERROR",
        `Evaluation aborted: infrastructure errors (${output.infraErrorCount}/${totalCaseCount}) exceeded both 10% and minimum count of ${MIN_INFRA_ERROR_COUNT}`,
        {
          context: {
            infraErrorCount: output.infraErrorCount,
            totalCaseCount,
            rate: output.infraErrorCount / totalCaseCount,
          },
        },
      );
    }

    const redactedHarnessVersion = (await deps.redactor.redact(output.report.harnessVersion))
      .sanitized;
    const redactedCases = await redactCaseResults(output.report.cases, deps.redactor);
    const report = computeEvalReport({
      set: effectiveSet,
      harnessVersion: redactedHarnessVersion,
      repeats: input.config.eval.repeats,
      passThreshold: input.config.scoring.passThreshold,
      cases: redactedCases,
      tokenUsage: output.report.tokenUsage,
      costUsd: output.report.costUsd,
    });

    const iterReportPath = formatIterationReportPath(effectiveIterationIndex);
    await deps.stateStore.writeArtifactJson(
      input.runId,
      iterReportPath,
      EvalReportSchema,
      report,
    );

    if (standalone) {
      await deps.stateStore.writeArtifactJson(
        input.runId,
        ROOT_EVAL_REPORT_FILE_NAME,
        EvalReportSchema,
        report,
      );
    } else if (effectiveSet === "holdout") {
      await deps.stateStore.writeArtifactJson(
        input.runId,
        HOLDOUT_REPORT_FILE_NAME,
        EvalReportSchema,
        report,
      );
    }

    await deps.budget.flush();

    if (standalone) {
      await deps.stateStore.updateManifest(input.runId, {
        kind: "eval",
        state: report.passed ? "PASSED" : "FAILED",
        currentStage: "eval",
        reason: null,
      });
    } else {
      await deps.stateStore.updateManifest(input.runId, {
        currentStage: "eval",
        ...(effectiveSet === "holdout" ? { holdoutEvalCount: manifest.holdoutEvalCount + 1 } : {}),
      });
    }

    for (const caseResult of report.cases) {
      await emitEvent(deps.onEvent, {
        type: "case-finished",
        runId: input.runId,
        stage: "eval",
        caseId: caseResult.caseId,
        iteration: effectiveIterationIndex,
        ...(caseResult.qualityScore !== null ? { score: caseResult.qualityScore } : {}),
        timestamp: new Date().toISOString(),
      });
    }

    await emitEvent(deps.onEvent, {
      type: "stage-finished",
      runId: input.runId,
      stage: "eval",
      iteration: effectiveIterationIndex,
      score: report.score,
      timestamp: new Date().toISOString(),
    });

    return report;
  } catch (error) {
    await deps.budget.flush().catch(() => undefined);

    if (isSkillBuilderError(error)) {
      const targetState = error.kind === "BUDGET_EXCEEDED" ? "BUDGET_EXCEEDED" : "ABORTED";
      await deps.stateStore
        .updateManifest(input.runId, {
          state: targetState,
          currentStage: "eval",
          reason: error.message,
        })
        .catch(() => undefined);
      throw error;
    }

    const message = error instanceof Error ? error.message : String(error);
    const wrapped = createError("INFRA_ERROR", `Evaluation stage failed: ${message}`, {
      cause: error,
    });
    await deps.stateStore
      .updateManifest(input.runId, {
        state: "ABORTED",
        currentStage: "eval",
        reason: wrapped.message,
      })
      .catch(() => undefined);
    throw wrapped;
  }
}
