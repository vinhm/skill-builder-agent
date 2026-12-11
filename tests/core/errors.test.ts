import { describe, expect, it } from "vitest";
import {
  SkillBuilderError,
  createError,
  isSkillBuilderError,
  type ErrorKind,
  type SkillBuilderErrorDetails,
} from "../../src/core/errors.js";

describe("CoreErrors", () => {
  const allKinds: readonly ErrorKind[] = [
    "CONFIG_INVALID",
    "LOCK_CONFLICT",
    "SCHEMA_MISMATCH",
    "BUDGET_EXCEEDED",
    "INFRA_ERROR",
    "AUTH_ERROR",
    "SECRET_DETECTED",
    "VALIDATION_ERROR",
    "USER_DECLINED",
    "ABORTED",
  ];

  it("constructs SkillBuilderError with kind, message, and default empty details", () => {
    const err = new SkillBuilderError("CONFIG_INVALID", "Invalid configuration");

    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(SkillBuilderError);
    expect(err.name).toBe("SkillBuilderError");
    expect(err.kind).toBe("CONFIG_INVALID");
    expect(err.message).toBe("Invalid configuration");
    expect(err.details).toEqual({});
  });

  it("preserves optional details and sets Error.cause when cause is provided", () => {
    const rootCause = new Error("ENOENT");
    const details: SkillBuilderErrorDetails = {
      filePath: "skillbuilder.config.json",
      configKey: "eval.repeats",
      cause: rootCause,
      context: { expected: "odd integer", received: 2 },
    };

    const err = new SkillBuilderError("VALIDATION_ERROR", "repeats must be odd", details);

    expect(err.kind).toBe("VALIDATION_ERROR");
    expect(err.details).toEqual(details);
    expect(err.details.filePath).toBe("skillbuilder.config.json");
    expect(err.details.configKey).toBe("eval.repeats");
    expect(err.details.cause).toBe(rootCause);
    expect(err.details.context).toEqual({ expected: "odd integer", received: 2 });
    expect(err.cause).toBe(rootCause);
  });

  it("supports all standardized ErrorKind categories via createError", () => {
    for (const kind of allKinds) {
      const err = createError(kind, `Error of kind ${kind}`, {
        context: { kind },
      });
      expect(err).toBeInstanceOf(SkillBuilderError);
      expect(err.kind).toBe(kind);
      expect(err.message).toBe(`Error of kind ${kind}`);
      expect(err.details.context).toEqual({ kind });
    }
  });

  it("identifies SkillBuilderError instances with isSkillBuilderError", () => {
    const sbErr = createError("BUDGET_EXCEEDED", "Budget reached");
    const plainErr = new Error("Plain error");

    expect(isSkillBuilderError(sbErr)).toBe(true);
    expect(isSkillBuilderError(plainErr)).toBe(false);
    expect(isSkillBuilderError(null)).toBe(false);
    expect(isSkillBuilderError("BUDGET_EXCEEDED")).toBe(false);
    expect(isSkillBuilderError({ kind: "ABORTED", message: "fake" })).toBe(false);
  });
});
