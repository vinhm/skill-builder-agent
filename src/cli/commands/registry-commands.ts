import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { createError } from "../../core/errors.js";
import { generateSkillDesignDoc } from "../../core/package/skill-design-doc.js";
import { readPortalDocsFromRun } from "../../core/portal/docs.js";
import { validateSkillDir } from "../../core/package/agentskills-validator.js";
import {
  EvalReportSchema,
  OptimizeHistorySchema,
  NormalizedSourceBundleSchema,
  type EvalReport,
  type SkillManifest,
} from "../../core/schemas/artifacts.js";
import { ARTIFACT_SCHEMA_VERSION } from "../../core/schemas/artifacts.js";
import type { CliCommandContext } from "../composition.js";
import { parseSkillVersionSpec } from "../composition.js";
import { EXIT_CODES, type ExitCode } from "../exit-codes.js";
import { writeJson, writeLines, writeWarning } from "./output.js";

const RUN_SKILL_DIR = "skill";
const DESIGN_DOC_FILE = "SKILL_DESIGN.md";
const HOLDOUT_REPORT_FILE = "holdout.report.json";
const EVAL_REPORT_FILE = path.posix.join("iterations", "iter-00", "eval.report.json");
const OPTIMIZE_HISTORY_FILE = "optimize.history.json";
const SOURCE_BUNDLE_FILE = "01-sources.bundle.json";

async function listScriptFiles(skillDir: string): Promise<string[]> {
  const scriptsDir = path.join(skillDir, "scripts");
  const found: string[] = [];
  const walk = async (current: string, prefix: string): Promise<void> => {
    const entries = await readdir(current, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymbolicLink()) {
        continue;
      }
      const relative = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(path.join(current, entry.name), relative);
      } else if (entry.isFile()) {
        found.push(relative);
      }
    }
  };
  await walk(scriptsDir, "scripts");
  return found;
}

async function readOptional<T>(
  read: () => Promise<T>,
): Promise<T | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

export interface PublishCommandOptions {
  readonly runId: string;
  readonly repo?: string;
  readonly bump: "patch" | "minor" | "major";
}

/**
 * `publish <run-id>`: requires a PASSED run, a recorded evaluation report, and a secret-free
 * skill directory, then opens an atomic PR against the registry repository.
 */
export interface PublishRunResult {
  readonly prUrl: string;
  readonly version: string;
  readonly skillName: string;
  readonly onlyGeneratedTests: boolean;
}

/**
 * Publishes a PASSED run via PR and returns the result instead of printing it, so both the CLI
 * command and the portal can share the exact same checks.
 */
export async function publishRun(
  ctx: CliCommandContext,
  options: PublishCommandOptions,
): Promise<PublishRunResult> {
  const manifest = await ctx.stateStore.readManifest(options.runId);
  if (manifest.state !== "PASSED") {
    throw createError(
      "VALIDATION_ERROR",
      `Run "${options.runId}" is ${manifest.state}; only PASSED runs can be published`,
      { context: { runId: options.runId, state: manifest.state } },
    );
  }

  const runDir = ctx.stateStore.getRunDir(options.runId);
  const runSkillDir = path.join(runDir, RUN_SKILL_DIR);

  const validation = await validateSkillDir(runSkillDir, ctx.redactor, {
    forbidAllowedTools: manifest.kind === "build",
  });
  if (!validation.ok) {
    throw createError("SECRET_DETECTED", "Skill validation failed; fix the issues before publishing", {
      context: { issues: validation.issues },
    });
  }

  const reportFile = manifest.kind === "build" ? HOLDOUT_REPORT_FILE : EVAL_REPORT_FILE;
  const evalReport: EvalReport = await ctx.stateStore
    .readArtifactJson(options.runId, reportFile, EvalReportSchema)
    .catch((error: unknown) => {
      throw createError(
        "VALIDATION_ERROR",
        `Missing evaluation report ${reportFile} for run "${options.runId}"`,
        { filePath: path.join(runDir, reportFile), cause: error },
      );
    });

  const designDocPath = path.join(runDir, DESIGN_DOC_FILE);
  const existingDesignDoc = await readFile(designDocPath, "utf8").catch(() => null);
  const designDocMarkdown =
    existingDesignDoc ?? (await generateSkillDesignDoc(runSkillDir)).markdown;
  if (existingDesignDoc === null) {
    await mkdir(runDir, { recursive: true });
    await writeFile(designDocPath, designDocMarkdown, "utf8");
  }

  const optimizeHistory = await readOptional(() =>
    ctx.stateStore.readArtifactJson(options.runId, OPTIMIZE_HISTORY_FILE, OptimizeHistorySchema),
  );
  const sourceBundle = await readOptional(() =>
    ctx.stateStore.readArtifactJson(options.runId, SOURCE_BUNDLE_FILE, NormalizedSourceBundleSchema),
  );

  const skillName = validation.skillName ?? path.basename(runSkillDir);
  const registry = await ctx.createRegistry(options.repo);
  const publishManifest: SkillManifest = {
    schema_version: ARTIFACT_SCHEMA_VERSION,
    skillName,
    version: "0.0.0",
    checksums: {},
    evalSummary: null,
    history: [],
  };

  const runDocs = await readPortalDocsFromRun(ctx.stateStore, options.runId);
  const docsMarkdown = Object.entries(runDocs)
    .map(([fileName, content]) => `### ${fileName}\n\n${content.trim()}`)
    .join("\n\n");

  const result = await registry.publishViaPr({
    skillDir: runSkillDir,
    manifest: publishManifest,
    evalReport,
    designDocMarkdown,
    bump: options.bump,
    ...(optimizeHistory !== null ? { holdoutEvalCount: optimizeHistory.holdoutEvalCount } : {}),
    ...(optimizeHistory !== null && optimizeHistory.holdoutScores.length > 0
      ? {
          previousHoldoutScores: optimizeHistory.holdoutScores.map((entry) => ({
            version: String(entry.iteration),
            score: entry.score,
          })),
        }
      : {}),
    scriptFiles: await listScriptFiles(runSkillDir),
    ...(sourceBundle !== null
      ? { provenanceSources: sourceBundle.items.map((item) => item.uri) }
      : {}),
    ...(docsMarkdown.length > 0 ? { docsMarkdown } : {}),
  });

  return {
    prUrl: result.prUrl,
    version: result.version,
    skillName,
    onlyGeneratedTests: evalReport.onlyGeneratedTests,
  };
}

/** `publish <run-id>`: prints the outcome of `publishRun`. */
export async function runPublishCommand(
  ctx: CliCommandContext,
  options: PublishCommandOptions,
): Promise<ExitCode> {
  const result = await publishRun(ctx, options);
  if (result.onlyGeneratedTests) {
    writeWarning(ctx.io, "onlyGeneratedTests: true — the PR is labelled accordingly");
  }
  if (ctx.json) {
    writeJson(ctx.io, { prUrl: result.prUrl, version: result.version, skillName: result.skillName });
  } else {
    writeLines(ctx.io, [`published ${result.skillName} v${result.version}`, result.prUrl]);
  }
  return EXIT_CODES.PASSED;
}

export interface RollbackCommandOptions {
  readonly target: string;
  readonly repo?: string;
}

/** `rollback <skill>@<version>`: restores a historical tree as a new patch version via PR. */
export async function runRollbackCommand(
  ctx: CliCommandContext,
  options: RollbackCommandOptions,
): Promise<ExitCode> {
  const { skillName, version } = parseSkillVersionSpec(options.target);
  const registry = await ctx.createRegistry(options.repo);

  const result = await registry.rollbackViaPr(skillName, version);

  if (ctx.json) {
    writeJson(ctx.io, { skillName, targetVersion: version, ...result });
  } else {
    writeLines(ctx.io, [
      `rollback PR opened for ${skillName} → ${version} (new version ${result.newVersion})`,
      result.prUrl,
      "Note: projects that already copied this skill must update their local copy.",
    ]);
  }
  return EXIT_CODES.PASSED;
}

export interface RegistryQueryOptions {
  readonly repo?: string;
}

/** `list`: prints the cached registry index (1 API call when nothing changed). */
export async function runListCommand(
  ctx: CliCommandContext,
  options: RegistryQueryOptions,
): Promise<ExitCode> {
  const registry = await ctx.createRegistry(options.repo);
  const index = await registry.fetchIndex(null);
  const rows = Object.entries(index.manifests)
    .map(([name, entry]) => ({
      name,
      version: entry.manifest.version,
      score: entry.manifest.evalSummary?.score ?? null,
      triggerF1: entry.manifest.evalSummary?.triggerF1 ?? null,
      qualityWinRate: entry.manifest.evalSummary?.qualityWinRate ?? null,
      passed: entry.manifest.evalSummary?.passed ?? null,
      onlyGeneratedTests: entry.manifest.evalSummary?.onlyGeneratedTests ?? false,
      historyCount: entry.manifest.history.length,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (ctx.json) {
    writeJson(ctx.io, { repo: index.repo, branchSha: index.branchSha, skills: rows });
    return EXIT_CODES.PASSED;
  }

  if (rows.length === 0) {
    writeLines(ctx.io, [`No skills published in ${index.repo}`]);
    return EXIT_CODES.PASSED;
  }

  writeLines(ctx.io, [
    `Skills in ${index.repo}:`,
    rows
      .map(
        (row) =>
          `  ${row.name.padEnd(28)} v${row.version.padEnd(10)} score ${row.score === null ? "n/a" : row.score.toFixed(3)}${row.onlyGeneratedTests ? "  [onlyGeneratedTests]" : ""}`,
      )
      .join("\n"),
  ]);
  return EXIT_CODES.PASSED;
}

/** `inspect <skill>`: prints one skill's manifest and version history. */
export async function runInspectCommand(
  ctx: CliCommandContext,
  skillName: string,
  options: RegistryQueryOptions,
): Promise<ExitCode> {
  const registry = await ctx.createRegistry(options.repo);
  const index = await registry.fetchIndex(null);
  const entry = index.manifests[skillName];
  if (entry === undefined) {
    throw createError("VALIDATION_ERROR", `Skill "${skillName}" was not found in ${index.repo}`);
  }

  if (ctx.json) {
    writeJson(ctx.io, entry.manifest);
    return EXIT_CODES.PASSED;
  }

  writeLines(ctx.io, [
    `${entry.manifest.skillName} v${entry.manifest.version}`,
    `eval: score ${entry.manifest.evalSummary?.score ?? "n/a"}, triggerF1 ${entry.manifest.evalSummary?.triggerF1 ?? "n/a"}, qualityWinRate ${entry.manifest.evalSummary?.qualityWinRate ?? "n/a"}`,
    `onlyGeneratedTests: ${String(entry.manifest.evalSummary?.onlyGeneratedTests ?? false)}`,
    "history:",
    ...entry.manifest.history.map(
      (item) => `  - v${item.version} ${item.date} score ${item.score ?? "n/a"}${item.note !== undefined ? ` (${item.note})` : ""}`,
    ),
  ]);
  return EXIT_CODES.PASSED;
}

/** Confirms a directory exists (used by commands that take paths). */
export async function assertDirectory(target: string, label: string): Promise<void> {
  const stats = await stat(target).catch(() => null);
  if (stats === null || !stats.isDirectory()) {
    throw createError("VALIDATION_ERROR", `${label} does not exist: ${target}`, { filePath: target });
  }
}
