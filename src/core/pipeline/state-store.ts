import { randomBytes } from "node:crypto";
import { mkdir, open, readFile, rename, stat, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { parse as parseYaml } from "yaml";
import { z, type ZodType } from "zod";
import { sanitizeConfigSnapshot } from "../config/loader.js";
import type { SkillBuilderConfig } from "../config/schema.js";
import { createError } from "../errors.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  BaselineCacheSchema,
  RunManifestSchema,
  type BaselineCache,
  type RunManifest,
} from "../schemas/artifacts.js";

const SKILLBUILDER_DIR_NAME = ".skillbuilder";
const RUNS_DIR_NAME = "runs";
const GITIGNORE_FILE_NAME = ".gitignore";
const GITIGNORE_CONTENT = "*\n";
const MANIFEST_FILE_NAME = "manifest.json";
const LOCK_FILE_NAME = ".lock";
const BASELINE_CACHE_FILE_NAME = "baseline-cache.json";
const MAX_LOCK_RECLAIM_ATTEMPTS = 4;
const MAX_RUN_ID_ATTEMPTS = 8;

const LockFileSchema = z.object({
  pid: z.number().int().positive(),
  hostname: z.string().min(1),
  createdAt: z.string().min(1),
});

/**
 * Metadata recorded inside `.skillbuilder/runs/<runId>/.lock`.
 */
export type LockFileInfo = z.infer<typeof LockFileSchema>;

/**
 * Input parameters required to initialize a new run directory and `manifest.json`.
 */
export interface CreateRunInput {
  readonly kind: "build" | "eval";
  readonly config: SkillBuilderConfig;
  readonly cliVersions: Readonly<Record<string, string>>;
  readonly gitSha: string | null;
  readonly seed: number;
  readonly model: string | null;
  readonly skillCreatorVersion?: string | null;
  readonly currentStage?: string;
}

function getErrnoCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { readonly code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatUtcRunTimestamp(date: Date): string {
  const yyyy = String(date.getUTCFullYear());
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const min = String(date.getUTCMinutes()).padStart(2, "0");
  const ss = String(date.getUTCSeconds()).padStart(2, "0");
  return `${yyyy}${mm}${dd}-${hh}${min}${ss}`;
}

function generateRunId(now: Date = new Date()): string {
  const timestamp = formatUtcRunTimestamp(now);
  const suffix = randomBytes(3).toString("hex");
  return `${timestamp}-${suffix}`;
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = getErrnoCode(error);
    if (code === "ESRCH") {
      return false;
    }
    // EPERM (owned by another user/elevated process) or other errors mean process still exists.
    return true;
  }
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createEmptyBaselineCache(expectedModel: string | null): BaselineCache {
  return {
    schema_version: ARTIFACT_SCHEMA_VERSION,
    modelId: expectedModel,
    harnessVersion: "",
    entries: {},
  };
}

function describeSchemaFailure(raw: unknown, filePath: string, issues: readonly z.core.$ZodIssue[]): string {
  if (
    isPlainObject(raw) &&
    "schema_version" in raw &&
    raw["schema_version"] !== ARTIFACT_SCHEMA_VERSION
  ) {
    return `Schema version mismatch at ${filePath}: expected "${ARTIFACT_SCHEMA_VERSION}", got ${JSON.stringify(raw["schema_version"])}`;
  }
  const firstMessage = issues[0]?.message ?? "Schema validation failed";
  return `Schema validation failed for ${filePath}: ${firstMessage}`;
}

async function writeAtomicFile(targetPath: string, content: string): Promise<void> {
  const dir = path.dirname(targetPath);
  await mkdir(dir, { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(tmpPath, "w", 0o666);
    await handle.writeFile(content, "utf8");
    await handle.sync();
    await handle.close();
    handle = undefined;
    await rename(tmpPath, targetPath);
  } catch (error) {
    if (handle !== undefined) {
      await handle.close().catch(() => undefined);
    }
    await unlink(tmpPath).catch(() => undefined);
    throw error;
  }
}

/**
 * Atomic, locked filesystem persistence layer for `.skillbuilder/runs/<runId>/`.
 */
export class StateStore {
  private readonly projectRoot: string;
  private readonly skillbuilderDir: string;
  private readonly runsDir: string;
  private readonly manifestQueues = new Map<string, Promise<void>>();

  constructor(projectRoot: string) {
    this.projectRoot = path.resolve(projectRoot);
    this.skillbuilderDir = path.join(this.projectRoot, SKILLBUILDER_DIR_NAME);
    this.runsDir = path.join(this.skillbuilderDir, RUNS_DIR_NAME);
  }

  /**
   * Ensures `.skillbuilder/runs` and `.skillbuilder/.gitignore` exist so run artifacts
   * are never accidentally committed to the user's repository.
   */
  async ensureRoot(): Promise<void> {
    await mkdir(this.runsDir, { recursive: true });
    const gitignorePath = path.join(this.skillbuilderDir, GITIGNORE_FILE_NAME);
    try {
      const existing = await readFile(gitignorePath, "utf8");
      const hasWildcard = existing.split(/\r?\n/).some((line) => line.trim() === "*");
      if (!hasWildcard) {
        await writeAtomicFile(gitignorePath, GITIGNORE_CONTENT);
      }
    } catch (error) {
      if (getErrnoCode(error) === "ENOENT") {
        await writeAtomicFile(gitignorePath, GITIGNORE_CONTENT);
        return;
      }
      throw error;
    }
  }

  /**
   * Resolves and validates the filesystem directory path for a given `runId`.
   */
  getRunDir(runId: string): string {
    if (!/\S/.test(runId) || runId === "." || runId === ".." || /[\\/]/.test(runId)) {
      throw createError("VALIDATION_ERROR", `Invalid runId "${runId}"`, {
        context: { runId },
      });
    }
    const resolvedRunsDir = path.resolve(this.runsDir);
    const resolvedRunDir = path.resolve(resolvedRunsDir, runId);
    const rel = path.relative(resolvedRunsDir, resolvedRunDir);
    if (rel === "" || rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      throw createError("VALIDATION_ERROR", `Run directory escapes store root: "${runId}"`, {
        context: { runId },
      });
    }
    return resolvedRunDir;
  }

  /**
   * Creates a new time-sortable run directory and persists its initial sanitized `manifest.json`.
   */
  async createRun(input: CreateRunInput): Promise<RunManifest> {
    await this.ensureRoot();

    let runId = "";
    let created = false;
    for (let attempt = 0; attempt < MAX_RUN_ID_ATTEMPTS; attempt += 1) {
      runId = generateRunId();
      const candidateDir = this.getRunDir(runId);
      try {
        await mkdir(candidateDir);
        created = true;
        break;
      } catch (error) {
        if (getErrnoCode(error) === "EEXIST") {
          continue;
        }
        throw error;
      }
    }

    if (!created) {
      throw createError("INFRA_ERROR", "Failed to allocate a unique run directory");
    }

    const now = new Date().toISOString();
    const manifest: RunManifest = {
      schema_version: ARTIFACT_SCHEMA_VERSION,
      runId,
      kind: input.kind,
      state: "RUNNING",
      currentStage: input.currentStage ?? "init",
      cliVersions: { ...input.cliVersions },
      gitSha: input.gitSha,
      seed: input.seed,
      model: input.model,
      skillCreatorVersion: input.skillCreatorVersion ?? null,
      configSnapshot: sanitizeConfigSnapshot(input.config),
      reason: null,
      holdoutEvalCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    await this.writeArtifactJson(runId, MANIFEST_FILE_NAME, RunManifestSchema, manifest);
    return manifest;
  }

  /**
   * Reads and schema-validates `manifest.json` for `runId`.
   */
  async readManifest(runId: string): Promise<RunManifest> {
    return this.readArtifactJson(runId, MANIFEST_FILE_NAME, RunManifestSchema);
  }

  /**
   * Atomically patches `manifest.json` for `runId`, serialized per run inside this instance.
   */
  async updateManifest(runId: string, patch: Partial<RunManifest>): Promise<RunManifest> {
    const previous = this.manifestQueues.get(runId) ?? Promise.resolve();
    const task = previous
      .catch(() => undefined)
      .then(async () => {
        const current = await this.readManifest(runId);
        const sanitizedPatch: Partial<RunManifest> =
          patch.configSnapshot !== undefined
            ? { ...patch, configSnapshot: sanitizeConfigSnapshot(patch.configSnapshot) }
            : patch;

        const nextManifest: RunManifest = {
          ...current,
          ...sanitizedPatch,
          updatedAt: patch.updatedAt ?? new Date().toISOString(),
        };

        await this.writeArtifactJson(runId, MANIFEST_FILE_NAME, RunManifestSchema, nextManifest);
        return nextManifest;
      });

    const queueTail = task.then(
      () => undefined,
      () => undefined,
    );
    this.manifestQueues.set(runId, queueTail);
    return task;
  }

  /**
   * Acquires an exclusive `.lock` file for `runId`. Rejects with `LOCK_CONFLICT` if a live
   * process holds the lock; automatically reclaims stale locks left by dead processes.
   */
  async acquireLock(runId: string): Promise<void> {
    const runDir = this.getRunDir(runId);
    await mkdir(runDir, { recursive: true });
    const lockPath = path.join(runDir, LOCK_FILE_NAME);

    for (let attempt = 0; attempt < MAX_LOCK_RECLAIM_ATTEMPTS; attempt += 1) {
      const payload: LockFileInfo = {
        pid: process.pid,
        hostname: os.hostname(),
        createdAt: new Date().toISOString(),
      };

      try {
        const handle = await open(lockPath, "wx", 0o666);
        try {
          await handle.writeFile(JSON.stringify(payload, null, 2) + "\n", "utf8");
          await handle.sync();
        } finally {
          await handle.close();
        }
        return;
      } catch (error) {
        if (getErrnoCode(error) !== "EEXIST") {
          throw error;
        }
      }

      const existing = await this.readLockPayloadWithRetry(lockPath);
      if (existing === "MISSING") {
        continue;
      }

      if (existing === "CORRUPT") {
        await unlink(lockPath).catch(() => undefined);
        continue;
      }

      if (isPidAlive(existing.pid)) {
        throw createError(
          "LOCK_CONFLICT",
          `Run "${runId}" is already locked by PID ${existing.pid} on ${existing.hostname} since ${existing.createdAt}`,
          {
            filePath: lockPath,
            context: {
              runId,
              pid: existing.pid,
              hostname: existing.hostname,
              createdAt: existing.createdAt,
            },
          },
        );
      }

      // Stale lock owned by a dead PID: unlink and retry exclusive creation.
      await unlink(lockPath).catch((unlinkErr: unknown) => {
        if (getErrnoCode(unlinkErr) !== "ENOENT") {
          throw unlinkErr;
        }
      });
    }

    throw createError("LOCK_CONFLICT", `Unable to acquire lock for run "${runId}"`, {
      filePath: lockPath,
      context: { runId },
    });
  }

  /**
   * Releases `.lock` for `runId` if it is owned by the current process (or no longer exists).
   */
  async releaseLock(runId: string): Promise<void> {
    const lockPath = path.join(this.getRunDir(runId), LOCK_FILE_NAME);
    let rawText: string;
    try {
      rawText = await readFile(lockPath, "utf8");
    } catch (error) {
      if (getErrnoCode(error) === "ENOENT") {
        return;
      }
      throw error;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return;
    }

    const parsed = LockFileSchema.safeParse(parsedJson);
    if (!parsed.success || parsed.data.pid !== process.pid) {
      return;
    }

    await unlink(lockPath).catch((error: unknown) => {
      if (getErrnoCode(error) !== "ENOENT") {
        throw error;
      }
    });
  }

  /**
   * Validates `manifest.json` and all required prerequisite artifacts before resuming a run,
   * rejecting missing, corrupt, or schema-version-mismatched files with `SCHEMA_MISMATCH`
   * and the offending `filePath`.
   */
  async validateForResume(
    runId: string,
    requiredArtifacts: readonly string[],
  ): Promise<RunManifest> {
    const manifest = await this.readManifest(runId);

    for (const relativePath of requiredArtifacts) {
      const artifactPath = this.resolveRunFilePath(runId, relativePath);
      let fileStats: Awaited<ReturnType<typeof stat>>;
      try {
        fileStats = await stat(artifactPath);
      } catch (error) {
        throw createError(
          "SCHEMA_MISMATCH",
          `Missing required artifact for resume: ${artifactPath}`,
          { filePath: artifactPath, cause: error },
        );
      }

      if (!fileStats.isFile()) {
        throw createError(
          "SCHEMA_MISMATCH",
          `Required artifact is not a regular file: ${artifactPath}`,
          { filePath: artifactPath },
        );
      }

      const rawText = await readFile(artifactPath, "utf8");
      const ext = path.extname(artifactPath).toLowerCase();

      if (ext === ".json") {
        let parsed: unknown;
        try {
          parsed = JSON.parse(rawText);
        } catch (error) {
          throw createError(
            "SCHEMA_MISMATCH",
            `Corrupt JSON in required artifact: ${artifactPath}`,
            { filePath: artifactPath, cause: error },
          );
        }
        this.assertArtifactSchemaVersion(parsed, artifactPath);
      } else if (ext === ".yaml" || ext === ".yml") {
        let parsed: unknown;
        try {
          parsed = parseYaml(rawText);
        } catch (error) {
          throw createError(
            "SCHEMA_MISMATCH",
            `Corrupt YAML in required artifact: ${artifactPath}`,
            { filePath: artifactPath, cause: error },
          );
        }
        this.assertArtifactSchemaVersion(parsed, artifactPath);
      }
    }

    return manifest;
  }

  /**
   * Validates `data` against `schema` and writes it atomically as formatted JSON inside the run directory.
   */
  async writeArtifactJson<T>(
    runId: string,
    relativePath: string,
    schema: ZodType<T>,
    data: T,
  ): Promise<void> {
    const targetPath = this.resolveRunFilePath(runId, relativePath);
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      throw createError(
        "SCHEMA_MISMATCH",
        describeSchemaFailure(data, targetPath, parsed.error.issues),
        {
          filePath: targetPath,
          context: {
            issues: parsed.error.issues.map((issue) => ({
              path: issue.path.map(String).join("."),
              message: issue.message,
            })),
          },
        },
      );
    }

    const serialized = JSON.stringify(parsed.data, null, 2) + "\n";
    await writeAtomicFile(targetPath, serialized);
  }

  /**
   * Reads a JSON artifact from the run directory and validates it against `schema`.
   */
  async readArtifactJson<T>(
    runId: string,
    relativePath: string,
    schema: ZodType<T>,
  ): Promise<T> {
    const targetPath = this.resolveRunFilePath(runId, relativePath);
    let rawText: string;
    try {
      rawText = await readFile(targetPath, "utf8");
    } catch (error) {
      throw createError("SCHEMA_MISMATCH", `Unable to read artifact at ${targetPath}`, {
        filePath: targetPath,
        cause: error,
      });
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawText);
    } catch (error) {
      throw createError("SCHEMA_MISMATCH", `Invalid JSON in artifact at ${targetPath}`, {
        filePath: targetPath,
        cause: error,
      });
    }

    const parsed = schema.safeParse(rawJson);
    if (!parsed.success) {
      throw createError(
        "SCHEMA_MISMATCH",
        describeSchemaFailure(rawJson, targetPath, parsed.error.issues),
        {
          filePath: targetPath,
          context: {
            issues: parsed.error.issues.map((issue) => ({
              path: issue.path.map(String).join("."),
              message: issue.message,
            })),
          },
        },
      );
    }

    return parsed.data;
  }

  /**
   * Atomically writes UTF-8 text content to a relative path inside the run directory.
   */
  async writeArtifactText(runId: string, relativePath: string, content: string): Promise<void> {
    const targetPath = this.resolveRunFilePath(runId, relativePath);
    await writeAtomicFile(targetPath, content);
  }

  /**
   * Reads UTF-8 text content from a relative path inside the run directory.
   */
  async readArtifactText(runId: string, relativePath: string): Promise<string> {
    const targetPath = this.resolveRunFilePath(runId, relativePath);
    try {
      return await readFile(targetPath, "utf8");
    } catch (error) {
      throw createError("SCHEMA_MISMATCH", `Unable to read artifact at ${targetPath}`, {
        filePath: targetPath,
        cause: error,
      });
    }
  }

  /**
   * Reads the run-scoped `baseline-cache.json`. Returns an empty cache if the file does
   * not exist or if its `modelId` differs from `expectedModel`.
   */
  async readBaselineCache(runId: string, expectedModel: string | null): Promise<BaselineCache> {
    const cachePath = this.resolveRunFilePath(runId, BASELINE_CACHE_FILE_NAME);
    try {
      await stat(cachePath);
    } catch (error) {
      if (getErrnoCode(error) === "ENOENT") {
        return createEmptyBaselineCache(expectedModel);
      }
      throw error;
    }

    const cache = await this.readArtifactJson(runId, BASELINE_CACHE_FILE_NAME, BaselineCacheSchema);
    if (cache.modelId !== expectedModel) {
      return createEmptyBaselineCache(expectedModel);
    }
    return cache;
  }

  /**
   * Atomically persists the run-scoped `baseline-cache.json` after schema validation.
   */
  async writeBaselineCache(runId: string, cache: BaselineCache): Promise<void> {
    await this.writeArtifactJson(runId, BASELINE_CACHE_FILE_NAME, BaselineCacheSchema, cache);
  }

  private resolveRunFilePath(runId: string, relativePath: string): string {
    if (!/\S/.test(relativePath) || path.isAbsolute(relativePath)) {
      throw createError("VALIDATION_ERROR", `Invalid relative artifact path: "${relativePath}"`, {
        filePath: relativePath,
      });
    }

    const runDir = this.getRunDir(runId);
    const resolved = path.resolve(runDir, relativePath);
    const rel = path.relative(runDir, resolved);
    if (rel === "" || rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      throw createError(
        "VALIDATION_ERROR",
        `Artifact path escapes run directory: "${relativePath}"`,
        { filePath: relativePath },
      );
    }
    return resolved;
  }

  private assertArtifactSchemaVersion(parsed: unknown, filePath: string): void {
    if (!isPlainObject(parsed) || parsed["schema_version"] !== ARTIFACT_SCHEMA_VERSION) {
      const actual = isPlainObject(parsed) ? parsed["schema_version"] : undefined;
      throw createError(
        "SCHEMA_MISMATCH",
        `Schema version mismatch at ${filePath}: expected "${ARTIFACT_SCHEMA_VERSION}", got ${JSON.stringify(actual)}`,
        { filePath },
      );
    }
  }

  private async readLockPayloadWithRetry(
    lockPath: string,
  ): Promise<LockFileInfo | "MISSING" | "CORRUPT"> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let rawText: string;
      try {
        rawText = await readFile(lockPath, "utf8");
      } catch (error) {
        if (getErrnoCode(error) === "ENOENT") {
          return "MISSING";
        }
        throw error;
      }

      try {
        const parsedJson = JSON.parse(rawText) as unknown;
        const parsed = LockFileSchema.safeParse(parsedJson);
        if (parsed.success) {
          return parsed.data;
        }
      } catch {
        // Retry once in case another process just created the file and is mid-write.
      }

      if (attempt === 0) {
        await delayMs(20);
      }
    }
    return "CORRUPT";
  }
}
