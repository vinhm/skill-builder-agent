import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createError } from "../../core/errors.js";

const WORKSPACE_PREFIX = "sba-eval";
const CLAUDE_SKILLS_DIR = path.join(".claude", "skills");

export interface CleanRoomOptions {
  /** Identifier folded into the temp directory name (usually the run or case id). */
  readonly id: string;
  /** Skill directory copied into `.claude/skills/<name>/` for the `with-skill` arm. */
  readonly skillDir?: string | null;
  /** Skill name; defaults to the source directory's basename. */
  readonly skillName?: string | null;
}

export interface CleanRoomWorkspace {
  readonly dir: string;
  /** Absolute path of the copied skill inside the workspace, or `null` for the `no-skill` arm. */
  readonly skillPath: string | null;
  dispose(): Promise<void>;
}

function sanitizeSegment(value: string): string {
  const cleaned = value
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[-.]+/, "")
    .slice(0, 48);
  return cleaned.length > 0 ? cleaned : "case";
}

/**
 * Creates an isolated temporary workspace (`os.tmpdir()/sba-eval-<id>-<random>`).
 * The `with-skill` arm gets the skill copied to `.claude/skills/<name>/`; the `no-skill`
 * arm gets an empty workspace. `HOME` is never changed so the user's existing Claude
 * login stays available.
 */
export async function prepareCleanRoom(
  options: CleanRoomOptions,
): Promise<CleanRoomWorkspace> {
  const prefix = `${WORKSPACE_PREFIX}-${sanitizeSegment(options.id)}-`;
  let dir: string;
  try {
    dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  } catch (error) {
    throw createError("INFRA_ERROR", "Failed to create clean-room workspace", { cause: error });
  }

  let skillPath: string | null = null;

  try {
    if (options.skillDir !== undefined && options.skillDir !== null) {
      const skillName = options.skillName ?? path.basename(path.resolve(options.skillDir));
      if (!/\S/.test(skillName)) {
        throw createError("VALIDATION_ERROR", "Skill name must not be blank", {
          context: { skillDir: options.skillDir },
        });
      }
      const targetDir = path.join(dir, CLAUDE_SKILLS_DIR, sanitizeSegment(skillName));
      await mkdir(path.dirname(targetDir), { recursive: true });
      await cp(path.resolve(options.skillDir), targetDir, { recursive: true });
      skillPath = targetDir;
    }

    // `.claude/` must exist even for the no-skill arm so the CLI does not inherit
    // project config from a parent directory lookup.
    await mkdir(path.join(dir, ".claude"), { recursive: true });
  } catch (error) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }

  return {
    dir,
    skillPath,
    async dispose(): Promise<void> {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    },
  };
}
