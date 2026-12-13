import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runCli } from "../../src/cli/index.js";
import { LocalFileConnector } from "../../src/adapters/ingest/local-file-connector.js";
import { PipelineOrchestrator } from "../../src/core/pipeline/orchestrator.js";
import { StateStore } from "../../src/core/pipeline/state-store.js";
import { PortalMetadataStore } from "../../src/core/portal/metadata.js";
import { createSecretRedactor } from "../../src/core/security/secret-redactor.js";
import { ARTIFACT_SCHEMA_VERSION, type EvalSuite } from "../../src/core/schemas/artifacts.js";
import { computeEvalReport } from "../../src/core/scoring/scorer.js";
import type {
  AgentRunnerAdapter,
  EvalEngine,
  EvalRunOptions,
  EvalRunOutput,
  ImpactConfirmer,
  LlmProvider,
  SkillAuthor,
} from "../../src/core/ports/interfaces.js";
import type { GitHubRegistryAdapter } from "../../src/adapters/registry/github-registry.js";
import { createTestIo } from "../fixtures/cli/io.js";

let projectDir: string;
let sourcesDir: string;
let stateStore: StateStore;
let portalMetadata: PortalMetadataStore;

const author: SkillAuthor = {
  skillCreatorVersion: "9.9.9",
  async draft({ targetSkillDir }) {
    await mkdir(path.join(targetSkillDir, "references"), { recursive: true });
    await writeFile(
      path.join(targetSkillDir, "SKILL.md"),
      "---\nname: demo-skill\ndescription: Demo skill.\n---\n\nXem references/guide.md\n",
      "utf8",
    );
    await writeFile(path.join(targetSkillDir, "references", "guide.md"), "guide\n", "utf8");
    return { skillDir: targetSkillDir, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 } };
  },
  async revise() {
    throw new Error("optimize should pass immediately");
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
              rubric: "complete",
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

const confirmer: ImpactConfirmer = { confirm: async () => true };

function orchestrator(): PipelineOrchestrator {
  return new PipelineOrchestrator({
    projectRoot: projectDir,
    stateStore,
    sourceConnectors: [new LocalFileConnector()],
    runner,
    llm,
    evalEngine: new PassEngine(),
    author,
    redactor: createSecretRedactor(),
    confirmer,
    cliVersions: {},
    gitSha: null,
    portalMetadata,
  });
}

async function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-portal-e2e-"));
  sourcesDir = path.join(projectDir, "docs");
  await mkdir(sourcesDir, { recursive: true });
  await writeFile(path.join(sourcesDir, "sop.md"), "# SOP\n\nChecklist.\n", "utf8");
  await writeFile(path.join(projectDir, "skillbuilder.config.json"), "{}", "utf8");
  stateStore = new StateStore(projectDir);
  portalMetadata = new PortalMetadataStore(projectDir, createSecretRedactor());

  await portalMetadata.save({
    name: "demo-skill",
    description: "Quy trình demo cho team",
    functions: ["Tóm tắt SOP", "Sinh checklist"],
    structure: "SKILL.md · references/guide.md",
    usage: "Dùng khi cần quy trình demo.",
    audience: "BrSE",
  });
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

describe("web portal end-to-end", () => {
  it(
    "builds with portal metadata and publishes the generated docs in the PR body",
    async () => {
      const buildIo = createTestIo();
      const code = await runCli(["build", "--source", "./docs", "--json"], {
        cwd: projectDir,
        env: {},
        io: buildIo,
        stateStore,
        createOrchestrator: orchestrator,
      });
      expect(code).toBe(0);
      const result = JSON.parse(buildIo.output()) as { runId: string; state: string };
      expect(result.state).toBe("PASSED");

      const runDir = stateStore.getRunDir(result.runId);
      expect(await exists(path.join(runDir, "docs", "USAGE.md"))).toBe(true);
      expect(await exists(path.join(runDir, "docs", "FUNCTIONS.md"))).toBe(true);
      expect(await exists(path.join(runDir, "docs", "STRUCTURE.md"))).toBe(true);
      const usage = await readFile(path.join(runDir, "docs", "USAGE.md"), "utf8");
      expect(usage).toContain("Quy trình demo cho team");

      const published: Array<{ docsMarkdown?: string }> = [];
      const fakeRegistry = {
        publishViaPr: async (input: { docsMarkdown?: string }) => {
          published.push(input);
          return { prUrl: "https://github.example/pull/9", version: "1.0.0" };
        },
        fetchIndex: async () => ({ manifests: {} }),
        rollbackViaPr: async () => ({ prUrl: "", newVersion: "" }),
      } as unknown as GitHubRegistryAdapter;

      const publishIo = createTestIo();
      expect(
        await runCli(["publish", result.runId, "--repo", "org/skills", "--json"], {
          cwd: projectDir,
          env: {},
          io: publishIo,
          stateStore,
          createRegistry: async () => fakeRegistry,
        }),
      ).toBe(0);

      expect(published).toHaveLength(1);
      expect(published[0]?.docsMarkdown).toContain("### USAGE.md");
      expect(published[0]?.docsMarkdown).toContain("Quy trình demo cho team");
      expect(published[0]?.docsMarkdown).toContain("### STRUCTURE.md");
    },
    180_000,
  );
});
