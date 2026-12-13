import { isSkillBuilderError } from "../core/errors.js";
import type { RunState } from "../core/schemas/artifacts.js";

/** Canonical exit-code table for every V1 command. */
export const EXIT_CODES = {
  PASSED: 0,
  FAILED: 1,
  ABORTED: 2,
  BUDGET_EXCEEDED: 3,
  PAUSED_HITL: 4,
} as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

/** Maps a finished run state to its exit code. */
export function mapRunStateToExitCode(state: RunState): ExitCode {
  switch (state) {
    case "PASSED":
      return EXIT_CODES.PASSED;
    case "FAILED":
      return EXIT_CODES.FAILED;
    case "BUDGET_EXCEEDED":
      return EXIT_CODES.BUDGET_EXCEEDED;
    case "PAUSED_HITL":
      return EXIT_CODES.PAUSED_HITL;
    case "RUNNING":
    case "ABORTED":
      return EXIT_CODES.ABORTED;
    default:
      return EXIT_CODES.ABORTED;
  }
}

interface CommanderErrorLike {
  readonly code?: string;
  readonly exitCode?: number;
}

function isCommanderError(error: unknown): error is CommanderErrorLike {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { readonly code?: unknown }).code === "string" &&
    ((error as { readonly code: string }).code.startsWith("commander.") ||
      "exitCode" in error)
  );
}

/**
 * Maps any thrown value to an exit code: commander's help/version succeed,
 * budget exhaustion maps to 3, and everything else aborts with 2.
 */
export function mapErrorToExitCode(error: unknown): ExitCode {
  if (isCommanderError(error)) {
    return error.code === "commander.helpDisplayed" || error.code === "commander.version"
      ? EXIT_CODES.PASSED
      : EXIT_CODES.ABORTED;
  }
  if (isSkillBuilderError(error)) {
    return error.kind === "BUDGET_EXCEEDED" ? EXIT_CODES.BUDGET_EXCEEDED : EXIT_CODES.ABORTED;
  }
  return EXIT_CODES.ABORTED;
}
