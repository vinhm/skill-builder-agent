import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import type { SkillBuilderConfig } from "../config/schema.js";
import { createError } from "../errors.js";
import type { BudgetTracker } from "../pipeline/budget-tracker.js";
import type { StateStore } from "../pipeline/state-store.js";
import type { SkillAuthor } from "../ports/interfaces.js";
import type { SecretRedactor } from "../security/secret-redactor.js";
import { validateSkillDir, type ValidationResult } from "../package/agentskills-validator.js";

const SOURCES_DIR_NAME = "01-sources";
const RUN_SKILL_DIR_NAME = "skill";
const WORKSPACE_PREFIX = "sba-design-";
const DEFAULT_SKILL_NAME = "generated-skill";

export interface DesignStageInput {
  readonly runId: string;
  readonly skillName?: string;
  readonly config: SkillBuilderConfig;
}

export interface DesignStageResult {
  /** `runs/<run-id>/skill` */
  readonly skillDir: string;
  readonly skillName: string;
  readonly validation: ValidationResult;
}

export interface DesignStageDeps {
  readonly stateStore: StateStore;
  readonly author: SkillAuthor;
  readonly redactor: SecretRedactor;
  readonly budget: BudgetTracker;
}

/** Reads the frontmatter `name` the author actually wrote, if any. */
async function readAuthoredSkillName(skillDir: string): Promise<string | null> {
  try {
    const raw = await readFile(path.join(skillDir, "SKILL.md"), "utf8");
    const lines = raw.split("\n").map((line) => line.replace("\r", ""));
    if (lines[0]?.trim() !== "---") {
      return null;
    }
    const endIndex = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
    if (endIndex < 0) {
      return null;
    }
    const parsed = parseYaml(lines.slice(1, endIndex).join("\n")) as unknown;
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    const name = (parsed as Record<string, unknown>)["name"];
    return typeof name === "string" && name.trim().length > 0 ? name.trim() : null;
  } catch {
    return null;
  }
}

function getErrnoCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { readonly code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

/**
 * Copies the normalized `01-sources/*.md` documents into an isolated workspace so the
 * author agent sees only valid source material.
 */
async function stageSources(stateStore: StateStore, runId: string, workspaceDir: string): Promise<number> {
  const sourcesDir = path.join(stateStore.getRunDir(runId), SOURCES_DIR_NAME);

  let entries;
  try {
    entries = await readdir(sourcesDir, { withFileTypes: true });
  } catch (error) {
    if (getErrnoCode(error) === "ENOENT") {
      throw createError(
        "SCHEMA_MISMATCH",
        `Missing normalized sources at ${sourcesDir}; run the ingest stage first`,
        { filePath: sourcesDir },
      );
    }
    throw createError("INFRA_ERROR", `Unable to read sources directory: ${sourcesDir}`, {
      filePath: sourcesDir,
      cause: error,
    });
  }

  const markdownFiles = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".md"))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  if (markdownFiles.length === 0) {
    throw createError("SCHEMA_MISMATCH", `No normalized markdown sources found in ${sourcesDir}`, {
      filePath: sourcesDir,
    });
  }

  const targetDir = path.join(workspaceDir, SOURCES_DIR_NAME);
  await mkdir(targetDir, { recursive: true });
  for (const name of markdownFiles) {
    await cp(path.join(sourcesDir, name), path.join(targetDir, name));
  }
  return markdownFiles.length;
}

/**
 * Runs the `design` stage: reads `01-sources/*.md` directly (no intermediate analysis
 * artifacts), drafts the skill in an isolated workspace, validates it, and publishes it to
 * `runs/<run-id>/skill/`.
 */
export async function runDesignStage(
  input: DesignStageInput,
  deps: DesignStageDeps,
): Promise<DesignStageResult> {
  const skillName = input.skillName ?? DEFAULT_SKILL_NAME;
  const workspaceDir = await mkdtemp(path.join(os.tmpdir(), WORKSPACE_PREFIX));

  try {
    await deps.stateStore.updateManifest(input.runId, {
      state: "RUNNING",
      currentStage: "design",
      reason: null,
    });

    await stageSources(deps.stateStore, input.runId, workspaceDir);

    const targetSkillDir = path.join(workspaceDir, RUN_SKILL_DIR_NAME, skillName);

    deps.budget.reserve("agent");
    const startedAt = Date.now();
    const drafted = await deps.author.draft({
      workspaceDir,
      targetSkillDir,
      skillName,
    });
    const durationMs = Math.max(0, Date.now() - startedAt);
    await deps.budget.record("agent", drafted.usage, durationMs);

    // The author may name the skill itself; align the directory with the frontmatter name so
    // the agentskills.io rule "name matches directory" holds before validation.
    const authoredName = await readAuthoredSkillName(drafted.skillDir);
    const finalSkillName = authoredName ?? skillName;
    let finalSkillDir = drafted.skillDir;
    if (path.basename(finalSkillDir) !== finalSkillName) {
      const alignedDir = path.join(path.dirname(finalSkillDir), finalSkillName);
      await rm(alignedDir, { recursive: true, force: true });
      await rename(finalSkillDir, alignedDir);
      finalSkillDir = alignedDir;
    }

    const validation = await validateSkillDir(finalSkillDir, deps.redactor, {
      forbidAllowedTools: true,
    });
    if (!validation.ok) {
      const summary = validation.issues
        .filter((issue) => issue.severity === "error")
        .map((issue) => `${issue.ruleId}: ${issue.message}`)
        .join("; ");
      throw createError("VALIDATION_ERROR", `Skill validation failed: ${summary}`, {
        context: { issues: validation.issues },
      });
    }

    const runSkillDir = path.join(deps.stateStore.getRunDir(input.runId), RUN_SKILL_DIR_NAME);
    await rm(runSkillDir, { recursive: true, force: true });
    await mkdir(path.dirname(runSkillDir), { recursive: true });
    await cp(finalSkillDir, runSkillDir, { recursive: true });

    await deps.stateStore.updateManifest(input.runId, {
      currentStage: "design",
      skillCreatorVersion: deps.author.skillCreatorVersion ?? null,
    });

    return { skillDir: runSkillDir, skillName: finalSkillName, validation };
  } catch (error) {
    await deps.stateStore
      .updateManifest(input.runId, {
        state: "ABORTED",
        currentStage: "design",
        reason: error instanceof Error ? error.message : String(error),
      })
      .catch(() => undefined);
    throw error;
  } finally {
    await rm(workspaceDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
