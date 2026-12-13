import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runCli } from "../../src/cli/index.js";
import { LocalFileConnector } from "../../src/adapters/ingest/local-file-connector.js";
import { PipelineOrchestrator } from "../../src/core/pipeline/orchestrator.js";
import { StateStore } from "../../src/core/pipeline/state-store.js";
import { createSecretRedactor } from "../../src/core/security/secret-redactor.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  type EvalSuite,
} from "../../src/core/schemas/artifacts.js";
import { computeEvalReport } from "../../src/core/scoring/scorer.js";
import { INTERACTION_SCHEMA_VERSION, InteractionRecordSchema } from "../../src/core/interaction/types.js";
import type {
  AgentRunnerAdapter,
  EvalEngine,
  EvalRunOptions,
  EvalRunOutput,
  ImpactConfirmer,
  LlmProvider,
  SkillAuthor,
} from "../../src/core/ports/interfaces.js";
import { createTestIo } from "../fixtures/cli/io.js";

let projectDir: string;
let sourcesDir: string;
let stateStore: StateStore;

const author: SkillAuthor = {
  skillCreatorVersion: "9.9.9",
  async draft({ targetSkillDir }) {
    await mkdir(path.join(targetSkillDir, "references"), { recursive: true });
    await writeFile(
      path.join(targetSkillDir, "SKILL.md"),
      "---\nname: sop-onboarding\ndescription: SOP onboarding.\n---\n\nSee references/guide.md\n",
      "utf8",
    );
    await writeFile(path.join(targetSkillDir, "references", "guide.md"), "guide\n", "utf8");
    return { skillDir: targetSkillDir, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 } };
  },
  async revise() {
    throw new Error("optimize should pass on the first iteration");
  },
};

const runner: AgentRunnerAdapter = {
  name: "fake-runner",
  preflight: async () => ({ ok: true, problems: [] }),
  async runPrompt(input) {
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
    return {
      data: schema.parse(promptName === "test-gen" ? { cases } : { winner: "tie", reason: "equal" }),
      usage: { inputTokens: 1, outputTokens: 1, costUsd: null },
      modelUsed: "fake",
    };
  },
};

class PassEngine implements EvalEngine {
  async runSuite(
    _skillDir: string,
    suite: EvalSuite,
    _runner: AgentRunnerAdapter,
    _llm: LlmProvider,
    opts: EvalRunOptions,
  ): Promise<EvalRunOutput> {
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
        qualityScore: item.kind === "quality" ? 0.9 : null,
        judgeReason: null,
      })),
      tokenUsage: { input: 1, output: 1 },
      costUsd: 0,
    });
    return { report, traces: [], transcripts: {}, infraErrorCount: 0, totalCaseCount: suite.cases.length };
  }
}

function confirmer(answers: readonly boolean[]): ImpactConfirmer & { calls: number } {
  let index = 0;
  return {
    get calls() {
      return index;
    },
    async confirm() {
      const answer = answers[index] ?? true;
      index += 1;
      return answer;
    },
  };
}

function makeOrchestrator(confirm: ImpactConfirmer): PipelineOrchestrator {
  return new PipelineOrchestrator({
    projectRoot: projectDir,
    stateStore,
    sourceConnectors: [new LocalFileConnector()],
    runner,
    llm,
    evalEngine: new PassEngine(),
    author,
    redactor: createSecretRedactor(),
    confirmer: confirm,
    cliVersions: {},
    gitSha: null,
  });
}

async function readRecord(runId: string) {
  const raw = await readFile(
    path.join(stateStore.getRunDir(runId), "interaction.json"),
    "utf8",
  );
  return InteractionRecordSchema.parse(JSON.parse(raw));
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-interactive-e2e-"));
  sourcesDir = path.join(projectDir, "docs", "sop");
  await mkdir(sourcesDir, { recursive: true });
  await writeFile(path.join(sourcesDir, "index.md"), "# SOP\n\nChecklist.\n", "utf8");
  await writeFile(path.join(projectDir, "skillbuilder.config.json"), "{}", "utf8");
  stateStore = new StateStore(projectDir);
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

describe("interactive gateway end-to-end", () => {
  it(
    "plan → decisions → build (HITL) → decide → resume → status keeps the whole trail",
    async () => {
      // 1. read-only plan
      const planIo = createTestIo();
      const planCode = await runCli(
        ["plan", "--source", "./docs/sop", "--name", "sop-onboarding", "--hitl-review", "--json"],
        { cwd: projectDir, env: {}, io: planIo, stateStore },
      );
      expect(planCode).toBe(0);
      const plan = JSON.parse(planIo.output()) as { planId: string; ok: boolean };
      expect(plan.ok).toBe(true);
      expect(await stat(path.join(projectDir, ".skillbuilder")).catch(() => null)).toBeNull();

      // 2. agent records decisions
      const decisionsPath = path.join(projectDir, "decisions.json");
      await writeFile(
        decisionsPath,
        JSON.stringify({
          schema_version: INTERACTION_SCHEMA_VERSION,
          planId: plan.planId,
          request: "Chuyển SOP onboarding thành skill",
          skillName: "sop-onboarding",
          sources: ["./docs/sop"],
          flags: { hitlReview: true },
          notes: "người dùng muốn duyệt bộ test",
        }),
        "utf8",
      );

      // 3. build pauses for HITL
      const buildIo = createTestIo();
      const buildCode = await runCli(
        ["build", "--decisions", decisionsPath, "--json"],
        {
          cwd: projectDir,
          env: {},
          io: buildIo,
          stateStore,
          createOrchestrator: () => makeOrchestrator(confirmer([true])),
        },
      );
      expect(buildCode).toBe(4);
      const buildResult = JSON.parse(buildIo.output()) as { runId: string; state: string };
      expect(buildResult.state).toBe("PAUSED_HITL");

      const paused = await readRecord(buildResult.runId);
      expect(paused.request?.text).toBe("Chuyển SOP onboarding thành skill");
      expect(paused.request?.source).toBe("agent");
      expect(paused.plan?.planId).toBe(plan.planId);
      expect(paused.decisions?.skillName).toBe("sop-onboarding");
      expect(paused.confirmations.map((entry) => entry.kind)).toEqual(["impact", "hitl"]);
      expect(paused.confirmations[0]?.approved).toBe(true);
      expect(paused.confirmations[1]?.approved).toBeNull();

      // 4. human approves the suite, then resume
      const decideIo = createTestIo();
      expect(
        await runCli(
          ["decide", buildResult.runId, "--decision", "approve", "--note", "đã thêm 3 case dự án"],
          { cwd: projectDir, env: {}, io: decideIo, stateStore },
        ),
      ).toBe(0);

      const resumeIo = createTestIo();
      const resumeCode = await runCli(
        ["resume", buildResult.runId, "--decisions", decisionsPath, "--json"],
        {
          cwd: projectDir,
          env: {},
          io: resumeIo,
          stateStore,
          createOrchestrator: () => makeOrchestrator(confirmer([true])),
        },
      );
      expect(resumeCode).toBe(0);

      const resumed = await readRecord(buildResult.runId);
      expect(resumed.postRun).toMatchObject({ decision: "approve", note: "đã thêm 3 case dự án" });
      expect(resumed.confirmations.filter((entry) => entry.kind === "impact")).toHaveLength(2);
      expect(resumed.plan?.planId).toBe(plan.planId);

      // 5. publish decision + status
      expect(
        await runCli(
          ["decide", buildResult.runId, "--decision", "publish", "--note", "điểm đạt"],
          { cwd: projectDir, env: {}, io: createTestIo(), stateStore },
        ),
      ).toBe(0);

      const statusIo = createTestIo();
      expect(
        await runCli(["status", buildResult.runId, "--json"], {
          cwd: projectDir,
          env: {},
          io: statusIo,
          stateStore,
        }),
      ).toBe(0);
      const status = JSON.parse(statusIo.output()) as {
        interaction: { postRun: { decision: string }; plan: { planId: string } };
      };
      expect(status.interaction.postRun.decision).toBe("publish");
      expect(status.interaction.plan.planId).toBe(plan.planId);
    },
    180_000,
  );

  it("records a declined impact confirmation without running any stage", async () => {
    const buildIo = createTestIo();
    const code = await runCli(["build", "--source", "./docs/sop", "--json"], {
      cwd: projectDir,
      env: {},
      io: buildIo,
      stateStore,
      createOrchestrator: () => makeOrchestrator(confirmer([false])),
    });

    expect(code).toBe(2);
    const result = JSON.parse(buildIo.output()) as { runId: string; state: string };
    expect(result.state).toBe("ABORTED");

    const record = await readRecord(result.runId);
    expect(record.confirmations).toEqual([
      expect.objectContaining({ kind: "impact", approved: false }),
    ]);
    expect(record.request?.source).toBe("cli");
    await expect(
      stat(path.join(stateStore.getRunDir(result.runId), "01-sources")),
    ).rejects.toThrow();
  }, 120_000);
});
