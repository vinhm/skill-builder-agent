import { buildInteractionPlan } from "../../core/interaction/planner.js";
import type { InteractionPlan } from "../../core/interaction/types.js";
import { createError } from "../../core/errors.js";
import type { CliCommandContext } from "../composition.js";
import { EXIT_CODES, type ExitCode } from "../exit-codes.js";
import { writeJson, writeLines } from "./output.js";

export interface PlanCommandOptions {
  readonly sources: readonly string[];
  readonly skillName?: string;
  readonly hitlReview?: boolean;
  readonly allowScripts?: boolean;
}

function renderPlan(plan: InteractionPlan): readonly string[] {
  const lines = [
    `Plan ${plan.planId} · ${plan.ok ? "OK" : "cần điều chỉnh"}`,
    `skill: ${plan.skillName}`,
    `cờ: hitlReview=${plan.flags.hitlReview} autoApprove=${plan.flags.autoApprove} force=${plan.flags.forceOverwrite} allowScripts=${plan.flags.allowScripts}`,
    `ước tính: ${plan.impact.estimatedAgentCalls} lượt gọi agent · chi phí ${plan.impact.estimatedCostUsd === null ? "chưa ước tính" : `$${plan.impact.estimatedCostUsd}`}`,
    `tools: ${plan.impact.allowedTools.join(", ") || "(none)"}`,
    "nguồn:",
  ];

  for (const source of plan.sources) {
    lines.push(
      `  - ${source.uri} [${source.kind}] ${source.exists ? "ok" : "KHÔNG DÙNG ĐƯỢC"}${
        source.warnings.length > 0 ? ` — ${source.warnings.join("; ")}` : ""
      }`,
    );
  }

  lines.push("giai đoạn:");
  for (const stage of plan.stages) {
    lines.push(`  ${stage.id}: ${stage.artifacts.join(", ")}`);
  }

  if (plan.questions.length > 0) {
    lines.push("câu hỏi cần chốt với người dùng:");
    for (const question of plan.questions) {
      lines.push(`  ? ${question}`);
    }
  }

  return lines;
}

/**
 * `plan`: read-only preview of what a build would do. It never creates a run, a lock,
 * or an agent call, so it is safe to run before the user approves anything.
 */
export async function runPlanCommand(
  ctx: CliCommandContext,
  options: PlanCommandOptions,
): Promise<ExitCode> {
  if (options.sources.length === 0) {
    throw createError("CONFIG_INVALID", "plan requires at least one --source", {
      configKey: "sources",
    });
  }

  const plan = await buildInteractionPlan({
    cwd: ctx.cwd,
    sources: options.sources,
    ...(options.skillName !== undefined ? { skillName: options.skillName } : {}),
    hitlReview: options.hitlReview === true,
    autoApprove: ctx.autoApprove,
    forceOverwrite: false,
    allowScripts: options.allowScripts === true,
    config: ctx.config,
    mcpGateEnabled: false,
  });

  if (ctx.json) {
    writeJson(ctx.io, plan);
  } else {
    writeLines(ctx.io, renderPlan(plan));
  }
  return EXIT_CODES.PASSED;
}
