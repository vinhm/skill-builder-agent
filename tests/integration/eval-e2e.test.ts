import { readFile, readdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PromptfooEvalEngine } from "../../src/adapters/eval/promptfoo-adapter.js";
import { SkillBuilderConfigSchema } from "../../src/core/config/schema.js";
import { BudgetTracker } from "../../src/core/pipeline/budget-tracker.js";
import { StateStore } from "../../src/core/pipeline/state-store.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  EvalReportSchema,
  EvalSuiteSchema,
  TriggerTraceSchema,
  type TriggerTrace,
} from "../../src/core/schemas/artifacts.js";
import { createSecretRedactor } from "../../src/core/security/secret-redactor.js";
import { createSecretlintScanner } from "../../src/adapters/security/secretlint-scanner.js";
import { runEvalStage } from "../../src/core/stages/eval.js";
import { runTestGenStage } from "../../src/core/stages/test-gen.js";
import { z } from "zod";
import type {
  LlmProvider,
  LlmStructuredResult,
  PromptName,
  RunnerInput,
  RunnerOutput,
} from "../../src/core/ports/interfaces.js";

const GITHUB_TOKEN = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";

let projectDir: string;
let stateStore: StateStore;
let runId: string;
let config: ReturnType<typeof SkillBuilderConfigSchema.parse>;
let budget: BudgetTracker;

const config2 = (): ReturnType<typeof SkillBuilderConfigSchema.parse> =>
  SkillBuilderConfigSchema.parse({});

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-e2e-test-"));
  stateStore = new StateStore(projectDir);
  config = config2();
  const manifest = await stateStore.createRun({
    kind: "eval",
    config,
    cliVersions: { claude: "test" },
    gitSha: null,
    seed: 7,
    model: "claude-test",
  });
  runId = manifest.runId;
  budget = new BudgetTracker(stateStore, runId, {
    maxAgentCalls: 100,
    maxCostUsd: null,
    maxTokens: null,
    maxMinutes: 30,
  });

  await stateStore.writeArtifactText(runId, "skill/SKILL.md", "---\nname: demo\n---\nbody\n");
  await stateStore.writeArtifactText(runId, "skill/references/guide.md", "reference body\n");
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

function traceFor(input: RunnerInput): TriggerTrace {
  const activated = input.arm === "with-skill" && input.caseId.startsWith("pos");
  return {
    schema_version: ARTIFACT_SCHEMA_VERSION,
    caseId: input.caseId,
    arm: input.arm,
    activated,
    activationEvidence: activated ? "skill-tool" : null,
    referencesRead: activated ? ["references/guide.md"] : [],
    scriptsRun: [],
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
    return {
      finalText: `${input.arm}:${input.caseId}`,
      trace: traceFor(input),
      toolResults: [{ tool: "Skill", input: { skill: "demo" }, output: "loaded" }],
      usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.001 },
      transcriptJsonl: JSON.stringify({
        type: "result",
        result: `${input.arm}:${input.caseId}`,
        leaked: GITHUB_TOKEN,
      }),
      timedOut: false,
      modelUsed: "claude-test",
    };
  }
}

const fakeLlm: LlmProvider = {
  async generateStructured<T>(
    promptName: PromptName,
    _vars: Readonly<Record<string, string>>,
    schema: z.ZodType<T>,
  ): Promise<LlmStructuredResult<T>> {
    const payload =
      promptName === "test-gen"
        ? {
            cases: [
              { kind: "trigger-positive", prompt: "write the SOP" },
              { kind: "trigger-positive", prompt: "draft the procedure" },
              { kind: "trigger-negative", prompt: "book a flight" },
              { kind: "trigger-negative", prompt: "summarize the news" },
              { kind: "quality", prompt: "explain step 2", rubric: "must cite the SOP" },
              { kind: "quality", prompt: "explain step 3", rubric: "must cite the SOP" },
            ],
          }
        : { winner: "tie", reason: "equally grounded" };

    return {
      data: schema.parse(payload),
      usage: { inputTokens: 4, outputTokens: 2, costUsd: 0.0005 },
      modelUsed: "claude-test",
    };
  },
};

async function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

describe("CUJ 5 end-to-end: test-gen → matrix eval", () => {
  it(
    "generates a suite, evaluates it, and persists redacted artifacts without touching the skill",
    async () => {
      const suite = await runTestGenStage(
        { runId, kind: "eval", config, seed: 7 },
        { stateStore, llm: fakeLlm, budget },
      );

      const suitePath = path.join(stateStore.getRunDir(runId), "04-eval.suite.yaml");
      expect(await exists(suitePath)).toBe(true);
      const parsedSuite = EvalSuiteSchema.parse(parseYaml(await readFile(suitePath, "utf8")));
      expect(parsedSuite.cases).toHaveLength(suite.cases.length);
      expect(new Set(parsedSuite.cases.map((c) => c.kind))).toEqual(
        new Set(["trigger-positive", "trigger-negative", "quality"]),
      );

      const skillDir = path.join(stateStore.getRunDir(runId), "skill");
      const skillBefore = await readFile(path.join(skillDir, "SKILL.md"), "utf8");

      const runner = new FakeRunner();
      const engine = new PromptfooEvalEngine({ stateStore });
      const report = await runEvalStage(
        {
          runId,
          skillDir,
          set: "all",
          iterationIndex: 0,
          config,
          seed: 7,
          isStandaloneEval: true,
        },
        {
          stateStore,
          evalEngine: engine,
          runner,
          llm: fakeLlm,
          redactor: createSecretRedactor(createSecretlintScanner()),
          budget,
        },
      );

      const runDir = stateStore.getRunDir(runId);
      expect(EvalReportSchema.parse(report)).toBeTruthy();
      expect(await exists(path.join(runDir, "eval.report.json"))).toBe(true);
      expect(await exists(path.join(runDir, "iterations", "iter-00", "eval.report.json"))).toBe(true);
      expect(await exists(path.join(runDir, "trigger-trace.json"))).toBe(true);

      const traceBundle = JSON.parse(await readFile(path.join(runDir, "trigger-trace.json"), "utf8")) as {
        traces: unknown[];
      };
      expect(traceBundle.traces.length).toBeGreaterThan(0);
      for (const trace of traceBundle.traces) {
        expect(TriggerTraceSchema.safeParse(trace).success).toBe(true);
      }

      const transcriptDir = path.join(runDir, "transcripts");
      const transcriptFiles = await readdir(transcriptDir);
      expect(transcriptFiles.length).toBeGreaterThan(0);
      for (const file of transcriptFiles) {
        const content = await readFile(path.join(transcriptDir, file), "utf8");
        expect(content).not.toContain(GITHUB_TOKEN);
        expect(content).toContain("[REDACTED:");
      }

      expect(await readFile(path.join(skillDir, "SKILL.md"), "utf8")).toBe(skillBefore);
      expect(await readFile(path.join(skillDir, "references", "guide.md"), "utf8")).toBe(
        "reference body\n",
      );

      const manifest = await stateStore.readManifest(runId);
      expect(manifest.kind).toBe("eval");
      expect(["PASSED", "FAILED"]).toContain(manifest.state);
      expect(manifest.holdoutEvalCount).toBe(0);
    },
    180_000,
  );

  it(
    "reuses the baseline cache when the same run is evaluated again",
    async () => {
      await runTestGenStage(
        { runId, kind: "eval", config, seed: 7 },
        { stateStore, llm: fakeLlm, budget },
      );
      const skillDir = path.join(stateStore.getRunDir(runId), "skill");
      const runner = new FakeRunner();
      const engine = new PromptfooEvalEngine({ stateStore });
      const input = {
        runId,
        skillDir,
        set: "all" as const,
        iterationIndex: 0,
        config,
        seed: 7,
        isStandaloneEval: true,
      };
      const deps = {
        stateStore,
        evalEngine: engine,
        runner,
        llm: fakeLlm,
        redactor: createSecretRedactor(createSecretlintScanner()),
        budget,
      };

      await runEvalStage(input, deps);
      const noSkillAfterFirst = runner.calls.filter((call) => call.arm === "no-skill").length;
      await runEvalStage(input, deps);
      const noSkillAfterSecond = runner.calls.filter((call) => call.arm === "no-skill").length;

      expect(noSkillAfterFirst).toBeGreaterThan(0);
      expect(noSkillAfterSecond).toBe(noSkillAfterFirst);
      await writeFile(path.join(skillDir, "unrelated.txt"), "x", "utf8");
    },
    180_000,
  );
});
