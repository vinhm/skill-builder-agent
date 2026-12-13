import { readFile } from "node:fs/promises";
import { createError } from "../errors.js";
import {
  InteractionDecisionsSchema,
  type InteractionChange,
  type InteractionDecisions,
} from "./types.js";

export interface PartialBuildFlags {
  readonly skillName?: string;
  readonly sources?: readonly string[];
  readonly hitlReview?: boolean;
  readonly autoApprove?: boolean;
  readonly forceOverwrite?: boolean;
  readonly allowScripts?: boolean;
}

export interface EffectiveBuildFlags {
  readonly skillName: string | undefined;
  readonly sources: readonly string[];
  readonly hitlReview: boolean;
  readonly autoApprove: boolean;
  readonly forceOverwrite: boolean;
  readonly allowScripts: boolean;
}

export interface MergeDecisionsOptions {
  readonly strictPlan?: boolean;
  readonly currentPlanId?: string | null;
  readonly now?: () => Date;
}

export interface MergedDecisions {
  readonly effective: EffectiveBuildFlags;
  readonly changes: readonly InteractionChange[];
}

/** Reads and validates a `decisions.json` file, failing with the offending path. */
export async function loadDecisions(filePath: string): Promise<InteractionDecisions> {
  let raw: string;
  try {
    raw = await readFile(filePath, "utf8");
  } catch (error) {
    throw createError("CONFIG_INVALID", `Cannot read decisions file: ${filePath}`, {
      filePath,
      cause: error,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw createError("CONFIG_INVALID", `Decisions file is not valid JSON: ${filePath}`, {
      filePath,
      cause: error,
    });
  }

  const validated = InteractionDecisionsSchema.safeParse(parsed);
  if (!validated.success) {
    throw createError(
      "CONFIG_INVALID",
      `Decisions file does not match the interaction contract: ${validated.error.issues
        .map((issue) => issue.path.map(String).join(".") || "<root>")
        .join(", ")}`,
      { filePath, context: { issues: validated.error.issues } },
    );
  }
  return validated.data;
}

function describe(value: unknown): string {
  if (value === undefined) {
    return "(unset)";
  }
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value);
}

/**
 * Merges CLI flags over `decisions` (CLI wins), defaulting to `false` for booleans and
 * recording every override so `interaction.json` explains the final configuration.
 */
export function mergeDecisions(
  cli: PartialBuildFlags,
  decisions: InteractionDecisions | null,
  options: MergeDecisionsOptions = {},
): MergedDecisions {
  const at = (options.now?.() ?? new Date()).toISOString();
  const changes: InteractionChange[] = [];
  const decisionFlags = decisions?.flags;

  const pickBoolean = (
    field: "hitlReview" | "autoApprove" | "forceOverwrite" | "allowScripts",
  ): boolean => {
    const cliValue = cli[field];
    const decisionValue = decisionFlags?.[field];
    if (cliValue !== undefined && decisionValue !== undefined && cliValue !== decisionValue) {
      changes.push({
        at,
        field,
        from: describe(decisionValue),
        to: describe(cliValue),
        note: "CLI flag overrides decisions file",
      });
    }
    return cliValue ?? decisionValue ?? false;
  };

  const effective: EffectiveBuildFlags = {
    skillName: cli.skillName ?? decisions?.skillName,
    sources: cli.sources !== undefined && cli.sources.length > 0
      ? cli.sources
      : (decisions?.sources ?? []),
    hitlReview: pickBoolean("hitlReview"),
    autoApprove: pickBoolean("autoApprove"),
    forceOverwrite: pickBoolean("forceOverwrite"),
    allowScripts: pickBoolean("allowScripts"),
  };

  if (
    cli.sources !== undefined &&
    cli.sources.length > 0 &&
    decisions?.sources !== undefined &&
    decisions.sources.length > 0 &&
    cli.sources.join("\u0000") !== decisions.sources.join("\u0000")
  ) {
    changes.push({
      at,
      field: "sources",
      from: decisions.sources.join(", "),
      to: cli.sources.join(", "),
      note: "CLI --source overrides decisions file",
    });
  }

  if (
    cli.skillName !== undefined &&
    decisions?.skillName !== undefined &&
    cli.skillName !== decisions.skillName
  ) {
    changes.push({
      at,
      field: "skillName",
      from: decisions.skillName,
      to: cli.skillName,
      note: "CLI --name overrides decisions file",
    });
  }

  if (
    decisions?.planId !== undefined &&
    options.currentPlanId !== null &&
    options.currentPlanId !== undefined &&
    decisions.planId !== options.currentPlanId
  ) {
    const message = `decisions.planId (${decisions.planId}) does not match the current plan (${options.currentPlanId})`;
    if (options.strictPlan === true) {
      throw createError("CONFIG_INVALID", `${message}; re-run plan or drop --strict-plan`, {
        configKey: "decisions.planId",
      });
    }
    changes.push({
      at,
      field: "planId",
      from: decisions.planId,
      to: options.currentPlanId,
      note: `${message}; continuing because --strict-plan is off`,
    });
  }

  return { effective, changes };
}
