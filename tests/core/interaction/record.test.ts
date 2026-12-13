import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { InteractionStore } from "../../../src/core/interaction/record.js";
import { INTERACTION_SCHEMA_VERSION } from "../../../src/core/interaction/types.js";
import { StateStore } from "../../../src/core/pipeline/state-store.js";
import { createSecretRedactor } from "../../../src/core/security/secret-redactor.js";
import { SkillBuilderConfigSchema } from "../../../src/core/config/schema.js";

let projectDir: string;
let stateStore: StateStore;
let runId: string;
const config = SkillBuilderConfigSchema.parse({});

async function newRun(): Promise<string> {
  const manifest = await stateStore.createRun({
    kind: "build",
    config,
    cliVersions: {},
    gitSha: null,
    seed: 1,
    model: null,
  });
  return manifest.runId;
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-record-test-"));
  stateStore = new StateStore(projectDir);
  runId = await newRun();
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

describe("InteractionStore", () => {
  it("creates a record with request, plan and decisions", async () => {
    const store = new InteractionStore(stateStore, runId);

    const record = await store.initialize({
      request: { text: "build SOP", source: "agent", at: new Date().toISOString() },
      plan: null,
      decisions: {
        schema_version: INTERACTION_SCHEMA_VERSION,
        skillName: "sop-onboarding",
      },
      changes: [{ at: new Date().toISOString(), field: "hitlReview", from: "false", to: "true" }],
    });

    expect(record.runId).toBe(runId);
    expect(record.request?.text).toBe("build SOP");
    expect(record.decisions?.skillName).toBe("sop-onboarding");
    expect(record.changes).toHaveLength(1);
    expect(await store.read()).toEqual(record);
  });

  it("appends confirmations without losing earlier data", async () => {
    const store = new InteractionStore(stateStore, runId);
    await store.initialize({ request: null, plan: null, decisions: null, changes: [] });

    await store.appendConfirmation({ kind: "impact", approved: true });
    await store.appendConfirmation({ kind: "hitl", approved: null, note: "chờ duyệt" });

    const record = await store.read();
    expect(record?.confirmations).toEqual([
      expect.objectContaining({ kind: "impact", approved: true, note: null }),
      expect.objectContaining({ kind: "hitl", approved: null, note: "chờ duyệt" }),
    ]);
  });

  it("records a post-run decision and mirrors it as a confirmation", async () => {
    const store = new InteractionStore(stateStore, runId);
    await store.initialize({ request: null, plan: null, decisions: null, changes: [] });

    const record = await store.setPostRun({
      decision: "publish",
      note: "điểm đạt",
      actor: "qc",
    });

    expect(record.postRun).toMatchObject({ decision: "publish", note: "điểm đạt", actor: "qc" });
    expect(record.confirmations.at(-1)).toMatchObject({ kind: "post-run", approved: true });
  });

  it("redacts secrets before writing", async () => {
    const store = new InteractionStore(stateStore, runId, createSecretRedactor());
    await store.initialize({
      request: {
        text: "token sk-ant-abcdefghijklmnopqrstuvwxyz012345",
        source: "cli",
        at: new Date().toISOString(),
      },
      plan: null,
      decisions: null,
      changes: [],
    });

    const record = await store.read();
    expect(record?.request?.text).not.toContain("sk-ant-abcdefghijklmnopqrstuvwxyz012345");
    expect(record?.request?.text).toContain("[REDACTED:");
  });

  it("returns null for a missing or corrupt record", async () => {
    const store = new InteractionStore(stateStore, runId);
    expect(await store.read()).toBeNull();

    await stateStore.writeArtifactText(runId, "interaction.json", "{not json");
    expect(await store.read()).toBeNull();
  });

  it("refuses to append to a run without a record", async () => {
    const otherRun = await newRun();
    const store = new InteractionStore(stateStore, otherRun);

    await expect(store.appendConfirmation({ kind: "impact", approved: true })).rejects.toMatchObject({
      kind: "VALIDATION_ERROR",
    });
    await expect(store.setPostRun({ decision: "hold" })).rejects.toMatchObject({
      kind: "VALIDATION_ERROR",
    });
  });

  it("keeps createdAt when re-initialised and preserves confirmations", async () => {
    const store = new InteractionStore(stateStore, runId);
    const first = await store.initialize({ request: null, plan: null, decisions: null, changes: [] });
    await store.appendConfirmation({ kind: "impact", approved: true });

    const second = await store.initialize({
      request: { text: "resume", source: "agent", at: new Date().toISOString() },
      plan: null,
      decisions: null,
      changes: [],
    });

    expect(second.createdAt).toBe(first.createdAt);
    expect(second.confirmations).toHaveLength(1);
    expect(second.request?.text).toBe("resume");
  });

  it("writes the artifact under runs/<run-id>/interaction.json", async () => {
    const store = new InteractionStore(stateStore, runId);
    await store.initialize({ request: null, plan: null, decisions: null, changes: [] });

    const filePath = path.join(stateStore.getRunDir(runId), "interaction.json");
    const parsed = JSON.parse(await readFile(filePath, "utf8"));
    expect(parsed.runId).toBe(runId);
    expect(parsed.schema_version).toBe(INTERACTION_SCHEMA_VERSION);
  });
});

