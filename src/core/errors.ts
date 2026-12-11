export type ErrorKind =
  | "CONFIG_INVALID"
  | "LOCK_CONFLICT"
  | "SCHEMA_MISMATCH"
  | "BUDGET_EXCEEDED"
  | "INFRA_ERROR"
  | "AUTH_ERROR"
  | "SECRET_DETECTED"
  | "VALIDATION_ERROR"
  | "USER_DECLINED"
  | "ABORTED";

export interface SkillBuilderErrorDetails {
  readonly filePath?: string;
  readonly configKey?: string;
  readonly cause?: unknown;
  readonly context?: Readonly<Record<string, unknown>>;
}

/**
 * Standardized domain, configuration, budget, and infrastructure error for `src/core/`.
 * Core modules throw this error instead of calling `process.exit()`, letting the
 * orchestration and CLI layers map `kind` to run state and exit codes.
 */
export class SkillBuilderError extends Error {
  readonly kind: ErrorKind;
  readonly details: SkillBuilderErrorDetails;

  constructor(kind: ErrorKind, message: string, details: SkillBuilderErrorDetails = {}) {
    super(message, details.cause !== undefined ? { cause: details.cause } : undefined);
    this.name = "SkillBuilderError";
    this.kind = kind;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Factory helper for constructing a `SkillBuilderError`.
 */
export function createError(
  kind: ErrorKind,
  message: string,
  details?: SkillBuilderErrorDetails,
): SkillBuilderError {
  return new SkillBuilderError(kind, message, details);
}

/**
 * Type guard checking whether an unknown error value is a `SkillBuilderError`.
 */
export function isSkillBuilderError(error: unknown): error is SkillBuilderError {
  return error instanceof SkillBuilderError;
}
