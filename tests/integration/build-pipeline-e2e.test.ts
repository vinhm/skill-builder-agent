import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalFileConnector } from "../../src/adapters/ingest/local-file-connector.js";
import { AgentMcpSource } from "../../src/adapters/ingest/agent-mcp-source.js";
import { SkillBuilderConfigSchema } from "../../src/core/config/schema.js";
import { PipelineOrchestrator } from "../../src/core/pipeline/orchestrator.js";
import { StateStore } from "../../src/core/pipeline/state-store.js";
import { createSecretRedactor } from "../../src/core/security/secret-redactor.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  NormalizedSourceBundleSchema,
  type EvalSuite,
} from "../../src/core/schemas/artifacts.js";
import { computeEvalReport } from "../../src/core/scoring/scorer.js";
import { runIngestStage } from "../../src/core/stages/ingest.js";
import type {
  AgentRunnerAdapter,
  EvalEngine,
  EvalRunOptions,
  EvalRunOutput,
  ImpactConfirmer,
  LlmProvider,
  RunnerInput,
  RunnerOutput,
  SkillAuthor,
} from "../../src/core/ports/interfaces.js";
import {
  buildDocx,
  buildScannedPdf,
  buildTextPdf,
} from "../fixtures/sources/build-fixtures.js";

let projectDir: string;
let sourcesDir: string;
let stateStore: StateStore;
let config: ReturnType<typeof SkillBuilderConfigSchema.parse>;

function buildConfig(): ReturnType<typeof SkillBuilderConfigSchema.parse> {
  return SkillBuilderConfigSchema.parse({
    eval: { positiveCases: 6, negativeCases: 6, qualityCases: 6, holdoutRatio: 0.5 },
    optimize: { maxIterations: 2 },
  });
}

function makeAuthor(options: { readonly valid?: boolean } = {}): SkillAuthor & { draftCalls: number } {
  const state = {
    draftCalls: 0,
    skillCreatorVersion: "9.9.9",
    async draft({ targetSkillDir }: { targetSkillDir: string }) {
      state.draftCalls += 1;
      await mkdir(path.join(targetSkillDir, "references"), { recursive: true });
      await writeFile(
        path.join(targetSkillDir, "SKILL.md"),
        options.valid === false
          ? "---\nname: bad\ndescription:\n---\nbody\n"
          : "---\nname: demo-skill\ndescription: Demo skill.\n---\n\nSee references/guide.md\n",
        "utf8",
      );
      await writeFile(path.join(targetSkillDir, "references", "guide.md"), "guide\n", "utf8");
      return { skillDir: targetSkillDir, usage: { inputTokens: 5, outputTokens: 5, costUsd: 0.01 } };
    },
    async revise() {
      throw new Error("optimize should stop at iteration 0 in this fixture");
    },
  };
  return state;
}

const runner: AgentRunnerAdapter = {
  name: "fake-runner",
  preflight: async () => ({ ok: true, problems: [] }),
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

const llm: LlmProvider = {
  async generateStructured(promptName, _vars, schema) {
    const cases =
      promptName === "test-gen"
        ? [
            ...Array.from({ length: 6 }, (_, i) => ({ kind: "trigger-positive", prompt: `pos ${i}` })),
            ...Array.from({ length: 6 }, (_, i) => ({ kind: "trigger-negative", prompt: `neg ${i}` })),
            ...Array.from({ length: 6 }, (_, i) => ({
              kind: "quality",
              prompt: `quality ${i}`,
              rubric: "must be complete",
            })),
          ]
        : [];
    const payload = promptName === "test-gen" ? { cases } : { winner: "tie", reason: "equal" };
    return {
      data: schema.parse(payload),
      usage: { inputTokens: 1, outputTokens: 1, costUsd: null },
      modelUsed: "fake",
    };
  },
};

class FakeEvalEngine implements EvalEngine {
  holdoutPasses = true;

  async runSuite(
    _skillDir: string,
    suite: EvalSuite,
    _runner: AgentRunnerAdapter,
    _llm: LlmProvider,
    opts: EvalRunOptions,
  ): Promise<EvalRunOutput> {
    const failing = !this.holdoutPasses && opts.set !== "optimization";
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
        activated: item.kind === "trigger-positive",
        qualityScore: item.kind === "quality" ? (failing ? 0.2 : 0.9) : null,
        judgeReason: null,
      })),
      tokenUsage: { input: 1, output: 1 },
      costUsd: 0,
    });
    return { report, traces: [], transcripts: {}, infraErrorCount: 0, totalCaseCount: suite.cases.length };
  }
}

const confirmer: ImpactConfirmer = {
  async confirm() {
    return true;
  },
};

function makeOrchestrator(options: {
  readonly author?: SkillAuthor;
  readonly engine?: FakeEvalEngine;
  readonly connectors?: readonly unknown[];
} = {}): PipelineOrchestrator {
  return new PipelineOrchestrator({
    projectRoot: projectDir,
    stateStore,
    sourceConnectors: (options.connectors ?? [new LocalFileConnector()]) as never,
    runner,
    llm,
    evalEngine: options.engine ?? new FakeEvalEngine(),
    author: options.author ?? makeAuthor(),
    redactor: createSecretRedactor(),
    confirmer,
    cliVersions: { claude: "test" },
    gitSha: null,
  });
}

async function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-build-e2e-"));
  sourcesDir = path.join(projectDir, "sources");
  await mkdir(sourcesDir, { recursive: true });

  await writeFile(path.join(sourcesDir, "sop.md"), "# SOP\n\nRun the checklist.\n", "utf8");
  await writeFile(
    path.join(sourcesDir, "table.docx"),
    buildDocx({
      paragraphs: ["DOCX overview."],
      table: [
        ["Step", "Action"],
        ["1", "Prepare"],
      ],
    }),
  );
  await writeFile(path.join(sourcesDir, "text.pdf"), buildTextPdf("PDF body text"));
  await writeFile(path.join(sourcesDir, "scanned.pdf"), buildScannedPdf());
  await writeFile(path.join(sourcesDir, "image.bin"), Buffer.from([0x00, 0x01, 0x02]));

  stateStore = new StateStore(projectDir);
  config = buildConfig();
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

describe("build pipeline end-to-end", () => {
  it(
    "ingests mixed local sources, pauses for HITL, then resumes through optimize and package",
    async () => {
      const orchestrator = makeOrchestrator();

      const paused = await orchestrator.runBuild({
        sources: [sourcesDir],
        config,
        hitlReview: true,
      });
      expect(paused.state).toBe("PAUSED_HITL");

      const runDir = stateStore.getRunDir(paused.runId);
      const bundle = NormalizedSourceBundleSchema.parse(
        JSON.parse(await readFile(path.join(runDir, "01-sources.bundle.json"), "utf8")),
      );
      const titles = bundle.items.map((item) => item.title);
      expect(titles[0]).toContain("directory tree");
      expect(titles).toContain("sop.md");
      expect(titles).toContain("table.docx");
      expect(titles).toContain("text.pdf");
      expect(bundle.droppedItems.map((item) => item.reason)).toEqual(
        expect.arrayContaining(["scanned-pdf-no-text-layer", "binary-file-skipped"]),
      );
      const docxItem = bundle.items.find((item) => item.title === "table.docx");
      expect(docxItem?.markdown).toContain("| Step | Action |");

      const resumed = await orchestrator.runResume({ runId: paused.runId, config });
      expect(resumed.state).toBe("PASSED");
      expect(resumed.installedSkillDir).toBe(
        path.join(projectDir, ".claude", "skills", "demo-skill"),
      );
      expect(await exists(path.join(runDir, "SKILL_DESIGN.md"))).toBe(true);
      expect(await exists(path.join(runDir, "holdout.report.json"))).toBe(true);
      expect(await exists(path.join(runDir, "optimize.history.json"))).toBe(true);
      const designDoc = await readFile(path.join(runDir, "SKILL_DESIGN.md"), "utf8");
      expect(designDoc).toContain("Phase 1 - Discovery");
    },
    180_000,
  );

  it(
    "resumes an ABORTED run after the artifact prerequisites are fixed, and refuses when they are missing",
    async () => {
      const broken = makeOrchestrator({ author: makeAuthor({ valid: false }) });
      const aborted = await broken.runBuild({ sources: [sourcesDir], config });
      expect(aborted.state).toBe("ABORTED");

      // No skill copy was published, so resume must stop with ABORTED instead of running the tail.
      const resumeAttempt = await makeOrchestrator().runResume({
        runId: aborted.runId,
        config,
      });
      expect(resumeAttempt.state).toBe("ABORTED");
      expect(resumeAttempt.reason).toContain("Missing required artifact");

      // The supported recovery path for early-stage ABORTED runs is a fresh build.
      const fresh = await makeOrchestrator().runBuild({ sources: [sourcesDir], config });
      expect(fresh.state).toBe("PASSED");
      expect(fresh.runId).not.toBe(aborted.runId);
    },
    180_000,
  );

  it(
    "never overwrites an existing .claude/skills/<name> unless force is set",
    async () => {
      const installedDir = path.join(projectDir, ".claude", "skills", "demo-skill");
      await mkdir(installedDir, { recursive: true });
      await writeFile(path.join(installedDir, "SKILL.md"), "old copy\n", "utf8");

      const kept = await makeOrchestrator().runBuild({ sources: [sourcesDir], config });
      expect(kept.state).toBe("PASSED");
      expect(kept.installedSkillDir).toBeNull();
      expect(await readFile(path.join(installedDir, "SKILL.md"), "utf8")).toBe("old copy\n");

      const forced = await makeOrchestrator().runBuild({
        sources: [sourcesDir],
        config,
        forceOverwrite: true,
      });
      expect(forced.installedSkillDir).toBe(installedDir);
      expect(await readFile(path.join(installedDir, "SKILL.md"), "utf8")).toContain("demo-skill");
    },
    180_000,
  );

  it(
    "ingests MCP sources only when the Phase 0 gate is open and an explicit allowlist is declared",
    async () => {
      const closed = new AgentMcpSource(runner, {
        phase0PerToolFilterVerified: false,
        allowedReadTools: { notion: ["mcp__notion__fetch"] },
        timeoutMs: 1000,
      });

      const closedPreflight = await closed.preflight();
      expect(closedPreflight.ok).toBe(false);

      const runClosed = await stateStore.createRun({
        kind: "build",
        config,
        cliVersions: {},
        gitSha: null,
        seed: 1,
        model: null,
      });
      await expect(
        runIngestStage(
          { runId: runClosed.runId, sources: ["mcp:notion:https://x.dev"], config },
          { connectors: [new LocalFileConnector(), closed], redactor: createSecretRedactor(), stateStore },
        ),
      ).rejects.toMatchObject({ kind: "CONFIG_INVALID" });

      const mcpRunner: AgentRunnerAdapter = {
        name: "mcp-runner",
        preflight: async () => ({ ok: true, problems: [] }),
        async runPrompt(): Promise<RunnerOutput> {
          return {
            finalText: "ignored summary",
            trace: {
              schema_version: ARTIFACT_SCHEMA_VERSION,
              caseId: "mcp:notion",
              arm: "no-skill",
              activated: false,
              activationEvidence: null,
              referencesRead: [],
              scriptsRun: [],
            },
            toolResults: [
              { tool: "mcp__notion__fetch", input: { page_id: "abc" }, output: "MCP page body" },
            ],
            usage: { inputTokens: 1, outputTokens: 1, costUsd: null },
            transcriptJsonl: "",
            timedOut: false,
            modelUsed: null,
          };
        },
      };
      const open = new AgentMcpSource(mcpRunner, {
        phase0PerToolFilterVerified: true,
        allowedReadTools: { notion: ["mcp__notion__fetch"] },
        timeoutMs: 1000,
      });

      const runOpen = await stateStore.createRun({
        kind: "build",
        config,
        cliVersions: {},
        gitSha: null,
        seed: 1,
        model: null,
      });
      const bundle = await runIngestStage(
        { runId: runOpen.runId, sources: ["mcp:notion:https://x.dev"], config },
        { connectors: [new LocalFileConnector(), open], redactor: createSecretRedactor(), stateStore },
      );

      expect(bundle.items).toHaveLength(1);
      expect(bundle.items[0]?.markdown).toContain("MCP page body");
      expect(bundle.items[0]?.markdown).not.toContain("ignored summary");
      expect(bundle.items[0]?.provenance.calls?.[0]?.tool).toBe("mcp__notion__fetch");
    },
    120_000,
  );
});
