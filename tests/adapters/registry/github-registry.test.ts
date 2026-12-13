import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  GitHubRegistryAdapter,
  bumpSemver,
  computeSkillChecksums,
} from "../../../src/adapters/registry/github-registry.js";
import { RegistryCacheStore } from "../../../src/adapters/registry/registry-cache-store.js";
import { ARTIFACT_SCHEMA_VERSION, type EvalReport, type SkillManifest } from "../../../src/core/schemas/artifacts.js";
import { FakeOctokit } from "../../fixtures/github/fake-octokit.js";

const auth = { token: "token", source: "env" as const, hostname: "github.com", apiBaseUrl: "https://api.github.com" };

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

let workDir: string;
let skillDir: string;

async function seedSkill(dir: string): Promise<void> {
  await mkdir(path.join(dir, "references"), { recursive: true });
  await writeFile(path.join(dir, "SKILL.md"), "---\nname: demo\ndescription: Demo.\n---\nbody\n", "utf8");
  await writeFile(path.join(dir, "references", "guide.md"), "guide\n", "utf8");
}

function adapter(octokit: FakeOctokit, cacheStore?: RegistryCacheStore): GitHubRegistryAdapter {
  return new GitHubRegistryAdapter({
    owner: "org",
    repo: "skills",
    auth,
    octokit,
    ...(cacheStore !== undefined ? { cacheStore } : {}),
  });
}

const emptyManifest: SkillManifest = {
  schema_version: ARTIFACT_SCHEMA_VERSION,
  skillName: "demo",
  version: "0.0.0",
  checksums: {},
  evalSummary: null,
  history: [],
};

beforeEach(async () => {
  workDir = await mkdtemp(path.join(os.tmpdir(), "sba-registry-adapter-"));
  skillDir = path.join(workDir, "demo");
  await seedSkill(skillDir);
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe("bumpSemver", () => {
  it("starts at 0.1.0 and bumps each part", () => {
    expect(bumpSemver(null, "patch")).toBe("0.1.0");
    expect(bumpSemver("1.2.3", "patch")).toBe("1.2.4");
    expect(bumpSemver("1.2.3", "minor")).toBe("1.3.0");
    expect(bumpSemver("1.2.3", "major")).toBe("2.0.0");
  });
});

describe("computeSkillChecksums", () => {
  it("hashes every file deterministically", async () => {
    const first = await computeSkillChecksums(skillDir);
    const second = await computeSkillChecksums(skillDir);
    expect(first).toEqual(second);
    expect(Object.keys(first).sort()).toEqual(["SKILL.md", "references/guide.md"]);
    expect(first["SKILL.md"]).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
});

describe("GitHubRegistryAdapter.fetchIndex", () => {
  it("uses one ref call when the branch SHA is cached", async () => {
    const octokit = new FakeOctokit({
      "skills/demo/SKILL.md": "x",
      "skills/demo/skill.manifest.json": JSON.stringify({ ...emptyManifest, version: "1.0.0" }),
    });
    const cacheStore = new RegistryCacheStore(workDir);
    const first = await adapter(octokit, cacheStore).fetchIndex(null);
    expect(Object.keys(first.manifests)).toEqual(["demo"]);

    octokit.calls.length = 0;
    const second = await adapter(octokit, cacheStore).fetchIndex(first);

    expect(second).toBe(first);
    expect(octokit.calls).toEqual(["repos.get", "git.getRef"]);
  });

  it("reloads changed manifests and caches them atomically", async () => {
    const octokit = new FakeOctokit({
      "skills/demo/skill.manifest.json": JSON.stringify({ ...emptyManifest, version: "1.0.0" }),
    });
    const cacheStore = new RegistryCacheStore(workDir);

    const index = await adapter(octokit, cacheStore).fetchIndex(null);
    expect(index.manifests["demo"]?.manifest.version).toBe("1.0.0");

    const cached = await cacheStore.read("github.com/org/skills");
    expect(cached?.branchSha).toBe(index.branchSha);
  });
});

describe("GitHubRegistryAdapter.publishViaPr", () => {
  it("creates blobs, a manifest with history, a branch, and a PR", async () => {
    const octokit = new FakeOctokit({ "README.md": "registry\n" });

    const result = await adapter(octokit).publishViaPr({
      skillDir,
      manifest: emptyManifest,
      evalReport,
      designDocMarkdown: "# Skill design: demo",
      bump: "patch",
    });

    expect(result.version).toBe("0.1.0");
    expect(result.prUrl).toContain("pull/1");
    const [pr] = octokit.prs;
    expect(pr?.head).toContain("skillbuilder/publish-demo-v0.1.0");
    expect(pr?.base).toBe("main");
    expect(pr?.body).toContain("| score | 0.9500 |");

    // Merging the PR makes the skill visible in the index.
    octokit.mergePull(0);
    const index = await adapter(octokit).fetchIndex(null);
    const manifest = index.manifests["demo"]?.manifest;
    expect(manifest?.version).toBe("0.1.0");
    expect(manifest?.history).toHaveLength(1);
    expect(manifest?.checksums["SKILL.md"]).toMatch(/^sha256:/);
    expect(manifest?.evalSummary?.onlyGeneratedTests).toBe(false);
  });

  it("bumps from the version already on the main branch and deletes stale files", async () => {
    const octokit = new FakeOctokit({ "README.md": "registry\n" });
    await adapter(octokit).publishViaPr({
      skillDir,
      manifest: emptyManifest,
      evalReport,
      designDocMarkdown: "",
      bump: "patch",
    });
    octokit.mergePull(0);

    await rm(path.join(skillDir, "references"), { recursive: true, force: true });
    await adapter(octokit).publishViaPr({
      skillDir,
      manifest: emptyManifest,
      evalReport,
      designDocMarkdown: "",
      bump: "minor",
    });
    octokit.mergePull(1);

    const index = await adapter(octokit).fetchIndex(null);
    const manifest = index.manifests["demo"]?.manifest;
    expect(manifest?.version).toBe("0.2.0");
    expect(manifest?.history.map((item) => item.version)).toEqual(["0.1.0", "0.2.0"]);

    const tree = await octokit.git.getTree({
      owner: "org",
      repo: "skills",
      tree_sha: "heads/main",
    }).catch(() => null);
    void tree;
    const head = await octokit.git.getRef({ owner: "org", repo: "skills", ref: "heads/main" });
    const files = await octokit.git.getTree({
      owner: "org",
      repo: "skills",
      tree_sha: head.data.object.sha,
      recursive: "true",
    });
    expect(files.data.tree.some((entry) => entry.path.includes("references/guide.md"))).toBe(false);
  });
});

describe("GitHubRegistryAdapter.rollbackViaPr", () => {
  it("restores the target tree as a new patch version while keeping history", async () => {
    const octokit = new FakeOctokit({ "README.md": "registry\n" });
    await adapter(octokit).publishViaPr({
      skillDir,
      manifest: emptyManifest,
      evalReport,
      designDocMarkdown: "",
      bump: "patch",
    });
    octokit.mergePull(0);

    await writeFile(path.join(skillDir, "references", "guide.md"), "changed\n", "utf8");
    await adapter(octokit).publishViaPr({
      skillDir,
      manifest: emptyManifest,
      evalReport,
      designDocMarkdown: "",
      bump: "patch",
    });
    octokit.mergePull(1);

    const result = await adapter(octokit).rollbackViaPr("demo", "0.1.0");
    expect(result.newVersion).toBe("0.1.2");
    const [pr] = octokit.prs.slice(-1);
    expect(pr?.body).toContain("`0.1.0`");
    expect(pr?.head).toContain("skillbuilder/rollback-demo-to-v0.1.0");

    octokit.mergePull(2);
    const index = await adapter(octokit).fetchIndex(null);
    const manifest = index.manifests["demo"]?.manifest;
    expect(manifest?.version).toBe("0.1.2");
    expect(manifest?.history.at(-1)?.note).toBe("rollback về `0.1.0`");
    expect(manifest?.history).toHaveLength(3);
  });

  it("rejects an unknown version", async () => {
    const octokit = new FakeOctokit({ "README.md": "registry\n" });
    await adapter(octokit).publishViaPr({
      skillDir,
      manifest: emptyManifest,
      evalReport,
      designDocMarkdown: "",
      bump: "patch",
    });
    octokit.mergePull(0);

    await expect(adapter(octokit).rollbackViaPr("demo", "9.9.9")).rejects.toMatchObject({
      kind: "VALIDATION_ERROR",
    });
  });
});

describe("GitHubRegistryAdapter.checkCodeowners", () => {
  it("reports CODEOWNERS coverage of scripts", async () => {
    const withCodeowners = new FakeOctokit({
      ".github/CODEOWNERS": "skills/*/scripts/** @team\n",
    });
    expect(await adapter(withCodeowners).checkCodeowners()).toEqual({
      exists: true,
      protectsScripts: true,
    });

    const without = new FakeOctokit({ "README.md": "x" });
    expect(await adapter(without).checkCodeowners()).toEqual({
      exists: false,
      protectsScripts: false,
    });
  });
});

describe("GitHubRegistryAdapter error mapping", () => {
  it("maps 404 to VALIDATION_ERROR and 401 to AUTH_ERROR", async () => {
    const notFound = new FakeOctokit({});
    notFound.git.getRef = async () => {
      throw Object.assign(new Error("Not Found"), { status: 404 });
    };
    await expect(adapter(notFound).fetchIndex(null)).rejects.toMatchObject({
      kind: "VALIDATION_ERROR",
    });

    const unauthorized = new FakeOctokit({});
    unauthorized.git.getRef = async () => {
      throw Object.assign(new Error("Bad credentials"), { status: 401 });
    };
    await expect(adapter(unauthorized).fetchIndex(null)).rejects.toMatchObject({
      kind: "AUTH_ERROR",
    });
  });

  it("requires an injected Octokit instance", () => {
    expect(
      () =>
        new GitHubRegistryAdapter({
          owner: "org",
          repo: "skills",
          auth,
        }),
    ).toThrow(/Octokit/);
  });
});

describe("GitHubRegistryAdapter.getFileText", () => {
  it("returns file contents from the default branch", async () => {
    const octokit = new FakeOctokit({ "docs/notes.md": "hello\n" });
    expect(await adapter(octokit).getFileText("docs/notes.md")).toBe("hello\n");
    expect(await adapter(octokit).getFileText("missing.md")).toBeNull();
  });

  it("leaves the local skill directory untouched", async () => {
    const octokit = new FakeOctokit({});
    const before = await readFile(path.join(skillDir, "SKILL.md"), "utf8");
    await adapter(octokit).publishViaPr({
      skillDir,
      manifest: emptyManifest,
      evalReport,
      designDocMarkdown: "",
      bump: "patch",
    });
    expect(await readFile(path.join(skillDir, "SKILL.md"), "utf8")).toBe(before);
  });
});
