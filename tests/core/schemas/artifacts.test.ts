import { describe, expect, it } from "vitest";
import {
  ARTIFACT_SCHEMA_VERSION,
  BaselineCacheSchema,
  EvalReportSchema,
  EvalSuiteSchema,
  MetricsSchema,
  NormalizedSourceBundleSchema,
  OptimizeHistorySchema,
  RegistryCacheSchema,
  RunManifestSchema,
  SkillManifestSchema,
  TriggerTraceSchema,
} from "../../../src/core/schemas/artifacts.js";
import { SkillBuilderConfigSchema } from "../../../src/core/config/schema.js";

describe("Artifact schemas (schema_version 1.0)", () => {
  it("exports ARTIFACT_SCHEMA_VERSION as '1.0'", () => {
    expect(ARTIFACT_SCHEMA_VERSION).toBe("1.0");
  });

  describe("RunManifestSchema", () => {
    const baseConfig = SkillBuilderConfigSchema.parse({});
    const validManifest = {
      schema_version: "1.0" as const,
      runId: "20261211-195821-a1b2c3",
      kind: "build" as const,
      state: "RUNNING" as const,
      currentStage: "ingest",
      cliVersions: { claude: "2.1.0", gh: "2.60.0" },
      gitSha: "deadbeef",
      seed: 42,
      model: "claude-sonnet-4-5",
      skillCreatorVersion: "1.0.0",
      configSnapshot: baseConfig,
      reason: null,
      holdoutEvalCount: 0,
      createdAt: "2026-12-11T19:58:21.000Z",
      updatedAt: "2026-12-11T19:58:21.000Z",
    };

    it("accepts valid build and eval run manifests across all RunState values", () => {
      for (const state of [
        "RUNNING",
        "PAUSED_HITL",
        "PASSED",
        "FAILED",
        "BUDGET_EXCEEDED",
        "ABORTED",
      ] as const) {
        const parsed = RunManifestSchema.parse({ ...validManifest, kind: "eval", state });
        expect(parsed.state).toBe(state);
        expect(parsed.kind).toBe("eval");
      }
    });

    it("rejects mismatched schema_version and malformed runId", () => {
      expect(
        RunManifestSchema.safeParse({ ...validManifest, schema_version: "2.0" }).success,
      ).toBe(false);
      expect(
        RunManifestSchema.safeParse({ ...validManifest, runId: "not-a-valid-run-id" }).success,
      ).toBe(false);
    });
  });

  describe("EvalSuiteSchema", () => {
    const validSuite = {
      schema_version: "1.0" as const,
      seed: 42,
      cases: [
        {
          id: "case-1",
          set: "optimization" as const,
          kind: "trigger-positive" as const,
          prompt: "Generate release notes",
          origin: "generated" as const,
        },
        {
          id: "case-2",
          set: "holdout" as const,
          kind: "trigger-negative" as const,
          prompt: "Explain TCP handshake",
          origin: "generated" as const,
        },
        {
          id: "case-3",
          set: "holdout" as const,
          kind: "quality" as const,
          prompt: "Write SOP for incident triage",
          rubric: "Includes severity levels and escalation path",
          origin: "user" as const,
        },
      ],
    };

    it("accepts a valid eval suite", () => {
      const parsed = EvalSuiteSchema.parse(validSuite);
      expect(parsed.cases).toHaveLength(3);
    });

    it("rejects quality case without rubric and wrong schema_version", () => {
      expect(
        EvalSuiteSchema.safeParse({
          schema_version: "1.0",
          seed: 42,
          cases: [
            {
              id: "q1",
              set: "holdout",
              kind: "quality",
              prompt: "Do something",
              origin: "generated",
            },
          ],
        }).success,
      ).toBe(false);

      expect(EvalSuiteSchema.safeParse({ ...validSuite, schema_version: "2.0" }).success).toBe(
        false,
      );
    });
  });

  describe("TriggerTraceSchema", () => {
    it("accepts valid with-skill and no-skill traces", () => {
      const withSkill = TriggerTraceSchema.parse({
        schema_version: "1.0",
        caseId: "case-1",
        arm: "with-skill",
        activated: true,
        activationEvidence: "skill-tool",
        referencesRead: ["references/guide.md"],
        scriptsRun: [],
      });
      expect(withSkill.activated).toBe(true);

      const noSkill = TriggerTraceSchema.parse({
        schema_version: "1.0",
        caseId: "case-1",
        arm: "no-skill",
        activated: false,
        activationEvidence: null,
        referencesRead: [],
        scriptsRun: [],
      });
      expect(noSkill.activationEvidence).toBeNull();
    });

    it("rejects wrong schema_version", () => {
      expect(
        TriggerTraceSchema.safeParse({
          schema_version: "0.9",
          caseId: "case-1",
          arm: "with-skill",
          activated: false,
          activationEvidence: null,
          referencesRead: [],
          scriptsRun: [],
        }).success,
      ).toBe(false);
    });
  });

  describe("EvalReportSchema", () => {
    const validReport = {
      schema_version: "1.0" as const,
      set: "holdout" as const,
      harnessVersion: "claude 2.1.0",
      repeats: 3,
      triggerPrecision: 0.88,
      triggerRecall: 0.8,
      triggerF1: 0.84,
      qualityWinRate: 0.75,
      score: 0.795,
      passed: true,
      onlyGeneratedTests: false,
      userCasesSummary: {
        count: 1,
        triggerF1: null,
        qualityWinRate: 1,
      },
      cases: [
        {
          caseId: "case-3",
          set: "holdout" as const,
          kind: "quality" as const,
          origin: "user" as const,
          activated: true,
          qualityScore: 1,
          judgeReason: "Response followed rubric completely",
          timedOut: false,
          infraError: false,
        },
      ],
      tokenUsage: { input: 1200, output: 450 },
      costUsd: 0.05,
    };

    it("accepts valid eval report including set='all' and null userCasesSummary", () => {
      expect(EvalReportSchema.parse(validReport).passed).toBe(true);
      expect(
        EvalReportSchema.parse({
          ...validReport,
          set: "all",
          onlyGeneratedTests: true,
          userCasesSummary: null,
        }).set,
      ).toBe("all");
    });

    it("rejects even repeats, out-of-range scores, and wrong schema_version", () => {
      expect(EvalReportSchema.safeParse({ ...validReport, repeats: 2 }).success).toBe(false);
      expect(EvalReportSchema.safeParse({ ...validReport, score: 1.2 }).success).toBe(false);
      expect(EvalReportSchema.safeParse({ ...validReport, schema_version: "2.0" }).success).toBe(
        false,
      );
    });
  });

  describe("BaselineCacheSchema & MetricsSchema", () => {
    it("validates run-scoped baseline cache", () => {
      const parsed = BaselineCacheSchema.parse({
        schema_version: "1.0",
        modelId: "claude-sonnet-4-5",
        harnessVersion: "2.1.0",
        entries: {
          "hash-abc": {
            finalText: "Baseline answer",
            usage: { inputTokens: 100, outputTokens: 50, costUsd: null },
            cachedAt: "2026-12-11T20:00:00.000Z",
          },
        },
      });
      expect(parsed.entries["hash-abc"]?.finalText).toBe("Baseline answer");
      expect(
        BaselineCacheSchema.safeParse({
          schema_version: "2.0",
          modelId: null,
          harnessVersion: "2.1.0",
          entries: {},
        }).success,
      ).toBe(false);
    });

    it("validates metrics artifact", () => {
      const parsed = MetricsSchema.parse({
        schema_version: "1.0",
        agentCalls: 5,
        llmCalls: 2,
        inputTokens: 500,
        outputTokens: 200,
        costUsd: null,
        totalDurationMs: 1234,
        startedAt: "2026-12-11T19:58:21.000Z",
        updatedAt: "2026-12-11T19:59:21.000Z",
      });
      expect(parsed.agentCalls).toBe(5);
      expect(
        MetricsSchema.safeParse({
          schema_version: "1.0",
          agentCalls: -1,
          llmCalls: 0,
          inputTokens: 0,
          outputTokens: 0,
          costUsd: null,
          totalDurationMs: 0,
          startedAt: "2026-12-11T19:58:21.000Z",
          updatedAt: "2026-12-11T19:58:21.000Z",
        }).success,
      ).toBe(false);
    });
  });

  describe("Downstream schemas", () => {
    it("validates NormalizedSourceBundleSchema", () => {
      const parsed = NormalizedSourceBundleSchema.parse({
        schema_version: "1.0",
        items: [
          {
            id: "src-1",
            uri: "docs/sop.md",
            title: "Deployment SOP",
            markdown: "# Deployment\nSteps...",
            tokenCount: 120,
            redactedCount: 0,
            provenance: { kind: "file" },
          },
          {
            id: "src-2",
            uri: "mcp:notion:page-123",
            title: "Notion Runbook",
            markdown: "# Runbook",
            tokenCount: 40,
            redactedCount: 1,
            provenance: {
              kind: "mcp",
              server: "notion",
              calls: [{ tool: "get_page", input: { id: "page-123" } }],
            },
          },
        ],
        droppedItems: [{ uri: "scan.pdf", reason: "No extractable text layer" }],
      });
      expect(parsed.items).toHaveLength(2);
      expect(
        NormalizedSourceBundleSchema.safeParse({
          schema_version: "2.0",
          items: [],
          droppedItems: [],
        }).success,
      ).toBe(false);
    });

    it("validates OptimizeHistorySchema", () => {
      const parsed = OptimizeHistorySchema.parse({
        schema_version: "1.0",
        iterations: [
          {
            iteration: 0,
            scoreOptimization: 0.65,
            triggerF1: 0.7,
            qualityWinRate: 0.6,
            skillDir: "iterations/iter-00/skill",
            diffPath: null,
            reportPath: "iterations/iter-00/eval.report.json",
          },
          {
            iteration: 1,
            scoreOptimization: 0.82,
            triggerF1: 0.84,
            qualityWinRate: 0.8,
            skillDir: "iterations/iter-01/skill",
            diffPath: "iterations/iter-01/skill.diff",
            reportPath: "iterations/iter-01/eval.report.json",
          },
        ],
        bestIteration: 1,
        stoppedReason: "passed",
        holdoutEvalCount: 1,
        holdoutScores: [
          {
            iteration: 1,
            score: 0.79,
            passed: true,
            evaluatedAt: "2026-12-11T20:10:00.000Z",
          },
        ],
      });
      expect(parsed.bestIteration).toBe(1);
    });

    it("validates SkillManifestSchema & RegistryCacheSchema", () => {
      const manifest = SkillManifestSchema.parse({
        schema_version: "1.0",
        skillName: "deploy-sop",
        version: "0.1.0",
        checksums: { "SKILL.md": "abc123" },
        evalSummary: {
          score: 0.8,
          triggerF1: 0.85,
          qualityWinRate: 0.75,
          passed: true,
          onlyGeneratedTests: false,
        },
        history: [
          {
            version: "0.1.0",
            date: "2026-12-11T20:15:00.000Z",
            score: 0.8,
            triggerF1: 0.85,
            qualityWinRate: 0.75,
            passed: true,
            prNumber: 12,
          },
        ],
      });
      expect(manifest.version).toBe("0.1.0");

      expect(
        SkillManifestSchema.safeParse({
          ...manifest,
          version: "not-semver",
        }).success,
      ).toBe(false);

      const cache = RegistryCacheSchema.parse({
        schema_version: "1.0",
        repo: "org/skills-registry",
        branchSha: "f00ba123",
        manifests: {
          "deploy-sop": {
            blobSha: "cafebabe",
            manifest,
          },
        },
      });
      expect(cache.manifests["deploy-sop"]?.blobSha).toBe("cafebabe");
    });
  });
});
