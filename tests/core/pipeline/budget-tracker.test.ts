import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SkillBuilderConfigSchema } from "../../../src/core/config/schema.js";
import { isSkillBuilderError } from "../../../src/core/errors.js";
import { BudgetTracker, type BudgetLimits } from "../../../src/core/pipeline/budget-tracker.js";
import { StateStore } from "../../../src/core/pipeline/state-store.js";
import { ARTIFACT_SCHEMA_VERSION, MetricsSchema } from "../../../src/core/schemas/artifacts.js";

describe("BudgetTracker", () => {
  const tempDirs: string[] = [];

  async function createRunFixture(): Promise<{
    root: string;
    store: StateStore;
    runId: string;
  }> {
    const root = await mkdtemp(path.join(os.tmpdir(), "sba-budget-tracker-"));
    tempDirs.push(root);
    const store = new StateStore(root);
    const config = SkillBuilderConfigSchema.parse({});
    const manifest = await store.createRun({
      kind: "eval",
      config,
      cliVersions: { claude: "2.1.0" },
      gitSha: null,
      seed: 42,
      model: "claude-sonnet-4-5",
    });
    return { root, store, runId: manifest.runId };
  }

  function makeLimits(overrides: Partial<BudgetLimits> = {}): BudgetLimits {
    return {
      maxAgentCalls: 10,
      maxCostUsd: null,
      maxTokens: null,
      maxMinutes: 30,
      ...overrides,
    };
  }

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it("initializes an empty MetricsArtifact snapshot with schema_version 1.0", async () => {
    const { store, runId } = await createRunFixture();
    const tracker = new BudgetTracker(store, runId, makeLimits());

    const snapshot = tracker.getSnapshot();
    expect(MetricsSchema.parse(snapshot)).toEqual(snapshot);
    expect(snapshot.schema_version).toBe(ARTIFACT_SCHEMA_VERSION);
    expect(snapshot.agentCalls).toBe(0);
    expect(snapshot.llmCalls).toBe(0);
    expect(snapshot.inputTokens).toBe(0);
    expect(snapshot.outputTokens).toBe(0);
    expect(snapshot.costUsd).toBeNull();
    expect(snapshot.totalDurationMs).toBe(0);
  });

  describe("reserve & call ceilings", () => {
    it("enforces maxAgentCalls synchronously across concurrent reservations without blocking llm calls", async () => {
      const { store, runId } = await createRunFixture();
      const tracker = new BudgetTracker(store, runId, makeLimits({ maxAgentCalls: 3 }));

      tracker.reserve("agent");
      tracker.reserve("agent");
      tracker.reserve("llm");
      tracker.reserve("agent");

      expect(() => tracker.reserve("agent")).toThrowError(/agent call budget exceeded/i);
      try {
        tracker.reserve("agent");
      } catch (err) {
        expect(isSkillBuilderError(err)).toBe(true);
        if (isSkillBuilderError(err)) {
          expect(err.kind).toBe("BUDGET_EXCEEDED");
          expect(err.details.configKey).toBe("budget.maxAgentCalls");
        }
      }

      // LLM calls remain allowed until cost/tokens/minutes ceilings are hit.
      expect(() => tracker.reserve("llm")).not.toThrow();
    });

    it("preserves holdoutReserve calls for final holdout pass", async () => {
      const { store, runId } = await createRunFixture();
      const tracker = new BudgetTracker(store, runId, makeLimits({ maxAgentCalls: 5 }));

      tracker.setHoldoutReserve(2);

      // Non-holdout can use 5 - 2 = 3 calls
      tracker.reserve("agent");
      tracker.reserve("agent", false);
      tracker.reserve("agent");

      try {
        tracker.reserve("agent");
        expect.fail("Expected BUDGET_EXCEEDED for non-holdout call entering holdout reserve");
      } catch (err) {
        expect(isSkillBuilderError(err)).toBe(true);
        if (isSkillBuilderError(err)) {
          expect(err.kind).toBe("BUDGET_EXCEEDED");
          expect(err.details.configKey).toBe("budget.maxAgentCalls");
          expect(err.details.context?.["holdoutReserve"]).toBe(2);
        }
      }

      // Holdout pass can still consume the 2 reserved slots
      tracker.reserve("agent", true);
      tracker.reserve("agent", true);

      // Exhausted total maxAgentCalls=5 now rejects even holdout
      try {
        tracker.reserve("agent", true);
        expect.fail("Expected BUDGET_EXCEEDED after total maxAgentCalls reached");
      } catch (err) {
        expect(isSkillBuilderError(err)).toBe(true);
        if (isSkillBuilderError(err)) {
          expect(err.kind).toBe("BUDGET_EXCEEDED");
        }
      }
    });

    it("rejects invalid holdoutReserve values with VALIDATION_ERROR", async () => {
      const { store, runId } = await createRunFixture();
      const tracker = new BudgetTracker(store, runId, makeLimits());

      for (const bad of [-1, 1.5, Number.NaN]) {
        try {
          tracker.setHoldoutReserve(bad);
          expect.fail(`Expected VALIDATION_ERROR for ${bad}`);
        } catch (err) {
          expect(isSkillBuilderError(err)).toBe(true);
          if (isSkillBuilderError(err)) {
            expect(err.kind).toBe("VALIDATION_ERROR");
          }
        }
      }
    });

    it("enforces maxCostUsd across agent and llm calls while keeping null when costs are null", async () => {
      const { store, runId } = await createRunFixture();
      const tracker = new BudgetTracker(store, runId, makeLimits({ maxCostUsd: 1.0 }));

      tracker.reserve("agent");
      await tracker.record("agent", { inputTokens: 100, outputTokens: 50, costUsd: null }, 50);
      expect(tracker.getSnapshot().costUsd).toBeNull();

      tracker.reserve("llm");
      await tracker.record("llm", { inputTokens: 200, outputTokens: 100, costUsd: 0.6 }, 80);
      expect(tracker.getSnapshot().costUsd).toBeCloseTo(0.6, 6);

      tracker.reserve("agent");
      await tracker.record("agent", { inputTokens: 200, outputTokens: 100, costUsd: 0.45 }, 90);
      expect(tracker.getSnapshot().costUsd).toBeCloseTo(1.05, 6);

      try {
        tracker.reserve("llm");
        expect.fail("Expected BUDGET_EXCEEDED for maxCostUsd");
      } catch (err) {
        expect(isSkillBuilderError(err)).toBe(true);
        if (isSkillBuilderError(err)) {
          expect(err.kind).toBe("BUDGET_EXCEEDED");
          expect(err.details.configKey).toBe("budget.maxCostUsd");
        }
      }
    });

    it("enforces maxTokens across input and output tokens", async () => {
      const { store, runId } = await createRunFixture();
      const tracker = new BudgetTracker(store, runId, makeLimits({ maxTokens: 1000 }));

      tracker.reserve("agent");
      await tracker.record("agent", { inputTokens: 600, outputTokens: 399, costUsd: null }, 100);
      expect(() => tracker.reserve("llm")).not.toThrow();

      await tracker.record("llm", { inputTokens: 1, outputTokens: 0, costUsd: null }, 10);

      try {
        tracker.reserve("agent");
        expect.fail("Expected BUDGET_EXCEEDED for maxTokens");
      } catch (err) {
        expect(isSkillBuilderError(err)).toBe(true);
        if (isSkillBuilderError(err)) {
          expect(err.kind).toBe("BUDGET_EXCEEDED");
          expect(err.details.configKey).toBe("budget.maxTokens");
        }
      }
    });

    it("enforces maxMinutes based on elapsed wall-clock time", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));

      const { store, runId } = await createRunFixture();
      const tracker = new BudgetTracker(store, runId, makeLimits({ maxMinutes: 5 }));

      tracker.reserve("agent");
      vi.advanceTimersByTime(4 * 60_000 + 59_000);
      expect(() => tracker.reserve("agent")).not.toThrow();

      vi.advanceTimersByTime(1_000);
      try {
        tracker.reserve("llm");
        expect.fail("Expected BUDGET_EXCEEDED for maxMinutes");
      } catch (err) {
        expect(isSkillBuilderError(err)).toBe(true);
        if (isSkillBuilderError(err)) {
          expect(err.kind).toBe("BUDGET_EXCEEDED");
          expect(err.details.configKey).toBe("budget.maxMinutes");
        }
      }
    });
  });

  describe("record serialization & atomic persistence", () => {
    it("serializes concurrent record() calls so metrics.json never loses updates", async () => {
      const { store, runId } = await createRunFixture();
      const tracker = new BudgetTracker(store, runId, makeLimits({ maxAgentCalls: 50 }));

      const agentCalls = 12;
      const llmCalls = 8;

      const tasks: Array<Promise<unknown>> = [];
      for (let i = 0; i < agentCalls; i += 1) {
        tracker.reserve("agent");
        tasks.push(
          tracker.record(
            "agent",
            { inputTokens: 10 + i, outputTokens: 20 + i, costUsd: 0.01 },
            100 + i,
          ),
        );
      }
      for (let i = 0; i < llmCalls; i += 1) {
        tracker.reserve("llm");
        tasks.push(
          tracker.record(
            "llm",
            { inputTokens: 5 + i, outputTokens: 15 + i, costUsd: 0.005 },
            50 + i,
          ),
        );
      }

      await Promise.all(tasks);
      await tracker.flush();

      const expectedInput =
        Array.from({ length: agentCalls }, (_, i) => 10 + i).reduce((a, b) => a + b, 0) +
        Array.from({ length: llmCalls }, (_, i) => 5 + i).reduce((a, b) => a + b, 0);
      const expectedOutput =
        Array.from({ length: agentCalls }, (_, i) => 20 + i).reduce((a, b) => a + b, 0) +
        Array.from({ length: llmCalls }, (_, i) => 15 + i).reduce((a, b) => a + b, 0);
      const expectedDuration =
        Array.from({ length: agentCalls }, (_, i) => 100 + i).reduce((a, b) => a + b, 0) +
        Array.from({ length: llmCalls }, (_, i) => 50 + i).reduce((a, b) => a + b, 0);
      const expectedCost = agentCalls * 0.01 + llmCalls * 0.005;

      const persisted = await store.readArtifactJson(runId, "metrics.json", MetricsSchema);
      expect(persisted.agentCalls).toBe(agentCalls);
      expect(persisted.llmCalls).toBe(llmCalls);
      expect(persisted.inputTokens).toBe(expectedInput);
      expect(persisted.outputTokens).toBe(expectedOutput);
      expect(persisted.totalDurationMs).toBe(expectedDuration);
      expect(persisted.costUsd).toBeCloseTo(expectedCost, 6);
      expect(tracker.getSnapshot()).toEqual(persisted);

      const files = await readdir(store.getRunDir(runId));
      expect(files.some((f) => f.endsWith(".tmp"))).toBe(false);
    });

    it("recovers the write queue if an individual StateStore write rejects", async () => {
      const { store, runId } = await createRunFixture();
      const tracker = new BudgetTracker(store, runId, makeLimits());

      const writeSpy = vi
        .spyOn(store, "writeArtifactJson")
        .mockRejectedValueOnce(new Error("transient disk error"));

      await expect(
        tracker.record("agent", { inputTokens: 10, outputTokens: 20, costUsd: null }, 10),
      ).rejects.toThrow("transient disk error");

      writeSpy.mockRestore();

      const second = await tracker.record(
        "llm",
        { inputTokens: 30, outputTokens: 40, costUsd: 0.02 },
        25,
      );
      expect(second.agentCalls).toBe(1);
      expect(second.llmCalls).toBe(1);
      expect(second.inputTokens).toBe(40);
      expect(second.outputTokens).toBe(60);

      const persisted = await store.readArtifactJson(runId, "metrics.json", MetricsSchema);
      expect(persisted).toEqual(second);
    });

    it("rejects invalid usage metrics with VALIDATION_ERROR without corrupting state", async () => {
      const { store, runId } = await createRunFixture();
      const tracker = new BudgetTracker(store, runId, makeLimits());

      await expect(
        tracker.record("agent", { inputTokens: -1, outputTokens: 0, costUsd: null }, 10),
      ).rejects.toSatisfy((err: unknown) => isSkillBuilderError(err) && err.kind === "VALIDATION_ERROR");

      await expect(
        tracker.record("agent", { inputTokens: 1.5, outputTokens: 0, costUsd: null }, 10),
      ).rejects.toSatisfy((err: unknown) => isSkillBuilderError(err) && err.kind === "VALIDATION_ERROR");

      await expect(
        tracker.record("agent", { inputTokens: 0, outputTokens: 0, costUsd: -0.5 }, 10),
      ).rejects.toSatisfy((err: unknown) => isSkillBuilderError(err) && err.kind === "VALIDATION_ERROR");

      await expect(
        tracker.record("agent", { inputTokens: 0, outputTokens: 0, costUsd: null }, -5),
      ).rejects.toSatisfy((err: unknown) => isSkillBuilderError(err) && err.kind === "VALIDATION_ERROR");

      expect(tracker.getSnapshot().agentCalls).toBe(0);
    });

    it("restores prior counters when initialMetrics is provided for resume", async () => {
      const { store, runId } = await createRunFixture();
      const tracker = new BudgetTracker(
        store,
        runId,
        makeLimits({ maxAgentCalls: 5, maxTokens: 500 }),
        {
          initialMetrics: {
            schema_version: ARTIFACT_SCHEMA_VERSION,
            agentCalls: 4,
            llmCalls: 1,
            inputTokens: 250,
            outputTokens: 150,
            costUsd: 0.25,
            totalDurationMs: 1200,
            startedAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:01:00.000Z",
          },
        },
      );

      expect(tracker.getSnapshot().agentCalls).toBe(4);
      tracker.reserve("agent");
      expect(() => tracker.reserve("agent")).toThrowError(/agent call budget exceeded/i);
    });
  });
});
