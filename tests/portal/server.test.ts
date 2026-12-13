import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  startPortalServer,
  type PortalDeps,
  type PortalHandle,
  type RunDetail,
  type RunSummary,
} from "../../src/portal/server.js";
import {
  PortalMetadataStore,
  type PortalSkillMetadata,
} from "../../src/core/portal/metadata.js";
import { StateStore } from "../../src/core/pipeline/state-store.js";
import { createSecretRedactor } from "../../src/core/security/secret-redactor.js";
import type { PipelineEvent } from "../../src/core/ports/interfaces.js";
import { createError } from "../../src/core/errors.js";

const TOKEN = "test-token";
const assetsDir = path.resolve("assets", "portal");

let projectDir: string;
let stateStore: StateStore;
let metadata: PortalMetadataStore;
let handle: PortalHandle | null;
let listeners: Array<(event: PipelineEvent) => void>;
let calls: string[];
let buildError: Error | null;
let lastPublish: { runId: string; repo?: string; bump?: string } | null;

const summary: RunSummary = {
  runId: "20260101-000000-abcdef",
  kind: "build",
  state: "PAUSED_HITL",
  currentStage: "test-gen",
  updatedAt: "2026-01-01T00:00:00.000Z",
  score: null,
};

const detail: RunDetail = {
  ...summary,
  manifest: { runId: summary.runId, state: "PAUSED_HITL" },
  metrics: null,
  report: null,
  interaction: null,
  docs: {},
  evaluations: [
    {
      source: "holdout.report.json",
      iteration: null,
      set: "holdout",
      score: 0.81,
      triggerF1: 0.9,
      triggerPrecision: 1,
      triggerRecall: 0.8,
      qualityWinRate: 0.72,
      passed: true,
      onlyGeneratedTests: false,
      repeats: 1,
      harnessVersion: "fake",
      cases: [
        {
          caseId: "pos-1",
          kind: "trigger-positive",
          activated: true,
          qualityScore: null,
          judgeReason: null,
          timedOut: false,
        },
      ],
    },
  ],
  baseline: { modelId: "claude-test", entries: 2 },
  optimize: {
    iterations: [
      { iteration: 0, score: 0.5, triggerF1: 0.4, qualityWinRate: 0.6 },
      { iteration: 1, score: 0.81, triggerF1: 0.9, qualityWinRate: 0.72 },
    ],
    bestIteration: 1,
    stoppedReason: "passed",
    holdoutScores: [{ iteration: 1, score: 0.81, passed: true }],
  },
  stages: [
    { id: "ingest", status: "done" },
    { id: "design", status: "done" },
    { id: "test-gen", status: "active" },
    { id: "eval", status: "pending" },
    { id: "optimize", status: "pending" },
    { id: "package", status: "pending" },
  ],
};

function buildDeps(): PortalDeps {
  return {
    projectRoot: projectDir,
    stateStore,
    metadata,
    version: "0.1.0",
    docs: async (record: PortalSkillMetadata) => ({
      "USAGE.md": `# ${record.name}`,
      "FUNCTIONS.md": "# functions",
      "STRUCTURE.md": "# structure",
    }),
    plan: async () => {
      calls.push("plan");
      return {
        schema_version: "1.0",
        planId: "plan-1",
        createdAt: "2026-01-01T00:00:00.000Z",
        ok: true,
        skillName: "sop-onboarding",
        flags: { hitlReview: true, autoApprove: false, forceOverwrite: false, allowScripts: false },
        sources: [{ uri: "./docs", kind: "directory", exists: true, warnings: [] }],
        impact: {
          allowedTools: ["Read"],
          estimatedAgentCalls: 280,
          estimatedCostUsd: null,
          workspaceRoot: projectDir,
        },
        stages: [],
        questions: [],
      };
    },
    startBuild: async () => {
      calls.push("build");
      if (buildError !== null) {
        throw buildError;
      }
      return { runId: "run-new" };
    },
    resumeBuild: async () => {
      calls.push("resume");
      return { state: "PASSED" as const };
    },
    decide: async (_runId, decision) => {
      calls.push(`decide:${decision}`);
      return { decision };
    },
    publish: async (runId, repo, bump) => {
      calls.push("publish");
      lastPublish = { runId, ...(repo !== undefined ? { repo } : {}), ...(bump !== undefined ? { bump } : {}) };
      return { prUrl: "https://github.example/pull/1", version: "1.0.0" };
    },
    listRuns: async () => [summary],
    readRun: async (runId) => {
      if (runId !== summary.runId) {
        throw createError("VALIDATION_ERROR", `Không tìm thấy run "${runId}"`);
      }
      return detail;
    },
    subscribe: (listener) => {
      listeners.push(listener);
      return () => {
        listeners = listeners.filter((item) => item !== listener);
      };
    },
  };
}

function url(pathname: string): string {
  return `${handle?.url.split("/?")[0] ?? ""}${pathname}`;
}

async function request(
  pathname: string,
  options: RequestInit & { readonly auth?: boolean } = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers: Record<string, string> = {
    ...(options.auth === false ? {} : { authorization: `Bearer ${TOKEN}` }),
  };
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }
  const response = await fetch(url(pathname), { ...options, headers });
  const text = await response.text();
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = text ? JSON.parse(text) : {};
    body = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    body = { raw: text };
  }
  return { status: response.status, body };
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-portal-server-"));
  stateStore = new StateStore(projectDir);
  metadata = new PortalMetadataStore(projectDir, createSecretRedactor());
  listeners = [];
  calls = [];
  buildError = null;
  lastPublish = null;

  handle = await startPortalServer(buildDeps(), { token: TOKEN, assetsDir, port: 0 });
});

afterEach(async () => {
  await handle?.close();
  handle = null;
  await rm(projectDir, { recursive: true, force: true });
});

describe("portal server", () => {
  it("serves health without a token and rejects API calls without one", async () => {
    const health = await request("/api/health", { auth: false });
    expect(health.status).toBe(200);
    expect(health.body["ok"]).toBe(true);
    expect(health.body["projectRoot"]).toBe(projectDir);

    const unauthorized = await request("/api/skills", { auth: false });
    expect(unauthorized.status).toBe(401);
    expect((unauthorized.body["error"] as { message: string }).message).toContain("Token");
  });

  it("serves the static SPA without a token", async () => {
    const response = await fetch(url("/"));
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("SkillBuilder");
    expect(html).toContain("Hồ sơ kỹ năng");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("creates, reads, and lists portal metadata", async () => {
    const created = await request("/api/skills/sop-onboarding", {
      method: "PUT",
      body: JSON.stringify({
        description: "Quy trình onboarding",
        functions: ["Tóm tắt SOP"],
        structure: "SKILL.md",
        usage: "Dùng khi onboarding",
        audience: "BrSE",
      }),
    });
    expect(created.status).toBe(200);
    expect((created.body["metadata"] as { name: string }).name).toBe("sop-onboarding");

    const listed = await request("/api/skills");
    expect(listed.body["skills"]).toHaveLength(1);

    const one = await request("/api/skills/sop-onboarding");
    expect(one.status).toBe(200);
    expect((one.body["metadata"] as { description: string }).description).toBe("Quy trình onboarding");
    expect((one.body["docs"] as Record<string,string>)["USAGE.md"]).toContain("sop-onboarding");

    const docs = await request("/api/skills/sop-onboarding/docs");
    expect((docs.body["files"] as Record<string,string>)["FUNCTIONS.md"]).toBe("# functions");

    const missing = await request("/api/skills/unknown-skill");
    expect(missing.status).toBe(404);
  });

  it("validates the metadata body", async () => {
    const badName = await request("/api/skills/Bad_Name", {
      method: "PUT",
      body: JSON.stringify({ description: "x" }),
    });
    expect(badName.status).toBe(400);
    expect((badName.body["error"] as { message: string }).message).toContain("kebab-case");

    const badJson = await request("/api/skills/ok-skill", { method: "PUT", body: "{oops" });
    expect(badJson.status).toBe(400);
  });

  it("runs plan and reports build conflicts as 409", async () => {
    const plan = await request("/api/plan", {
      method: "POST",
      body: JSON.stringify({ sources: ["./docs"], hitlReview: true }),
    });
    expect(plan.status).toBe(200);
    expect((plan.body["plan"] as { planId: string }).planId).toBe("plan-1");

    buildError = createError("LOCK_CONFLICT", "Đang có build chạy");
    const conflict = await request("/api/builds", {
      method: "POST",
      body: JSON.stringify({ sources: ["./docs"], autoApprove: true }),
    });
    expect(conflict.status).toBe(409);
    expect((conflict.body["error"] as { message: string }).message).toContain("build");
  });

  it("starts a build, resumes, decides, and publishes through deps", async () => {
    const started = await request("/api/builds", {
      method: "POST",
      body: JSON.stringify({ sources: ["./docs"], hitlReview: true }),
    });
    expect(started.status).toBe(202);
    expect(started.body["runId"]).toBe("run-new");

    const resumed = await request(`/api/builds/${summary.runId}/resume`, { method: "POST", body: "{}" });
    expect(resumed.body["state"]).toBe("PASSED");

    const decided = await request(`/api/builds/${summary.runId}/decide`, {
      method: "POST",
      body: JSON.stringify({ decision: "approve", note: "ok" }),
    });
    expect(decided.status).toBe(200);
    expect((decided.body["postRun"] as { decision: string }).decision).toBe("approve");

    const published = await request(`/api/builds/${summary.runId}/publish`, {
      method: "POST",
      body: JSON.stringify({ repo: "org/skills", bump: "minor" }),
    });
    expect(String(published.body["prUrl"])).toContain("pull/1");
    expect(lastPublish).toEqual({ runId: summary.runId, repo: "org/skills", bump: "minor" });

    expect(calls).toEqual(["build", "resume", "decide:approve", "publish"]);
  });

  it("returns 404 for an unknown run", async () => {
    const missing = await request("/api/builds/unknown-run");
    expect(missing.status).toBe(400);
    expect((missing.body["error"] as { message: string }).message).toContain("unknown-run");
  });

  it("streams pipeline events over SSE", async () => {
    const controller = new AbortController();
    const response = await fetch(`${url("/api/events")}?token=${TOKEN}`, {
      signal: controller.signal,
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(response.headers.get("content-type")).toContain("text/event-stream");

    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const read = async (): Promise<void> => {
      const chunk = await reader?.read();
      if (chunk?.value) {
        buffer += decoder.decode(chunk.value);
      }
    };

    await read();
    for (const listener of listeners) {
      listener({
        type: "stage-finished",
        runId: summary.runId,
        stage: "eval",
        timestamp: "2026-01-01T00:00:00.000Z",
      });
    }
    await read();

    expect(buffer).toContain("event: ready");
    expect(buffer).toContain("event: pipeline");
    expect(buffer).toContain("stage-finished");
    controller.abort();
  });
});
