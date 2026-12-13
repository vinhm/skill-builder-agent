import { cp, mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createError } from "../../core/errors.js";
import type { CliCommandContext } from "../composition.js";
import { EXIT_CODES, type ExitCode } from "../exit-codes.js";
import { writeJson, writeLines } from "./output.js";

const SKILL_NAME = "skillbuilder-build";
const AGENT_FILE = "skillbuilder-build.md";
const COMMANDS_DIR = "commands";

export interface AgentInstallOptions {
  readonly force: boolean;
  /** Overrides the bundled asset root; used by tests and non-repo installs. */
  readonly assetsRoot?: string;
}

export interface AgentInstallResult {
  readonly installed: readonly string[];
  readonly skipped: readonly string[];
}

async function pathExists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

/** Locates the bundled `assets/claude` folder, from the cwd or from the package location. */
async function resolveAssetsRoot(explicit?: string): Promise<string> {
  const candidates =
    explicit !== undefined
      ? [explicit]
      : [
          path.join(process.cwd(), "assets", "claude"),
          path.join(
            path.dirname(fileURLToPath(import.meta.url)),
            "..",
            "..",
            "..",
            "assets",
            "claude",
          ),
        ];

  for (const candidate of candidates) {
    const skillPath = path.join(candidate, "skills", SKILL_NAME, "SKILL.md");
    if (await pathExists(skillPath)) {
      return candidate;
    }
  }

  throw createError(
    "VALIDATION_ERROR",
    `Bundled assets not found. Expected <assets>/claude/skills/${SKILL_NAME}/SKILL.md (searched: ${candidates.join(", ")})`,
  );
}

/**
 * `agent install`: copies the Claude Code skill + subagent into the project's `.claude/` folder.
 * Existing files are kept unless `--force` is passed; nothing is ever written outside `.claude/`.
 */
export async function runAgentInstallCommand(
  ctx: CliCommandContext,
  options: AgentInstallOptions,
): Promise<ExitCode> {
  const assetsRoot = await resolveAssetsRoot(options.assetsRoot);
  const installed: string[] = [];
  const skipped: string[] = [];

  const skillSource = path.join(assetsRoot, "skills", SKILL_NAME);
  const skillTarget = path.join(ctx.cwd, ".claude", "skills", SKILL_NAME);
  const agentSource = path.join(assetsRoot, "agents", AGENT_FILE);
  const agentTarget = path.join(ctx.cwd, ".claude", "agents", AGENT_FILE);

  const installDir = async (
    source: string,
    target: string,
    label: string,
  ): Promise<void> => {
    if (!options.force && (await pathExists(target))) {
      skipped.push(label);
      return;
    }
    await mkdir(path.dirname(target), { recursive: true });
    await cp(source, target, { recursive: true });
    installed.push(label);
  };

  await installDir(skillSource, skillTarget, `.claude/skills/${SKILL_NAME}`);

  const commandsSource = path.join(assetsRoot, COMMANDS_DIR);
  if (await pathExists(commandsSource)) {
    const commandEntries = await readdir(commandsSource).catch(() => []);
    for (const entry of commandEntries.sort((a, b) => a.localeCompare(b))) {
      const source = path.join(commandsSource, entry);
      const target = path.join(ctx.cwd, ".claude", "commands", entry);
      await installDir(source, target, `.claude/commands/${entry}`);
    }
  }

  if (await pathExists(agentSource)) {
    if (!options.force && (await pathExists(agentTarget))) {
      skipped.push(`.claude/agents/${AGENT_FILE}`);
    } else {
      await mkdir(path.dirname(agentTarget), { recursive: true });
      await cp(agentSource, agentTarget);
      installed.push(`.claude/agents/${AGENT_FILE}`);
    }
  }

  const result: AgentInstallResult = { installed, skipped };

  if (ctx.json) {
    writeJson(ctx.io, result);
  } else {
    if (installed.length > 0) {
      writeLines(ctx.io, [`Installed: ${installed.join(", ")}`]);
    }
    if (skipped.length > 0) {
      writeLines(ctx.io, [
        `Kept existing (use --force to overwrite): ${skipped.join(", ")}`,
      ]);
    }
    writeLines(ctx.io, ["Mở Claude Code và gõ /skillbuilder-build để bắt đầu hội thoại."]);
  }

  return EXIT_CODES.PASSED;
}
