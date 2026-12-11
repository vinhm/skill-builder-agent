import { FIXED_QUALITY_FLOOR, FIXED_SCORING_WEIGHTS } from "../config/schema.js";
import { createError } from "../errors.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  EvalReportSchema,
  type EvalCaseResult,
  type EvalReport,
  type UserCasesSummary,
} from "../schemas/artifacts.js";

/**
 * Input payload for computing a quantitative evaluation report from per-case results.
 */
export interface ScoreInput {
  readonly set: "optimization" | "holdout" | "all";
  readonly harnessVersion: string;
  readonly repeats: number;
  readonly passThreshold: number;
  readonly qualityFloor?: number;
  readonly cases: readonly EvalCaseResult[];
  readonly tokenUsage: { readonly input: number; readonly output: number };
  readonly costUsd: number | null;
}

interface TriggerMetrics {
  readonly precision: number;
  readonly recall: number;
  readonly f1: number;
  readonly positiveCount: number;
  readonly negativeCount: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function validateUnitInterval(value: number, configKey: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw createError("CONFIG_INVALID", `${configKey} must be a finite number between 0 and 1`, {
      configKey,
      context: { value },
    });
  }
}

function computeTriggerMetrics(cases: readonly EvalCaseResult[]): TriggerMetrics {
  const positiveCases = cases.filter((c) => c.kind === "trigger-positive");
  const negativeCases = cases.filter((c) => c.kind === "trigger-negative");

  const tp = positiveCases.filter((c) => c.activated).length;
  const fp = negativeCases.filter((c) => c.activated).length;
  const totalActivations = tp + fp;

  // Return 0 rather than 0/0 (NaN) when no positive or false-positive trigger fired.
  const precision = totalActivations === 0 ? 0 : clamp01(tp / totalActivations);
  const recall = positiveCases.length === 0 ? 0 : clamp01(tp / positiveCases.length);
  const f1 =
    precision + recall === 0 ? 0 : clamp01((2 * precision * recall) / (precision + recall));

  return {
    precision,
    recall,
    f1,
    positiveCount: positiveCases.length,
    negativeCount: negativeCases.length,
  };
}

function computeQualityWinRate(cases: readonly EvalCaseResult[]): number | null {
  const scores: number[] = [];
  for (const item of cases) {
    if (item.kind !== "quality") {
      continue;
    }
    if (item.qualityScore !== null) {
      scores.push(item.qualityScore);
    } else if (item.timedOut === true) {
      scores.push(0);
    }
  }

  if (scores.length === 0) {
    return null;
  }

  const total = scores.reduce((sum, score) => sum + score, 0);
  return clamp01(total / scores.length);
}

function computeUserCasesSummary(cases: readonly EvalCaseResult[]): UserCasesSummary | null {
  const userCases = cases.filter((c) => c.origin === "user");
  if (userCases.length === 0) {
    return null;
  }

  const triggerMetrics = computeTriggerMetrics(userCases);
  const triggerF1 = triggerMetrics.positiveCount > 0 ? triggerMetrics.f1 : null;
  const qualityWinRate = computeQualityWinRate(userCases);

  return {
    count: userCases.length,
    triggerF1,
    qualityWinRate,
  };
}

/**
 * Aggregates per-case trigger and quality results into a schema-validated `EvalReport`.
 * Requires at least one `trigger-positive` and one `trigger-negative` case.
 */
export function computeEvalReport(input: ScoreInput): EvalReport {
  if (!Number.isInteger(input.repeats) || input.repeats < 1 || input.repeats % 2 === 0) {
    throw createError("CONFIG_INVALID", "repeats must be an odd integer >= 1", {
      configKey: "eval.repeats",
      context: { repeats: input.repeats },
    });
  }

  const qualityFloor = input.qualityFloor ?? FIXED_QUALITY_FLOOR;
  validateUnitInterval(input.passThreshold, "scoring.passThreshold");
  validateUnitInterval(qualityFloor, "scoring.qualityFloor");

  const triggerMetrics = computeTriggerMetrics(input.cases);
  if (triggerMetrics.positiveCount === 0 || triggerMetrics.negativeCount === 0) {
    throw createError(
      "CONFIG_INVALID",
      "Evaluation suite must include at least one trigger-positive and one trigger-negative case",
      {
        configKey: "eval.suite",
        context: {
          positiveCount: triggerMetrics.positiveCount,
          negativeCount: triggerMetrics.negativeCount,
        },
      },
    );
  }

  const qualityWinRate = computeQualityWinRate(input.cases) ?? 0;
  const score = clamp01(
    FIXED_SCORING_WEIGHTS.triggerF1 * triggerMetrics.f1 +
      FIXED_SCORING_WEIGHTS.qualityWinRate * qualityWinRate,
  );
  const passed = score >= input.passThreshold && qualityWinRate >= qualityFloor;
  const onlyGeneratedTests = input.cases.every((c) => c.origin === "generated");
  const userCasesSummary = computeUserCasesSummary(input.cases);

  const report: EvalReport = {
    schema_version: ARTIFACT_SCHEMA_VERSION,
    set: input.set,
    harnessVersion: input.harnessVersion,
    repeats: input.repeats,
    triggerPrecision: triggerMetrics.precision,
    triggerRecall: triggerMetrics.recall,
    triggerF1: triggerMetrics.f1,
    qualityWinRate,
    score,
    passed,
    onlyGeneratedTests,
    userCasesSummary,
    cases: [...input.cases],
    tokenUsage: {
      input: input.tokenUsage.input,
      output: input.tokenUsage.output,
    },
    costUsd: input.costUsd,
  };

  const parsed = EvalReportSchema.safeParse(report);
  if (!parsed.success) {
    throw createError("VALIDATION_ERROR", `Invalid EvalReport output: ${parsed.error.message}`, {
      context: { issues: parsed.error.issues },
    });
  }

  return parsed.data;
}
