import { mkdtemp, readFile, readdir, rm, stat, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SkillBuilderConfigSchema } from "../../../src/core/config/schema.js";
import { isSkillBuilderError } from "../../../src/core/errors.js";
import { StateStore } from "../../../src/core/pipeline/state-store.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  BaselineCacheSchema,
  EvalSuiteSchema,
  MetricsSchema,
  type BaselineCache,
} from "../../../src/core/schemas/artifacts.js";

describe("StateStore", () => {
  const tempDirs: string[] = [];

  async function createTempProject(): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), "sba-state-store-"));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  describe("ensureRoot & .gitignore", () => {
    it("creates .skillbuilder/runs and .skillbuilder/.gitignore ignoring all contents", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);

      await store.ensureRoot();

      const runsStat = await stat(path.join(root, ".skillbuilder", "runs"));
      expect(runsStat.isDirectory()).toBe(true);

      const gitignore = await readFile(path.join(root, ".skillbuilder", ".gitignore"), "utf8");
      expect(gitignore.split(/\r?\n/).map((line) => line.trim())).toContain("*");
    });

    it("is idempotent when called multiple times and repairs .gitignore lacking *", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);

      await store.ensureRoot();
      await store.ensureRoot();

      const gitignorePath = path.join(root, ".skillbuilder", ".gitignore");
      expect((await readFile(gitignorePath, "utf8")).trim()).toBe("*");

      await writeFile(gitignorePath, "# custom comment only\n", "utf8");
      await store.ensureRoot();
      expect((await readFile(gitignorePath, "utf8")).trim()).toBe("*");
    });
  });

  describe("getRunDir validation", () => {
    it("rejects blank, dot, or path-separator runIds", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);

      for (const badId of ["", "   ", ".", "..", "a/b", "a\\b"]) {
        expect(() => store.getRunDir(badId)).toThrowError(/Invalid runId/);
      }
    });
  });

  describe("createRun, readManifest & updateManifest", () => {
    it("creates a time-sortable run directory and sanitized RunManifest", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);
      const config = SkillBuilderConfigSchema.parse({
        github: { apiUrl: "https://user:ghp_secret1234567890@api.github.com" },
        skillCreator: { path: "/tmp/sk-ant-secret1234567890" },
      });

      const manifest = await store.createRun({
        kind: "eval",
        config,
        cliVersions: { claude: "2.1.0" },
        gitSha: "abc1234",
        seed: 42,
        model: "claude-sonnet-4-5",
      });

      expect(manifest.schema_version).toBe(ARTIFACT_SCHEMA_VERSION);
      expect(manifest.runId).toMatch(/^\d{8}-\d{6}-[0-9a-f]{6}$/);
      expect(manifest.kind).toBe("eval");
      expect(manifest.state).toBe("RUNNING");
      expect(manifest.seed).toBe(42);
      expect(manifest.model).toBe("claude-sonnet-4-5");
      expect(manifest.holdoutEvalCount).toBe(0);
      expect(manifest.configSnapshot.github.apiUrl).toBe("https://api.github.com/");
      expect(manifest.configSnapshot.skillCreator.path).toBe("/tmp/[REDACTED]");

      const runDir = store.getRunDir(manifest.runId);
      expect(runDir).toBe(path.join(root, ".skillbuilder", "runs", manifest.runId));

      const loaded = await store.readManifest(manifest.runId);
      expect(loaded).toEqual(manifest);
    });

    it("updates manifest atomically and handles concurrent updates without losing patches", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);
      const config = SkillBuilderConfigSchema.parse({});

      const manifest = await store.createRun({
        kind: "build",
        config,
        cliVersions: {},
        gitSha: null,
        seed: 7,
        model: null,
      });

      await Promise.all([
        store.updateManifest(manifest.runId, { currentStage: "eval" }),
        store.updateManifest(manifest.runId, {
          holdoutEvalCount: 1,
          state: "PASSED",
          configSnapshot: SkillBuilderConfigSchema.parse({
            skillCreator: { path: "/tmp/ghp_secret1234567890" },
          }),
        }),
      ]);

      const updated = await store.readManifest(manifest.runId);
      expect(updated.currentStage).toBe("eval");
      expect(updated.holdoutEvalCount).toBe(1);
      expect(updated.state).toBe("PASSED");
      expect(updated.configSnapshot.skillCreator.path).toBe("/tmp/[REDACTED]");
      expect(updated.runId).toBe(manifest.runId);
      expect(updated.createdAt).toBe(manifest.createdAt);
    });
  });

  describe("atomic artifact writes & reads", () => {
    it("writes and reads validated JSON and text artifacts without leaving .tmp files", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);
      const manifest = await store.createRun({
        kind: "eval",
        config: SkillBuilderConfigSchema.parse({}),
        cliVersions: {},
        gitSha: null,
        seed: 42,
        model: "claude-sonnet-4-5",
      });

      const metrics = {
        schema_version: "1.0" as const,
        agentCalls: 3,
        llmCalls: 1,
        inputTokens: 1200,
        outputTokens: 300,
        costUsd: 0.02,
        totalDurationMs: 4500,
        startedAt: "2026-12-11T20:00:00.000Z",
        updatedAt: "2026-12-11T20:00:04.500Z",
      };

      await store.writeArtifactJson(manifest.runId, "nested/metrics.json", MetricsSchema, metrics);
      const readMetrics = await store.readArtifactJson(
        manifest.runId,
        "nested/metrics.json",
        MetricsSchema,
      );
      expect(readMetrics).toEqual(metrics);

      await store.writeArtifactText(manifest.runId, "transcripts/case-1.jsonl", '{"ok":true}\n');
      const transcript = await store.readArtifactText(manifest.runId, "transcripts/case-1.jsonl");
      expect(transcript).toBe('{"ok":true}\n');

      const nestedFiles = await readdir(path.join(store.getRunDir(manifest.runId), "nested"));
      expect(nestedFiles).toEqual(["metrics.json"]);
    });

    it("rejects schema violations and path traversal without creating target or temp files", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);
      const manifest = await store.createRun({
        kind: "eval",
        config: SkillBuilderConfigSchema.parse({}),
        cliVersions: {},
        gitSha: null,
        seed: 1,
        model: null,
      });

      let schemaErr: unknown;
      try {
        await store.writeArtifactJson(manifest.runId, "bad-metrics.json", MetricsSchema, {
          schema_version: "2.0",
        } as never);
      } catch (err) {
        schemaErr = err;
      }
      expect(isSkillBuilderError(schemaErr)).toBe(true);
      if (isSkillBuilderError(schemaErr)) {
        expect(schemaErr.kind).toBe("SCHEMA_MISMATCH");
        expect(schemaErr.details.filePath).toContain("bad-metrics.json");
      }

      const runFiles = await readdir(store.getRunDir(manifest.runId));
      expect(runFiles).toEqual(["manifest.json"]);

      await expect(
        store.writeArtifactText(manifest.runId, "../outside.txt", "nope"),
      ).rejects.toMatchObject({ kind: "VALIDATION_ERROR" });

      await expect(
        store.writeArtifactText(manifest.runId, path.join(root, "abs.txt"), "nope"),
      ).rejects.toMatchObject({ kind: "VALIDATION_ERROR" });

      await expect(store.writeArtifactText(manifest.runId, "  ", "nope")).rejects.toMatchObject({
        kind: "VALIDATION_ERROR",
      });

      // Field-level schema mismatch (valid schema_version, invalid field type)
      await expect(
        store.writeArtifactJson(manifest.runId, "bad-field.json", MetricsSchema, {
          schema_version: "1.0",
          agentCalls: -1,
        } as never),
      ).rejects.toMatchObject({ kind: "SCHEMA_MISMATCH" });

      // Read missing JSON/text and corrupt JSON
      await expect(
        store.readArtifactJson(manifest.runId, "missing.json", MetricsSchema),
      ).rejects.toMatchObject({ kind: "SCHEMA_MISMATCH" });

      await expect(store.readArtifactText(manifest.runId, "missing.txt")).rejects.toMatchObject({
        kind: "SCHEMA_MISMATCH",
      });

      const corruptPath = path.join(store.getRunDir(manifest.runId), "corrupt.json");
      await writeFile(corruptPath, "{not-json", "utf8");
      await expect(
        store.readArtifactJson(manifest.runId, "corrupt.json", MetricsSchema),
      ).rejects.toMatchObject({
        kind: "SCHEMA_MISMATCH",
        details: { filePath: corruptPath },
      });

      await writeFile(
        corruptPath,
        JSON.stringify({ schema_version: "2.0", agentCalls: 0 }),
        "utf8",
      );
      await expect(
        store.readArtifactJson(manifest.runId, "corrupt.json", MetricsSchema),
      ).rejects.toMatchObject({
        kind: "SCHEMA_MISMATCH",
        details: { filePath: corruptPath },
      });
    });
  });

  describe("exclusive .lock management", () => {
    it("acquires and releases .lock with PID, hostname, and createdAt", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);
      const manifest = await store.createRun({
        kind: "eval",
        config: SkillBuilderConfigSchema.parse({}),
        cliVersions: {},
        gitSha: null,
        seed: 42,
        model: null,
      });

      await store.acquireLock(manifest.runId);
      const lockPath = path.join(store.getRunDir(manifest.runId), ".lock");
      const lockPayload = JSON.parse(await readFile(lockPath, "utf8")) as {
        pid: number;
        hostname: string;
        createdAt: string;
      };

      expect(lockPayload.pid).toBe(process.pid);
      expect(lockPayload.hostname).toBe(os.hostname());
      expect(typeof lockPayload.createdAt).toBe("string");

      await store.releaseLock(manifest.runId);
      await expect(stat(lockPath)).rejects.toMatchObject({ code: "ENOENT" });
    });

    it("rejects live lock conflict without modifying manifest.json", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);
      const manifest = await store.createRun({
        kind: "build",
        config: SkillBuilderConfigSchema.parse({}),
        cliVersions: {},
        gitSha: null,
        seed: 42,
        model: null,
      });

      const manifestPath = path.join(store.getRunDir(manifest.runId), "manifest.json");
      const beforeManifest = await readFile(manifestPath, "utf8");

      await store.acquireLock(manifest.runId);

      let conflictErr: unknown;
      try {
        await store.acquireLock(manifest.runId);
      } catch (err) {
        conflictErr = err;
      }

      expect(isSkillBuilderError(conflictErr)).toBe(true);
      if (isSkillBuilderError(conflictErr)) {
        expect(conflictErr.kind).toBe("LOCK_CONFLICT");
        expect(conflictErr.details.filePath).toContain(".lock");
      }

      const afterManifest = await readFile(manifestPath, "utf8");
      expect(afterManifest).toBe(beforeManifest);
    });

    it("treats EPERM on process.kill(pid, 0) as alive lock conflict", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);
      const manifest = await store.createRun({
        kind: "eval",
        config: SkillBuilderConfigSchema.parse({}),
        cliVersions: {},
        gitSha: null,
        seed: 1,
        model: null,
      });

      const lockPath = path.join(store.getRunDir(manifest.runId), ".lock");
      await writeFile(
        lockPath,
        JSON.stringify({
          pid: 55555,
          hostname: os.hostname(),
          createdAt: "2026-12-11T19:00:00.000Z",
        }),
        "utf8",
      );

      vi.spyOn(process, "kill").mockImplementation((pid: number, signal?: string | number) => {
        if (pid === 55555 && signal === 0) {
          throw Object.assign(new Error("Operation not permitted"), { code: "EPERM" });
        }
        return true;
      });

      await expect(store.acquireLock(manifest.runId)).rejects.toMatchObject({
        kind: "LOCK_CONFLICT",
      });

      //releaseLock must not remove another process's live lock
      await store.releaseLock(manifest.runId);
      const stillExists = await stat(lockPath);
      expect(stillExists.isFile()).toBe(true);
    });

    it("reclaims stale lock when holder PID is dead (ESRCH)", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);
      const manifest = await store.createRun({
        kind: "eval",
        config: SkillBuilderConfigSchema.parse({}),
        cliVersions: {},
        gitSha: null,
        seed: 1,
        model: null,
      });

      const lockPath = path.join(store.getRunDir(manifest.runId), ".lock");
      await writeFile(
        lockPath,
        JSON.stringify({
          pid: 999999,
          hostname: "stale-host",
          createdAt: "2026-12-10T00:00:00.000Z",
        }),
        "utf8",
      );

      vi.spyOn(process, "kill").mockImplementation((pid: number, signal?: string | number) => {
        if (pid === 999999 && signal === 0) {
          throw Object.assign(new Error("No such process"), { code: "ESRCH" });
        }
        return true;
      });

      await store.acquireLock(manifest.runId);
      const lockPayload = JSON.parse(await readFile(lockPath, "utf8")) as {
        pid: number;
        hostname: string;
      };
      expect(lockPayload.pid).toBe(process.pid);
      expect(lockPayload.hostname).toBe(os.hostname());
    });

    it("reclaims corrupt .lock files and handles idempotent/corrupt releaseLock", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);
      const manifest = await store.createRun({
        kind: "eval",
        config: SkillBuilderConfigSchema.parse({}),
        cliVersions: {},
        gitSha: null,
        seed: 1,
        model: null,
      });

      // releaseLock when no lock exists is a safe no-op
      await store.releaseLock(manifest.runId);

      // Corrupt lock file is ignored by releaseLock, then reclaimed by acquireLock
      const lockPath = path.join(store.getRunDir(manifest.runId), ".lock");
      await writeFile(lockPath, "{corrupt", "utf8");
      await store.releaseLock(manifest.runId);
      expect((await stat(lockPath)).isFile()).toBe(true);

      await store.acquireLock(manifest.runId);
      const lockPayload = JSON.parse(await readFile(lockPath, "utf8")) as { pid: number };
      expect(lockPayload.pid).toBe(process.pid);
      await store.releaseLock(manifest.runId);
    });
  });

  describe("validateForResume", () => {
    it("returns manifest when schema_version is 1.0 and all required artifacts are valid", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);
      const manifest = await store.createRun({
        kind: "build",
        config: SkillBuilderConfigSchema.parse({}),
        cliVersions: {},
        gitSha: null,
        seed: 42,
        model: null,
      });

      await store.writeArtifactJson(manifest.runId, "metrics.json", MetricsSchema, {
        schema_version: "1.0",
        agentCalls: 1,
        llmCalls: 1,
        inputTokens: 10,
        outputTokens: 5,
        costUsd: null,
        totalDurationMs: 100,
        startedAt: "2026-12-11T20:00:00.000Z",
        updatedAt: "2026-12-11T20:00:00.100Z",
      });
      await store.writeArtifactText(
        manifest.runId,
        "04-eval.suite.yaml",
        `schema_version: "1.0"\nseed: 42\ncases: []\n`,
      );
      await store.writeArtifactText(manifest.runId, "skill/SKILL.md", "# My Skill\n");

      const resumed = await store.validateForResume(manifest.runId, [
        "metrics.json",
        "04-eval.suite.yaml",
        "skill/SKILL.md",
      ]);
      expect(resumed.runId).toBe(manifest.runId);
    });

    it("rejects mismatched schema_version in manifest.json with filePath", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);
      const manifest = await store.createRun({
        kind: "eval",
        config: SkillBuilderConfigSchema.parse({}),
        cliVersions: {},
        gitSha: null,
        seed: 42,
        model: null,
      });

      const manifestPath = path.join(store.getRunDir(manifest.runId), "manifest.json");
      const raw = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
      raw["schema_version"] = "2.0";
      await writeFile(manifestPath, JSON.stringify(raw), "utf8");

      let err: unknown;
      try {
        await store.validateForResume(manifest.runId, []);
      } catch (caught) {
        err = caught;
      }

      expect(isSkillBuilderError(err)).toBe(true);
      if (isSkillBuilderError(err)) {
        expect(err.kind).toBe("SCHEMA_MISMATCH");
        expect(err.details.filePath).toBe(manifestPath);
      }
    });

    it("rejects missing or schema-mismatched required artifacts with exact filePath", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);
      const manifest = await store.createRun({
        kind: "eval",
        config: SkillBuilderConfigSchema.parse({}),
        cliVersions: {},
        gitSha: null,
        seed: 42,
        model: null,
      });

      const missingPath = path.join(store.getRunDir(manifest.runId), "04-eval.suite.yaml");
      await expect(
        store.validateForResume(manifest.runId, ["04-eval.suite.yaml"]),
      ).rejects.toMatchObject({
        kind: "SCHEMA_MISMATCH",
        details: { filePath: missingPath },
      });

      await mkdir(path.dirname(missingPath), { recursive: true });
      await writeFile(missingPath, `schema_version: "0.9"\nseed: 42\ncases: []\n`, "utf8");
      await expect(
        store.validateForResume(manifest.runId, ["04-eval.suite.yaml"]),
      ).rejects.toMatchObject({
        kind: "SCHEMA_MISMATCH",
        details: { filePath: missingPath },
      });

      const validSuiteYaml = `schema_version: "1.0"\nseed: 42\ncases: []\n`;
      await writeFile(missingPath, validSuiteYaml, "utf8");
      expect(EvalSuiteSchema.safeParse({ schema_version: "1.0", seed: 42, cases: [] }).success).toBe(
        true,
      );

      const badJsonPath = path.join(store.getRunDir(manifest.runId), "metrics.json");
      await writeFile(badJsonPath, "{corrupt json", "utf8");
      await expect(
        store.validateForResume(manifest.runId, ["04-eval.suite.yaml", "metrics.json"]),
      ).rejects.toMatchObject({
        kind: "SCHEMA_MISMATCH",
        details: { filePath: badJsonPath },
      });

      // Directory instead of file
      const dirArtifact = path.join(store.getRunDir(manifest.runId), "subdir");
      await mkdir(dirArtifact, { recursive: true });
      await expect(store.validateForResume(manifest.runId, ["subdir"])).rejects.toMatchObject({
        kind: "SCHEMA_MISMATCH",
        details: { filePath: dirArtifact },
      });

      // Corrupt YAML
      const badYamlPath = path.join(store.getRunDir(manifest.runId), "bad.yml");
      await writeFile(badYamlPath, "key: [unterminated\n", "utf8");
      await expect(store.validateForResume(manifest.runId, ["bad.yml"])).rejects.toMatchObject({
        kind: "SCHEMA_MISMATCH",
        details: { filePath: badYamlPath },
      });

      // JSON missing schema_version
      await writeFile(badJsonPath, JSON.stringify({ ok: true }), "utf8");
      await expect(store.validateForResume(manifest.runId, ["metrics.json"])).rejects.toMatchObject(
        {
          kind: "SCHEMA_MISMATCH",
          details: { filePath: badJsonPath },
        },
      );
    });
  });

  describe("run-scoped baseline cache", () => {
    it("returns empty cache initially, persists per run, and invalidates when model changes", async () => {
      const root = await createTempProject();
      const store = new StateStore(root);
      const runA = await store.createRun({
        kind: "eval",
        config: SkillBuilderConfigSchema.parse({}),
        cliVersions: {},
        gitSha: null,
        seed: 42,
        model: "claude-sonnet-4-5",
      });
      const runB = await store.createRun({
        kind: "eval",
        config: SkillBuilderConfigSchema.parse({}),
        cliVersions: {},
        gitSha: null,
        seed: 42,
        model: "claude-sonnet-4-5",
      });

      const initial = await store.readBaselineCache(runA.runId, "claude-sonnet-4-5");
      expect(initial.schema_version).toBe("1.0");
      expect(initial.modelId).toBe("claude-sonnet-4-5");
      expect(initial.entries).toEqual({});

      const cache: BaselineCache = {
        schema_version: "1.0",
        modelId: "claude-sonnet-4-5",
        harnessVersion: "1.0.0",
        entries: {
          "case-1": {
            finalText: "baseline response",
            usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.001 },
            cachedAt: "2026-12-11T20:05:00.000Z",
          },
        },
      };

      await store.writeBaselineCache(runA.runId, cache);

      const hit = await store.readBaselineCache(runA.runId, "claude-sonnet-4-5");
      expect(BaselineCacheSchema.parse(hit)).toEqual(cache);

      // Run B stays isolated from Run A's cache
      const runBCache = await store.readBaselineCache(runB.runId, "claude-sonnet-4-5");
      expect(runBCache.entries).toEqual({});

      // Changing model invalidates cache
      const invalidated = await store.readBaselineCache(runA.runId, "claude-opus-4-5");
      expect(invalidated.modelId).toBe("claude-opus-4-5");
      expect(invalidated.entries).toEqual({});

      // Changing from named model to null also invalidates cache
      const invalidatedNull = await store.readBaselineCache(runA.runId, null);
      expect(invalidatedNull.modelId).toBeNull();
      expect(invalidatedNull.entries).toEqual({});
    });
  });
});
