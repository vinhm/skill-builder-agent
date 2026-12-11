import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stringify as stringifyYaml } from "yaml";
import { SkillBuilderConfigSchema, type SkillBuilderConfig } from "../../../src/core/config/schema.js";
import { createError, isSkillBuilderError } from "../../../src/core/errors.js";
import { BudgetTracker, type BudgetLimits } from "../../../src/core/pipeline/budget-tracker.js";
import { StateStore } from "../../../src/core/pipeline/state-store.js";
import type {
  AgentRunnerAdapter,
  EvalEngine,
  EvalRunOptions,
  EvalRunOutput,
  LlmProvider,
  PipelineEvent,
  RunnerInput,
  RunnerOutput,
  SecretFinding,
} from "../../../src/core/ports/interfaces.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  EvalReportSchema,
  MetricsSchema,
  TriggerTraceSchema,
  type EvalCase,
  type EvalCaseResult,
  type EvalSuite,
  type TriggerTrace,
} from "../../../src/core/schemas/artifacts.js";
import { createSecretRedactor, type SecretRedactor } from "../../../src/core/security/secret-redactor.js";
import { runEvalStage, type EvalStageInput } from "../../../src/core/stages/eval.js";

const FAKE_ANTHROPIC_KEY = "sk-ant-api03-testsecretvalue1234567890abcdef";
const FAKE_NOTION_TOKEN = "ntn_1234567890abcdefghijklmnopqrstuvwxyzABCD";
const FAKE_GITHUB_PAT = "ghp_1234567890abcdefghijklmnopqrstuvwxyz";

async function snapshotDirChecksums(
  dirPath: string,
  baseDir: string = dirPath,
): Promise<Record<string, { readonly sha256: string; readonly bytes: number }>> {
  const { readdir } = await import("node:fs/promises");
  const entries = await readdir(dirPath, { withFileTypes: true });
  const result: Record<string, { readonly sha256: string; readonly bytes: number }> = {};
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = path.join(dirPath, entry.name);
    const relPath = path.relative(baseDir, fullPath).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      Object.assign(result, await snapshotDirChecksums(fullPath, baseDir));
    } else if (entry.isFile()) {
      const buf = await readFile(fullPath);
      result[relPath] = {
        sha256: createHash("sha256").update(buf).digest("hex"),
        bytes: buf.length,
      };
    }
  }
  return result;
}

function makeSuite(cases: readonly EvalCase[], seed = 42): EvalSuite {
  return {
    schema_version: ARTIFACT_SCHEMA_VERSION,
    seed,
    cases: [...cases],
  };
}

function defaultCases(): EvalCase[] {
  return [
    {
      id: "pos-1",
      set: "optimization",
      kind: "trigger-positive",
      prompt: "Build a release checklist",
      origin: "generated",
    },
    {
      id: "neg-1",
      set: "optimization",
      kind: "trigger-negative",
      prompt: "Explain TCP three-way handshake",
      origin: "generated",
    },
    {
      id: "qual-1",
      set: "holdout",
      kind: "quality",
      prompt: "Draft an incident runbook",
      rubric: "Must include severity, escalation, and rollback steps",
      origin: "user",
    },
  ];
}

function makeStubRunner(): AgentRunnerAdapter {
  return {
    name: "stub-claude",
    async preflight() {
      return { ok: true, problems: [] };
    },
    async runPrompt(input: RunnerInput): Promise<RunnerOutput> {
      return {
        finalText: `output for ${input.caseId}`,
        trace: {
          schema_version: ARTIFACT_SCHEMA_VERSION,
          caseId: input.caseId,
          arm: input.arm,
          activated: true,
          activationEvidence: "skill-tool",
          referencesRead: [],
          scriptsRun: [],
        },
        toolResults: [],
        usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.01 },
        transcriptJsonl: `{"caseId":"${input.caseId}"}\n`,
        timedOut: false,
        modelUsed: input.model ?? "claude-sonnet-4-5",
      };
    },
  };
}

function makeStubLlm(): LlmProvider {
  return {
    async generateStructured<T>(
      _promptName: Parameters<LlmProvider["generateStructured"]>[0],
      _vars: Readonly<Record<string, string>>,
      schema: Parameters<LlmProvider["generateStructured"]>[2],
    ) {
      const payload = schema.parse({ winner: "A", reason: "Clearer structure" }) as T;
      return {
        data: payload,
        usage: { inputTokens: 40, outputTokens: 20, costUsd: 0.005 },
        modelUsed: "claude-haiku-4-5",
      };
    },
  };
}

function makeRedactor(): SecretRedactor {
  return createSecretRedactor({
    async scan(text: string): Promise<readonly SecretFinding[]> {
      const findings: SecretFinding[] = [];
      let index = text.indexOf(FAKE_GITHUB_PAT);
      while (index !== -1) {
        findings.push({
          ruleId: "github-pat",
          startIndex: index,
          endIndex: index + FAKE_GITHUB_PAT.length,
        });
        index = text.indexOf(FAKE_GITHUB_PAT, index + FAKE_GITHUB_PAT.length);
      }
      return findings;
    },
  });
}

function makeCaseResult(c: EvalCase, overrides: Partial<EvalCaseResult> = {}): EvalCaseResult {
  return {
    caseId: c.id,
    set: c.set,
    kind: c.kind,
    origin: c.origin,
    activated: c.kind === "trigger-positive" || c.kind === "quality",
    qualityScore: c.kind === "quality" ? 1 : null,
    judgeReason: c.kind === "quality" ? "Met rubric" : null,
    timedOut: false,
    infraError: false,
    ...overrides,
  };
}

describe("EvalStage (runEvalStage)", () => {
  const tempDirs: string[] = [];

  async function createFixture(options: {
    readonly kind?: "build" | "eval";
    readonly config?: SkillBuilderConfig;
    readonly suite?: EvalSuite;
    readonly writeDefaultSuite?: boolean;
    readonly budgetLimits?: Partial<BudgetLimits>;
  } = {}) {
    const root = await mkdtemp(path.join(os.tmpdir(), "sba-eval-stage-"));
    tempDirs.push(root);

    const skillDir = path.join(root, "source-skill");
    await mkdir(path.join(skillDir, "references"), { recursive: true });
    await mkdir(path.join(skillDir, "scripts"), { recursive: true });
    await writeFile(
      path.join(skillDir, "SKILL.md"),
      "---\nname: sample-skill\ndescription: Helps draft release checklists\n---\n\n# Sample Skill\n",
      "utf8",
    );
    await writeFile(path.join(skillDir, "references", "guide.md"), "# Guide\nUse checklist.\n", "utf8");
    await writeFile(path.join(skillDir, "scripts", "check.sh"), "#!/bin/sh\necho ok\n", "utf8");

    const projectDir = path.join(root, "project");
    await mkdir(projectDir, { recursive: true });

    const config = options.config ?? SkillBuilderConfigSchema.parse({});
    const stateStore = new StateStore(projectDir);
    const manifest = await stateStore.createRun({
      kind: options.kind ?? "eval",
      config,
      cliVersions: { claude: "2.1.0" },
      gitSha: "abc1234",
      seed: config.eval.seed,
      model: config.runner.model ?? "claude-sonnet-4-5",
    });

    const suite = options.suite ?? makeSuite(defaultCases(), config.eval.seed);
    if (options.writeDefaultSuite !== false) {
      await stateStore.writeArtifactText(manifest.runId, "04-eval.suite.yaml", stringifyYaml(suite));
    }

    const limits: BudgetLimits = {
      maxAgentCalls: config.budget.maxAgentCalls,
      maxCostUsd: config.budget.maxCostUsd,
      maxTokens: config.budget.maxTokens,
      maxMinutes: config.budget.maxMinutes,
      ...options.budgetLimits,
    };
    const budget = new BudgetTracker(stateStore, manifest.runId, limits);

    return {
      root,
      skillDir,
      projectDir,
      config,
      stateStore,
      manifest,
      runId: manifest.runId,
      suite,
      budget,
    };
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  describe("CUJ 5 standalone evaluation invariants", () => {
    it("enforces all 5 CUJ 5 rules: kind='eval', non-mutating skill copy, unsplit set='all', iter-00 artifacts, and no optimize/package", async () => {
      const fixture = await createFixture({ kind: "build" });
      const beforeChecksums = await snapshotDirChecksums(fixture.skillDir);
      const beforeSkillStat = await stat(path.join(fixture.skillDir, "SKILL.md"));

      let receivedSkillDir = "";
      let receivedOpts: EvalRunOptions | undefined;
      let receivedSuiteCases: readonly EvalCase[] = [];

      const evalEngine: EvalEngine = {
        async runSuite(skillDir, suite, runner, llm, opts): Promise<EvalRunOutput> {
          receivedSkillDir = skillDir;
          receivedOpts = opts;
          receivedSuiteCases = suite.cases;

          // Simulate mutating the passed skillDir to prove original skillDir stays untouched
          await writeFile(path.join(skillDir, "MUTATED_BY_ENGINE.txt"), "dirty", "utf8");

          const traces: TriggerTrace[] = [];
          const transcripts: Record<string, string> = {};
          const caseResults: EvalCaseResult[] = [];

          for (const c of suite.cases) {
            const out = await runner.runPrompt({
              caseId: c.id,
              arm: "with-skill",
              prompt: c.prompt,
              skillDir,
              allowedTools: opts.allowedToolsWithSkill,
              timeoutMs: opts.timeoutMs,
            });
            traces.push(out.trace);
            transcripts[c.id] = out.transcriptJsonl;
            if (c.kind === "quality") {
              await llm.generateStructured(
                "judge-pairwise",
                { prompt: c.prompt, rubric: c.rubric, responseA: out.finalText, responseB: "base" },
                (await import("../../../src/core/schemas/llm-outputs.js")).JudgePairwiseOutputSchema,
              );
            }
            caseResults.push(makeCaseResult(c));
          }

          return {
            report: {
              schema_version: ARTIFACT_SCHEMA_VERSION,
              set: opts.set,
              harnessVersion: "claude 2.1.0",
              repeats: opts.repeats,
              triggerPrecision: 1,
              triggerRecall: 1,
              triggerF1: 1,
              qualityWinRate: 1,
              score: 1,
              passed: true,
              onlyGeneratedTests: false,
              userCasesSummary: { count: 1, triggerF1: null, qualityWinRate: 1 },
              cases: caseResults,
              tokenUsage: { input: 340, output: 170 },
              costUsd: 0.035,
            },
            traces,
            transcripts,
            infraErrorCount: 0,
            totalCaseCount: suite.cases.length,
          };
        },
      };

      const events: PipelineEvent[] = [];
      const input: EvalStageInput = {
        runId: fixture.runId,
        skillDir: fixture.skillDir,
        set: "optimization", // Must be forced to "all" in standalone CUJ 5 mode
        iterationIndex: 3, // Must be clamped to 0 (iter-00) in standalone CUJ 5 mode
        config: fixture.config,
        seed: 42,
        isStandaloneEval: true,
      };

      const report = await runEvalStage(input, {
        stateStore: fixture.stateStore,
        evalEngine,
        runner: makeStubRunner(),
        llm: makeStubLlm(),
        redactor: makeRedactor(),
        budget: fixture.budget,
        onEvent: (ev) => {
          events.push(ev);
        },
      });

      // Rule 1: manifest.kind === "eval"
      const manifest = await fixture.stateStore.readManifest(fixture.runId);
      expect(manifest.kind).toBe("eval");
      expect(manifest.state).toBe("PASSED");
      expect(manifest.currentStage).toBe("eval");

      // Rule 2: skillDir copied to runs/<runId>/skill/ and original skillDir untouched
      const expectedRunSkillDir = path.join(fixture.stateStore.getRunDir(fixture.runId), "skill");
      expect(path.resolve(receivedSkillDir)).toBe(path.resolve(expectedRunSkillDir));
      expect(await snapshotDirChecksums(fixture.skillDir)).toEqual(beforeChecksums);
      const afterSkillStat = await stat(path.join(fixture.skillDir, "SKILL.md"));
      expect(afterSkillStat.mtimeMs).toBe(beforeSkillStat.mtimeMs);

      // Rule 3: unsplit evaluation over ALL cases (both optimization and holdout)
      expect(receivedOpts?.set).toBe("all");
      expect(receivedSuiteCases.map((c) => c.id)).toEqual(["pos-1", "neg-1", "qual-1"]);
      expect(report.set).toBe("all");
      expect(report.passed).toBe(true);
      expect(report.onlyGeneratedTests).toBe(false);
      expect(report.userCasesSummary).toEqual({ count: 1, triggerF1: null, qualityWinRate: 1 });

      // Rule 4 & 5: required publish artifacts persisted at iter-00 + root, and no optimize/package artifacts
      const iterReport = await fixture.stateStore.readArtifactJson(
        fixture.runId,
        "iterations/iter-00/eval.report.json",
        EvalReportSchema,
      );
      const rootReport = await fixture.stateStore.readArtifactJson(
        fixture.runId,
        "eval.report.json",
        EvalReportSchema,
      );
      expect(iterReport).toEqual(report);
      expect(rootReport).toEqual(report);

      const traceRaw = await fixture.stateStore.readArtifactText(fixture.runId, "trigger-trace.json");
      const traceParsed = JSON.parse(traceRaw) as { schema_version: string; traces: unknown[] };
      expect(traceParsed.schema_version).toBe("1.0");
      expect(traceParsed.traces).toHaveLength(3);
      for (const t of traceParsed.traces) {
        expect(TriggerTraceSchema.safeParse(t).success).toBe(true);
      }

      const transcriptPos1 = await fixture.stateStore.readArtifactText(
        fixture.runId,
        "transcripts/pos-1.jsonl",
      );
      expect(transcriptPos1).toContain('"caseId":"pos-1"');

      // Ensure no iter-01/iter-03 or optimize/package artifacts exist
      await expect(
        stat(path.join(fixture.stateStore.getRunDir(fixture.runId), "iterations", "iter-03")),
      ).rejects.toThrow();
      await expect(
        stat(path.join(fixture.stateStore.getRunDir(fixture.runId), "optimize-history.json")),
      ).rejects.toThrow();

      // Verify PipelineEvents
      expect(events[0]?.type).toBe("stage-started");
      expect(events.filter((e) => e.type === "case-finished").map((e) => e.caseId)).toEqual([
        "pos-1",
        "neg-1",
        "qual-1",
      ]);
      expect(events[events.length - 1]).toMatchObject({
        type: "stage-finished",
        runId: fixture.runId,
        stage: "eval",
        iteration: 0,
        score: 1,
      });
    });

    it("enforces CUJ 5 invariants on resume even if caller passes isStandaloneEval=false when manifest.kind='eval'", async () => {
      const fixture = await createFixture({ kind: "eval" });
      const runSkillDir = path.join(fixture.stateStore.getRunDir(fixture.runId), "skill");
      await mkdir(runSkillDir, { recursive: true });
      await writeFile(path.join(runSkillDir, "SKILL.md"), "# Copied skill\n", "utf8");

      let seenSet: EvalRunOptions["set"] | undefined;
      const evalEngine: EvalEngine = {
        async runSuite(_skillDir, suite, _runner, _llm, opts): Promise<EvalRunOutput> {
          seenSet = opts.set;
          return {
            report: {
              schema_version: ARTIFACT_SCHEMA_VERSION,
              set: opts.set,
              harnessVersion: "claude 2.1.0",
              repeats: opts.repeats,
              triggerPrecision: 0,
              triggerRecall: 0,
              triggerF1: 0,
              qualityWinRate: 0,
              score: 0,
              passed: false,
              onlyGeneratedTests: false,
              userCasesSummary: null,
              cases: suite.cases.map((c) =>
                makeCaseResult(c, { activated: false, qualityScore: c.kind === "quality" ? 0 : null }),
              ),
              tokenUsage: { input: 10, output: 5 },
              costUsd: null,
            },
            traces: [],
            transcripts: {},
            infraErrorCount: 0,
            totalCaseCount: suite.cases.length,
          };
        },
      };

      const report = await runEvalStage(
        {
          runId: fixture.runId,
          skillDir: runSkillDir, // already pointing at run-scoped skill dir on resume
          set: "holdout",
          iterationIndex: 2,
          config: fixture.config,
          seed: 42,
          isStandaloneEval: false,
        },
        {
          stateStore: fixture.stateStore,
          evalEngine,
          runner: makeStubRunner(),
          llm: makeStubLlm(),
          redactor: makeRedactor(),
          budget: fixture.budget,
        },
      );

      expect(seenSet).toBe("all");
      expect(report.passed).toBe(false);
      const manifest = await fixture.stateStore.readManifest(fixture.runId);
      expect(manifest.kind).toBe("eval");
      expect(manifest.state).toBe("FAILED");
      await expect(
        fixture.stateStore.readArtifactJson(
          fixture.runId,
          "iterations/iter-00/eval.report.json",
          EvalReportSchema,
        ),
      ).resolves.toEqual(report);
    });
  });

  describe("build-mode scoped evaluation", () => {
    it("evaluates only holdout cases and writes holdout.report.json without changing manifest.kind or state", async () => {
      const cases: EvalCase[] = [
        { id: "opt-pos", set: "optimization", kind: "trigger-positive", prompt: "p1", origin: "generated" },
        { id: "opt-neg", set: "optimization", kind: "trigger-negative", prompt: "n1", origin: "generated" },
        { id: "hold-pos", set: "holdout", kind: "trigger-positive", prompt: "p2", origin: "generated" },
        { id: "hold-neg", set: "holdout", kind: "trigger-negative", prompt: "n2", origin: "generated" },
        {
          id: "hold-qual",
          set: "holdout",
          kind: "quality",
          prompt: "q2",
          rubric: "Accurate",
          origin: "generated",
        },
      ];
      const fixture = await createFixture({ kind: "build", suite: makeSuite(cases) });

      let evaluatedIds: string[] = [];
      let receivedSkillDir = "";
      const evalEngine: EvalEngine = {
        async runSuite(skillDir, suite, _runner, _llm, opts): Promise<EvalRunOutput> {
          receivedSkillDir = skillDir;
          evaluatedIds = suite.cases.map((c) => c.id);
          return {
            report: {
              schema_version: ARTIFACT_SCHEMA_VERSION,
              set: opts.set,
              harnessVersion: "claude 2.1.0",
              repeats: opts.repeats,
              triggerPrecision: 1,
              triggerRecall: 1,
              triggerF1: 1,
              qualityWinRate: 1,
              score: 1,
              passed: true,
              onlyGeneratedTests: true,
              userCasesSummary: null,
              cases: suite.cases.map((c) => makeCaseResult(c)),
              tokenUsage: { input: 200, output: 100 },
              costUsd: 0.02,
            },
            traces: [],
            transcripts: {},
            infraErrorCount: 0,
            totalCaseCount: suite.cases.length,
          };
        },
      };

      const report = await runEvalStage(
        {
          runId: fixture.runId,
          skillDir: fixture.skillDir,
          set: "holdout",
          iterationIndex: 2,
          config: fixture.config,
          seed: 42,
          isStandaloneEval: false,
        },
        {
          stateStore: fixture.stateStore,
          evalEngine,
          runner: makeStubRunner(),
          llm: makeStubLlm(),
          redactor: makeRedactor(),
          budget: fixture.budget,
        },
      );

      expect(path.resolve(receivedSkillDir)).toBe(path.resolve(fixture.skillDir));
      expect(evaluatedIds).toEqual(["hold-pos", "hold-neg", "hold-qual"]);
      expect(report.set).toBe("holdout");
      expect(report.onlyGeneratedTests).toBe(true);

      const manifest = await fixture.stateStore.readManifest(fixture.runId);
      expect(manifest.kind).toBe("build");
      expect(manifest.state).toBe("RUNNING");

      await expect(
        fixture.stateStore.readArtifactJson(fixture.runId, "holdout.report.json", EvalReportSchema),
      ).resolves.toEqual(report);
      await expect(
        fixture.stateStore.readArtifactJson(
          fixture.runId,
          "iterations/iter-02/eval.report.json",
          EvalReportSchema,
        ),
      ).resolves.toEqual(report);
    });
  });

  describe("secret redaction across transcripts, traces, and reports", () => {
    it("redacts secrets in transcripts, trigger traces, and judge reasons before atomic persistence", async () => {
      const fixture = await createFixture({ kind: "eval" });
      const evalEngine: EvalEngine = {
        async runSuite(_skillDir, suite, _runner, _llm, opts): Promise<EvalRunOutput> {
          return {
            report: {
              schema_version: ARTIFACT_SCHEMA_VERSION,
              set: opts.set,
              harnessVersion: `claude 2.1.0 (${FAKE_ANTHROPIC_KEY})`,
              repeats: opts.repeats,
              triggerPrecision: 1,
              triggerRecall: 1,
              triggerF1: 1,
              qualityWinRate: 1,
              score: 1,
              passed: true,
              onlyGeneratedTests: false,
              userCasesSummary: null,
              cases: suite.cases.map((c) =>
                makeCaseResult(c, {
                  judgeReason: c.kind === "quality" ? `Included token ${FAKE_NOTION_TOKEN}` : null,
                }),
              ),
              tokenUsage: { input: 50, output: 25 },
              costUsd: 0.01,
            },
            traces: [
              {
                schema_version: ARTIFACT_SCHEMA_VERSION,
                caseId: "pos-1",
                arm: "with-skill",
                activated: true,
                activationEvidence: "skill-tool",
                referencesRead: [`references/${FAKE_GITHUB_PAT}.md`],
                scriptsRun: [`scripts/${FAKE_ANTHROPIC_KEY}.sh`],
              },
            ],
            transcripts: {
              "pos-1": `{"token":"${FAKE_ANTHROPIC_KEY}","gh":"${FAKE_GITHUB_PAT}"}\n`,
              "qual-1/with-skill": `{"notion":"${FAKE_NOTION_TOKEN}"}\n`,
            },
            infraErrorCount: 0,
            totalCaseCount: suite.cases.length,
          };
        },
      };

      const report = await runEvalStage(
        {
          runId: fixture.runId,
          skillDir: fixture.skillDir,
          set: "all",
          iterationIndex: 0,
          config: fixture.config,
          seed: 42,
          isStandaloneEval: true,
        },
        {
          stateStore: fixture.stateStore,
          evalEngine,
          runner: makeStubRunner(),
          llm: makeStubLlm(),
          redactor: makeRedactor(),
          budget: fixture.budget,
        },
      );

      expect(report.harnessVersion).not.toContain(FAKE_ANTHROPIC_KEY);
      expect(report.harnessVersion).toContain("[REDACTED:anthropic-api-key]");
      const qualCase = report.cases.find((c) => c.caseId === "qual-1");
      expect(qualCase?.judgeReason).toContain("[REDACTED:notion-token]");
      expect(qualCase?.judgeReason).not.toContain(FAKE_NOTION_TOKEN);

      const persistedReportText = await fixture.stateStore.readArtifactText(
        fixture.runId,
        "eval.report.json",
      );
      expect(persistedReportText).not.toContain(FAKE_NOTION_TOKEN);
      expect(persistedReportText).not.toContain(FAKE_ANTHROPIC_KEY);

      const persistedTraceText = await fixture.stateStore.readArtifactText(
        fixture.runId,
        "trigger-trace.json",
      );
      expect(persistedTraceText).not.toContain(FAKE_GITHUB_PAT);
      expect(persistedTraceText).not.toContain(FAKE_ANTHROPIC_KEY);
      expect(persistedTraceText).toContain("[REDACTED:github-pat]");
      expect(persistedTraceText).toContain("[REDACTED:anthropic-api-key]");

      const posTranscript = await fixture.stateStore.readArtifactText(
        fixture.runId,
        "transcripts/pos-1.jsonl",
      );
      expect(posTranscript).not.toContain(FAKE_ANTHROPIC_KEY);
      expect(posTranscript).not.toContain(FAKE_GITHUB_PAT);
      expect(posTranscript).toContain("[REDACTED:anthropic-api-key]");
      expect(posTranscript).toContain("[REDACTED:github-pat]");

      const qualTranscript = await fixture.stateStore.readArtifactText(
        fixture.runId,
        "transcripts/qual-1_with-skill.jsonl",
      );
      expect(qualTranscript).not.toContain(FAKE_NOTION_TOKEN);
      expect(qualTranscript).toContain("[REDACTED:notion-token]");
    });
  });

  describe("infrastructure error threshold (both > 10% AND >= 2)", () => {
    function buildSizedCases(total: number): EvalCase[] {
      const cases: EvalCase[] = [
        { id: "pos-1", set: "optimization", kind: "trigger-positive", prompt: "pos", origin: "generated" },
        { id: "neg-1", set: "optimization", kind: "trigger-negative", prompt: "neg", origin: "generated" },
      ];
      for (let i = 2; i < total; i += 1) {
        cases.push({
          id: `qual-${i}`,
          set: "holdout",
          kind: "quality",
          prompt: `q-${i}`,
          rubric: "good",
          origin: "generated",
        });
      }
      return cases;
    }

    it("allows 1 infra error out of 2 cases (50% > 10%, but count < 2)", async () => {
      const cases = buildSizedCases(2);
      const fixture = await createFixture({ kind: "eval", suite: makeSuite(cases) });
      const evalEngine: EvalEngine = {
        async runSuite(_skillDir, suite, _runner, _llm, opts): Promise<EvalRunOutput> {
          return {
            report: {
              schema_version: ARTIFACT_SCHEMA_VERSION,
              set: opts.set,
              harnessVersion: "claude 2.1.0",
              repeats: opts.repeats,
              triggerPrecision: 1,
              triggerRecall: 1,
              triggerF1: 1,
              qualityWinRate: 0,
              score: 0.5,
              passed: false,
              onlyGeneratedTests: true,
              userCasesSummary: null,
              cases: suite.cases.map((c, idx) => makeCaseResult(c, { infraError: idx === 0 })),
              tokenUsage: { input: 10, output: 5 },
              costUsd: null,
            },
            traces: [],
            transcripts: {},
            infraErrorCount: 1,
            totalCaseCount: 2,
          };
        },
      };

      const report = await runEvalStage(
        {
          runId: fixture.runId,
          skillDir: fixture.skillDir,
          set: "all",
          iterationIndex: 0,
          config: fixture.config,
          seed: 42,
          isStandaloneEval: true,
        },
        {
          stateStore: fixture.stateStore,
          evalEngine,
          runner: makeStubRunner(),
          llm: makeStubLlm(),
          redactor: makeRedactor(),
          budget: fixture.budget,
        },
      );
      expect(report.cases).toHaveLength(2);
    });

    it("allows 2 infra errors out of 20 cases (count >= 2, but rate = 10% is not > 10%)", async () => {
      const cases = buildSizedCases(20);
      const fixture = await createFixture({ kind: "eval", suite: makeSuite(cases) });
      const evalEngine: EvalEngine = {
        async runSuite(_skillDir, suite, _runner, _llm, opts): Promise<EvalRunOutput> {
          return {
            report: {
              schema_version: ARTIFACT_SCHEMA_VERSION,
              set: opts.set,
              harnessVersion: "claude 2.1.0",
              repeats: opts.repeats,
              triggerPrecision: 1,
              triggerRecall: 1,
              triggerF1: 1,
              qualityWinRate: 1,
              score: 1,
              passed: true,
              onlyGeneratedTests: true,
              userCasesSummary: null,
              cases: suite.cases.map((c, idx) => makeCaseResult(c, { infraError: idx < 2 })),
              tokenUsage: { input: 100, output: 50 },
              costUsd: null,
            },
            traces: [],
            transcripts: {},
            infraErrorCount: 2,
            totalCaseCount: 20,
          };
        },
      };

      const report = await runEvalStage(
        {
          runId: fixture.runId,
          skillDir: fixture.skillDir,
          set: "all",
          iterationIndex: 0,
          config: fixture.config,
          seed: 42,
          isStandaloneEval: true,
        },
        {
          stateStore: fixture.stateStore,
          evalEngine,
          runner: makeStubRunner(),
          llm: makeStubLlm(),
          redactor: makeRedactor(),
          budget: fixture.budget,
        },
      );
      expect(report.cases).toHaveLength(20);
    });

    it("throws INFRA_ERROR, saves redacted partial traces/transcripts, and marks manifest ABORTED when rate > 10% AND count >= 2", async () => {
      const cases = buildSizedCases(10);
      const fixture = await createFixture({ kind: "eval", suite: makeSuite(cases) });
      const evalEngine: EvalEngine = {
        async runSuite(_skillDir, suite, _runner, _llm, opts): Promise<EvalRunOutput> {
          return {
            report: {
              schema_version: ARTIFACT_SCHEMA_VERSION,
              set: opts.set,
              harnessVersion: "claude 2.1.0",
              repeats: opts.repeats,
              triggerPrecision: 1,
              triggerRecall: 1,
              triggerF1: 1,
              qualityWinRate: 1,
              score: 1,
              passed: true,
              onlyGeneratedTests: true,
              userCasesSummary: null,
              cases: suite.cases.map((c, idx) => makeCaseResult(c, { infraError: idx < 2 })),
              tokenUsage: { input: 20, output: 10 },
              costUsd: null,
            },
            traces: [
              {
                schema_version: ARTIFACT_SCHEMA_VERSION,
                caseId: "pos-1",
                arm: "with-skill",
                activated: false,
                activationEvidence: null,
                referencesRead: [],
                scriptsRun: [],
              },
            ],
            transcripts: {
              "pos-1": `{"error":"${FAKE_ANTHROPIC_KEY}"}\n`,
            },
            infraErrorCount: 2,
            totalCaseCount: 10,
          };
        },
      };

      expect.assertions(5);
      try {
        await runEvalStage(
          {
            runId: fixture.runId,
            skillDir: fixture.skillDir,
            set: "all",
            iterationIndex: 0,
            config: fixture.config,
            seed: 42,
            isStandaloneEval: true,
          },
          {
            stateStore: fixture.stateStore,
            evalEngine,
            runner: makeStubRunner(),
            llm: makeStubLlm(),
            redactor: makeRedactor(),
            budget: fixture.budget,
          },
        );
      } catch (err) {
        expect(isSkillBuilderError(err)).toBe(true);
        if (isSkillBuilderError(err)) {
          expect(err.kind).toBe("INFRA_ERROR");
        }
      }

      const manifest = await fixture.stateStore.readManifest(fixture.runId);
      expect(manifest.state).toBe("ABORTED");

      const savedTranscript = await fixture.stateStore.readArtifactText(
        fixture.runId,
        "transcripts/pos-1.jsonl",
      );
      expect(savedTranscript).toContain("[REDACTED:anthropic-api-key]");
      expect(savedTranscript).not.toContain(FAKE_ANTHROPIC_KEY);
    });
  });

  describe("suite loading, validation, and budget enforcement", () => {
    it("throws CONFIG_INVALID before invoking EvalEngine when trigger-negative is missing", async () => {
      const cases: EvalCase[] = [
        { id: "pos-1", set: "optimization", kind: "trigger-positive", prompt: "p1", origin: "generated" },
      ];
      const fixture = await createFixture({ kind: "eval", suite: makeSuite(cases) });
      const runSuiteSpy = vi.fn<EvalEngine["runSuite"]>();

      expect.assertions(4);
      try {
        await runEvalStage(
          {
            runId: fixture.runId,
            skillDir: fixture.skillDir,
            set: "all",
            iterationIndex: 0,
            config: fixture.config,
            seed: 42,
            isStandaloneEval: true,
          },
          {
            stateStore: fixture.stateStore,
            evalEngine: { runSuite: runSuiteSpy },
            runner: makeStubRunner(),
            llm: makeStubLlm(),
            redactor: makeRedactor(),
            budget: fixture.budget,
          },
        );
      } catch (err) {
        expect(isSkillBuilderError(err)).toBe(true);
        if (isSkillBuilderError(err)) {
          expect(err.kind).toBe("CONFIG_INVALID");
        }
      }

      expect(runSuiteSpy).not.toHaveBeenCalled();
      const manifest = await fixture.stateStore.readManifest(fixture.runId);
      expect(manifest.state).toBe("ABORTED");
    });

    it("loads an external suitePath and throws SCHEMA_MISMATCH on missing or invalid suite", async () => {
      const fixture = await createFixture({ kind: "eval", writeDefaultSuite: false });
      const externalSuitePath = path.join(fixture.root, "custom-suite.yaml");
      await writeFile(externalSuitePath, stringifyYaml(fixture.suite), "utf8");

      const evalEngine: EvalEngine = {
        async runSuite(_skillDir, suite, _runner, _llm, opts): Promise<EvalRunOutput> {
          return {
            report: {
              schema_version: ARTIFACT_SCHEMA_VERSION,
              set: opts.set,
              harnessVersion: "claude 2.1.0",
              repeats: opts.repeats,
              triggerPrecision: 1,
              triggerRecall: 1,
              triggerF1: 1,
              qualityWinRate: 1,
              score: 1,
              passed: true,
              onlyGeneratedTests: false,
              userCasesSummary: null,
              cases: suite.cases.map((c) => makeCaseResult(c)),
              tokenUsage: { input: 30, output: 15 },
              costUsd: 0.002,
            },
            traces: [],
            transcripts: {},
            infraErrorCount: 0,
            totalCaseCount: suite.cases.length,
          };
        },
      };

      const report = await runEvalStage(
        {
          runId: fixture.runId,
          skillDir: fixture.skillDir,
          suitePath: externalSuitePath,
          set: "all",
          iterationIndex: 0,
          config: fixture.config,
          seed: 42,
          isStandaloneEval: true,
        },
        {
          stateStore: fixture.stateStore,
          evalEngine,
          runner: makeStubRunner(),
          llm: makeStubLlm(),
          redactor: makeRedactor(),
          budget: fixture.budget,
        },
      );
      expect(report.cases).toHaveLength(3);

      // Missing external suite -> SCHEMA_MISMATCH
      await expect(
        runEvalStage(
          {
            runId: fixture.runId,
            skillDir: fixture.skillDir,
            suitePath: path.join(fixture.root, "does-not-exist.yaml"),
            set: "all",
            iterationIndex: 0,
            config: fixture.config,
            seed: 42,
            isStandaloneEval: true,
          },
          {
            stateStore: fixture.stateStore,
            evalEngine,
            runner: makeStubRunner(),
            llm: makeStubLlm(),
            redactor: makeRedactor(),
            budget: fixture.budget,
          },
        ),
      ).rejects.toMatchObject({ kind: "SCHEMA_MISMATCH" });
    });

    it("throws BUDGET_EXCEEDED and updates manifest state when agent call budget is exhausted", async () => {
      const fixture = await createFixture({
        kind: "eval",
        budgetLimits: { maxAgentCalls: 1 },
      });

      const evalEngine: EvalEngine = {
        async runSuite(skillDir, suite, runner, _llm, opts): Promise<EvalRunOutput> {
          for (const c of suite.cases) {
            await runner.runPrompt({
              caseId: c.id,
              arm: "with-skill",
              prompt: c.prompt,
              skillDir,
              allowedTools: opts.allowedToolsWithSkill,
              timeoutMs: opts.timeoutMs,
            });
          }
          throw createError("INFRA_ERROR", "unreachable");
        },
      };

      expect.assertions(4);
      try {
        await runEvalStage(
          {
            runId: fixture.runId,
            skillDir: fixture.skillDir,
            set: "all",
            iterationIndex: 0,
            config: fixture.config,
            seed: 42,
            isStandaloneEval: true,
          },
          {
            stateStore: fixture.stateStore,
            evalEngine,
            runner: makeStubRunner(),
            llm: makeStubLlm(),
            redactor: makeRedactor(),
            budget: fixture.budget,
          },
        );
      } catch (err) {
        expect(isSkillBuilderError(err)).toBe(true);
        if (isSkillBuilderError(err)) {
          expect(err.kind).toBe("BUDGET_EXCEEDED");
        }
      }

      const manifest = await fixture.stateStore.readManifest(fixture.runId);
      expect(manifest.state).toBe("BUDGET_EXCEEDED");

      const metrics = await fixture.stateStore.readArtifactJson(
        fixture.runId,
        "metrics.json",
        MetricsSchema,
      );
      expect(metrics.agentCalls).toBe(1);
    });

    it("throws VALIDATION_ERROR when skillDir does not exist or is not a directory, or iterationIndex is invalid", async () => {
      const fixture = await createFixture({ kind: "eval" });
      const unusedEngine: EvalEngine = {
        async runSuite() {
          throw new Error("should not run");
        },
      };
      const baseDeps = {
        stateStore: fixture.stateStore,
        evalEngine: unusedEngine,
        runner: makeStubRunner(),
        llm: makeStubLlm(),
        redactor: makeRedactor(),
        budget: fixture.budget,
      };

      await expect(
        runEvalStage(
          {
            runId: fixture.runId,
            skillDir: path.join(fixture.root, "missing-skill-dir"),
            set: "all",
            iterationIndex: 0,
            config: fixture.config,
            seed: 42,
            isStandaloneEval: true,
          },
          baseDeps,
        ),
      ).rejects.toMatchObject({ kind: "VALIDATION_ERROR" });

      const filePath = path.join(fixture.root, "not-a-dir.txt");
      await writeFile(filePath, "hello", "utf8");
      await expect(
        runEvalStage(
          {
            runId: fixture.runId,
            skillDir: filePath,
            set: "all",
            iterationIndex: 0,
            config: fixture.config,
            seed: 42,
            isStandaloneEval: true,
          },
          baseDeps,
        ),
      ).rejects.toMatchObject({ kind: "VALIDATION_ERROR" });

      await expect(
        runEvalStage(
          {
            runId: fixture.runId,
            skillDir: fixture.skillDir,
            set: "all",
            iterationIndex: -1,
            config: fixture.config,
            seed: 42,
            isStandaloneEval: true,
          },
          baseDeps,
        ),
      ).rejects.toMatchObject({ kind: "VALIDATION_ERROR" });
    });

    it("handles run-relative suitePath, malformed YAML, schema mismatch, runner models, optimization set, and unexpected engine errors", async () => {
      const configWithModels = SkillBuilderConfigSchema.parse({
        runner: { model: "claude-sonnet-4-5", judgeModel: "claude-opus-4-5" },
      });
      const fixture = await createFixture({ kind: "build", config: configWithModels });

      // Run-relative suitePath inside run directory
      await fixture.stateStore.writeArtifactText(
        fixture.runId,
        "custom/suite.yaml",
        stringifyYaml(fixture.suite),
      );

      let capturedOpts: EvalRunOptions | undefined;
      let preflightOk = false;
      const evalEngine: EvalEngine = {
        async runSuite(_skillDir, suite, runner, _llm, opts): Promise<EvalRunOutput> {
          capturedOpts = opts;
          preflightOk = (await runner.preflight()).ok;
          return {
            report: {
              schema_version: ARTIFACT_SCHEMA_VERSION,
              set: opts.set,
              harnessVersion: "claude 2.1.0",
              repeats: opts.repeats,
              triggerPrecision: 1,
              triggerRecall: 1,
              triggerF1: 1,
              qualityWinRate: 0,
              score: 0.5,
              passed: false,
              onlyGeneratedTests: true,
              userCasesSummary: null,
              cases: suite.cases.map((c) => makeCaseResult(c)),
              tokenUsage: { input: 0, output: 0 },
              costUsd: null,
            },
            traces: [],
            transcripts: {
              "pos-1.jsonl": '{"ok":true}\n',
              "...": '{"fallback":true}\n',
            },
            infraErrorCount: 0,
            totalCaseCount: 0,
          };
        },
      };

      const optReport = await runEvalStage(
        {
          runId: fixture.runId,
          skillDir: fixture.skillDir,
          suitePath: "custom/suite.yaml",
          set: "optimization",
          iterationIndex: 1,
          config: configWithModels,
          seed: 42,
          isStandaloneEval: false,
        },
        {
          stateStore: fixture.stateStore,
          evalEngine,
          runner: makeStubRunner(),
          llm: makeStubLlm(),
          redactor: makeRedactor(),
          budget: fixture.budget,
        },
      );

      expect(preflightOk).toBe(true);
      expect(capturedOpts?.model).toBe("claude-sonnet-4-5");
      expect(capturedOpts?.judgeModel).toBe("claude-opus-4-5");
      expect(capturedOpts?.allowedToolsNoSkill).not.toContain("Skill");
      expect(optReport.set).toBe("optimization");
      await expect(
        fixture.stateStore.readArtifactText(fixture.runId, "transcripts/pos-1.jsonl"),
      ).resolves.toContain('"ok":true');
      await expect(
        fixture.stateStore.readArtifactText(fixture.runId, "transcripts/transcript.jsonl"),
      ).resolves.toContain('"fallback":true');
      await expect(
        stat(path.join(fixture.stateStore.getRunDir(fixture.runId), "holdout.report.json")),
      ).rejects.toThrow();

      // Malformed YAML suite
      const badYamlPath = path.join(fixture.root, "bad-yaml.yaml");
      await writeFile(badYamlPath, "cases:\n  - [unclosed", "utf8");
      await expect(
        runEvalStage(
          {
            runId: fixture.runId,
            skillDir: fixture.skillDir,
            suitePath: badYamlPath,
            set: "optimization",
            iterationIndex: 1,
            config: configWithModels,
            seed: 42,
            isStandaloneEval: false,
          },
          {
            stateStore: fixture.stateStore,
            evalEngine,
            runner: makeStubRunner(),
            llm: makeStubLlm(),
            redactor: makeRedactor(),
            budget: fixture.budget,
          },
        ),
      ).rejects.toMatchObject({ kind: "SCHEMA_MISMATCH" });

      // Wrong schema_version in suite
      const badSchemaPath = path.join(fixture.root, "bad-schema.yaml");
      await writeFile(
        badSchemaPath,
        stringifyYaml({ ...fixture.suite, schema_version: "2.0" }),
        "utf8",
      );
      await expect(
        runEvalStage(
          {
            runId: fixture.runId,
            skillDir: fixture.skillDir,
            suitePath: badSchemaPath,
            set: "optimization",
            iterationIndex: 1,
            config: configWithModels,
            seed: 42,
            isStandaloneEval: false,
          },
          {
            stateStore: fixture.stateStore,
            evalEngine,
            runner: makeStubRunner(),
            llm: makeStubLlm(),
            redactor: makeRedactor(),
            budget: fixture.budget,
          },
        ),
      ).rejects.toMatchObject({ kind: "SCHEMA_MISMATCH" });

      // Unexpected non-SkillBuilderError thrown by EvalEngine -> wrapped as INFRA_ERROR + ABORTED
      await expect(
        runEvalStage(
          {
            runId: fixture.runId,
            skillDir: fixture.skillDir,
            set: "optimization",
            iterationIndex: 1,
            config: configWithModels,
            seed: 42,
            isStandaloneEval: false,
          },
          {
            stateStore: fixture.stateStore,
            evalEngine: {
              async runSuite() {
                throw new Error("unexpected engine crash");
              },
            },
            runner: makeStubRunner(),
            llm: makeStubLlm(),
            redactor: makeRedactor(),
            budget: fixture.budget,
          },
        ),
      ).rejects.toMatchObject({ kind: "INFRA_ERROR" });

      const manifestAfterCrash = await fixture.stateStore.readManifest(fixture.runId);
      expect(manifestAfterCrash.state).toBe("ABORTED");
    });
  });
});
