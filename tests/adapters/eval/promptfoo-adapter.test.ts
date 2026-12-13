import { mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PromptfooEvalEngine } from "../../../src/adapters/eval/promptfoo-adapter.js";
import { StateStore } from "../../../src/core/pipeline/state-store.js";
import { SkillBuilderConfigSchema } from "../../../src/core/config/schema.js";
import { ARTIFACT_SCHEMA_VERSION, type EvalCase, type EvalSuite } from "../../../src/core/schemas/artifacts.js";
import type { EvalRunOptions, LlmProvider, RunnerInput, RunnerOutput } from "../../../src/core/ports/interfaces.js";
import { JudgePairwiseOutputSchema } from "../../../src/core/schemas/llm-outputs.js";

let projectDir: string;
let stateStore: StateStore;
let runId: string;
let skillDir: string;

const CASES: readonly EvalCase[] = [
  { id: "pos-1", set: "holdout", kind: "trigger-positive", prompt: "do the thing", origin: "generated" },
  { id: "neg-1", set: "holdout", kind: "trigger-negative", prompt: "do something else", origin: "generated" },
  {
    id: "qual-1",
    set: "holdout",
    kind: "quality",
    prompt: "answer well",
    rubric: "Must be complete",
    origin: "generated",
  },
];

const SUITE: EvalSuite = { schema_version: ARTIFACT_SCHEMA_VERSION, seed: 42, cases: [...CASES] };

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-promptfoo-test-"));
  stateStore = new StateStore(projectDir);
  const manifest = await stateStore.createRun({
    kind: "eval",
    config: SkillBuilderConfigSchema.parse({}),
    cliVersions: { claude: "test" },
    gitSha: null,
    seed: 42,
    model: "claude-test",
  });
  runId = manifest.runId;
  skillDir = path.join(projectDir, "skill");
  await stateStore.writeArtifactText(runId, "skill/SKILL.md", "---\nname: demo\n---\nbody\n");
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

function options(overrides: Partial<EvalRunOptions> = {}): EvalRunOptions {
  return {
    runId,
    set: "all",
    repeats: 1,
    concurrency: 2,
    seed: 42,
    passThreshold: 0.7,
    allowedToolsWithSkill: ["Skill", "Read"],
    allowedToolsNoSkill: ["Read"],
    timeoutMs: 5_000,
    model: "claude-test",
    judgeModel: "claude-judge",
    ...overrides,
  };
}

class FakeRunner {
  readonly name = "fake-runner";
  readonly calls: Array<{ caseId: string; arm: "with-skill" | "no-skill" }> = [];

  async preflight(): Promise<{ ok: boolean; problems: readonly string[] }> {
    return { ok: true, problems: [] };
  }

  async runPrompt(input: RunnerInput): Promise<RunnerOutput> {
    this.calls.push({ caseId: input.caseId, arm: input.arm });
    const activated = input.caseId.startsWith("pos-");
    return {
      finalText: input.arm === "with-skill" ? `with-${input.caseId}` : `no-${input.caseId}`,
      trace: {
        schema_version: ARTIFACT_SCHEMA_VERSION,
        caseId: input.caseId,
        arm: input.arm,
        activated: input.arm === "with-skill" && activated,
        activationEvidence: input.arm === "with-skill" && activated ? "skill-tool" : null,
        referencesRead: [],
        scriptsRun: [],
      },
      toolResults: [],
      usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.0001 },
      transcriptJsonl: `{"type":"result","result":"${input.arm}"}`,
      timedOut: false,
      modelUsed: "claude-test",
    };
  }
}

const fakeLlm: LlmProvider = {
  async generateStructured(promptName, _vars, schema) {
    expect(promptName).toBe("judge-pairwise");
    return {
      data: schema.parse({ winner: "tie", reason: "equally good" }),
      usage: { inputTokens: 2, outputTokens: 1, costUsd: 0.0002 },
      modelUsed: "claude-judge",
    };
  },
};

describe("PromptfooEvalEngine", () => {
  it(
    "runs the matrix, skips no-skill for trigger cases, and judges quality through one LLM path",
    async () => {
      const runner = new FakeRunner();
      const engine = new PromptfooEvalEngine({ stateStore });

      const output = await engine.runSuite(skillDir, SUITE, runner, fakeLlm, options());

      expect(output.totalCaseCount).toBe(3);
      expect(output.report.triggerF1).toBe(1);
      expect(output.report.qualityWinRate).toBe(0.5);
      expect(output.report.score).toBeCloseTo(0.75, 5);
      expect(output.infraErrorCount).toBe(0);
      expect(output.traces).toHaveLength(4);
      expect(Object.keys(output.transcripts)).toHaveLength(3);

      const noSkillCalls = runner.calls.filter((call) => call.arm === "no-skill");
      expect(noSkillCalls).toHaveLength(1);
      expect(noSkillCalls[0]?.caseId).toBe("qual-1");

      await expect(stat(path.join(stateStore.getRunDir(runId), "baseline-cache.json"))).resolves.toBeTruthy();
    },
    180_000,
  );

  it(
    "reuses the run-scoped baseline cache on a second run with the same model",
    async () => {
      const runner = new FakeRunner();
      const engine = new PromptfooEvalEngine({ stateStore });

      await engine.runSuite(skillDir, SUITE, runner, fakeLlm, options());
      const afterFirst = runner.calls.filter((call) => call.arm === "no-skill").length;
      await engine.runSuite(skillDir, SUITE, runner, fakeLlm, options());
      const afterSecond = runner.calls.filter((call) => call.arm === "no-skill").length;

      expect(afterFirst).toBe(1);
      expect(afterSecond).toBe(1);
    },
    180_000,
  );

  it(
    "scores a timed-out with-skill quality arm as a loss without calling the judge",
    async () => {
      const runner = new FakeRunner();
      const timedOutRunner = {
        name: runner.name,
        preflight: () => runner.preflight(),
        runPrompt: async (input: RunnerInput): Promise<RunnerOutput> => {
          const output = await runner.runPrompt(input);
          return input.arm === "with-skill" ? { ...output, timedOut: true } : output;
        },
      };
      let judgeCalls = 0;
      const countingLlm: LlmProvider = {
        async generateStructured(_name, _vars, schema) {
          judgeCalls += 1;
          return {
            data: schema.parse({ winner: "A", reason: "should not be used" }),
            usage: { inputTokens: 0, outputTokens: 0, costUsd: null },
            modelUsed: "claude-judge",
          };
        },
      };

      const engine = new PromptfooEvalEngine({ stateStore });
      const output = await engine.runSuite(skillDir, SUITE, timedOutRunner, countingLlm, options());

      expect(judgeCalls).toBe(0);
      expect(output.report.qualityWinRate).toBe(0);
      const qualityCase = output.report.cases.find((item) => item.caseId === "qual-1");
      expect(qualityCase?.timedOut).toBe(true);
      expect(JudgePairwiseOutputSchema).toBeDefined();
    },
    180_000,
  );
});
