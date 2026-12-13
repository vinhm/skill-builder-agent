import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { createError } from "../../core/errors.js";
import type {
  AgentRunnerAdapter,
  RunnerInput,
  TokenUsage,
} from "../../core/ports/interfaces.js";
import type { SkillAuthor } from "../../core/ports/interfaces.js";
import { renderPrompt } from "../../core/prompts/registry.js";
import { snapshotDirectory, unifiedDirectoryDiff } from "../../core/utils/unified-diff.js";

const SKILL_CREATOR_DIR_NAME = "skill-creator";
const SOURCES_DIR_NAME = "01-sources";
const BASE_ALLOWED_TOOLS: readonly string[] = ["Read", "Write", "Edit", "Glob", "Grep", "Skill"];

export interface SkillCreatorAuthorOptions {
  /** Path to the pinned `skill-creator` copy; `null` forces the prompt fallback. */
  readonly pinnedSkillCreatorPath: string | null;
  /** Grants `Bash` and instructs the author to emit scripts. Default `false` (T45). */
  readonly allowScripts: boolean;
  /** Instructs the author to create `scripts/`. Default `false` (T45). */
  readonly allowScriptGeneration: boolean;
  /** Result of the Phase 0 check for non-interactive `skill-creator` usage (T46). */
  readonly skillCreatorCompatibleWithPrintMode: boolean;
  /** Extra CLI flags that block `.skillbuilder/**` when the CLI supports them (T53). */
  readonly denySkillbuilderPathFlag?: readonly string[];
  readonly model?: string;
  readonly timeoutMs: number;
}

export interface AuthorDraftResult {
  readonly skillDir: string;
  readonly usage: TokenUsage;
}

export interface AuthorReviseResult {
  readonly skillDir: string;
  readonly diff: string;
  readonly usage: TokenUsage;
}

function getErrnoCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { readonly code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

async function pathExists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

async function readFrontmatterVersion(skillDir: string): Promise<string | null> {
  try {
    const raw = await readFile(path.join(skillDir, "SKILL.md"), "utf8");
    const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
    if (match === null) {
      return null;
    }
    const versionLine = /^version:\s*(.+)$/m.exec(match[1] ?? "");
    return versionLine?.[1]?.trim() ?? null;
  } catch {
    return null;
  }
}

async function readSourceDocuments(workspaceDir: string): Promise<string> {
  const sourcesDir = path.join(workspaceDir, SOURCES_DIR_NAME);
  let entries;
  try {
    entries = await readdir(sourcesDir, { withFileTypes: true });
  } catch (error) {
    if (getErrnoCode(error) === "ENOENT") {
      return "";
    }
    throw createError("INFRA_ERROR", `Unable to read sources directory: ${sourcesDir}`, {
      filePath: sourcesDir,
      cause: error,
    });
  }

  const names = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".md"))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const documents: string[] = [];
  for (const name of names) {
    const content = await readFile(path.join(sourcesDir, name), "utf8");
    if (/\S/.test(content)) {
      documents.push(`## Source: ${name}\n\n${content.trim()}`);
    }
  }
  return documents.join("\n\n---\n\n");
}

async function findProducedSkillDir(
  workspaceDir: string,
  targetSkillDir: string,
): Promise<string | null> {
  if (await pathExists(path.join(targetSkillDir, "SKILL.md"))) {
    return targetSkillDir;
  }

  const skillsRoot = path.join(workspaceDir, ".claude", "skills");
  let entries;
  try {
    entries = await readdir(skillsRoot, { withFileTypes: true });
  } catch {
    return null;
  }

  const candidates: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === SKILL_CREATOR_DIR_NAME) {
      continue;
    }
    const candidate = path.join(skillsRoot, entry.name);
    if (await pathExists(path.join(candidate, "SKILL.md"))) {
      candidates.push(candidate);
    }
  }
  candidates.sort((a, b) => a.localeCompare(b));
  return candidates[0] ?? null;
}

/**
 * `SkillAuthor` that drafts and revises skills through `claude -p`, using the pinned
 * `skill-creator` copy when it is usable in non-interactive mode and falling back to the
 * internal prompt templates otherwise. Scripts stay off unless explicitly enabled.
 */
export class SkillCreatorAuthor implements SkillAuthor {
  private readonly runner: AgentRunnerAdapter;
  private readonly options: SkillCreatorAuthorOptions;
  private pinnedVersion: string | null = null;

  constructor(runner: AgentRunnerAdapter, options: SkillCreatorAuthorOptions) {
    this.runner = runner;
    this.options = options;
  }

  /** Version read from the pinned `skill-creator` copy once it has been staged. */
  get skillCreatorVersion(): string | null {
    return this.pinnedVersion;
  }

  private async resolvePinnedMode(): Promise<{ readonly enabled: boolean; readonly copiedPath: string | null }> {
    if (
      !this.options.skillCreatorCompatibleWithPrintMode ||
      this.options.pinnedSkillCreatorPath === null ||
      !(await pathExists(path.join(this.options.pinnedSkillCreatorPath, "SKILL.md")))
    ) {
      return { enabled: false, copiedPath: null };
    }
    return { enabled: true, copiedPath: this.options.pinnedSkillCreatorPath };
  }

  private getAllowedTools(): string[] {
    const tools = [...BASE_ALLOWED_TOOLS];
    if (this.options.allowScripts) {
      tools.push("Bash");
    }
    return tools;
  }

  private buildRunnerInput(input: {
    readonly workspaceDir: string;
    readonly prompt: string;
    readonly caseId: string;
    readonly skillDir: string | null;
  }): RunnerInput {
    return {
      caseId: input.caseId,
      arm: input.skillDir === null ? "no-skill" : "with-skill",
      prompt: input.prompt,
      skillDir: input.skillDir,
      allowedTools: this.getAllowedTools(),
      timeoutMs: this.options.timeoutMs,
      workspaceDir: input.workspaceDir,
      ...(this.options.model !== undefined ? { model: this.options.model } : {}),
      ...(this.options.denySkillbuilderPathFlag !== undefined
        ? { extraArgs: this.options.denySkillbuilderPathFlag }
        : {}),
    };
  }

  async draft(input: {
    readonly workspaceDir: string;
    readonly targetSkillDir: string;
    readonly skillName?: string;
  }): Promise<AuthorDraftResult> {
    const pinned = await this.resolvePinnedMode();
    let skillDirForRun: string | null = null;

    if (pinned.enabled && pinned.copiedPath !== null) {
      const copyTarget = path.join(input.workspaceDir, ".claude", "skills", SKILL_CREATOR_DIR_NAME);
      await rm(copyTarget, { recursive: true, force: true });
      await mkdir(path.dirname(copyTarget), { recursive: true });
      await cp(pinned.copiedPath, copyTarget, { recursive: true });
      this.pinnedVersion = await readFrontmatterVersion(copyTarget);
      skillDirForRun = copyTarget;
    }

    const sources = await readSourceDocuments(input.workspaceDir);
    const requirements = [
      pinned.enabled
        ? "Use the pinned `skill-creator` skill to author the skill directory."
        : "Author the skill directory directly, following the agentskills.io layout.",
      this.options.allowScriptGeneration
        ? "You may create a scripts/ directory when it adds real value."
        : "Do not create a scripts/ directory.",
      "Do not add an `allowed-tools` field to the SKILL.md frontmatter.",
      "Keep SKILL.md focused; move long detail into references/.",
      input.skillName !== undefined ? `The skill name must be "${input.skillName}".` : "",
    ]
      .filter((line) => line.length > 0)
      .join("\n");

    const prompt = pinned.enabled
      ? renderPrompt("design", { requirements, sources })
      : renderPrompt("author-fallback", { designSpec: requirements, sources });

    const output = await this.runner.runPrompt(
      this.buildRunnerInput({
        workspaceDir: input.workspaceDir,
        prompt,
        caseId: "design",
        skillDir: skillDirForRun,
      }),
    );

    const produced = await findProducedSkillDir(input.workspaceDir, input.targetSkillDir);
    if (produced === null) {
      throw createError(
        "INFRA_ERROR",
        "Skill author produced no skill directory containing SKILL.md",
        { context: { workspaceDir: input.workspaceDir } },
      );
    }

    if (produced !== input.targetSkillDir) {
      await rm(input.targetSkillDir, { recursive: true, force: true });
      await mkdir(path.dirname(input.targetSkillDir), { recursive: true });
      await cp(produced, input.targetSkillDir, { recursive: true });
    }

    return { skillDir: input.targetSkillDir, usage: output.usage };
  }

  async revise(input: {
    readonly workspaceDir: string;
    readonly skillDir: string;
    readonly failureTracesDir: string;
  }): Promise<AuthorReviseResult> {
    const pinned = await this.resolvePinnedMode();
    let skillDirForRun: string | null = null;

    if (pinned.enabled && pinned.copiedPath !== null) {
      const copyTarget = path.join(input.workspaceDir, ".claude", "skills", SKILL_CREATOR_DIR_NAME);
      await rm(copyTarget, { recursive: true, force: true });
      await mkdir(path.dirname(copyTarget), { recursive: true });
      await cp(pinned.copiedPath, copyTarget, { recursive: true });
      skillDirForRun = copyTarget;
    }

    const before = await snapshotDirectory(input.skillDir);
    const skillContent = before.get("SKILL.md") ?? "";
    const evalSummary = await this.readFailureSummary(input.failureTracesDir);

    const prompt = renderPrompt("optimize", { skillContent, evalSummary });

    const output = await this.runner.runPrompt(
      this.buildRunnerInput({
        workspaceDir: input.workspaceDir,
        prompt,
        caseId: "optimize",
        skillDir: skillDirForRun,
      }),
    );

    const after = await snapshotDirectory(input.skillDir);
    return {
      skillDir: input.skillDir,
      diff: unifiedDirectoryDiff(before, after),
      usage: output.usage,
    };
  }

  private async readFailureSummary(failureTracesDir: string): Promise<string> {
    let entries;
    try {
      entries = await readdir(failureTracesDir, { withFileTypes: true });
    } catch {
      return "No failure traces available.";
    }

    const names = entries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));

    const parts: string[] = [];
    for (const name of names) {
      if (name.endsWith(".jsonl")) {
        continue;
      }
      const content = await readFile(path.join(failureTracesDir, name), "utf8");
      if (/\S/.test(content)) {
        parts.push(`### ${name}\n${content.trim()}`);
      }
    }
    return parts.length > 0 ? parts.join("\n\n") : "No failure traces available.";
  }
}

/**
 * Records the pinned `skill-creator` version next to the asset folder so a run can report it.
 */
export async function readPinnedSkillCreatorVersion(pinnedPath: string): Promise<string | null> {
  return readFrontmatterVersion(pinnedPath);
}

/**
 * Writes a `VERSION` marker for the pinned asset (used by tooling, not by the pipeline).
 */
export async function writePinnedVersionMarker(pinnedPath: string, version: string): Promise<void> {
  await writeFile(path.join(pinnedPath, "VERSION"), `${version}\n`, "utf8");
}
