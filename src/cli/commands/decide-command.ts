import { InteractionStore } from "../../core/interaction/record.js";
import {
  PostRunDecisionSchema,
  type PostRunDecision,
} from "../../core/interaction/types.js";
import { createError } from "../../core/errors.js";
import type { CliCommandContext } from "../composition.js";
import { EXIT_CODES, type ExitCode } from "../exit-codes.js";
import { writeJson, writeLines } from "./output.js";

export interface DecideCommandOptions {
  readonly runId: string;
  readonly decision: string;
  readonly note?: string;
  readonly actor?: string;
}

/**
 * `decide <run-id>`: records an approval/rejection/publish decision in `interaction.json`
 * without triggering any pipeline action. The caller still runs `resume`/`publish`.
 */
export async function runDecideCommand(
  ctx: CliCommandContext,
  options: DecideCommandOptions,
): Promise<ExitCode> {
  const parsedDecision = PostRunDecisionSchema.safeParse(options.decision);
  if (!parsedDecision.success) {
    throw createError(
      "VALIDATION_ERROR",
      `--decision must be one of ${PostRunDecisionSchema.options.join(" | ")}, received "${options.decision}"`,
      { context: { runId: options.runId } },
    );
  }

  await ctx.stateStore.readManifest(options.runId).catch((error: unknown) => {
    throw createError("VALIDATION_ERROR", `Run "${options.runId}" was not found`, {
      context: { runId: options.runId },
      cause: error,
    });
  });

  const store = new InteractionStore(ctx.stateStore, options.runId, ctx.redactor);
  if ((await store.read()) === null) {
    await store.initialize({ request: null, plan: null, decisions: null, changes: [] });
  }

  const record = await store.setPostRun({
    decision: parsedDecision.data as PostRunDecision,
    ...(options.note !== undefined ? { note: options.note } : {}),
    ...(options.actor !== undefined ? { actor: options.actor } : {}),
  });

  if (ctx.json) {
    writeJson(ctx.io, record.postRun);
  } else {
    writeLines(ctx.io, [
      `run ${options.runId}: ${record.postRun?.decision ?? "(none)"} by ${record.postRun?.actor ?? "claude-code"}${
        record.postRun?.note !== null && record.postRun?.note !== undefined
          ? ` — ${record.postRun.note}`
          : ""
      }`,
    ]);
  }
  return EXIT_CODES.PASSED;
}
