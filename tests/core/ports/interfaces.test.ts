import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import type { PromptName as RegistryPromptName } from "../../../src/core/prompts/registry.js";
import * as portsModule from "../../../src/core/ports/interfaces.js";
import type {
  AgentRunnerAdapter,
  EvalEngine,
  EvalRunOptions,
  EvalRunOutput,
  ImpactConfirmer,
  ImpactSummary,
  IngestResult,
  LlmGenerateOptions,
  LlmProvider,
  LlmStructuredResult,
  PipelineEvent,
  PipelineEventType,
  PreflightStatus,
  PromptName as PortsPromptName,
  RunnerInput,
  RunnerOutput,
  SecretFinding,
  SecretScanner,
  SkillAuthor,
  SkillRegistry,
  SourceConnector,
  TokenUsage,
  ToolCallResult,
} from "../../../src/core/ports/interfaces.js";
import type {
  EvalReport,
  EvalSuite,
  RegistryCache,
  SkillManifest,
  TriggerTrace,
} from "../../../src/core/schemas/artifacts.js";

describe("Core hexagonal ports and pipeline event contracts", () => {
  it("re-exports canonical PromptName from prompts/registry without duplicate definition", () => {
    expect(portsModule).toBeTypeOf("object");
    expectTypeOf<PortsPromptName>().toEqualTypeOf<RegistryPromptName>();
  });

  it("defines SecretScanner, LlmProvider, AgentRunnerAdapter, and EvalEngine contracts", async () => {
    const scanner: SecretScanner = {
      async scan(text: string): Promise<readonly SecretFinding[]> {
        return text.includes("secret")
          ? [{ ruleId: "test-rule", startIndex: 0, endIndex: 6 }]
          : [];
      },
    };

    const findings = await scanner.scan("secret-token");
    expect(findings).toHaveLength(1);
    expect(findings[0]?.ruleId).toBe("test-rule");

    const sampleSchema = z.object({ ok: z.boolean() });
    const llm: LlmProvider = {
      async generateStructured<T>(
        promptName: PortsPromptName,
        vars: Readonly<Record<string, string>>,
        schema: z.ZodType<T>,
        opts?: LlmGenerateOptions,
      ): Promise<LlmStructuredResult<T>> {
        expect(promptName).toBe("design");
        expect(Object.keys(vars).length).toBeGreaterThan(0);
        const parsed = schema.parse({ ok: true });
        return {
          data: parsed,
          usage: { inputTokens: 10, outputTokens: 5, costUsd: null },
          modelUsed: opts?.model ?? "claude-sonnet-4-6",
        };
      },
    };

    const llmResult = await llm.generateStructured(
      "design",
      { requirements: "req", sources: "src" },
      sampleSchema,
      { model: "claude-opus-4-6", timeoutMs: 30_000 },
    );
    expect(llmResult.data.ok).toBe(true);
    expect(llmResult.modelUsed).toBe("claude-opus-4-6");

    const preflightOk: PreflightStatus = { ok: true, problems: [] };
    const toolResult: ToolCallResult = {
      tool: "Read",
      input: { file_path: "SKILL.md" },
      output: "# Skill",
    };
    const trace: TriggerTrace = {
      schema_version: "1.0",
      caseId: "case-1",
      arm: "with-skill",
      activated: true,
      activationEvidence: "skill-tool",
      referencesRead: [],
      scriptsRun: [],
    };
    const usage: TokenUsage = { inputTokens: 100, outputTokens: 50, costUsd: 0.01 };

    const runnerInput: RunnerInput = {
      caseId: "case-1",
      arm: "with-skill",
      prompt: "Run task",
      skillDir: "/tmp/skill",
      allowedTools: ["Skill", "Read"],
      timeoutMs: 60_000,
      model: "claude-sonnet-4-6",
      workspaceDir: "/tmp/workspace",
      extraArgs: ["--disallowedTools", "Bash"],
    };

    const runner: AgentRunnerAdapter = {
      name: "mock-claude",
      async preflight(): Promise<PreflightStatus> {
        return preflightOk;
      },
      async runPrompt(input: RunnerInput): Promise<RunnerOutput> {
        return {
          finalText: `done:${input.caseId}`,
          trace,
          toolResults: [toolResult],
          usage,
          transcriptJsonl: "{}",
          timedOut: false,
          modelUsed: input.model ?? "claude-sonnet-4-6",
        };
      },
    };

    expect((await runner.preflight()).ok).toBe(true);
    const runnerOut = await runner.runPrompt(runnerInput);
    expect(runnerOut.finalText).toBe("done:case-1");
    expect(runnerOut.trace.activated).toBe(true);
    expect(runnerOut.toolResults[0]?.tool).toBe("Read");

    const evalOpts: EvalRunOptions = {
      runId: "20261211-120000-abcdef",
      set: "optimization",
      repeats: 1,
      concurrency: 2,
      seed: 42,
      model: "claude-sonnet-4-6",
      judgeModel: "claude-opus-4-6",
      passThreshold: 0.7,
      allowedToolsWithSkill: ["Skill", "Read"],
      allowedToolsNoSkill: ["Read"],
      timeoutMs: 60_000,
    };

    const evalEngine: EvalEngine = {
      async runSuite(
        skillDir: string,
        suite: EvalSuite,
        suiteRunner: AgentRunnerAdapter,
        suiteLlm: LlmProvider,
        opts: EvalRunOptions,
      ): Promise<EvalRunOutput> {
        expect(skillDir).toBe("/tmp/skill");
        expect(suite.seed).toBe(42);
        expect(suiteRunner.name).toBe("mock-claude");
        expect(typeof suiteLlm.generateStructured).toBe("function");
        const report: EvalReport = {
          schema_version: "1.0",
          set: opts.set,
          harnessVersion: "0.1.0",
          repeats: 1,
          triggerPrecision: 1,
          triggerRecall: 1,
          triggerF1: 1,
          qualityWinRate: 1,
          score: 1,
          passed: true,
          onlyGeneratedTests: true,
          userCasesSummary: null,
          cases: [],
          tokenUsage: { input: 100, output: 50 },
          costUsd: 0.01,
        };
        return {
          report,
          traces: [trace],
          transcripts: { "case-1": "{}" },
          infraErrorCount: 0,
          totalCaseCount: 1,
        };
      },
    };

    const suite: EvalSuite = { schema_version: "1.0", seed: 42, cases: [] };
    const evalOut = await evalEngine.runSuite("/tmp/skill", suite, runner, llm, evalOpts);
    expect(evalOut.report.passed).toBe(true);
    expect(evalOut.infraErrorCount).toBe(0);
  });

  it("defines SourceConnector, ImpactConfirmer, SkillAuthor, and SkillRegistry contracts", async () => {
    const connector: SourceConnector = {
      canHandle: (uri: string) => uri.startsWith("file://"),
      async preflight(): Promise<PreflightStatus> {
        return { ok: true, problems: [] };
      },
      async ingest(uri: string, options: { readonly maxInputTokens: number }): Promise<IngestResult> {
        return {
          items: [
            {
              id: "src-1",
              uri,
              title: "Doc",
              markdown: "# Doc",
              tokenCount: Math.min(10, options.maxInputTokens),
              redactedCount: 0,
              provenance: { kind: "file" },
            },
          ],
          droppedItems: [],
        };
      },
    };

    expect(connector.canHandle("file:///docs/guide.md")).toBe(true);
    const ingested = await connector.ingest("file:///docs/guide.md", { maxInputTokens: 1000 });
    expect(ingested.items).toHaveLength(1);

    const summary: ImpactSummary = {
      allowedTools: ["Skill", "Read"],
      scriptFiles: [{ path: "scripts/check.sh", aiGenerated: true }],
      workspaceRoot: "/tmp/ws",
      estimatedAgentCalls: 12,
      estimatedCostUsd: 0.5,
    };
    const confirmer: ImpactConfirmer = {
      async confirm(s: ImpactSummary): Promise<boolean> {
        return s.estimatedAgentCalls > 0;
      },
    };
    expect(await confirmer.confirm(summary)).toBe(true);

    const author: SkillAuthor = {
      skillCreatorVersion: "1.2.3",
      async draft(input) {
        return {
          skillDir: input.targetSkillDir,
          usage: { inputTokens: 10, outputTokens: 20, costUsd: null },
        };
      },
      async revise(input) {
        return {
          skillDir: input.skillDir,
          diff: "--- a/SKILL.md\n+++ b/SKILL.md",
          usage: { inputTokens: 15, outputTokens: 25, costUsd: null },
        };
      },
    };
    expect(author.skillCreatorVersion).toBe("1.2.3");
    const drafted = await author.draft({
      workspaceDir: "/tmp/ws",
      targetSkillDir: "/tmp/ws/skill",
      skillName: "my-skill",
    });
    expect(drafted.skillDir).toBe("/tmp/ws/skill");

    const registry: SkillRegistry = {
      async fetchIndex(cache: RegistryCache | null): Promise<RegistryCache> {
        return (
          cache ?? {
            schema_version: "1.0",
            repo: "org/skills",
            branchSha: "abc123",
            manifests: {},
          }
        );
      },
      async publishViaPr(input) {
        return {
          prUrl: `https://github.com/org/skills/pull/${input.holdoutEvalCount ?? 1}`,
          version: "1.0.1",
        };
      },
      async rollbackViaPr(skillName: string, targetVersion: string) {
        return {
          prUrl: `https://github.com/org/skills/pull/${skillName}`,
          newVersion: `${targetVersion}-rollback`,
        };
      },
    };

    const manifest: SkillManifest = {
      schema_version: "1.0",
      skillName: "my-skill",
      version: "1.0.0",
      checksums: {},
      evalSummary: null,
      history: [],
    };
    const evalReport: EvalReport = {
      schema_version: "1.0",
      set: "holdout",
      harnessVersion: "0.1.0",
      repeats: 1,
      triggerPrecision: 1,
      triggerRecall: 1,
      triggerF1: 1,
      qualityWinRate: 1,
      score: 1,
      passed: true,
      onlyGeneratedTests: false,
      userCasesSummary: null,
      cases: [],
      tokenUsage: { input: 0, output: 0 },
      costUsd: null,
    };

    const published = await registry.publishViaPr({
      skillDir: "/tmp/skill",
      manifest,
      evalReport,
      designDocMarkdown: "# Design",
      bump: "patch",
      holdoutEvalCount: 1,
      previousHoldoutScores: [{ version: "1.0.0", score: 0.85 }],
      scriptFiles: ["scripts/helper.sh"],
      provenanceSources: ["file:///docs/guide.md"],
    });
    expect(published.version).toBe("1.0.1");
  });

  it("defines unified PipelineEventType and PipelineEvent contracts for CLI and future UI", () => {
    const allTypes: readonly PipelineEventType[] = [
      "stage-started",
      "stage-finished",
      "case-finished",
      "iteration-finished",
      "confirm-required",
      "paused-hitl",
    ];

    const events: readonly PipelineEvent[] = allTypes.map((type, idx) => ({
      type,
      runId: "20261211-120000-abcdef",
      stage: "eval",
      caseId: `case-${idx}`,
      iteration: idx,
      score: 0.9,
      timestamp: "2026-12-11T12:00:00.000Z",
    }));

    expect(events).toHaveLength(6);
    expect(events.map((e) => e.type)).toEqual(allTypes);
    expectTypeOf<PipelineEvent["type"]>().toEqualTypeOf<PipelineEventType>();
  });
});
