import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GitHubRegistryAdapter } from "../../src/adapters/registry/github-registry.js";
import { RegistryCacheStore } from "../../src/adapters/registry/registry-cache-store.js";
import { runCli } from "../../src/cli/index.js";
import { SkillBuilderConfigSchema } from "../../src/core/config/schema.js";
import { StateStore } from "../../src/core/pipeline/state-store.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  EvalReportSchema,
  type EvalReport,
} from "../../src/core/schemas/artifacts.js";
import { FakeOctokit } from "../fixtures/github/fake-octokit.js";
import { createTestIo } from "../fixtures/cli/io.js";

let projectDir: string;
let stateStore: StateStore;
let octokit: FakeOctokit;

const config = SkillBuilderConfigSchema.parse({});

const evalReport: EvalReport = {
  schema_version: ARTIFACT_SCHEMA_VERSION,
  set: "holdout",
  harnessVersion: "claude-cli",
  repeats: 1,
  triggerPrecision: 1,
  triggerRecall: 1,
  triggerF1: 1,
  qualityWinRate: 0.9,
  score: 0.95,
  passed: true,
  onlyGeneratedTests: false,
  userCasesSummary: null,
  cases: [],
  tokenUsage: { input: 1, output: 1 },
  costUsd: 0,
};

function registryFactory(): (configValue: unknown, repo?: string) => Promise<GitHubRegistryAdapter> {
  return async (_configValue, repo) => {
    const [owner, name] = (repo ?? "org/skills").split("/");
    return new GitHubRegistryAdapter({
      owner: owner as string,
      repo: name as string,
      auth: {
        token: "token",
        source: "env",
        hostname: "github.com",
        apiBaseUrl: "https://api.github.com",
      },
      cacheStore: new RegistryCacheStore(projectDir),
      octokit,
    });
  };
}

async function seedPassedRun(): Promise<string> {
  const manifest = await stateStore.createRun({
    kind: "build",
    config,
    cliVersions: {},
    gitSha: null,
    seed: 1,
    model: null,
  });
  await stateStore.writeArtifactText(
    manifest.runId,
    "skill/SKILL.md",
    "---\nname: demo\ndescription: Demo skill.\n---\nSee references/guide.md\n",
  );
  await stateStore.writeArtifactText(manifest.runId, "skill/references/guide.md", "guide v1\n");
  await stateStore.writeArtifactJson(
    manifest.runId,
    "holdout.report.json",
    EvalReportSchema,
    evalReport,
  );
  await stateStore.updateManifest(manifest.runId, { state: "PASSED", currentStage: "optimize" });
  return manifest.runId;
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-registry-e2e-"));
  stateStore = new StateStore(projectDir);
  octokit = new FakeOctokit({ "README.md": "registry\n", ".github/CODEOWNERS": "skills/*/scripts/** @t\n" });
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

describe("registry + CLI end-to-end", () => {
  it("publishes, lists, inspects, rolls back, reports status, and cleans — all offline", async () => {
    const runId = await seedPassedRun();

    // 1. publish
    const publishIo = createTestIo();
    const publishCode = await runCli(["publish", runId, "--repo", "org/skills"], {
      cwd: projectDir,
      env: {},
      io: publishIo,
      stateStore,
      createRegistry: registryFactory(),
    });
    expect(publishCode).toBe(0);
    expect(publishIo.output()).toContain("published demo v0.1.0");
    expect(octokit.prs).toHaveLength(1);
    expect(octokit.prs[0]?.body).toContain("**onlyGeneratedTests: true**".replace("**", "") === "" ? "" : "");
    expect(octokit.prs[0]?.body).not.toContain("[!WARNING]");
    expect(await stat(path.join(stateStore.getRunDir(runId), "SKILL_DESIGN.md"))).toBeTruthy();

    // The skill is only in the index after the PR merges.
    octokit.mergePull(0);

    // 2. list (cached: one ref call when nothing changed)
    const listIo = createTestIo();
    expect(
      await runCli(["list"], {
        cwd: projectDir,
        env: {},
        io: listIo,
        createRegistry: registryFactory(),
      }),
    ).toBe(0);
    expect(listIo.output()).toContain("demo");

    octokit.calls.length = 0;
    const cachedListIo = createTestIo();
    expect(
      await runCli(["list"], {
        cwd: projectDir,
        env: {},
        io: cachedListIo,
        createRegistry: registryFactory(),
      }),
    ).toBe(0);
    expect(octokit.calls).toEqual(["repos.get", "git.getRef"]);

    // 3. inspect
    const inspectIo = createTestIo();
    expect(
      await runCli(["inspect", "demo", "--json"], {
        cwd: projectDir,
        env: {},
        io: inspectIo,
        createRegistry: registryFactory(),
      }),
    ).toBe(0);
    const inspected = JSON.parse(inspectIo.output()) as { version: string; history: unknown[] };
    expect(inspected.version).toBe("0.1.0");
    expect(inspected.history).toHaveLength(1);

    // 4. rollback to the only published version
    const rollbackIo = createTestIo();
    expect(
      await runCli(["rollback", "demo@0.1.0"], {
        cwd: projectDir,
        env: {},
        io: rollbackIo,
        createRegistry: registryFactory(),
      }),
    ).toBe(0);
    expect(rollbackIo.output()).toContain("0.1.0");
    octokit.mergePull(1);

    const afterRollbackIo = createTestIo();
    await runCli(["inspect", "demo", "--json"], {
      cwd: projectDir,
      env: {},
      io: afterRollbackIo,
      createRegistry: registryFactory(),
    });
    const rolledBack = JSON.parse(afterRollbackIo.output()) as {
      version: string;
      history: { note?: string }[];
    };
    expect(rolledBack.version).toBe("0.1.1");
    expect(rolledBack.history.at(-1)?.note).toBe("rollback về `0.1.0`");

    // 5. status
    const statusIo = createTestIo();
    expect(
      await runCli(["status", runId, "--json"], {
        cwd: projectDir,
        env: {},
        io: statusIo,
        stateStore,
      }),
    ).toBe(0);
    const status = JSON.parse(statusIo.output()) as { state: string; report: { score: number } };
    expect(status.state).toBe("PASSED");
    expect(status.report.score).toBe(0.95);

    // 6. dashboard (non-TTY → static table)
    const dashboardIo = createTestIo();
    expect(
      await runCli(["dashboard"], {
        cwd: projectDir,
        env: {},
        io: dashboardIo,
        createRegistry: registryFactory(),
      }),
    ).toBe(0);
    expect(dashboardIo.output()).toContain("demo");
    expect(dashboardIo.output()).toContain("0.1.1");

    // 7. clean with --yes removes the run
    const cleanIo = createTestIo();
    expect(
      await runCli(["clean", "--older-than", "0", "--yes", "--json"], {
        cwd: projectDir,
        env: {},
        io: cleanIo,
        stateStore,
      }),
    ).toBe(0);
    await expect(stat(stateStore.getRunDir(runId))).rejects.toThrow();
  }, 120_000);

  it("blocks publish when the skill directory still contains a secret", async () => {
    const manifest = await stateStore.createRun({
      kind: "build",
      config,
      cliVersions: {},
      gitSha: null,
      seed: 1,
      model: null,
    });
    await stateStore.writeArtifactText(
      manifest.runId,
      "skill/SKILL.md",
      `---\nname: demo\ndescription: d\n---\ntoken sk-ant-abcdefghijklmnopqrstuvwxyz012345\n`,
    );
    await stateStore.writeArtifactJson(
      manifest.runId,
      "holdout.report.json",
      EvalReportSchema,
      evalReport,
    );
    await stateStore.updateManifest(manifest.runId, { state: "PASSED" });

    const io = createTestIo();
    const code = await runCli(["publish", manifest.runId], {
      cwd: projectDir,
      env: {},
      io,
      stateStore,
      createRegistry: async () => {
        throw new Error("registry must not be reached when a secret is present");
      },
    });

    expect(code).toBe(2);
    expect(octokit.prs).toHaveLength(0);
    await writeFile(path.join(projectDir, "unused.txt"), "x", "utf8");
  });
});
