import { readdir, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { resolveGitHubAuth } from "../../adapters/registry/github-auth.js";
import { runProcess, type ProcessResult, type RunProcessOptions } from "../../adapters/runtime/process-runner.js";
import type { CliCommandContext } from "../composition.js";
import { EXIT_CODES, type ExitCode } from "../exit-codes.js";
import { writeJson, writeLines } from "./output.js";

export type DoctorLevel = "required" | "warning";
export type DoctorStatus = "pass" | "fail" | "warn";

export interface DoctorCheck {
  readonly id: string;
  readonly level: DoctorLevel;
  readonly status: DoctorStatus;
  readonly message: string;
  readonly hint?: string;
}

export interface DoctorReport {
  readonly ok: boolean;
  readonly checks: readonly DoctorCheck[];
}

export type RunProcessFn = (
  command: string,
  args: readonly string[],
  options: RunProcessOptions,
) => Promise<ProcessResult>;

export interface DoctorCommandOptions {
  readonly repo?: string;
  readonly runProcessFn?: RunProcessFn;
}

const MIN_NODE_MAJOR = 22;
const MIN_CLAUDE_VERSION = "2.0.0";

function compareVersions(actual: string, minimum: string): boolean {
  const parse = (value: string): number[] =>
    (/(\d+)\.(\d+)\.(\d+)/.exec(value) ?? ["0", "0", "0", "0"])
      .slice(1, 4)
      .map((part) => Number(part));
  const [aMajor, aMinor, aPatch] = parse(actual);
  const [bMajor, bMinor, bPatch] = parse(minimum);
  if (aMajor !== bMajor) {
    return (aMajor ?? 0) > (bMajor ?? 0);
  }
  if (aMinor !== bMinor) {
    return (aMinor ?? 0) > (bMinor ?? 0);
  }
  return (aPatch ?? 0) >= (bPatch ?? 0);
}

async function pathExists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

/**
 * `doctor`: required checks decide the exit code; warnings are reported but never fail the command.
 */
export async function runDoctorCommand(
  ctx: CliCommandContext,
  options: DoctorCommandOptions = {},
): Promise<ExitCode> {
  const runProcessFn = options.runProcessFn ?? runProcess;
  const checks: DoctorCheck[] = [];

  const nodeMajor = Number(process.versions.node.split(".")[0]);
  checks.push({
    id: "node-version",
    level: "required",
    status: nodeMajor >= MIN_NODE_MAJOR ? "pass" : "fail",
    message: `Node.js ${process.versions.node}`,
    ...(nodeMajor >= MIN_NODE_MAJOR ? {} : { hint: `Upgrade to Node.js >= ${MIN_NODE_MAJOR}` }),
  });

  checks.push({
    id: "config-valid",
    level: "required",
    status: "pass",
    message: "Configuration loaded and validated",
  });

  try {
    const version = await runProcessFn("claude", ["--version"], { cwd: ctx.cwd, timeoutMs: 15_000 });
    const text = `${version.stdout}${version.stderr}`.trim();
    checks.push({
      id: "claude-cli",
      level: "required",
      status: version.exitCode === 0 && compareVersions(text, MIN_CLAUDE_VERSION) ? "pass" : "fail",
      message: version.exitCode === 0 ? `claude: ${text.slice(0, 80)}` : "claude CLI not runnable",
      ...(version.exitCode === 0 ? {} : { hint: "Install the Claude CLI and run `claude` once to log in" }),
    });
  } catch {
    checks.push({
      id: "claude-cli",
      level: "required",
      status: "fail",
      message: "claude CLI not found on PATH",
      hint: "Install the Claude CLI and run `claude` once to log in",
    });
  }

  const repoSpec = options.repo ?? ctx.repoOverride ?? ctx.config.github.registryRepo;
  if (repoSpec !== null && repoSpec !== undefined) {
    try {
      const auth = await resolveGitHubAuth({
        apiUrl: ctx.config.github.apiUrl,
        env: ctx.env,
        cwd: ctx.cwd,
        runProcessFn,
      });
      checks.push({
        id: "github-auth",
        level: "required",
        status: "pass",
        message: `GitHub token resolved from ${auth.source} for ${auth.hostname}`,
      });
    } catch {
      checks.push({
        id: "github-auth",
        level: "required",
        status: "fail",
        message: "No GitHub token available",
        hint: "Set GITHUB_TOKEN or run `gh auth login`",
      });
    }
  }

  const mcp = await runProcessFn("claude", ["mcp", "list"], { cwd: ctx.cwd, timeoutMs: 15_000 }).catch(
    () => null,
  );
  checks.push({
    id: "mcp-servers",
    level: "warning",
    status: mcp !== null && mcp.exitCode === 0 && mcp.stdout.trim().length > 0 ? "pass" : "warn",
    message:
      mcp === null || mcp.exitCode !== 0
        ? "Unable to list MCP servers"
        : mcp.stdout
            .trim()
            .split("\n")
            .slice(0, 3)
            .join("; "),
    hint: "MCP sources stay disabled until Phase 0 verifies per-tool filtering",
  });

  const skillCreatorPath = ctx.config.skillCreator.path ?? path.join(ctx.cwd, "assets", "skill-creator");
  const hasSkillCreator = await pathExists(skillCreatorPath);
  checks.push({
    id: "skill-creator",
    level: "warning",
    status: hasSkillCreator ? "pass" : "warn",
    message: hasSkillCreator
      ? `pinned skill-creator found at ${skillCreatorPath}`
      : "no pinned skill-creator; the internal authoring prompt will be used",
  });

  const python = await runProcessFn("python", ["--version"], { cwd: ctx.cwd, timeoutMs: 10_000 }).catch(
    () => null,
  );
  checks.push({
    id: "python-optional",
    level: "warning",
    status: python !== null && python.exitCode === 0 ? "pass" : "warn",
    message: python !== null && python.exitCode === 0 ? `${python.stdout.trim()}` : "python not found (optional)",
  });

  if (repoSpec !== null && repoSpec !== undefined) {
    try {
      const registry = await ctx.createRegistry(repoSpec);
      const codeowners = await registry.checkCodeowners();
      checks.push({
        id: "codeowners",
        level: "warning",
        status: codeowners.exists && codeowners.protectsScripts ? "pass" : "warn",
        message: codeowners.exists
          ? codeowners.protectsScripts
            ? "CODEOWNERS protects skills/*/scripts"
            : "CODEOWNERS exists but does not cover scripts"
          : "no CODEOWNERS file in the registry repository",
      });
    } catch {
      checks.push({
        id: "codeowners",
        level: "warning",
        status: "warn",
        message: "unable to read CODEOWNERS from the registry repository",
      });
    }
  }

  const userSkillsDir = path.join(os.homedir(), ".claude", "skills");
  const userSkills = await readdir(userSkillsDir).catch(() => []);
  checks.push({
    id: "user-level-skills",
    level: "warning",
    status: userSkills.length === 0 ? "pass" : "warn",
    message:
      userSkills.length === 0
        ? "no user-level skills detected"
        : `${userSkills.length} user-level skill(s) may affect trigger measurement (OQ4)`,
  });

  const report: DoctorReport = {
    ok: checks.every((check) => check.level !== "required" || check.status === "pass"),
    checks,
  };

  if (ctx.json) {
    writeJson(ctx.io, report);
  } else {
    writeLines(ctx.io, [
      "Doctor",
      "======",
      ...report.checks.map(
        (check) =>
          `${check.status === "pass" ? "PASS" : check.status === "fail" ? "FAIL" : "WARN"}  [${check.level}] ${check.id}: ${check.message}${check.hint !== undefined ? `\n      hint: ${check.hint}` : ""}`,
      ),
    ]);
  }

  return report.ok ? EXIT_CODES.PASSED : EXIT_CODES.ABORTED;
}
