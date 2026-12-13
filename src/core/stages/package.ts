import { cp, mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { createError } from "../errors.js";
import { validateSkillDir, type ValidationResult } from "../package/agentskills-validator.js";
import { generateSkillDesignDoc } from "../package/skill-design-doc.js";
import type { StateStore } from "../pipeline/state-store.js";
import type { SecretRedactor } from "../security/secret-redactor.js";

const RUN_SKILL_DIR_NAME = "skill";
const DESIGN_DOC_FILE_NAME = "SKILL_DESIGN.md";
const CLAUDE_SKILLS_DIR = path.join(".claude", "skills");

export interface PackageStageInput {
  readonly runId: string;
  /** Current project root; the skill is installed under `<projectRoot>/.claude/skills/<name>/`. */
  readonly projectRoot: string;
  readonly force: boolean;
}

export interface PackageStageResult {
  /** `runs/<run-id>/SKILL_DESIGN.md` */
  readonly designDocPath: string;
  readonly runSkillDir: string;
  /** `null` when the target already exists and `force` was not set. */
  readonly installedSkillDir: string | null;
  readonly skippedReason: string | null;
  readonly validation: ValidationResult;
}

export interface PackageStageDeps {
  readonly stateStore: StateStore;
  readonly redactor: SecretRedactor;
}

async function pathExists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

/**
 * Validates the final skill, writes `runs/<run-id>/SKILL_DESIGN.md` outside the skill folder,
 * and installs the skill into `.claude/skills/<name>/` (never overwriting without `force`).
 */
export async function runPackageStage(
  input: PackageStageInput,
  deps: PackageStageDeps,
): Promise<PackageStageResult> {
  const manifest = await deps.stateStore.readManifest(input.runId);
  if (manifest.state !== "PASSED") {
    throw createError(
      "VALIDATION_ERROR",
      `Run "${input.runId}" is ${manifest.state}; only PASSED runs can be packaged`,
      { context: { runId: input.runId, state: manifest.state } },
    );
  }

  const runSkillDir = path.join(deps.stateStore.getRunDir(input.runId), RUN_SKILL_DIR_NAME);
  const validation = await validateSkillDir(runSkillDir, deps.redactor, {
    forbidAllowedTools: true,
  });
  if (!validation.ok) {
    const summary = validation.issues
      .filter((issue) => issue.severity === "error")
      .map((issue) => `${issue.ruleId}: ${issue.message}`)
      .join("; ");
    throw createError("VALIDATION_ERROR", `Skill validation failed before packaging: ${summary}`, {
      context: { issues: validation.issues },
    });
  }

  const designDoc = await generateSkillDesignDoc(runSkillDir);
  await deps.stateStore.writeArtifactText(input.runId, DESIGN_DOC_FILE_NAME, designDoc.markdown);

  const skillName = validation.skillName ?? path.basename(runSkillDir);
  const installedSkillDir = path.join(path.resolve(input.projectRoot), CLAUDE_SKILLS_DIR, skillName);

  if (!input.force && (await pathExists(installedSkillDir))) {
    return {
      designDocPath: path.join(deps.stateStore.getRunDir(input.runId), DESIGN_DOC_FILE_NAME),
      runSkillDir,
      installedSkillDir: null,
      skippedReason: `${installedSkillDir} already exists; re-run with force to overwrite or copy ${runSkillDir} manually`,
      validation,
    };
  }

  await rm(installedSkillDir, { recursive: true, force: true });
  await mkdir(path.dirname(installedSkillDir), { recursive: true });
  await cp(runSkillDir, installedSkillDir, { recursive: true });

  await deps.stateStore.updateManifest(input.runId, { currentStage: "package" });

  return {
    designDocPath: path.join(deps.stateStore.getRunDir(input.runId), DESIGN_DOC_FILE_NAME),
    runSkillDir,
    installedSkillDir,
    skippedReason: null,
    validation,
  };
}
