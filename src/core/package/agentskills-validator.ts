import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { createError } from "../errors.js";
import type { SecretRedactor } from "../security/secret-redactor.js";

/** Severity of a single `agentskills.io` conformance finding. */
export type ValidationSeverity = "error" | "warning";

export interface ValidationIssue {
  readonly ruleId: string;
  readonly severity: ValidationSeverity;
  readonly message: string;
  readonly filePath?: string;
}

export interface ValidateSkillOptions {
  /** `true` for skills produced by the `build` pipeline, where `allowed-tools` is forbidden (T45). */
  readonly forbidAllowedTools: boolean;
  /**
   * Directory name the frontmatter `name` must match. Defaults to the skill directory's basename;
   * the pipeline's run-scoped container (`runs/<run-id>/skill`) is exempt because it is not the
   * skill's own directory name.
   */
  readonly expectedName?: string | null;
}

export interface ValidationResult {
  /** `true` when no issue carries `severity === "error"`. */
  readonly ok: boolean;
  readonly skillName: string | null;
  readonly issues: readonly ValidationIssue[];
}

const SKILL_MD = "SKILL.md";
const FRONTMATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_NAME_LENGTH = 64;
const MAX_BODY_LINES = 500;
const BINARY_PROBE_BYTES = 8192;

interface ParsedSkillMd {
  readonly frontmatter: Record<string, unknown> | null;
  readonly body: string;
  readonly raw: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readSkillMd(skillDir: string): Promise<ParsedSkillMd | null> {
  let raw: string;
  try {
    raw = await readFile(path.join(skillDir, SKILL_MD), "utf8");
  } catch {
    return null;
  }

  const match = FRONTMATTER_PATTERN.exec(raw);
  if (match === null) {
    return { frontmatter: null, body: raw, raw };
  }

  const body = raw.slice(match[0].length);
  try {
    const parsed = parseYaml(match[1] ?? "");
    return { frontmatter: isRecord(parsed) ? parsed : null, body, raw };
  } catch {
    return { frontmatter: null, body, raw };
  }
}

async function collectTextFiles(dir: string, rootDir = dir): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  const files: string[] = [];

  for (const entry of sorted) {
    if (entry.name === ".git" || entry.isSymbolicLink()) {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectTextFiles(fullPath, rootDir)));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }

  return files;
}

function looksBinary(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, Math.min(buffer.length, BINARY_PROBE_BYTES));
  return sample.includes(0);
}

/**
 * Validates a skill directory against the `agentskills.io` conformance rules,
 * separating blocking `error`s from advisory `warning`s.
 */
export async function validateSkillDir(
  skillDir: string,
  redactor: SecretRedactor,
  options: ValidateSkillOptions,
): Promise<ValidationResult> {
  const resolvedSkillDir = path.resolve(skillDir);

  let dirStats;
  try {
    dirStats = await stat(resolvedSkillDir);
  } catch (error) {
    throw createError("VALIDATION_ERROR", `Skill directory does not exist: ${resolvedSkillDir}`, {
      filePath: resolvedSkillDir,
      cause: error,
    });
  }
  if (!dirStats.isDirectory()) {
    throw createError("VALIDATION_ERROR", `Skill path is not a directory: ${resolvedSkillDir}`, {
      filePath: resolvedSkillDir,
    });
  }

  const issues: ValidationIssue[] = [];
  const addIssue = (issue: ValidationIssue): void => {
    issues.push(issue);
  };

  const parsed = await readSkillMd(resolvedSkillDir);
  const skillMdPath = path.join(resolvedSkillDir, SKILL_MD);

  if (parsed === null) {
    addIssue({
      ruleId: "skill-md-exists",
      severity: "error",
      message: `Missing ${SKILL_MD} at the skill directory root`,
      filePath: skillMdPath,
    });
  } else if (parsed.frontmatter === null) {
    addIssue({
      ruleId: "frontmatter-valid",
      severity: "error",
      message: `${SKILL_MD} must start with a valid YAML frontmatter block delimited by ---`,
      filePath: skillMdPath,
    });
  }

  const frontmatter = parsed?.frontmatter ?? null;
  const rawName = frontmatter?.["name"];
  const skillName = typeof rawName === "string" ? rawName.trim() : null;
  const dirBasename = path.basename(resolvedSkillDir);
  const expectedName = options.expectedName ?? (dirBasename === "skill" ? null : dirBasename);

  if (frontmatter !== null) {
    if (skillName === null || !NAME_PATTERN.test(skillName) || skillName.length > MAX_NAME_LENGTH) {
      addIssue({
        ruleId: "name-format",
        severity: "error",
        message: `frontmatter.name must be kebab-case matching ${NAME_PATTERN.source} and at most ${MAX_NAME_LENGTH} characters`,
        filePath: skillMdPath,
      });
    } else if (expectedName !== null && skillName !== expectedName) {
      addIssue({
        ruleId: "name-matches-dir",
        severity: "error",
        message: `frontmatter.name "${skillName}" must match the skill directory name "${expectedName}"`,
        filePath: skillMdPath,
      });
    }

    const description = frontmatter["description"];
    if (typeof description !== "string" || description.trim().length === 0) {
      addIssue({
        ruleId: "description-required",
        severity: "error",
        message: "frontmatter.description must be a non-empty string",
        filePath: skillMdPath,
      });
    }

    if (options.forbidAllowedTools && Object.hasOwn(frontmatter, "allowed-tools")) {
      addIssue({
        ruleId: "allowed-tools-forbidden",
        severity: "error",
        message: "frontmatter.allowed-tools is forbidden for skills generated by the build pipeline",
        filePath: skillMdPath,
      });
    }
  }

  const bodyLineCount = parsed === null ? 0 : parsed.body.split(/\r?\n/).length;
  if (bodyLineCount > MAX_BODY_LINES) {
    addIssue({
      ruleId: "body-line-limit",
      severity: "warning",
      message: `${SKILL_MD} body has ${bodyLineCount} lines, which exceeds the recommended ${MAX_BODY_LINES}; move detail into references/`,
      filePath: skillMdPath,
    });
  }

  const textFiles = await collectTextFiles(resolvedSkillDir);
  for (const filePath of textFiles) {
    const buffer = await readFile(filePath);
    if (looksBinary(buffer)) {
      continue;
    }
    const { redactedCount, rules } = await redactor.redact(buffer.toString("utf8"));
    if (redactedCount > 0) {
      addIssue({
        ruleId: "no-secrets",
        severity: "error",
        message: `Detected ${redactedCount} unredacted secret(s) (${rules.join(", ")})`,
        filePath,
      });
    }
  }

  return {
    ok: issues.every((issue) => issue.severity !== "error"),
    skillName,
    issues,
  };
}
