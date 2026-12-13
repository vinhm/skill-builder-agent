import { Command, CommanderError } from "commander";
import { mapErrorToExitCode, type ExitCode } from "./exit-codes.js";
import {
  createCliContext,
  type CliCommandContext,
  type CliIo,
  type CliRuntimeDeps,
} from "./composition.js";
import { runDoctorCommand } from "./commands/doctor.js";
import {
  runBuildCommand,
  runEvalCommand,
  runResumeCommand,
} from "./commands/pipeline-commands.js";
import {
  runInspectCommand,
  runListCommand,
  runPublishCommand,
  runRollbackCommand,
} from "./commands/registry-commands.js";
import { runCleanCommand, runStatusCommand } from "./commands/local-commands.js";
import { runPlanCommand } from "./commands/plan-command.js";
import { runDecideCommand } from "./commands/decide-command.js";
import { runAgentInstallCommand } from "./commands/agent-command.js";
import { runPortalCommand } from "./commands/portal-command.js";
import { runDashboard, type DashboardSkillRow } from "./dashboard/render-plain.js";

export const CLI_NAME = "skillbuilder";
export const CLI_VERSION = "0.1.0";

export const CLI_METADATA = { name: CLI_NAME, version: CLI_VERSION };

interface CommonFlags {
  readonly yes?: boolean;
  readonly json?: boolean;
  readonly maxIterations?: string;
  readonly maxAgentCalls?: string;
  readonly maxCostUsd?: string;
  readonly repeats?: string;
  readonly seed?: string;
  readonly model?: string;
}

function parseNumber(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new CommanderError(2, "commander.invalidArgument", `${flag} must be a number`);
  }
  return parsed;
}

function configOverridesFromFlags(flags: CommonFlags): Record<string, unknown> {
  const overrides: Record<string, unknown> = {};
  const budget: Record<string, unknown> = {};
  const evalOverride: Record<string, unknown> = {};
  const runner: Record<string, unknown> = {};
  const optimize: Record<string, unknown> = {};

  const maxIterations = parseNumber(flags.maxIterations, "--max-iterations");
  if (maxIterations !== undefined) {
    optimize["maxIterations"] = maxIterations;
  }
  const maxAgentCalls = parseNumber(flags.maxAgentCalls, "--max-agent-calls");
  if (maxAgentCalls !== undefined) {
    budget["maxAgentCalls"] = maxAgentCalls;
  }
  const maxCostUsd = parseNumber(flags.maxCostUsd, "--max-cost-usd");
  if (maxCostUsd !== undefined) {
    budget["maxCostUsd"] = maxCostUsd;
  }
  const repeats = parseNumber(flags.repeats, "--repeats");
  if (repeats !== undefined) {
    evalOverride["repeats"] = repeats;
  }
  const seed = parseNumber(flags.seed, "--seed");
  if (seed !== undefined) {
    evalOverride["seed"] = seed;
  }
  if (flags.model !== undefined) {
    runner["model"] = flags.model;
  }

  if (Object.keys(optimize).length > 0) {
    overrides["optimize"] = optimize;
  }
  if (Object.keys(budget).length > 0) {
    overrides["budget"] = budget;
  }
  if (Object.keys(evalOverride).length > 0) {
    overrides["eval"] = evalOverride;
  }
  if (Object.keys(runner).length > 0) {
    overrides["runner"] = runner;
  }
  return overrides;
}

async function buildContext(
  deps: CliRuntimeDeps,
  flags: CommonFlags,
  extra: { readonly repo?: string; readonly noScripts?: boolean } = {},
): Promise<CliCommandContext> {
  const overrides: Record<string, unknown> = configOverridesFromFlags(flags);
  if (extra.noScripts === true) {
    overrides["design"] = { allowScriptGeneration: false };
    overrides["skillCreator"] = { allowScripts: false };
  }
  return createCliContext(deps, {
    json: flags.json === true,
    autoApprove: flags.yes === true,
    ...(Object.keys(overrides).length > 0 ? { configOverrides: overrides } : {}),
    ...(extra.repo !== undefined ? { repoOverride: extra.repo } : {}),
  });
}

function addCommonFlags(command: Command): Command {
  return command
    .option("-y, --yes", "approve the impact summary without prompting")
    .option("--max-iterations <n>", "override optimize.maxIterations")
    .option("--max-agent-calls <n>", "override budget.maxAgentCalls")
    .option("--max-cost-usd <n>", "override budget.maxCostUsd")
    .option("--repeats <n>", "override eval.repeats")
    .option("--seed <n>", "override eval.seed")
    .option("--model <name>", "override runner.model")
    .option("--json", "print machine-readable JSON");
}

function loadRowsFactory(ctx: CliCommandContext, repoOverride?: string) {
  return async (): Promise<readonly DashboardSkillRow[]> => {
    const registry = await ctx.createRegistry(repoOverride);
    const index = await registry.fetchIndex(null);
    return Object.entries(index.manifests)
      .map(([name, entry]) => {
        const summary = entry.manifest.evalSummary;
        return {
          name,
          version: entry.manifest.version,
          triggerF1: summary?.triggerF1 ?? null,
          qualityWinRate: summary?.qualityWinRate ?? null,
          score: summary?.score ?? null,
          passed: summary?.passed ?? null,
          onlyGeneratedTests: summary?.onlyGeneratedTests ?? false,
          historyCount: entry.manifest.history.length,
          manifest: entry.manifest,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  };
}

/**
 * Builds the commander program with `.exitOverride()` so `runCli` stays testable and never
 * terminates the process itself.
 */
export function createProgram(deps: CliRuntimeDeps): Command {
  const program = new Command();
  program
    .name(CLI_NAME)
    .description("Build, evaluate, and publish Claude Agent Skills")
    .version(CLI_VERSION, "-v, --version", "print the CLI version")
    .exitOverride()
    .configureOutput({
      writeOut: (text: string) => {
        deps.io.stdout.write(text);
      },
      writeErr: (text: string) => {
        deps.io.stderr.write(text);
      },
    })
    .showHelpAfterError();

  program
    .command("doctor")
    .description("check the local environment")
    .option("--repo <owner/repo>", "registry repository to check")
    .option("--json", "print machine-readable JSON")
    .action(async (options: { readonly repo?: string; readonly json?: boolean }) => {
      const ctx = await buildContext(deps, options, options.repo !== undefined ? { repo: options.repo } : {});
      process.exitCode = await runDoctorCommand(ctx, options.repo !== undefined ? { repo: options.repo } : {});
    });

  addCommonFlags(
    program
      .command("build")
      .description("build a skill from local and MCP sources")
      .option("--source <uri...>", "source path or mcp:<server>:<ref> (or provide sources via --decisions)")
      .option("--name <skillName>", "skill directory name")
      .option("--hitl-review", "pause after test-gen for human review")
      .option("--force", "overwrite an existing .claude/skills/<name>")
      .option("--no-scripts", "forbid script generation (default)")
      .option("--allow-scripts", "allow script generation (requires explicit TTY confirmation)")
      .option("--decisions <file>", "apply decisions recorded by the interactive agent")
      .option("--strict-plan", "fail when decisions.planId is stale"),
  ).action(async (options: Record<string, unknown>) => {
    const ctx = await buildContext(deps, options as CommonFlags, {
      noScripts: options["scripts"] === false,
    });
    process.exitCode = await runBuildCommand(ctx, {
      sources: (options["source"] as string[] | undefined) ?? [],
      ...(options["name"] !== undefined ? { skillName: options["name"] as string } : {}),
      ...(options["hitlReview"] === true ? { hitlReview: true } : {}),
      ...(options["force"] === true ? { force: true } : {}),
      ...(options["allowScripts"] === true ? { allowScripts: true } : {}),
      ...(options["decisions"] !== undefined ? { decisionsPath: options["decisions"] as string } : {}),
      ...(options["strictPlan"] === true ? { strictPlan: true } : {}),
    });
  });

  addCommonFlags(
    program
      .command("eval")
      .description("evaluate a handwritten skill (CUJ 5)")
      .argument("<skill-dir>", "skill directory to evaluate")
      .option("--suite <file>", "use an existing eval suite")
      .option("--hitl-review", "pause after test-gen for human review")
      .option("--decisions <file>", "apply decisions recorded by the interactive agent"),
  ).action(async (skillDir: string, options: Record<string, unknown>) => {
    const ctx = await buildContext(deps, options as CommonFlags);
    process.exitCode = await runEvalCommand(ctx, {
      skillDir,
      ...(options["suite"] !== undefined ? { suitePath: options["suite"] as string } : {}),
      ...(options["hitlReview"] === true ? { hitlReview: true } : {}),
      ...(options["decisions"] !== undefined ? { decisionsPath: options["decisions"] as string } : {}),
    });
  });

  addCommonFlags(
    program
      .command("resume")
      .description("resume a paused, failed, or aborted run")
      .argument("<run-id>", "run id to resume")
      .option("--force", "overwrite an existing .claude/skills/<name>")
      .option("--decisions <file>", "apply decisions recorded by the interactive agent"),
  ).action(async (runId: string, options: Record<string, unknown>) => {
    const ctx = await buildContext(deps, options as CommonFlags);
    process.exitCode = await runResumeCommand(ctx, {
      runId,
      ...(options["force"] === true ? { force: true } : {}),
      ...(options["decisions"] !== undefined ? { decisionsPath: options["decisions"] as string } : {}),
    });
  });

  program
    .command("publish")
    .description("open a publish PR for a PASSED run")
    .argument("<run-id>", "run id to publish")
    .option("--repo <owner/repo>", "registry repository")
    .option("--bump <kind>", "semver bump: patch | minor | major", "patch")
    .option("--json", "print machine-readable JSON")
    .action(async (runId: string, options: Record<string, unknown>) => {
      const ctx = await buildContext(deps, options as CommonFlags, options["repo"] !== undefined ? { repo: options["repo"] as string } : {});
      process.exitCode = await runPublishCommand(ctx, {
        runId,
        bump: (options["bump"] as "patch" | "minor" | "major" | undefined) ?? "patch",
        ...(options["repo"] !== undefined ? { repo: options["repo"] as string } : {}),
      });
    });

  program
    .command("rollback")
    .description("roll a published skill back to a previous version")
    .argument("<skill@version>", "target skill and version")
    .option("--repo <owner/repo>", "registry repository")
    .option("--json", "print machine-readable JSON")
    .action(async (target: string, options: Record<string, unknown>) => {
      const ctx = await buildContext(deps, options as CommonFlags, options["repo"] !== undefined ? { repo: options["repo"] as string } : {});
      process.exitCode = await runRollbackCommand(ctx, {
        target,
        ...(options["repo"] !== undefined ? { repo: options["repo"] as string } : {}),
      });
    });

  program
    .command("list")
    .description("list published skills")
    .option("--repo <owner/repo>", "registry repository")
    .option("--json", "print machine-readable JSON")
    .action(async (options: Record<string, unknown>) => {
      const ctx = await buildContext(deps, options as CommonFlags, options["repo"] !== undefined ? { repo: options["repo"] as string } : {});
      process.exitCode = await runListCommand(ctx, {
        ...(options["repo"] !== undefined ? { repo: options["repo"] as string } : {}),
      });
    });

  program
    .command("inspect")
    .description("show one published skill")
    .argument("<skill-name>", "skill name")
    .option("--repo <owner/repo>", "registry repository")
    .option("--json", "print machine-readable JSON")
    .action(async (skillName: string, options: Record<string, unknown>) => {
      const ctx = await buildContext(deps, options as CommonFlags, options["repo"] !== undefined ? { repo: options["repo"] as string } : {});
      process.exitCode = await runInspectCommand(ctx, skillName, {
        ...(options["repo"] !== undefined ? { repo: options["repo"] as string } : {}),
      });
    });

  program
    .command("status")
    .description("show a run's state and latest score")
    .argument("[run-id]", "run id (defaults to the newest run)")
    .option("--json", "print machine-readable JSON")
    .action(async (runId: string | undefined, options: Record<string, unknown>) => {
      const ctx = await buildContext(deps, options as CommonFlags);
      process.exitCode = await runStatusCommand(ctx, runId !== undefined ? { runId } : {});
    });

  program
    .command("clean")
    .description("delete old runs")
    .requiredOption("--older-than <days>", "only delete runs older than this many days")
    .option("--yes", "delete without prompting")
    .option("--json", "print machine-readable JSON")
    .action(async (options: Record<string, unknown>) => {
      const ctx = await buildContext(deps, options as CommonFlags);
      const days = Number(options["olderThan"]);
      process.exitCode = await runCleanCommand(ctx, {
        olderThanDays: Number.isFinite(days) ? days : -1,
        yes: options["yes"] === true,
      });
    });

  program
    .command("dashboard")
    .description("show the registry dashboard (static table without a TTY)")
    .option("--repo <owner/repo>", "registry repository")
    .action(async (options: Record<string, unknown>) => {
      const repo = options["repo"] as string | undefined;
      const ctx = await buildContext(deps, options as CommonFlags, repo !== undefined ? { repo } : {});
      process.exitCode = await runDashboard({
        loadRows: loadRowsFactory(ctx, repo),
        stdin: deps.io.stdin,
        stdout: deps.io.stdout,
      });
    });

  program
    .command("plan")
    .description("preview the run plan without creating a run (read-only)")
    .requiredOption("--source <uri...>", "source path or mcp:<server>:<ref> (repeatable)")
    .option("--name <skillName>", "skill directory name")
    .option("--hitl-review", "plan a pause after test-gen")
    .option("--allow-scripts", "plan with script generation enabled")
    .option("-y, --yes", "record autoApprove in the plan")
    .option("--json", "print machine-readable JSON")
    .action(async (options: Record<string, unknown>) => {
      const ctx = await buildContext(deps, options as CommonFlags);
      process.exitCode = await runPlanCommand(ctx, {
        sources: (options["source"] as string[] | undefined) ?? [],
        ...(options["name"] !== undefined ? { skillName: options["name"] as string } : {}),
        ...(options["hitlReview"] === true ? { hitlReview: true } : {}),
        ...(options["allowScripts"] === true ? { allowScripts: true } : {}),
      });
    });

  program
    .command("decide")
    .description("record an approval or publish decision in interaction.json")
    .argument("<run-id>", "run id the decision belongs to")
    .requiredOption("--decision <kind>", "approve | reject | hold | publish | rollback")
    .option("--note <text>", "short rationale stored with the decision")
    .option("--actor <name>", "who decided (default: claude-code)")
    .option("--json", "print machine-readable JSON")
    .action(async (runId: string, options: Record<string, unknown>) => {
      const ctx = await buildContext(deps, options as CommonFlags);
      process.exitCode = await runDecideCommand(ctx, {
        runId,
        decision: String(options["decision"] ?? ""),
        ...(options["note"] !== undefined ? { note: options["note"] as string } : {}),
        ...(options["actor"] !== undefined ? { actor: options["actor"] as string } : {}),
      });
    });

  program
    .command("portal")
    .description("start the local web portal for non-technical users")
    .option("--port <n>", "port to listen on (default 4173, or a free port)")
    .option("--host <host>", "bind host (default 127.0.0.1)")
    .option("--token <token>", "session token (default: random)")
    .option("--no-open", "do not open the browser")
    .option("--json", "print the portal URL and token as JSON")
    .action(async (options: Record<string, unknown>) => {
      const ctx = await buildContext(deps, options as CommonFlags);
      process.exitCode = await runPortalCommand(ctx, {
        ...(options["port"] !== undefined ? { port: Number(options["port"]) } : {}),
        ...(options["host"] !== undefined ? { host: options["host"] as string } : {}),
        ...(options["token"] !== undefined ? { token: options["token"] as string } : {}),
        open: options["open"] !== false,
      });
    });

  const agent = program
    .command("agent")
    .description("install the Claude Code skill and subagent for this project");

  agent
    .command("install")
    .description("copy the skillbuilder-build skill and agent into .claude/")
    .option("--force", "overwrite existing files")
    .option("--json", "print machine-readable JSON")
    .action(async (options: Record<string, unknown>) => {
      const ctx = await buildContext(deps, options as CommonFlags);
      process.exitCode = await runAgentInstallCommand(ctx, {
        force: options["force"] === true,
      });
    });

  return program;
}

const defaultIo: CliIo = {
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
};

export function defaultCliDeps(overrides: Partial<CliRuntimeDeps> = {}): CliRuntimeDeps {
  return {
    cwd: overrides.cwd ?? process.cwd(),
    env: overrides.env ?? process.env,
    io: overrides.io ?? defaultIo,
    ...overrides,
  };
}

/**
 * Runs the CLI and returns an exit code; never calls `process.exit()`.
 */
export async function runCli(
  argv: readonly string[],
  deps: Partial<CliRuntimeDeps> = {},
): Promise<ExitCode> {
  const runtime = defaultCliDeps(deps);
  const program = createProgram(runtime);
  const previousExitCode = process.exitCode;
  process.exitCode = undefined;
  try {
    await program.parseAsync(["node", CLI_NAME, ...argv]);
    return (process.exitCode as ExitCode | undefined) ?? 0;
  } catch (error) {
    const exitCode = mapErrorToExitCode(error);
    if (exitCode !== 0) {
      const message = error instanceof Error ? error.message : String(error);
      runtime.io.stderr.write(`error: ${message}
`);
    }
    return exitCode;
  } finally {
    process.exitCode = previousExitCode;
  }
}

export { EXIT_CODES, mapErrorToExitCode, mapRunStateToExitCode } from "./exit-codes.js";
export type { ExitCode } from "./exit-codes.js";
export { CliImpactConfirmer } from "./impact-confirmer.js";
export type { CliImpactConfirmerOptions } from "./impact-confirmer.js";
export { createCliContext, parseRepoSpec, parseSkillVersionSpec } from "./composition.js";
export type { CliCommandContext, CliIo, CliRuntimeDeps } from "./composition.js";
export { renderPlainDashboardTable, runDashboard } from "./dashboard/render-plain.js";
export type { DashboardSkillRow, RunDashboardOptions } from "./dashboard/render-plain.js";
export { runBuildCommand, runEvalCommand, runResumeCommand } from "./commands/pipeline-commands.js";
export {
  runInspectCommand,
  runListCommand,
  runPublishCommand,
  runRollbackCommand,
} from "./commands/registry-commands.js";
export { runCleanCommand, runStatusCommand } from "./commands/local-commands.js";
export { runDoctorCommand } from "./commands/doctor.js";
export { runPlanCommand } from "./commands/plan-command.js";
export { runPortalCommand, startPortal } from "./commands/portal-command.js";
export { runDecideCommand } from "./commands/decide-command.js";
export { runAgentInstallCommand } from "./commands/agent-command.js";
export type { DoctorCheck, DoctorReport } from "./commands/doctor.js";
