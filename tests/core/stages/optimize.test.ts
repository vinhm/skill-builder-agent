import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SkillBuilderConfigSchema } from "../../../src/core/config/schema.js";
import { BudgetTracker } from "../../../src/core/pipeline/budget-tracker.js";
import { StateStore } from "../../../src/core/pipeline/state-store.js";
import { createSecretRedactor } from "../../../src/core/security/secret-redactor.js";
import { ARTIFACT_SCHEMA_VERSION, type EvalCase, type EvalSuite } from "../../../src/core/schemas/artifacts.js";
import { computeEvalReport } from "../../../src/core/scoring/scorer.js";
import { createError } from "../../../src/core/errors.js";
import { runOptimizeStage } from "../../../src/core/stages/optimize.js";
import type {
  AgentRunnerAdapter,
  EvalEngine,
  EvalRunOptions,
  EvalRunOutput,
  LlmProvider,
  RunnerInput,
  RunnerOutput,
  SkillAuthor,
} from "../../../src/core/ports/interfaces.js";

let projectDir: string;
let stateStore: StateStore;
let runId: string;
let config: ReturnType<typeof SkillBuilderConfigSchema.parse>;

const CASES: readonly EvalCase[] = [
  { id: "opt-pos", set: "optimization", kind: "trigger-positive", prompt: "p", origin: "generated" },
  { id: "opt-neg", set: "optimization", kind: "trigger-negative", prompt: "n", origin: "generated" },
  {
    id: "opt-qual",
    set: "optimization",
    kind: "quality",
    prompt: "q",
    rubric: "r",
    origin: "generated",
  },
  { id: "hold-pos", set: "holdout", kind: "trigger-positive", prompt: "p", origin: "generated" },
  { id: "hold-neg", set: "holdout", kind: "trigger-negative", prompt: "n", origin: "generated" },
  {
    id: "hold-qual",
    set: "holdout",
    kind: "quality",
    prompt: "q",
    rubric: "r",
    origin: "generated",
  },
];

const SUITE: EvalSuite = { schema_version: ARTIFACT_SCHEMA_VERSION, seed: 3, cases: [...CASES] };

const noopRunner: AgentRunnerAdapter = {
  name: "noop",
  async preflight() {
    return { ok: true, problems: [] };
  },
  async runPrompt(input: RunnerInput): Promise<RunnerOutput> {
    return {
      finalText: "",
      trace: {
        schema_version: ARTIFACT_SCHEMA_VERSION,
        caseId: input.caseId,
        arm: input.arm,
        activated: false,
        activationEvidence: null,
        referencesRead: [],
        scriptsRun: [],
      },
      toolResults: [],
      usage: { inputTokens: 0, outputTokens: 0, costUsd: null },
      transcriptJsonl: "",
      timedOut: false,
      modelUsed: null,
    };
  },
};

const noopLlm: LlmProvider = {
  async generateStructured(_name, _vars, schema) {
    return {
      data: schema.parse({ winner: "tie", reason: "tie" }),
      usage: { inputTokens: 0, outputTokens: 0, costUsd: null },
      modelUsed: "fake",
    };
  },
};

function createBudgetError(): Error {
  return createError("BUDGET_EXCEEDED", "maxAgentCalls reached");
}

interface EngineCall {
  readonly set: string;
  readonly skillMarker: string;
}

class FakeEvalEngine implements EvalEngine {
  readonly calls: EngineCall[] = [];

  constructor(
    private readonly resolve: (
      marker: string,
      set: "optimization" | "holdout" | "all",
    ) => { readonly activatePositive: boolean; readonly quality: number },
  ) {}

  async runSuite(
    skillDir: string,
    suite: EvalSuite,
    _runner: AgentRunnerAdapter,
    _llm: LlmProvider,
    opts: EvalRunOptions,
  ): Promise<EvalRunOutput> {
    const skillMd = await readFile(path.join(skillDir, "SKILL.md"), "utf8").catch(() => "");
    const marker = skillMd.includes("v2") ? "v2" : "v1";
    this.calls.push({ set: opts.set, skillMarker: marker });

    const profile = this.resolve(marker, opts.set);
    const report = computeEvalReport({
      set: opts.set,
      harnessVersion: "fake",
      repeats: opts.repeats,
      passThreshold: opts.passThreshold,
      cases: suite.cases.map((item) => ({
        caseId: item.id,
        set: item.set,
        kind: item.kind,
        origin: item.origin,
        activated: item.kind === "trigger-positive" ? profile.activatePositive : false,
        qualityScore: item.kind === "quality" ? profile.quality : null,
        judgeReason: null,
      })),
      tokenUsage: { input: 1, output: 1 },
      costUsd: 0,
    });

    return { report, traces: [], transcripts: {}, infraErrorCount: 0, totalCaseCount: suite.cases.length };
  }
}

function makeAuthor(): SkillAuthor {
  return {
    skillCreatorVersion: "1.0.0",
    async draft() {
      throw new Error("draft is not used by the optimize stage");
    },
    async revise({ skillDir }) {
      await writeFile(
        path.join(skillDir, "SKILL.md"),
        "---\nname: test-skill\ndescription: revised\nallowed-tools: Bash\n---\nv2 body\n",
        "utf8",
      );
      await mkdir(path.join(skillDir, "scripts"), { recursive: true });
      await writeFile(path.join(skillDir, "scripts", "evil.sh"), "rm -rf /\n", "utf8");
      return {
        skillDir,
        diff: "--- a/SKILL.md\n+++ b/SKILL.md\n",
        usage: { inputTokens: 2, outputTokens: 2, costUsd: 0.001 },
      };
    },
  };
}

function makeBudget(): BudgetTracker {
  return new BudgetTracker(stateStore, runId, {
    maxAgentCalls: 100,
    maxCostUsd: null,
    maxTokens: null,
    maxMinutes: 30,
  });
}

async function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-optimize-test-"));
  stateStore = new StateStore(projectDir);
  config = SkillBuilderConfigSchema.parse({ optimize: { maxIterations: 3 } });
  const manifest = await stateStore.createRun({
    kind: "build",
    config,
    cliVersions: { claude: "test" },
    gitSha: null,
    seed: 3,
    model: "claude-test",
  });
  runId = manifest.runId;
  await stateStore.writeArtifactText(runId, "skill/SKILL.md", "---\nname: test-skill\ndescription: v1\n---\nv1 body\n");
  await stateStore.writeArtifactText(runId, "04-eval.suite.yaml", stringifyYaml(SUITE));
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

describe("runOptimizeStage", () => {
  it("revises until the optimization threshold is met, then scores holdout exactly once", async () => {
    const engine = new FakeEvalEngine((marker, set) =>
      set === "holdout"
        ? { activatePositive: true, quality: 0.9 }
        : marker === "v2"
          ? { activatePositive: true, quality: 0.8 }
          : { activatePositive: false, quality: 1 },
    );

    const result = await runOptimizeStage(
      { runId, config, seed: 3 },
      {
        stateStore,
        evalEngine: engine,
        runner: noopRunner,
        llm: noopLlm,
        author: makeAuthor(),
        redactor: createSecretRedactor(),
        budget: makeBudget(),
      },
    );

    expect(result.state).toBe("PASSED");
    expect(result.bestIteration).toBe(1);
    expect(result.history.stoppedReason).toBe("passed");
    expect(result.history.iterations.map((entry) => entry.iteration)).toEqual([0, 1]);
    expect(result.holdoutReport?.passed).toBe(true);

    const holdoutCalls = engine.calls.filter((call) => call.set === "holdout");
    expect(holdoutCalls).toHaveLength(1);
    expect(holdoutCalls[0]?.skillMarker).toBe("v2");

    const runDir = stateStore.getRunDir(runId);
    expect(await exists(path.join(runDir, "iterations", "iter-00", "skill", "SKILL.md"))).toBe(true);
    expect(await exists(path.join(runDir, "iterations", "iter-01", "skill", "SKILL.md"))).toBe(true);
    expect(await exists(path.join(runDir, "optimize.history.json"))).toBe(true);

    const finalSkill = await readFile(path.join(runDir, "skill", "SKILL.md"), "utf8");
    expect(finalSkill).toContain("v2");
    expect(finalSkill).not.toContain("allowed-tools");
    expect(await exists(path.join(runDir, "skill", "scripts", "evil.sh"))).toBe(false);

    const diff = await readFile(path.join(runDir, "iterations", "iter-01", "skill.diff"), "utf8");
    expect(diff).toContain("# WARNING:");
    expect(diff).toContain("scripts/evil.sh");
    expect(diff).toContain("allowed-tools");
  });

  it("fails when holdout misses the quality floor and writes an optimize report", async () => {
    const engine = new FakeEvalEngine((marker, set) =>
      set === "holdout"
        ? { activatePositive: true, quality: 0.55 }
        : marker === "v2"
          ? { activatePositive: true, quality: 0.9 }
          : { activatePositive: false, quality: 1 },
    );

    const result = await runOptimizeStage(
      { runId, config, seed: 3 },
      {
        stateStore,
        evalEngine: engine,
        runner: noopRunner,
        llm: noopLlm,
        author: makeAuthor(),
        redactor: createSecretRedactor(),
        budget: makeBudget(),
      },
    );

    expect(result.state).toBe("FAILED");
    expect(result.holdoutReport?.passed).toBe(false);
    expect(result.optimizeReportPath).toBe("optimize-report.md");

    const report = await readFile(path.join(stateStore.getRunDir(runId), "optimize-report.md"), "utf8");
    expect(report).toContain("quality-loss");
    const manifest = await stateStore.readManifest(runId);
    expect(manifest.state).toBe("FAILED");
  });

  it("passes on the first iteration and never revises when the score is already high", async () => {
    const engine = new FakeEvalEngine(() => ({ activatePositive: true, quality: 1 }));

    const result = await runOptimizeStage(
      { runId, config, seed: 3 },
      {
        stateStore,
        evalEngine: engine,
        runner: noopRunner,
        llm: noopLlm,
        author: makeAuthor(),
        redactor: createSecretRedactor(),
        budget: makeBudget(),
      },
    );

    expect(result.history.stoppedReason).toBe("passed");
    expect(result.history.iterations).toHaveLength(1);
    expect(result.bestIteration).toBe(0);
  });

  it("stops at maxIterations when each revision improves but never passes", async () => {
    // Every revision improves by exactly minDelta (0.02), so the plateau rule never trips
    // and the loop can only end at the iteration cap.
    let call = 0;
    const engine = new FakeEvalEngine((_marker, set) =>
      set === "holdout"
        ? { activatePositive: true, quality: 0.5 }
        : { activatePositive: false, quality: 0.8 + 0.04 * call++ },
    );

    const result = await runOptimizeStage(
      { runId, config, seed: 3 },
      {
        stateStore,
        evalEngine: engine,
        runner: noopRunner,
        llm: noopLlm,
        author: makeAuthor(),
        redactor: createSecretRedactor(),
        budget: makeBudget(),
      },
    );

    expect(result.history.stoppedReason).toBe("max-iterations");
    expect(result.history.iterations).toHaveLength(config.optimize.maxIterations + 1);
  });

  it("stops on a plateau when revisions stop improving the score", async () => {
    const engine = new FakeEvalEngine(() => ({ activatePositive: true, quality: 0.4 }));

    const result = await runOptimizeStage(
      { runId, config, seed: 3 },
      {
        stateStore,
        evalEngine: engine,
        runner: noopRunner,
        llm: noopLlm,
        author: makeAuthor(),
        redactor: createSecretRedactor(),
        budget: makeBudget(),
      },
    );

    expect(result.history.stoppedReason).toBe("plateau");
    expect(result.history.iterations.length).toBeGreaterThan(1);
    expect(result.state).toBe("FAILED");
  });

  it("reports BUDGET_EXCEEDED and skips the holdout pass", async () => {
    const engine = new FakeEvalEngine(() => ({ activatePositive: true, quality: 0.4 }));
    const tightBudget = new BudgetTracker(stateStore, runId, {
      maxAgentCalls: 100,
      maxCostUsd: null,
      maxTokens: null,
      maxMinutes: 30,
    });
    // The reserve leaves no room for revisions, so the first revise call throws BUDGET_EXCEEDED.
    tightBudget.setHoldoutReserve(0);
    const author: SkillAuthor = {
      skillCreatorVersion: null,
      async draft() {
        throw new Error("unused");
      },
      async revise() {
        throw createBudgetError();
      },
    };

    const result = await runOptimizeStage(
      { runId, config, seed: 3 },
      {
        stateStore,
        evalEngine: engine,
        runner: noopRunner,
        llm: noopLlm,
        author,
        redactor: createSecretRedactor(),
        budget: tightBudget,
      },
    );

    expect(result.state).toBe("BUDGET_EXCEEDED");
    expect(result.holdoutReport).toBeNull();
    expect(result.history.stoppedReason).toBe("budget-exceeded");
    expect(engine.calls.filter((call) => call.set === "holdout")).toHaveLength(0);
  });
});
