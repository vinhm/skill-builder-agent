import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SkillBuilderConfigSchema } from "../../../src/core/config/schema.js";
import { createError } from "../../../src/core/errors.js";
import { PipelineOrchestrator } from "../../../src/core/pipeline/orchestrator.js";
import { StateStore } from "../../../src/core/pipeline/state-store.js";
import { createSecretRedactor } from "../../../src/core/security/secret-redactor.js";
import { ARTIFACT_SCHEMA_VERSION, type EvalSuite } from "../../../src/core/schemas/artifacts.js";
import { computeEvalReport } from "../../../src/core/scoring/scorer.js";
import type {
  AgentRunnerAdapter,
  EvalEngine,
  EvalRunOptions,
  EvalRunOutput,
  ImpactConfirmer,
  ImpactSummary,
  IngestResult,
  LlmProvider,
  RunnerInput,
  RunnerOutput,
  SkillAuthor,
  SourceConnector,
} from "../../../src/core/ports/interfaces.js";

let projectDir: string;
let stateStore: StateStore;
let config: ReturnType<typeof SkillBuilderConfigSchema.parse>;

const SOURCE_URI = "local:doc";

function buildConfig(overrides: Record<string, unknown> = {}): ReturnType<typeof SkillBuilderConfigSchema.parse> {
  return SkillBuilderConfigSchema.parse({
    eval: { positiveCases: 6, negativeCases: 6, qualityCases: 6, holdoutRatio: 0.5 },
    optimize: { maxIterations: 2 },
    ...overrides,
  });
}

function fakeConnector(): SourceConnector & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    canHandle: (uri) => uri.startsWith("local:"),
    preflight: async () => ({ ok: true, problems: [] }),
    ingest: async (uri): Promise<IngestResult> => {
      calls.push(uri);
      return {
        items: [
          {
            id: "doc",
            uri,
            title: "doc",
            markdown: "# Source\n\ncontent\n",
            tokenCount: 5,
            redactedCount: 0,
            provenance: { kind: "file" },
          },
        ],
        droppedItems: [],
      };
    },
  };
}

function fakeAuthor(options: { readonly scripts?: boolean; readonly failValidation?: boolean } = {}): SkillAuthor & {
  draftCalls: number;
  reviseCalls: number;
} {
  const state = {
    draftCalls: 0,
    reviseCalls: 0,
    skillCreatorVersion: "9.9.9",
    async draft({ targetSkillDir }: { targetSkillDir: string }) {
      state.draftCalls += 1;
      await mkdir(path.join(targetSkillDir, "references"), { recursive: true });
      await writeFile(
        path.join(targetSkillDir, "SKILL.md"),
        options.failValidation === true
          ? "---\nname: Bad Name\ndescription: x\n---\nbody\n"
          : "---\nname: demo-skill\ndescription: Demo.\n---\n\nSee references/guide.md\n",
        "utf8",
      );
      await writeFile(path.join(targetSkillDir, "references", "guide.md"), "guide\n", "utf8");
      if (options.scripts === true) {
        await mkdir(path.join(targetSkillDir, "scripts"), { recursive: true });
        await writeFile(path.join(targetSkillDir, "scripts", "run.sh"), "echo hi\n", "utf8");
      }
      return { skillDir: targetSkillDir, usage: { inputTokens: 5, outputTokens: 5, costUsd: 0.01 } };
    },
    async revise() {
      state.reviseCalls += 1;
      throw new Error("revise should not be called in these scenarios");
    },
  };
  return state;
}

const fakeRunner: AgentRunnerAdapter = {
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

function fakeLlm(): LlmProvider {
  return {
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
          : { winner: "tie", reason: "equal" };
      const payload =
        promptName === "test-gen" ? { cases } : { winner: "tie", reason: "equal" };
      return {
        data: schema.parse(payload),
        usage: { inputTokens: 1, outputTokens: 1, costUsd: null },
        modelUsed: "fake",
      };
    },
  };
}

class FakeEvalEngine implements EvalEngine {
  holdoutPasses = true;
  readonly calls: string[] = [];

  async runSuite(
    _skillDir: string,
    suite: EvalSuite,
    _runner: AgentRunnerAdapter,
    _llm: LlmProvider,
    opts: EvalRunOptions,
  ): Promise<EvalRunOutput> {
    this.calls.push(opts.set);
    const quality = !this.holdoutPasses && opts.set !== "optimization" ? 0.2 : 0.9;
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
        qualityScore: item.kind === "quality" ? quality : null,
        judgeReason: null,
      })),
      tokenUsage: { input: 1, output: 1 },
      costUsd: 0,
    });
    return { report, traces: [], transcripts: {}, infraErrorCount: 0, totalCaseCount: suite.cases.length };
  }
}

class FakeConfirmer implements ImpactConfirmer {
  readonly summaries: ImpactSummary[] = [];
  constructor(private readonly answers: readonly boolean[]) {}

  async confirm(summary: ImpactSummary): Promise<boolean> {
    this.summaries.push(summary);
    const answer = this.answers[this.summaries.length - 1];
    return answer ?? true;
  }
}

function makeOrchestrator(options: {
  readonly confirmer?: FakeConfirmer;
  readonly author?: SkillAuthor;
  readonly engine?: FakeEvalEngine;
  readonly connector?: SourceConnector;
}): { orchestrator: PipelineOrchestrator; connector: SourceConnector & { calls: string[] } } {
  const connector = options.connector ?? fakeConnector();
  const orchestrator = new PipelineOrchestrator({
    projectRoot: projectDir,
    stateStore,
    sourceConnectors: [connector],
    runner: fakeRunner,
    llm: fakeLlm(),
    evalEngine: options.engine ?? new FakeEvalEngine(),
    author: options.author ?? fakeAuthor(),
    redactor: createSecretRedactor(),
    confirmer: options.confirmer ?? new FakeConfirmer([]),
    cliVersions: { claude: "test" },
    gitSha: null,
  });
  return { orchestrator, connector: connector as SourceConnector & { calls: string[] } };
}

async function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-orchestrator-test-"));
  stateStore = new StateStore(projectDir);
  config = buildConfig();
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

describe("PipelineOrchestrator.runBuild", () => {
  it("runs all six stages, confirms once, and installs the skill", async () => {
    const confirmer = new FakeConfirmer([true]);
    const { orchestrator, connector } = makeOrchestrator({ confirmer });

    const result = await orchestrator.runBuild({ sources: [SOURCE_URI], config });

    expect(result.state).toBe("PASSED");
    expect(connector.calls).toEqual([SOURCE_URI]);
    expect(confirmer.summaries).toHaveLength(1);
    expect(result.installedSkillDir).toBe(
      path.join(projectDir, ".claude", "skills", "demo-skill"),
    );
    expect(result.designDocPath).not.toBeNull();
    expect(await exists(path.join(projectDir, ".claude", "skills", "demo-skill", "SKILL.md"))).toBe(true);
    expect(await exists(path.join(stateStore.getRunDir(result.runId), "SKILL_DESIGN.md"))).toBe(true);
    expect(await exists(path.join(stateStore.getRunDir(result.runId), "01-sources", "doc.md"))).toBe(true);
  });

  it("aborts without touching any connector when the user declines", async () => {
    const confirmer = new FakeConfirmer([false]);
    const { orchestrator, connector } = makeOrchestrator({ confirmer });

    const result = await orchestrator.runBuild({ sources: [SOURCE_URI], config });

    expect(result.state).toBe("ABORTED");
    expect(result.reason).toContain("declined");
    expect(connector.calls).toEqual([]);
    const manifest = await stateStore.readManifest(result.runId);
    expect(manifest.state).toBe("ABORTED");
  });

  it("asks again for AI-generated scripts even when autoApprove is set", async () => {
    const confirmer = new FakeConfirmer([true, false]);
    const { orchestrator } = makeOrchestrator({ confirmer, author: fakeAuthor({ scripts: true }) });

    const result = await orchestrator.runBuild({ sources: [SOURCE_URI], config, autoApprove: true });

    expect(confirmer.summaries).toHaveLength(2);
    expect(confirmer.summaries[1]?.scriptFiles).toEqual([
      { path: "scripts/run.sh", aiGenerated: true },
    ]);
    expect(result.state).toBe("ABORTED");
    expect(result.reason).toContain("scripts");
  });

  it("pauses for HITL after test-gen and never confirms twice", async () => {
    const confirmer = new FakeConfirmer([true]);
    const { orchestrator } = makeOrchestrator({ confirmer });

    const result = await orchestrator.runBuild({
      sources: [SOURCE_URI],
      config,
      hitlReview: true,
    });

    expect(result.state).toBe("PAUSED_HITL");
    expect(confirmer.summaries).toHaveLength(1);
    expect(result.installedSkillDir).toBeNull();
    expect(await exists(path.join(stateStore.getRunDir(result.runId), "04-eval.suite.yaml"))).toBe(true);
  });

  it("maps a validation failure to ABORTED", async () => {
    const { orchestrator } = makeOrchestrator({ author: fakeAuthor({ failValidation: true }) });

    const result = await orchestrator.runBuild({ sources: [SOURCE_URI], config });

    expect(result.state).toBe("ABORTED");
    expect(result.reason).toContain("Skill validation failed");
  });
});

describe("PipelineOrchestrator.runEval", () => {
  it("evaluates a handwritten skill without optimizing or packaging", async () => {
    const handwritten = path.join(projectDir, "handwritten");
    await mkdir(handwritten, { recursive: true });
    await writeFile(
      path.join(handwritten, "SKILL.md"),
      "---\nname: handwritten\ndescription: Handwritten skill.\n---\nbody\n",
      "utf8",
    );
    const engine = new FakeEvalEngine();
    const { orchestrator } = makeOrchestrator({ engine });

    const result = await orchestrator.runEval({ skillDir: handwritten, config });

    expect(result.kind).toBe("eval");
    expect(result.state).toBe("PASSED");
    expect(engine.calls).toEqual(["all"]);
    expect(result.installedSkillDir).toBeNull();
    // Standalone eval writes iterations/iter-00, but must never run an optimize iteration or package.
    expect(await exists(path.join(stateStore.getRunDir(result.runId), "iterations", "iter-01"))).toBe(false);
    expect(await exists(path.join(stateStore.getRunDir(result.runId), "optimize.history.json"))).toBe(false);
    expect(await exists(path.join(projectDir, ".claude", "skills"))).toBe(false);
    expect(await readFile(path.join(handwritten, "SKILL.md"), "utf8")).toContain("handwritten");
  });
});

describe("PipelineOrchestrator.runResume", () => {
  it("resumes a FAILED build, rotates iterations, and packages on success", async () => {
    const engine = new FakeEvalEngine();
    engine.holdoutPasses = false;
    const { orchestrator } = makeOrchestrator({ engine });

    const failed = await orchestrator.runBuild({ sources: [SOURCE_URI], config });
    expect(failed.state).toBe("FAILED");
    expect(await exists(path.join(stateStore.getRunDir(failed.runId), "iterations"))).toBe(true);

    engine.holdoutPasses = true;
    const resumed = await orchestrator.runResume({ runId: failed.runId, config });

    expect(resumed.state).toBe("PASSED");
    expect(resumed.installedSkillDir).toBe(path.join(projectDir, ".claude", "skills", "demo-skill"));
    expect(await exists(path.join(stateStore.getRunDir(failed.runId), "iterations"))).toBe(true);
    expect(await exists(path.join(stateStore.getRunDir(failed.runId), "iterations.prev-1"))).toBe(true);
  });

  it("resumes an eval run without optimizing or packaging", async () => {
    const handwritten = path.join(projectDir, "handwritten");
    await mkdir(handwritten, { recursive: true });
    await writeFile(
      path.join(handwritten, "SKILL.md"),
      "---\nname: handwritten\ndescription: Handwritten skill.\n---\nbody\n",
      "utf8",
    );
    const engine = new FakeEvalEngine();
    engine.holdoutPasses = false;
    const { orchestrator } = makeOrchestrator({ engine });

    const first = await orchestrator.runEval({ skillDir: handwritten, config });
    expect(first.state).toBe("FAILED");

    engine.holdoutPasses = true;
    const resumed = await orchestrator.runResume({ runId: first.runId, config });

    expect(resumed.kind).toBe("eval");
    expect(resumed.state).toBe("PASSED");
    expect(await exists(path.join(stateStore.getRunDir(first.runId), "optimize.history.json"))).toBe(false);
  });

  it("rejects a run that is not in a resumable state", async () => {
    const { orchestrator } = makeOrchestrator({});
    const built = await orchestrator.runBuild({ sources: [SOURCE_URI], config });
    expect(built.state).toBe("PASSED");

    await expect(
      orchestrator.runResume({ runId: built.runId, config }),
    ).rejects.toMatchObject({ kind: "VALIDATION_ERROR" });
  });

  it("surfaces LOCK_CONFLICT without touching the manifest", async () => {
    const { orchestrator } = makeOrchestrator({});
    const engine = new FakeEvalEngine();
    engine.holdoutPasses = false;
    const failed = await makeOrchestrator({ engine }).orchestrator.runBuild({
      sources: [SOURCE_URI],
      config,
    });
    expect(failed.state).toBe("FAILED");

    const lockPath = path.join(stateStore.getRunDir(failed.runId), ".lock");
    await writeFile(
      lockPath,
      JSON.stringify({ pid: process.pid, hostname: os.hostname(), createdAt: new Date().toISOString() }),
      "utf8",
    );

    const error = await orchestrator
      .runResume({ runId: failed.runId, config })
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ kind: "LOCK_CONFLICT" });
    const manifest = await stateStore.readManifest(failed.runId);
    expect(manifest.state).toBe("FAILED");
    expect(manifest.currentStage).toBe("optimize");
  });
});

describe("PipelineOrchestrator error mapping", () => {
  it("maps a BUDGET_EXCEEDED error to the budget state", async () => {
    const connector: SourceConnector = {
      canHandle: () => true,
      preflight: async () => ({ ok: true, problems: [] }),
      ingest: async () => {
        throw createError("BUDGET_EXCEEDED", "maxAgentCalls reached");
      },
    };
    const { orchestrator } = makeOrchestrator({ connector });

    const result = await orchestrator.runBuild({ sources: [SOURCE_URI], config });
    expect(result.state).toBe("BUDGET_EXCEEDED");
    expect(result.reason).toContain("maxAgentCalls");
  });
});
