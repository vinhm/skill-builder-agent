import { createError } from "../errors.js";
import type { TokenUsage } from "../ports/interfaces.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  MetricsSchema,
  type MetricsArtifact,
} from "../schemas/artifacts.js";
import type { StateStore } from "./state-store.js";

const METRICS_FILE_NAME = "metrics.json";
const MS_PER_MINUTE = 60_000;

/**
 * Budget ceilings enforced by `BudgetTracker` before dispatching agent or LLM calls.
 */
export interface BudgetLimits {
  readonly maxAgentCalls: number;
  readonly maxCostUsd: number | null;
  readonly maxTokens: number | null;
  readonly maxMinutes: number;
}

/**
 * Optional configuration for `BudgetTracker` clock and resume state restoration.
 */
export interface BudgetTrackerOptions {
  readonly now?: () => number;
  readonly initialMetrics?: MetricsArtifact;
}

/**
 * Call classification tracked by `BudgetTracker`.
 */
export type BudgetCallType = "agent" | "llm";

function assertNonNegativeInteger(value: number, fieldName: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw createError("VALIDATION_ERROR", `${fieldName} must be a non-negative integer`, {
      context: { fieldName, value },
    });
  }
}

function assertNonNegativeFinite(value: number, fieldName: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw createError("VALIDATION_ERROR", `${fieldName} must be a non-negative finite number`, {
      context: { fieldName, value },
    });
  }
}

/**
 * Centralized synchronous budget reservation and serialized atomic `metrics.json` persistence.
 */
export class BudgetTracker {
  private readonly stateStore: StateStore;
  private readonly runId: string;
  private readonly limits: BudgetLimits;
  private readonly now: () => number;
  private readonly startedAtMs: number;
  private readonly startedAt: string;

  private holdoutReserve = 0;
  private reservedAgentCalls: number;
  private reservedLlmCalls: number;
  private agentCalls: number;
  private llmCalls: number;
  private inputTokens: number;
  private outputTokens: number;
  private costUsd: number | null;
  private totalDurationMs: number;
  private updatedAt: string;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(
    stateStore: StateStore,
    runId: string,
    limits: BudgetLimits,
    options: BudgetTrackerOptions = {},
  ) {
    this.stateStore = stateStore;
    this.runId = runId;
    this.limits = { ...limits };
    this.now = options.now ?? (() => Date.now());
    this.startedAtMs = this.now();

    const initial = options.initialMetrics;
    if (initial !== undefined) {
      this.agentCalls = initial.agentCalls;
      this.llmCalls = initial.llmCalls;
      this.reservedAgentCalls = initial.agentCalls;
      this.reservedLlmCalls = initial.llmCalls;
      this.inputTokens = initial.inputTokens;
      this.outputTokens = initial.outputTokens;
      this.costUsd = initial.costUsd;
      this.totalDurationMs = initial.totalDurationMs;
      this.startedAt = initial.startedAt;
      this.updatedAt = initial.updatedAt;
    } else {
      const timestamp = new Date(this.startedAtMs).toISOString();
      this.agentCalls = 0;
      this.llmCalls = 0;
      this.reservedAgentCalls = 0;
      this.reservedLlmCalls = 0;
      this.inputTokens = 0;
      this.outputTokens = 0;
      this.costUsd = null;
      this.totalDurationMs = 0;
      this.startedAt = timestamp;
      this.updatedAt = timestamp;
    }
  }

  /**
   * Reserves `reservedCalls` agent call slots for the final holdout evaluation pass.
   */
  setHoldoutReserve(reservedCalls: number): void {
    assertNonNegativeInteger(reservedCalls, "reservedCalls");
    this.holdoutReserve = reservedCalls;
  }

  /**
   * Synchronously verifies budget ceilings and reserves one call slot before execution.
   * Throws `SkillBuilderError("BUDGET_EXCEEDED")` if any limit or holdout reserve is breached.
   */
  reserve(callType: BudgetCallType, isHoldout = false): void {
    this.assertElapsedWithinLimit(callType);
    this.assertCostWithinLimit(callType);
    this.assertTokensWithinLimit(callType);

    if (callType === "agent") {
      const effectiveMaxCalls = isHoldout
        ? this.limits.maxAgentCalls
        : Math.max(0, this.limits.maxAgentCalls - this.holdoutReserve);

      if (this.reservedAgentCalls + 1 > effectiveMaxCalls) {
        const reason = isHoldout
          ? `Agent call budget exceeded (${this.reservedAgentCalls}/${this.limits.maxAgentCalls})`
          : `Agent call budget exceeded (${this.reservedAgentCalls}/${effectiveMaxCalls} available before ${this.holdoutReserve} holdout reserve)`;
        throw createError("BUDGET_EXCEEDED", reason, {
          configKey: "budget.maxAgentCalls",
          context: {
            callType,
            isHoldout,
            reservedAgentCalls: this.reservedAgentCalls,
            maxAgentCalls: this.limits.maxAgentCalls,
            holdoutReserve: this.holdoutReserve,
            effectiveMaxAgentCalls: effectiveMaxCalls,
          },
        });
      }

      this.reservedAgentCalls += 1;
      return;
    }

    this.reservedLlmCalls += 1;
  }

  /**
   * Accumulates completed call metrics and persists `metrics.json` through a serialized write queue.
   */
  async record(
    callType: BudgetCallType,
    usage: TokenUsage,
    durationMs: number,
  ): Promise<MetricsArtifact> {
    assertNonNegativeInteger(usage.inputTokens, "usage.inputTokens");
    assertNonNegativeInteger(usage.outputTokens, "usage.outputTokens");
    if (usage.costUsd !== null) {
      assertNonNegativeFinite(usage.costUsd, "usage.costUsd");
    }
    assertNonNegativeFinite(durationMs, "durationMs");

    if (callType === "agent") {
      this.agentCalls += 1;
      this.reservedAgentCalls = Math.max(this.reservedAgentCalls, this.agentCalls);
    } else {
      this.llmCalls += 1;
      this.reservedLlmCalls = Math.max(this.reservedLlmCalls, this.llmCalls);
    }

    this.inputTokens += usage.inputTokens;
    this.outputTokens += usage.outputTokens;
    if (usage.costUsd !== null) {
      this.costUsd = (this.costUsd ?? 0) + usage.costUsd;
    }
    this.totalDurationMs += durationMs;
    this.updatedAt = new Date(this.now()).toISOString();

    const snapshot = this.getSnapshot();
    const task = this.writeQueue
      .catch(() => undefined)
      .then(async () => {
        await this.stateStore.writeArtifactJson(
          this.runId,
          METRICS_FILE_NAME,
          MetricsSchema,
          snapshot,
        );
        return snapshot;
      });

    this.writeQueue = task.then(
      () => undefined,
      () => undefined,
    );
    return await task;
  }

  /**
   * Waits for all queued `metrics.json` persistence writes to settle.
   */
  flush(): Promise<void> {
    return this.writeQueue;
  }

  /**
   * Returns an immutable point-in-time snapshot conforming to `MetricsSchema`.
   */
  getSnapshot(): MetricsArtifact {
    return {
      schema_version: ARTIFACT_SCHEMA_VERSION,
      agentCalls: this.agentCalls,
      llmCalls: this.llmCalls,
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      costUsd: this.costUsd,
      totalDurationMs: this.totalDurationMs,
      startedAt: this.startedAt,
      updatedAt: this.updatedAt,
    };
  }

  private assertElapsedWithinLimit(callType: BudgetCallType): void {
    const elapsedMs = Math.max(0, this.now() - this.startedAtMs);
    const maxDurationMs = this.limits.maxMinutes * MS_PER_MINUTE;
    if (elapsedMs >= maxDurationMs) {
      throw createError(
        "BUDGET_EXCEEDED",
        `Elapsed time budget exceeded (${elapsedMs}ms >= ${maxDurationMs}ms)`,
        {
          configKey: "budget.maxMinutes",
          context: {
            callType,
            elapsedMs,
            maxMinutes: this.limits.maxMinutes,
          },
        },
      );
    }
  }

  private assertCostWithinLimit(callType: BudgetCallType): void {
    if (
      this.limits.maxCostUsd !== null &&
      this.costUsd !== null &&
      this.costUsd >= this.limits.maxCostUsd
    ) {
      throw createError(
        "BUDGET_EXCEEDED",
        `Cost budget exceeded ($${this.costUsd.toFixed(4)} >= $${this.limits.maxCostUsd.toFixed(4)})`,
        {
          configKey: "budget.maxCostUsd",
          context: {
            callType,
            costUsd: this.costUsd,
            maxCostUsd: this.limits.maxCostUsd,
          },
        },
      );
    }
  }

  private assertTokensWithinLimit(callType: BudgetCallType): void {
    const totalTokens = this.inputTokens + this.outputTokens;
    if (this.limits.maxTokens !== null && totalTokens >= this.limits.maxTokens) {
      throw createError(
        "BUDGET_EXCEEDED",
        `Token budget exceeded (${totalTokens} >= ${this.limits.maxTokens})`,
        {
          configKey: "budget.maxTokens",
          context: {
            callType,
            totalTokens,
            maxTokens: this.limits.maxTokens,
          },
        },
      );
    }
  }
}
