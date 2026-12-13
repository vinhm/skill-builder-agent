import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startPortal } from "../../src/cli/commands/portal-command.js";
import { createCliContext, type CliCommandContext } from "../../src/cli/composition.js";
import { runCli } from "../../src/cli/index.js";
import { StateStore } from "../../src/core/pipeline/state-store.js";
import { createError } from "../../src/core/errors.js";
import type { PipelineOrchestrator } from "../../src/core/pipeline/orchestrator.js";
import type { PortalHandle } from "../../src/portal/server.js";
import { createTestIo } from "../fixtures/cli/io.js";

let projectDir: string;
let stateStore: StateStore;
let io: ReturnType<typeof createTestIo>;
let handle: PortalHandle | null;

function fakeOrchestrator(): PipelineOrchestrator {
  return {
    runBuild: async () => {
      throw createError("VALIDATION_ERROR", "not used in this test");
    },
    runEval: async () => {
      throw createError("VALIDATION_ERROR", "not used in this test");
    },
    runResume: async () => {
      throw createError("VALIDATION_ERROR", "not used in this test");
    },
  } as unknown as PipelineOrchestrator;
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-portal-cli-"));
  stateStore = new StateStore(projectDir);
  io = createTestIo();
  handle = null;
});

afterEach(async () => {
  await handle?.close();
  handle = null;
  await rm(projectDir, { recursive: true, force: true });
});

describe("startPortal", () => {
  it("starts on a free port with a token in the URL and serves the API", async () => {
    const ctx: CliCommandContext = await createCliContext(
      { cwd: projectDir, env: {}, io, stateStore, createOrchestrator: fakeOrchestrator },
      { json: true, autoApprove: false },
    );

    handle = await startPortal(ctx, { port: 0, open: false });

    expect(handle.port).toBeGreaterThan(0);
    expect(handle.url).toContain("token=");
    expect(handle.token.length).toBeGreaterThan(10);

    const origin = handle.url.split("/?")[0] as string;
    const health = await fetch(`${origin}/api/health`);
    expect(health.status).toBe(200);

    const unauthorized = await fetch(`${origin}/api/skills`);
    expect(unauthorized.status).toBe(401);

    const authorized = await fetch(`${origin}/api/skills`, {
      headers: { authorization: `Bearer ${handle.token}` },
    });
    expect(authorized.status).toBe(200);
    const body = (await authorized.json()) as { skills: unknown[] };
    expect(body.skills).toEqual([]);
  });

  it("closes cleanly and stops accepting connections", async () => {
    const ctx = await createCliContext(
      { cwd: projectDir, env: {}, io, stateStore, createOrchestrator: fakeOrchestrator },
      { json: true, autoApprove: false },
    );
    const first = await startPortal(ctx, { port: 0, open: false });
    const origin = first.url.split("/?")[0] as string;
    await first.close();

    await expect(fetch(`${origin}/api/health`)).rejects.toBeTruthy();
    handle = null;
  });
});

describe("portal CLI routing", () => {
  it("lists the portal command in help", async () => {
    const helpIo = createTestIo();
    expect(await runCli(["--help"], { cwd: projectDir, env: {}, io: helpIo })).toBe(0);
    expect(helpIo.output()).toContain("portal");
  });
});
