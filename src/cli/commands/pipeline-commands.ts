import { buildInteractionPlan } from "../../core/interaction/planner.js";
import { createError } from "../../core/errors.js";
import path from "node:path";
import {
  loadDecisions,
  mergeDecisions,
  type EffectiveBuildFlags,
} from "../../core/interaction/decisions.js";
import type { InteractionPlan } from "../../core/interaction/types.js";
import type { InteractionInput } from "../../core/pipeline/orchestrator.js";
import type { CliCommandContext } from "../composition.js";
import { mapRunStateToExitCode, type ExitCode } from "../exit-codes.js";
import { writeJson, writeLines } from "./output.js";

export interface BuildCommandOptions {
  readonly sources: readonly string[];
  readonly skillName?: string;
  readonly hitlReview?: boolean;
  readonly force?: boolean;
  readonly allowScripts?: boolean;
  readonly decisionsPath?: string;
  readonly strictPlan?: boolean;
}

export interface EvalCommandOptions {
  readonly skillDir: string;
  readonly suitePath?: string;
  readonly hitlReview?: boolean;
  readonly decisionsPath?: string;
}

export interface ResumeCommandOptions {
  readonly runId: string;
  readonly force?: boolean;
  readonly decisionsPath?: string;
}

interface PreparedInteraction {
  readonly effective: EffectiveBuildFlags;
  readonly interaction: InteractionInput | undefined;
  readonly plan: InteractionPlan | null;
}

/** Resolves relative source paths against the CLI working directory (MCP URIs stay as-is). */
function resolveSources(cwd: string, sources: readonly string[]): string[] {
  return sources.map((source) =>
    source.startsWith("mcp:") ? source : path.resolve(cwd, source),
  );
}

function describeCliRequest(command: string, detail: string): string {
  return detail.length > 0 ? `${command} ${detail}` : command;
}

async function prepareInteraction(
  ctx: CliCommandContext,
  options: {
    readonly decisionsPath?: string;
    readonly strictPlan?: boolean;
    readonly cli: Parameters<typeof mergeDecisions>[0];
  },
  buildPlan?: (effective: EffectiveBuildFlags) => Promise<InteractionPlan | null>,
): Promise<PreparedInteraction> {
  const decisions =
    options.decisionsPath !== undefined
      ? await loadDecisions(options.decisionsPath)
      : null;

  const firstMerge = mergeDecisions(options.cli, decisions);
  const plan = buildPlan !== undefined ? await buildPlan(firstMerge.effective) : null;

  const merged =
    plan !== null && decisions?.planId !== undefined
      ? mergeDecisions(options.cli, decisions, {
          currentPlanId: plan.planId,
          strictPlan: options.strictPlan === true,
        })
      : firstMerge;

  const interaction: InteractionInput | undefined =
    decisions === null && plan === null
      ? undefined
      : {
          requestText:
            decisions?.request ??
            describeCliRequest("build", merged.effective.sources.join(" ")),
          requestSource: decisions !== null ? "agent" : "cli",
          plan,
          decisions,
          changes: merged.changes,
        };

  return { effective: merged.effective, interaction, plan };
}

/**
 * `build`: runs the six-stage pipeline through the orchestrator and maps the final state to an
 * exit code (`4` when paused for HITL review). `--decisions` fills the gaps of the CLI flags and
 * leaves an auditable `interaction.json` behind.
 */
export async function runBuildCommand(
  ctx: CliCommandContext,
  options: BuildCommandOptions,
): Promise<ExitCode> {
  const prepared = await prepareInteraction(
    ctx,
    {
      ...(options.decisionsPath !== undefined ? { decisionsPath: options.decisionsPath } : {}),
      ...(options.strictPlan === true ? { strictPlan: true } : {}),
      cli: {
        sources: options.sources,
        ...(options.skillName !== undefined ? { skillName: options.skillName } : {}),
        ...(options.hitlReview === true ? { hitlReview: true } : {}),
        ...(ctx.autoApprove ? { autoApprove: true } : {}),
        ...(options.force === true ? { forceOverwrite: true } : {}),
        ...(options.allowScripts === true ? { allowScripts: true } : {}),
      },
    },
    async (effective) =>
      effective.sources.length === 0
        ? null
        : buildInteractionPlan({
            cwd: ctx.cwd,
            sources: effective.sources,
            ...(effective.skillName !== undefined ? { skillName: effective.skillName } : {}),
            hitlReview: effective.hitlReview,
            autoApprove: effective.autoApprove,
            forceOverwrite: effective.forceOverwrite,
            allowScripts: effective.allowScripts,
            config: ctx.config,
            mcpGateEnabled: false,
          }),
  );

  if (prepared.effective.sources.length === 0) {
    throw createError(
      "CONFIG_INVALID",
      "build requires at least one --source (or sources inside --decisions)",
      { configKey: "sources" },
    );
  }

  const orchestrator = ctx.createOrchestrator();
  const result = await orchestrator.runBuild({
    sources: resolveSources(ctx.cwd, prepared.effective.sources),
    ...(prepared.effective.skillName !== undefined
      ? { skillName: prepared.effective.skillName }
      : {}),
    ...(prepared.effective.hitlReview ? { hitlReview: true } : {}),
    ...(prepared.effective.forceOverwrite ? { forceOverwrite: true } : {}),
    autoApprove: prepared.effective.autoApprove,
    config: ctx.config,
    ...(prepared.interaction !== undefined ? { interaction: prepared.interaction } : {}),
  });

  if (ctx.json) {
    writeJson(ctx.io, { ...result, planId: prepared.plan?.planId ?? null });
  } else {
    writeLines(ctx.io, [
      `run ${result.runId}: ${result.state}${result.reason !== null ? ` (${result.reason})` : ""}`,
      result.skillDir !== null ? `skill: ${result.skillDir}` : "skill: (not produced)",
      result.installedSkillDir !== null
        ? `installed: ${result.installedSkillDir}`
        : "installed: (not installed)",
      result.designDocPath !== null ? `design doc: ${result.designDocPath}` : "design doc: (none)",
      result.report !== null
        ? `score ${result.report.score.toFixed(4)} (triggerF1 ${result.report.triggerF1.toFixed(4)}, qualityWinRate ${result.report.qualityWinRate.toFixed(4)})`
        : "score: (not evaluated)",
    ]);
  }

  return mapRunStateToExitCode(result.state);
}

/** `eval`: CUJ 5 standalone evaluation; never optimizes or packages. */
export async function runEvalCommand(
  ctx: CliCommandContext,
  options: EvalCommandOptions,
): Promise<ExitCode> {
  const prepared = await prepareInteraction(ctx, {
    ...(options.decisionsPath !== undefined ? { decisionsPath: options.decisionsPath } : {}),
    cli: {
      sources: [],
      ...(options.hitlReview === true ? { hitlReview: true } : {}),
      ...(ctx.autoApprove ? { autoApprove: true } : {}),
    },
  });

  const orchestrator = ctx.createOrchestrator();
  const result = await orchestrator.runEval({
    skillDir: options.skillDir,
    ...(options.suitePath !== undefined ? { suitePath: options.suitePath } : {}),
    ...(prepared.effective.hitlReview ? { hitlReview: true } : {}),
    autoApprove: prepared.effective.autoApprove,
    config: ctx.config,
    ...(prepared.interaction !== undefined ? { interaction: prepared.interaction } : {}),
  });

  if (ctx.json) {
    writeJson(ctx.io, result);
  } else {
    writeLines(ctx.io, [
      `run ${result.runId}: ${result.state}`,
      result.report !== null
        ? `score ${result.report.score.toFixed(4)} (triggerF1 ${result.report.triggerF1.toFixed(4)}, qualityWinRate ${result.report.qualityWinRate.toFixed(4)})`
        : "score: (not evaluated)",
    ]);
  }

  return mapRunStateToExitCode(result.state);
}

/** `resume`: continues a paused/failed/aborted run from its best available skill. */
export async function runResumeCommand(
  ctx: CliCommandContext,
  options: ResumeCommandOptions,
): Promise<ExitCode> {
  const prepared = await prepareInteraction(ctx, {
    ...(options.decisionsPath !== undefined ? { decisionsPath: options.decisionsPath } : {}),
    cli: {
      sources: [],
      ...(options.force === true ? { forceOverwrite: true } : {}),
      ...(ctx.autoApprove ? { autoApprove: true } : {}),
    },
  });

  const orchestrator = ctx.createOrchestrator();
  const result = await orchestrator.runResume({
    runId: options.runId,
    ...(prepared.effective.forceOverwrite ? { forceOverwrite: true } : {}),
    autoApprove: prepared.effective.autoApprove,
    config: ctx.config,
    ...(prepared.interaction !== undefined ? { interaction: prepared.interaction } : {}),
  });

  if (ctx.json) {
    writeJson(ctx.io, result);
  } else {
    writeLines(ctx.io, [
      `run ${result.runId}: ${result.state}${result.reason !== null ? ` (${result.reason})` : ""}`,
    ]);
  }

  return mapRunStateToExitCode(result.state);
}
