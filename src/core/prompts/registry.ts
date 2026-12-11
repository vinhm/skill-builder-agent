import { createError } from "../errors.js";

/**
 * Identifiers for all compiled system prompt templates bundled in the core layer.
 */
export type PromptName =
  | "test-gen"
  | "judge-pairwise"
  | "design"
  | "optimize"
  | "author-fallback"
  | "mcp-ingest";

const PLACEHOLDER_REGEX = /\{\{([a-zA-Z0-9_]+)\}\}/g;

/**
 * Compiled system prompt templates stored as TypeScript constants so packaged builds
 * never depend on reading external `.md` files from disk at runtime.
 */
export const PROMPTS: Readonly<Record<PromptName, string>> = {
  "test-gen": [
    "You are an independent evaluation test-suite generator for Claude Agent Skills.",
    "Generate a JSON object matching `{ \"cases\": [{ \"kind\": \"trigger-positive\" | \"trigger-negative\" | \"quality\", \"prompt\": string, \"rubric\"?: string }] }`.",
    "Requirements:",
    "- Generate {{positiveCount}} `trigger-positive` cases that should clearly activate the target skill.",
    "- Generate {{negativeCount}} `trigger-negative` cases that are adjacent/plausible but should NOT activate the target skill.",
    "- Generate {{qualityCount}} `quality` cases, each with a concrete, objective `rubric` string.",
    "- Output valid JSON only with no markdown commentary outside JSON.",
    "",
    "Source material:",
    "{{sources}}",
  ].join("\n"),

  "judge-pairwise": [
    "You are an impartial pairwise evaluator comparing two assistant responses against a grading rubric.",
    "Evaluate strictly on correctness, completeness, adherence to the rubric, and factual grounding. Ignore presentation order.",
    "Return valid JSON only matching `{ \"winner\": \"A\" | \"B\" | \"tie\", \"reason\": string }`.",
    "",
    "User Prompt:",
    "{{prompt}}",
    "",
    "Rubric:",
    "{{rubric}}",
    "",
    "Response A:",
    "{{responseA}}",
    "",
    "Response B:",
    "{{responseB}}",
  ].join("\n"),

  design: [
    "You are designing a Claude Agent Skill specification from raw normalized source material.",
    "Produce a concise, actionable skill design covering trigger conditions, scope boundaries, core workflow, and verification steps.",
    "",
    "Requirements / Constraints:",
    "{{requirements}}",
    "",
    "Normalized Sources:",
    "{{sources}}",
  ].join("\n"),

  optimize: [
    "You are refining a Claude Agent Skill to fix observed evaluation gaps without overfitting to specific test prompts.",
    "Propose minimal, generalizable edits grounded in the evaluation summary.",
    "",
    "Current Skill Content:",
    "{{skillContent}}",
    "",
    "Evaluation Summary:",
    "{{evalSummary}}",
  ].join("\n"),

  "author-fallback": [
    "Author a complete Claude Agent Skill (`SKILL.md`) following the provided design specification and source material.",
    "Keep instructions accurate, concise, and verifiable without inventing unsupported APIs or behaviors.",
    "",
    "Design Specification:",
    "{{designSpec}}",
    "",
    "Normalized Sources:",
    "{{sources}}",
  ].join("\n"),

  "mcp-ingest": [
    "Normalize the following MCP tool output into clean, factual Markdown documentation.",
    "Preserve exact identifiers, parameters, constraints, and caveats without fabricating missing details.",
    "",
    "Source Description:",
    "{{sourceDescription}}",
    "",
    "MCP Tool Output:",
    "{{toolOutput}}",
  ].join("\n"),
} as const;

/**
 * Returns the unique list of required template variable names for `name`.
 */
export function getRequiredPromptVars(name: PromptName): readonly string[] {
  if (!Object.hasOwn(PROMPTS, name)) {
    throw createError("VALIDATION_ERROR", `Unknown prompt template: ${String(name)}`, {
      context: { promptName: name },
    });
  }

  const template = PROMPTS[name];
  const seen = new Set<string>();
  const ordered: string[] = [];

  for (const match of template.matchAll(PLACEHOLDER_REGEX)) {
    const key = match[1];
    if (key !== undefined && !seen.has(key)) {
      seen.add(key);
      ordered.push(key);
    }
  }

  return ordered;
}

/**
 * Renders a compiled prompt template by replacing `{{var}}` placeholders in a single pass.
 * Throws `SkillBuilderError("VALIDATION_ERROR")` if `name` is unknown or any required variable is missing.
 */
export function renderPrompt(
  name: PromptName,
  vars: Readonly<Record<string, string>>,
): string {
  if (!Object.hasOwn(PROMPTS, name)) {
    throw createError("VALIDATION_ERROR", `Unknown prompt template: ${String(name)}`, {
      context: { promptName: name },
    });
  }

  const requiredVars = getRequiredPromptVars(name);
  const missingVars = requiredVars.filter(
    (key) => !Object.hasOwn(vars, key) || typeof vars[key] !== "string",
  );

  if (missingVars.length > 0) {
    throw createError(
      "VALIDATION_ERROR",
      `Missing required prompt variable(s) for "${name}": ${missingVars.join(", ")}`,
      {
        context: { promptName: name, missingVars },
      },
    );
  }

  const template = PROMPTS[name];
  // Single-pass callback replacement avoids recursive interpolation and `$`-pattern expansion.
  return template.replace(PLACEHOLDER_REGEX, (_match, key: string) => vars[key] as string);
}
