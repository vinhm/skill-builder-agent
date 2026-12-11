import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SkillBuilderConfigSchema, type SkillBuilderConfig } from "../../../src/core/config/schema.js";
import { isSkillBuilderError } from "../../../src/core/errors.js";
import { BudgetTracker } from "../../../src/core/pipeline/budget-tracker.js";
import { StateStore } from "../../../src/core/pipeline/state-store.js";
import type {
  LlmGenerateOptions,
  LlmProvider,
  LlmStructuredResult,
  PromptName,
  TokenUsage,
} from "../../../src/core/ports/interfaces.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  EvalSuiteSchema,
  MetricsSchema,
  NormalizedSourceBundleSchema,
  type EvalCase,
  type NormalizedSourceBundle,
} from "../../../src/core/schemas/artifacts.js";
import { TestGenOutputSchema, type TestGenCase, type TestGenOutput } from "../../../src/core/schemas/llm-outputs.js";
import { runTestGenStage, splitSuiteCases } from "../../../src/core/stages/test-gen.js";
import type { ZodType } from "zod";

function makeGeneratedCases(counts: {
  readonly positive: number;
  readonly negative: number;
  readonly quality: number;
}): TestGenCase[] {
  const cases: TestGenCase[] = [];
  for (let i = 1; i <= counts.positive; i += 1) {
    cases.push({
      kind: "trigger-positive",
      prompt: `Positive prompt #${i}: build the target workflow`,
    });
  }
  for (let i = 1; i <= counts.negative; i += 1) {
    cases.push({
      kind: "trigger-negative",
      prompt: `Negative prompt #${i}: unrelated general request`,
    });
  }
  for (let i = 1; i <= counts.quality; i += 1) {
    cases.push({
      kind: "quality",
      prompt: `Quality prompt #${i}: solve realistic scenario`,
      rubric: `Must satisfy acceptance criterion #${i}`,
    });
  }
  return cases;
}

describe("TestGenStage", () => {
  const tempDirs: string[] = [];

  async function createRunFixture(
    kind: "build" | "eval",
    configOverrides: Partial<SkillBuilderConfig> = {},
  ): Promise<{
    root: string;
    store: StateStore;
    runId: string;
    runDir: string;
    config: SkillBuilderConfig;
  }> {
    const root = await mkdtemp(path.join(os.tmpdir(), "sba-test-gen-"));
    tempDirs.push(root);
    const store = new StateStore(root);
    const config = SkillBuilderConfigSchema.parse(configOverrides);
    const manifest = await store.createRun({
      kind,
      config,
      cliVersions: { claude: "2.1.0" },
      gitSha: null,
      seed: config.eval.seed,
      model: config.runner.model,
    });
    return {
      root,
      store,
      runId: manifest.runId,
      runDir: store.getRunDir(manifest.runId),
      config,
    };
  }

  function createFakeLlm(
    output: TestGenOutput,
    usage: TokenUsage = { inputTokens: 1200, outputTokens: 800, costUsd: 0.025 },
  ): {
    llm: LlmProvider;
    calls: Array<{
      promptName: PromptName;
      vars: Readonly<Record<string, string>>;
      schema: ZodType<unknown>;
      opts: LlmGenerateOptions | undefined;
    }>;
  } {
    const calls: Array<{
      promptName: PromptName;
      vars: Readonly<Record<string, string>>;
      schema: ZodType<unknown>;
      opts: LlmGenerateOptions | undefined;
    }> = [];

    const llm: LlmProvider = {
      async generateStructured<T>(
        promptName: PromptName,
        vars: Readonly<Record<string, string>>,
        schema: ZodType<T>,
        opts?: LlmGenerateOptions,
      ): Promise<LlmStructuredResult<T>> {
        calls.push({ promptName, vars, schema, opts });
        const parsed = schema.parse(output);
        return {
          data: parsed,
          usage,
          modelUsed: opts?.model ?? "claude-sonnet-4-5",
        };
      },
    };

    return { llm, calls };
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  describe("build flow (sanitized raw sources)", () => {
    it("reads 01-sources/*.md directly without reading intermediate analysis or skill dirs", async () => {
      const { store, runId, runDir, config } = await createRunFixture("build", {
        runner: { model: "claude-sonnet-4-5", judgeModel: null },
      });

      const sourcesDir = path.join(runDir, "01-sources");
      await mkdir(sourcesDir, { recursive: true });
      await writeFile(path.join(sourcesDir, "b-guide.md"), "# Guide B\nDetails from doc B.\n", "utf8");
      await writeFile(path.join(sourcesDir, "a-api.md"), "# API A\nDetails from doc A.\n", "utf8");

      // Decoy intermediate artifacts & authored skill dir that test-gen must ignore in build mode
      await mkdir(path.join(runDir, "skill"), { recursive: true });
      await writeFile(
        path.join(runDir, "skill", "SKILL.md"),
        "SECRET_DECOY_SKILL_CONTENT_DO_NOT_READ",
        "utf8",
      );
      await writeFile(
        path.join(runDir, "03-design.md"),
        "SECRET_DECOY_DESIGN_SPEC_DO_NOT_READ",
        "utf8",
      );

      const generated = makeGeneratedCases({ positive: 12, negative: 12, quality: 8 });
      const { llm, calls } = createFakeLlm({ cases: generated });
      const budget = new BudgetTracker(store, runId, config.budget);

      const suite = await runTestGenStage(
        { runId, kind: "build", config, seed: 42 },
        { stateStore: store, llm, budget },
      );

      expect(calls).toHaveLength(1);
      expect(calls[0]?.promptName).toBe("test-gen");
      expect(calls[0]?.schema).toBe(TestGenOutputSchema);
      expect(calls[0]?.vars["positiveCount"]).toBe("12");
      expect(calls[0]?.vars["negativeCount"]).toBe("12");
      expect(calls[0]?.vars["qualityCount"]).toBe("8");
      expect(calls[0]?.vars["sources"]).toContain("Details from doc A.");
      expect(calls[0]?.vars["sources"]).toContain("Details from doc B.");
      expect(calls[0]?.vars["sources"]).not.toContain("SECRET_DECOY_SKILL_CONTENT_DO_NOT_READ");
      expect(calls[0]?.vars["sources"]).not.toContain("SECRET_DECOY_DESIGN_SPEC_DO_NOT_READ");
      expect(calls[0]?.opts?.model).toBe("claude-sonnet-4-5");

      // Check split ~10/22 (11 optimization / 21 holdout for 12/12/8 with holdoutRatio 0.7)
      const optCases = suite.cases.filter((c) => c.set === "optimization");
      const holdoutCases = suite.cases.filter((c) => c.set === "holdout");
      expect(optCases).toHaveLength(11);
      expect(holdoutCases).toHaveLength(21);
      expect(suite.cases.every((c) => c.origin === "generated")).toBe(true);

      // Verify 04-eval.suite.yaml persisted atomically & passes schema/resume checks
      const yamlText = await store.readArtifactText(runId, "04-eval.suite.yaml");
      const parsedYaml = parseYaml(yamlText);
      expect(EvalSuiteSchema.parse(parsedYaml)).toEqual(suite);
      expect(suite.schema_version).toBe(ARTIFACT_SCHEMA_VERSION);
      await expect(store.validateForResume(runId, ["04-eval.suite.yaml"])).resolves.toBeDefined();
    });

    it("supports reading 01-sources.sanitized.json when 01-sources/*.md is absent", async () => {
      const { store, runId, config } = await createRunFixture("build");

      const bundle: NormalizedSourceBundle = {
        schema_version: ARTIFACT_SCHEMA_VERSION,
        items: [
          {
            id: "src-1",
            uri: "file:///docs/auth.md",
            title: "Auth Guide",
            markdown: "Use OAuth2 PKCE flow for CLI login.",
            tokenCount: 12,
            redactedCount: 0,
            provenance: { kind: "file" },
          },
        ],
        droppedItems: [],
      };
      await store.writeArtifactJson(runId, "01-sources.sanitized.json", NormalizedSourceBundleSchema, bundle);

      const { llm, calls } = createFakeLlm({
        cases: makeGeneratedCases({ positive: 4, negative: 4, quality: 3 }),
      });
      const budget = new BudgetTracker(store, runId, config.budget);

      const suite = await runTestGenStage(
        { runId, kind: "build", config, seed: 7 },
        { stateStore: store, llm, budget },
      );

      expect(calls).toHaveLength(1);
      expect(calls[0]?.vars["sources"]).toContain("Auth Guide");
      expect(calls[0]?.vars["sources"]).toContain("Use OAuth2 PKCE flow for CLI login.");
      expect(suite.cases).toHaveLength(11);
    });

    it("throws SCHEMA_MISMATCH when neither 01-sources/*.md nor 01-sources.sanitized.json exists", async () => {
      const { store, runId, config } = await createRunFixture("build");
      const { llm } = createFakeLlm({
        cases: makeGeneratedCases({ positive: 2, negative: 2, quality: 2 }),
      });
      const budget = new BudgetTracker(store, runId, config.budget);

      let caught: unknown;
      try {
        await runTestGenStage(
          { runId, kind: "build", config, seed: 42 },
          { stateStore: store, llm, budget },
        );
      } catch (err) {
        caught = err;
      }

      expect(isSkillBuilderError(caught)).toBe(true);
      if (isSkillBuilderError(caught)) {
        expect(caught.kind).toBe("SCHEMA_MISMATCH");
      }
    });
  });

  describe("eval flow (handwritten skill copy)", () => {
    it("reads from runs/<run-id>/skill/ without mutating it or reading 01-sources/", async () => {
      const { store, runId, runDir, config } = await createRunFixture("eval");

      const skillCopyDir = path.join(runDir, "skill");
      await mkdir(path.join(skillCopyDir, "references"), { recursive: true });
      const originalSkillMd = "---\nname: my-skill\n---\n# My Skill\nRun `check` workflow.\n";
      const originalRefMd = "# Reference\nExtra guidelines.\n";
      await writeFile(path.join(skillCopyDir, "SKILL.md"), originalSkillMd, "utf8");
      await writeFile(path.join(skillCopyDir, "references", "guide.md"), originalRefMd, "utf8");

      // Decoy 01-sources that must not be read in eval mode
      await mkdir(path.join(runDir, "01-sources"), { recursive: true });
      await writeFile(path.join(runDir, "01-sources", "doc.md"), "DECOY_SOURCE_DOC", "utf8");

      const { llm, calls } = createFakeLlm({
        cases: makeGeneratedCases({ positive: 4, negative: 4, quality: 3 }),
      });
      const budget = new BudgetTracker(store, runId, config.budget);

      const suite = await runTestGenStage(
        { runId, kind: "eval", config, seed: 42 },
        { stateStore: store, llm, budget },
      );

      expect(calls).toHaveLength(1);
      expect(calls[0]?.vars["sources"]).toContain("Run `check` workflow.");
      expect(calls[0]?.vars["sources"]).toContain("Extra guidelines.");
      expect(calls[0]?.vars["sources"]).not.toContain("DECOY_SOURCE_DOC");

      // Original skill copy untouched
      expect(await readFile(path.join(skillCopyDir, "SKILL.md"), "utf8")).toBe(originalSkillMd);
      expect(await readFile(path.join(skillCopyDir, "references", "guide.md"), "utf8")).toBe(
        originalRefMd,
      );

      // In eval mode, all cases are placed in holdout (no optimization split)
      expect(suite.cases).toHaveLength(11);
      expect(suite.cases.every((c) => c.set === "holdout")).toBe(true);
      expect(suite.cases.every((c) => c.origin === "generated")).toBe(true);
    });

    it("throws SCHEMA_MISMATCH when runs/<run-id>/skill/ is missing", async () => {
      const { store, runId, config } = await createRunFixture("eval");
      const { llm } = createFakeLlm({
        cases: makeGeneratedCases({ positive: 2, negative: 2, quality: 2 }),
      });
      const budget = new BudgetTracker(store, runId, config.budget);

      let caught: unknown;
      try {
        await runTestGenStage(
          { runId, kind: "eval", config, seed: 42 },
          { stateStore: store, llm, budget },
        );
      } catch (err) {
        caught = err;
      }

      expect(isSkillBuilderError(caught)).toBe(true);
      if (isSkillBuilderError(caught)) {
        expect(caught.kind).toBe("SCHEMA_MISMATCH");
      }
    });
  });

  describe("budget tracking & LLM validation", () => {
    it("reserves and records LLM budget usage into metrics.json", async () => {
      const { store, runId, runDir, config } = await createRunFixture("build");
      await mkdir(path.join(runDir, "01-sources"), { recursive: true });
      await writeFile(path.join(runDir, "01-sources", "doc.md"), "# Doc\nContent.\n", "utf8");

      const { llm } = createFakeLlm(
        { cases: makeGeneratedCases({ positive: 2, negative: 2, quality: 2 }) },
        { inputTokens: 500, outputTokens: 250, costUsd: 0.015 },
      );
      const budget = new BudgetTracker(store, runId, config.budget);

      await runTestGenStage(
        { runId, kind: "build", config, seed: 42 },
        { stateStore: store, llm, budget },
      );

      const metrics = await store.readArtifactJson(runId, "metrics.json", MetricsSchema);
      expect(metrics.llmCalls).toBe(1);
      expect(metrics.agentCalls).toBe(0);
      expect(metrics.inputTokens).toBe(500);
      expect(metrics.outputTokens).toBe(250);
      expect(metrics.costUsd).toBeCloseTo(0.015);
    });

    it("throws BUDGET_EXCEEDED before calling LLM when budget is already exhausted", async () => {
      const { store, runId, runDir, config } = await createRunFixture("build", {
        budget: { maxAgentCalls: 10, maxCostUsd: 0.01, maxTokens: null, maxMinutes: 30 },
      });
      await mkdir(path.join(runDir, "01-sources"), { recursive: true });
      await writeFile(path.join(runDir, "01-sources", "doc.md"), "# Doc\nContent.\n", "utf8");

      const { llm, calls } = createFakeLlm({
        cases: makeGeneratedCases({ positive: 2, negative: 2, quality: 2 }),
      });
      const budget = new BudgetTracker(store, runId, config.budget);
      await budget.record("llm", { inputTokens: 100, outputTokens: 100, costUsd: 0.02 }, 5);

      let caught: unknown;
      try {
        await runTestGenStage(
          { runId, kind: "build", config, seed: 42 },
          { stateStore: store, llm, budget },
        );
      } catch (err) {
        caught = err;
      }

      expect(isSkillBuilderError(caught)).toBe(true);
      if (isSkillBuilderError(caught)) {
        expect(caught.kind).toBe("BUDGET_EXCEEDED");
      }
      expect(calls).toHaveLength(0);
    });

    it("rejects LLM output missing any of the 3 required categories", async () => {
      const { store, runId, runDir, config } = await createRunFixture("build");
      await mkdir(path.join(runDir, "01-sources"), { recursive: true });
      await writeFile(path.join(runDir, "01-sources", "doc.md"), "# Doc\nContent.\n", "utf8");

      // Missing quality cases
      const incomplete: TestGenOutput = {
        cases: [
          { kind: "trigger-positive", prompt: "pos" },
          { kind: "trigger-negative", prompt: "neg" },
        ],
      };
      const { llm } = createFakeLlm(incomplete);
      const budget = new BudgetTracker(store, runId, config.budget);

      let caught: unknown;
      try {
        await runTestGenStage(
          { runId, kind: "build", config, seed: 42 },
          { stateStore: store, llm, budget },
        );
      } catch (err) {
        caught = err;
      }

      expect(isSkillBuilderError(caught)).toBe(true);
      if (isSkillBuilderError(caught)) {
        expect(caught.kind).toBe("SCHEMA_MISMATCH");
      }
    });
  });

  describe("stratified split & determinism (anti-overfit)", () => {
    it("produces byte-identical 04-eval.suite.yaml for identical seed and different splits for different seeds", async () => {
      const generated = makeGeneratedCases({ positive: 12, negative: 12, quality: 8 });

      const runA = await createRunFixture("build");
      await mkdir(path.join(runA.runDir, "01-sources"), { recursive: true });
      await writeFile(path.join(runA.runDir, "01-sources", "doc.md"), "# Doc\nSame input.\n", "utf8");
      const { llm: llmA } = createFakeLlm({ cases: generated });
      const budgetA = new BudgetTracker(runA.store, runA.runId, runA.config.budget);

      const runB = await createRunFixture("build");
      await mkdir(path.join(runB.runDir, "01-sources"), { recursive: true });
      await writeFile(path.join(runB.runDir, "01-sources", "doc.md"), "# Doc\nSame input.\n", "utf8");
      const { llm: llmB } = createFakeLlm({ cases: generated });
      const budgetB = new BudgetTracker(runB.store, runB.runId, runB.config.budget);

      const runC = await createRunFixture("build");
      await mkdir(path.join(runC.runDir, "01-sources"), { recursive: true });
      await writeFile(path.join(runC.runDir, "01-sources", "doc.md"), "# Doc\nSame input.\n", "utf8");
      const { llm: llmC } = createFakeLlm({ cases: generated });
      const budgetC = new BudgetTracker(runC.store, runC.runId, runC.config.budget);

      const suiteA = await runTestGenStage(
        { runId: runA.runId, kind: "build", config: runA.config, seed: 12345 },
        { stateStore: runA.store, llm: llmA, budget: budgetA },
      );
      const suiteB = await runTestGenStage(
        { runId: runB.runId, kind: "build", config: runB.config, seed: 12345 },
        { stateStore: runB.store, llm: llmB, budget: budgetB },
      );
      const suiteC = await runTestGenStage(
        { runId: runC.runId, kind: "build", config: runC.config, seed: 99999 },
        { stateStore: runC.store, llm: llmC, budget: budgetC },
      );

      const yamlA = await runA.store.readArtifactText(runA.runId, "04-eval.suite.yaml");
      const yamlB = await runB.store.readArtifactText(runB.runId, "04-eval.suite.yaml");
      const yamlC = await runC.store.readArtifactText(runC.runId, "04-eval.suite.yaml");

      expect(yamlA).toBe(yamlB);
      expect(suiteA).toEqual(suiteB);
      expect(yamlC).not.toBe(yamlA);
      expect(suiteC.cases.map((c) => `${c.id}:${c.set}`)).not.toEqual(
        suiteA.cases.map((c) => `${c.id}:${c.set}`),
      );
    });

    it("guarantees at least 1 case per category in both optimization and holdout when category count >= 2", () => {
      const generated = makeGeneratedCases({ positive: 2, negative: 2, quality: 2 });

      for (const ratio of [0.05, 0.5, 0.7, 0.95]) {
        const cases = splitSuiteCases({
          generatedCases: generated,
          seed: 42,
          holdoutRatio: ratio,
        });

        for (const kind of ["trigger-positive", "trigger-negative", "quality"] as const) {
          const optCount = cases.filter((c) => c.kind === kind && c.set === "optimization").length;
          const holdoutCount = cases.filter((c) => c.kind === kind && c.set === "holdout").length;
          expect(optCount).toBeGreaterThanOrEqual(1);
          expect(holdoutCount).toBeGreaterThanOrEqual(1);
        }
      }
    });

    it("forces all origin: user cases into holdout even if initially marked optimization and avoids ID collisions", async () => {
      const { store, runId, runDir, config } = await createRunFixture("build");
      await mkdir(path.join(runDir, "01-sources"), { recursive: true });
      await writeFile(path.join(runDir, "01-sources", "doc.md"), "# Doc\nContent.\n", "utf8");

      const userCases: EvalCase[] = [
        {
          id: "pos-01",
          set: "optimization", // Attempted optimization placement must be overridden to holdout
          kind: "trigger-positive",
          prompt: "User-written positive case",
          origin: "user",
        },
        {
          id: "user-qual-1",
          set: "optimization",
          kind: "quality",
          prompt: "User-written quality case",
          rubric: "User-specified rubric",
          origin: "user",
        },
      ];

      const { llm } = createFakeLlm({
        cases: makeGeneratedCases({ positive: 3, negative: 3, quality: 3 }),
      });
      const budget = new BudgetTracker(store, runId, config.budget);

      const suite = await runTestGenStage(
        { runId, kind: "build", config, seed: 42, userCases },
        { stateStore: store, llm, budget },
      );

      const userResults = suite.cases.filter((c) => c.origin === "user");
      expect(userResults).toHaveLength(2);
      expect(userResults.every((c) => c.set === "holdout")).toBe(true);

      // Verify all IDs are unique
      const ids = suite.cases.map((c) => c.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(EvalSuiteSchema.parse(suite)).toEqual(suite);
    });

    it("places single-item categories into holdout and preserves optional trigger rubric", () => {
      const cases = splitSuiteCases({
        generatedCases: [
          { kind: "trigger-positive", prompt: "Single pos", rubric: "Optional note" },
          { kind: "trigger-negative", prompt: "Single neg" },
        ],
        seed: 42,
        holdoutRatio: 0.7,
      });

      expect(cases).toHaveLength(2);
      expect(cases.every((c) => c.set === "holdout")).toBe(true);
      expect(cases[0]?.rubric).toBe("Optional note");
    });

    it("validates seed, holdoutRatio, and duplicate user case IDs in splitSuiteCases", () => {
      expect(() =>
        splitSuiteCases({
          generatedCases: [],
          seed: 1.5,
          holdoutRatio: 0.7,
        }),
      ).toThrowError(/Seed must be an integer/);

      expect(() =>
        splitSuiteCases({
          generatedCases: [],
          seed: 42,
          holdoutRatio: 1,
        }),
      ).toThrowError(/eval\.holdoutRatio/);

      const dupUser: EvalCase[] = [
        { id: "u-1", set: "holdout", kind: "trigger-positive", prompt: "a", origin: "user" },
        { id: "u-1", set: "holdout", kind: "trigger-negative", prompt: "b", origin: "user" },
      ];
      expect(() =>
        splitSuiteCases({
          generatedCases: [],
          userCases: dupUser,
          seed: 42,
          holdoutRatio: 0.7,
        }),
      ).toThrowError(/Duplicate user test case ID/);
    });
  });

  describe("edge cases & error handling", () => {
    it("omits model option when config.runner.model is null and wraps unexpected LLM errors as INFRA_ERROR", async () => {
      const { store, runId, runDir, config } = await createRunFixture("build");
      await mkdir(path.join(runDir, "01-sources"), { recursive: true });
      await writeFile(path.join(runDir, "01-sources", "doc.md"), "# Doc\nBody.\n", "utf8");

      const { llm, calls } = createFakeLlm({
        cases: makeGeneratedCases({ positive: 2, negative: 2, quality: 2 }),
      });
      const budget = new BudgetTracker(store, runId, config.budget);
      await runTestGenStage(
        { runId, kind: "build", config, seed: 42 },
        { stateStore: store, llm, budget },
      );
      expect(calls[0]?.opts?.model).toBeUndefined();

      const failingLlm: LlmProvider = {
        async generateStructured() {
          throw new Error("socket hang up");
        },
      };
      let caught: unknown;
      try {
        await runTestGenStage(
          { runId, kind: "build", config, seed: 42 },
          { stateStore: store, llm: failingLlm, budget },
        );
      } catch (err) {
        caught = err;
      }
      expect(isSkillBuilderError(caught)).toBe(true);
      if (isSkillBuilderError(caught)) {
        expect(caught.kind).toBe("INFRA_ERROR");
      }
    });

    it("rejects empty/binary skill dir, non-directory 01-sources, invalid seed/kind, and unvalidated LLM quality cases without rubric", async () => {
      const { store, runId, runDir, config } = await createRunFixture("eval");
      const skillDir = path.join(runDir, "skill");
      await mkdir(skillDir, { recursive: true });
      await writeFile(path.join(skillDir, "binary.bin"), Buffer.from([0, 1, 2, 3]));
      await writeFile(path.join(skillDir, "empty.md"), "   \n", "utf8");

      const { llm } = createFakeLlm({
        cases: makeGeneratedCases({ positive: 2, negative: 2, quality: 2 }),
      });
      const budget = new BudgetTracker(store, runId, config.budget);

      await expect(
        runTestGenStage({ runId, kind: "eval", config, seed: 42 }, { stateStore: store, llm, budget }),
      ).rejects.toThrowError(/no readable text files/);

      // Non-directory 01-sources
      const buildRun = await createRunFixture("build");
      await writeFile(path.join(buildRun.runDir, "01-sources"), "not a dir", "utf8");
      await expect(
        runTestGenStage(
          { runId: buildRun.runId, kind: "build", config: buildRun.config, seed: 42 },
          { stateStore: buildRun.store, llm, budget: new BudgetTracker(buildRun.store, buildRun.runId, buildRun.config.budget) },
        ),
      ).rejects.toThrowError(/Expected directory/);

      // Invalid seed
      await expect(
        runTestGenStage(
          { runId: buildRun.runId, kind: "build", config: buildRun.config, seed: 3.14 },
          { stateStore: buildRun.store, llm, budget },
        ),
      ).rejects.toThrowError(/Seed must be an integer/);

      // LLM returns quality case without rubric bypassing schema internally
      const validBuild = await createRunFixture("build");
      await mkdir(path.join(validBuild.runDir, "01-sources"), { recursive: true });
      await writeFile(path.join(validBuild.runDir, "01-sources", "doc.md"), "# Doc\nText.\n", "utf8");
      const badSchemaLlm: LlmProvider = {
        async generateStructured<T>() {
          return {
            data: {
              cases: [
                { kind: "trigger-positive", prompt: "pos" },
                { kind: "trigger-negative", prompt: "neg" },
                { kind: "quality", prompt: "qual" }, // missing rubric
              ],
            } as unknown as T,
            usage: { inputTokens: 10, outputTokens: 10, costUsd: null },
            modelUsed: "mock",
          };
        },
      };
      await expect(
        runTestGenStage(
          { runId: validBuild.runId, kind: "build", config: validBuild.config, seed: 42 },
          {
            stateStore: validBuild.store,
            llm: badSchemaLlm,
            budget: new BudgetTracker(validBuild.store, validBuild.runId, validBuild.config.budget),
          },
        ),
      ).rejects.toThrowError(/Invalid test-gen LLM output/);
    });
  });
});
