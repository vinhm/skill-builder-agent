import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  extractGitHubHostname,
  resolveGitHubAuth,
} from "../../../src/adapters/registry/github-auth.js";
import { RegistryCacheStore } from "../../../src/adapters/registry/registry-cache-store.js";
import {
  formatPublishPrBody,
  formatRollbackPrBody,
} from "../../../src/adapters/registry/pr-formatter.js";
import { ARTIFACT_SCHEMA_VERSION, type EvalReport } from "../../../src/core/schemas/artifacts.js";
import { isSkillBuilderError } from "../../../src/core/errors.js";

const evalReport: EvalReport = {
  schema_version: ARTIFACT_SCHEMA_VERSION,
  set: "all",
  harnessVersion: "claude-cli",
  repeats: 1,
  triggerPrecision: 0.9,
  triggerRecall: 0.8,
  triggerF1: 0.85,
  qualityWinRate: 0.7,
  score: 0.775,
  passed: true,
  onlyGeneratedTests: true,
  userCasesSummary: null,
  cases: [],
  tokenUsage: { input: 10, output: 5 },
  costUsd: 0.01,
};

describe("extractGitHubHostname", () => {
  it("maps the public API to github.com and keeps GHES hosts", () => {
    expect(extractGitHubHostname(undefined)).toBe("github.com");
    expect(extractGitHubHostname(null)).toBe("github.com");
    expect(extractGitHubHostname("https://api.github.com")).toBe("github.com");
    expect(extractGitHubHostname("https://ghe.example.com/api/v3")).toBe("ghe.example.com");
    expect(extractGitHubHostname("not a url")).toBe("github.com");
  });
});

describe("resolveGitHubAuth", () => {
  it("prefers GITHUB_TOKEN and never calls gh", async () => {
    let ghCalls = 0;
    const auth = await resolveGitHubAuth({
      apiUrl: "https://api.github.com",
      env: { GITHUB_TOKEN: "  token-from-env  " },
      cwd: process.cwd(),
      runGhToken: async () => {
        ghCalls += 1;
        return "token-from-gh";
      },
    });

    expect(auth.token).toBe("token-from-env");
    expect(auth.source).toBe("env");
    expect(auth.hostname).toBe("github.com");
    expect(ghCalls).toBe(0);
  });

  it("falls back to gh auth token for GHES and ignores SKILLBUILDER_* variables", async () => {
    const seen: string[] = [];
    const auth = await resolveGitHubAuth({
      apiUrl: "https://ghe.example.com/api/v3",
      env: { SKILLBUILDER_GITHUB_TOKEN: "should-be-ignored" },
      cwd: "/repo",
      runGhToken: async (hostname) => {
        seen.push(hostname);
        return "gh-token";
      },
    });

    expect(auth).toMatchObject({
      token: "gh-token",
      source: "gh-cli",
      hostname: "ghe.example.com",
      apiBaseUrl: "https://ghe.example.com/api/v3",
    });
    expect(seen).toEqual(["ghe.example.com"]);
  });

  it("throws AUTH_ERROR without leaking a token when nothing is available", async () => {
    const error = await resolveGitHubAuth({
      env: {},
      cwd: "/repo",
      runGhToken: async () => null,
    }).catch((caught: unknown) => caught);

    expect(isSkillBuilderError(error)).toBe(true);
    if (isSkillBuilderError(error)) {
      expect(error.kind).toBe("AUTH_ERROR");
      expect(error.message).toContain("GITHUB_TOKEN");
      expect(error.message).toContain("gh auth login");
      expect(error.message).not.toContain("ghp_");
    }
  });
});

describe("RegistryCacheStore", () => {
  let projectDir: string;

  beforeEach(async () => {
    projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-registry-cache-"));
  });

  afterEach(async () => {
    await rm(projectDir, { recursive: true, force: true });
  });

  const cache = {
    schema_version: ARTIFACT_SCHEMA_VERSION,
    repo: "org/skills",
    branchSha: "sha-1",
    manifests: {},
  } as const;

  it("writes and reads per-repo entries atomically", async () => {
    const store = new RegistryCacheStore(projectDir);
    await store.write("github.com/org/skills", cache);

    expect(await store.read("github.com/org/skills")).toEqual(cache);
    expect(await store.read("github.com/org/other")).toBeNull();
  });

  it("keeps separate repos in one file", async () => {
    const store = new RegistryCacheStore(projectDir);
    await store.write("github.com/org/a", { ...cache, repo: "org/a" });
    await store.write("ghe.example.com/org/b", { ...cache, repo: "org/b" });

    expect((await store.read("github.com/org/a"))?.repo).toBe("org/a");
    expect((await store.read("ghe.example.com/org/b"))?.repo).toBe("org/b");
  });

  it("returns null for a missing or version-mismatched file", async () => {
    const store = new RegistryCacheStore(projectDir);
    expect(await store.read("github.com/org/skills")).toBeNull();

    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(path.join(projectDir, ".skillbuilder"), { recursive: true });
    await writeFile(
      store.filePath,
      JSON.stringify({ schema_version: "0.9", repos: { key: cache } }),
      "utf8",
    );
    expect(await store.read("key")).toBeNull();
  });
});

describe("PR body formatting", () => {
  it("puts the onlyGeneratedTests warning first and includes the eval summary", () => {
    const body = formatPublishPrBody({
      skillName: "demo",
      version: "1.2.3",
      evalReport,
      designDocMarkdown: "# Skill design: demo",
      holdoutEvalCount: 2,
      previousHoldoutScores: [0.5, 0.6],
      scriptFiles: ["scripts/run.sh"],
      provenanceSources: ["file:///docs/sop.md"],
    });

    expect(body.startsWith("> [!WARNING]")).toBe(true);
    expect(body).toContain("onlyGeneratedTests");
    expect(body).toContain("| score | 0.7750 |");
    expect(body).toContain("| triggerF1 | 0.8500 |");
    expect(body).toContain("| qualityWinRate | 0.7000 |");
    expect(body).toContain("holdout evaluations | 2");
    expect(body).toContain("`scripts/run.sh`");
    expect(body).toContain("`file:///docs/sop.md`");
    expect(body).toContain("# Skill design: demo");
  });

  it("omits the warning when user-written tests exist", () => {
    const body = formatPublishPrBody({
      skillName: "demo",
      version: "1.0.0",
      evalReport: { ...evalReport, onlyGeneratedTests: false },
      designDocMarkdown: "",
    });
    expect(body.includes("[!WARNING]")).toBe(false);
  });

  it("wraps the rollback target in backticks and warns about local copies", () => {
    const body = formatRollbackPrBody({
      skillName: "demo",
      newVersion: "1.4.1",
      targetVersion: "1.3.0",
      historicalEvalSummary: {
        score: 0.8,
        triggerF1: 0.9,
        qualityWinRate: 0.7,
        passed: true,
        onlyGeneratedTests: false,
      },
    });

    expect(body).toContain("`1.3.0`");
    expect(body).toContain("v1.4.1");
    expect(body).toContain("must update their local copy");
    expect(body).toContain("| score | 0.8000 |");
  });
});
