import { describe, expect, it } from "vitest";
import { SkillBuilderError } from "../../../src/core/errors.js";
import {
  PROMPTS,
  getRequiredPromptVars,
  renderPrompt,
  type PromptName,
} from "../../../src/core/prompts/registry.js";

describe("PromptRegistry", () => {
  const expectedNames: readonly PromptName[] = [
    "test-gen",
    "judge-pairwise",
    "design",
    "optimize",
    "author-fallback",
    "mcp-ingest",
  ];

  it("defines all six required prompt templates as non-empty compiled constants", () => {
    expect(Object.keys(PROMPTS).sort()).toEqual([...expectedNames].sort());
    for (const name of expectedNames) {
      expect(typeof PROMPTS[name]).toBe("string");
      expect(PROMPTS[name].trim().length).toBeGreaterThan(20);
    }
  });

  it("interpolates all required variables cleanly for every prompt", () => {
    for (const name of expectedNames) {
      const requiredVars = getRequiredPromptVars(name);
      expect(requiredVars.length).toBeGreaterThan(0);

      const vars = Object.fromEntries(
        requiredVars.map((key) => [key, `value-for-${key}`]),
      );
      const rendered = renderPrompt(name, vars);

      for (const key of requiredVars) {
        expect(rendered).toContain(`value-for-${key}`);
      }
      expect(rendered).not.toMatch(/\{\{[a-zA-Z0-9_]+\}\}/);
    }
  });

  it("throws SkillBuilderError(VALIDATION_ERROR) when a required variable is missing", () => {
    const requiredVars = getRequiredPromptVars("judge-pairwise");
    const [missingVar, ...restVars] = requiredVars;
    expect(missingVar).toBeDefined();

    const partialVars = Object.fromEntries(
      restVars.map((key) => [key, `value-for-${key}`]),
    );

    let caught: unknown;
    try {
      renderPrompt("judge-pairwise", partialVars);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(SkillBuilderError);
    const sbErr = caught as SkillBuilderError;
    expect(sbErr.kind).toBe("VALIDATION_ERROR");
    expect(sbErr.message).toContain(missingVar as string);
    expect(sbErr.details.context).toMatchObject({
      promptName: "judge-pairwise",
    });
  });

  it("throws SkillBuilderError(VALIDATION_ERROR) for an unknown prompt name", () => {
    expect(() =>
      renderPrompt("non-existent-prompt" as PromptName, {}),
    ).toThrowError(SkillBuilderError);
    expect(() =>
      getRequiredPromptVars("non-existent-prompt" as PromptName),
    ).toThrowError(SkillBuilderError);

    try {
      renderPrompt("non-existent-prompt" as PromptName, {});
    } catch (err) {
      expect((err as SkillBuilderError).kind).toBe("VALIDATION_ERROR");
    }
  });

  it("performs single-pass safe interpolation without recursive substitution or $-pattern corruption", () => {
    const requiredVars = getRequiredPromptVars("test-gen");
    const vars = Object.fromEntries(
      requiredVars.map((key, idx) => [
        key,
        idx === 0 ? "literal {{uninjected}} and $& $1 $$ $'" : `val-${idx}`,
      ]),
    );

    const rendered = renderPrompt("test-gen", vars);
    expect(rendered).toContain("literal {{uninjected}} and $& $1 $$ $'");
  });

  it("allows empty string values when explicitly provided", () => {
    const requiredVars = getRequiredPromptVars("mcp-ingest");
    const vars = Object.fromEntries(requiredVars.map((key) => [key, ""]));

    const rendered = renderPrompt("mcp-ingest", vars);
    expect(rendered).not.toMatch(/\{\{[a-zA-Z0-9_]+\}\}/);
  });
});
