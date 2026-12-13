import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SkillBuilderConfigSchema } from "../../../src/core/config/schema.js";
import { StateStore } from "../../../src/core/pipeline/state-store.js";
import { createSecretRedactor } from "../../../src/core/security/secret-redactor.js";
import { runIngestStage, toSourceFileName } from "../../../src/core/stages/ingest.js";
import { NormalizedSourceBundleSchema } from "../../../src/core/schemas/artifacts.js";
import type { IngestResult, SourceConnector } from "../../../src/core/ports/interfaces.js";

let projectDir: string;
let stateStore: StateStore;
let runId: string;
let config: ReturnType<typeof SkillBuilderConfigSchema.parse>;

function connector(prefix: string, result: IngestResult): SourceConnector {
  return {
    canHandle: (uri) => uri.startsWith(prefix),
    preflight: async () => ({ ok: true, problems: [] }),
    ingest: async () => result,
  };
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-ingest-test-"));
  stateStore = new StateStore(projectDir);
  config = SkillBuilderConfigSchema.parse({});
  const manifest = await stateStore.createRun({
    kind: "build",
    config,
    cliVersions: {},
    gitSha: null,
    seed: 1,
    model: null,
  });
  runId = manifest.runId;
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

describe("toSourceFileName", () => {
  it("produces a filesystem-safe markdown name", () => {
    expect(toSourceFileName("docs/SOP File!.md")).toBe("docs-SOP-File-.md");
    expect(toSourceFileName("...")).toBe("source.md");
  });
});

describe("runIngestStage", () => {
  it("redacts secrets, then writes 01-sources/*.md and the bundle atomically", async () => {
    const fake = connector("local:", {
      items: [
        {
          id: "doc-a",
          uri: "local:doc-a",
          title: "Doc A",
          markdown: `token sk-ant-${"abcdefghijklmnopqrstuvwxyz012345"}`,
          tokenCount: 60,
          redactedCount: 0,
          provenance: { kind: "file" },
        },
      ],
      droppedItems: [{ uri: "local:scan.pdf", reason: "scanned-pdf-no-text-layer" }],
    });

    const bundle = await runIngestStage(
      { runId, sources: ["local:doc-a"], config },
      { connectors: [fake], redactor: createSecretRedactor(), stateStore },
    );

    expect(bundle.schema_version).toBe("1.0");
    expect(bundle.items[0]?.redactedCount).toBe(1);
    expect(bundle.items[0]?.markdown).toContain("[REDACTED:");

    const runDir = stateStore.getRunDir(runId);
    const sourceText = await readFile(path.join(runDir, "01-sources", "doc-a.md"), "utf8");
    expect(sourceText).toContain("[REDACTED:");

    const bundleText = await readFile(path.join(runDir, "01-sources.bundle.json"), "utf8");
    expect(NormalizedSourceBundleSchema.safeParse(JSON.parse(bundleText)).success).toBe(true);
    expect(JSON.parse(bundleText).droppedItems).toHaveLength(1);
  });

  it("picks the first connector that handles the URI and errors when none does", async () => {
    const first = connector("local:", { items: [], droppedItems: [] });
    const second = connector("other:", {
      items: [
        {
          id: "from-second",
          uri: "other:x",
          title: "x",
          markdown: "content",
          tokenCount: 2,
          redactedCount: 0,
          provenance: { kind: "file" },
        },
      ],
      droppedItems: [],
    });

    const bundle = await runIngestStage(
      { runId, sources: ["other:x"], config },
      { connectors: [first, second], redactor: createSecretRedactor(), stateStore },
    );
    expect(bundle.items[0]?.id).toBe("from-second");

    await expect(
      runIngestStage(
        { runId, sources: ["unknown:x"], config },
        { connectors: [first], redactor: createSecretRedactor(), stateStore },
      ),
    ).rejects.toMatchObject({ kind: "CONFIG_INVALID" });
  });

  it("rejects an empty source list", async () => {
    await expect(
      runIngestStage(
        { runId, sources: [], config },
        { connectors: [], redactor: createSecretRedactor(), stateStore },
      ),
    ).rejects.toMatchObject({ kind: "CONFIG_INVALID" });
  });

  it("fails when every source is dropped by the budget", async () => {
    const fake = connector("local:", {
      items: [
        {
          id: "big",
          uri: "local:big",
          title: "big",
          markdown: "x".repeat(4000),
          tokenCount: 1000,
          redactedCount: 0,
          provenance: { kind: "file" },
        },
      ],
      droppedItems: [],
    });

    const tightConfig = SkillBuilderConfigSchema.parse({
      ingest: { maxTokensPerSource: 10, maxTotalTokens: 20 },
    });

    await expect(
      runIngestStage(
        { runId, sources: ["local:big"], config: tightConfig },
        { connectors: [fake], redactor: createSecretRedactor(), stateStore },
      ),
    ).rejects.toMatchObject({ kind: "VALIDATION_ERROR" });

    const sourcesDirExists = await stat(path.join(stateStore.getRunDir(runId), "01-sources")).then(
      () => true,
      () => false,
    );
    expect(sourcesDirExists).toBe(false);
  });
});
