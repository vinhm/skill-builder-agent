import { z } from "zod";

const NonBlankString = z.string().regex(/\S/, "Must not be blank");

/**
 * Schema for a single generated evaluation case returned by the `test-gen` LLM call.
 * `rubric` is required whenever `kind === "quality"`.
 */
export const TestGenCaseSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("trigger-positive"),
    prompt: NonBlankString,
    rubric: NonBlankString.optional(),
  }),
  z.object({
    kind: z.literal("trigger-negative"),
    prompt: NonBlankString,
    rubric: NonBlankString.optional(),
  }),
  z.object({
    kind: z.literal("quality"),
    prompt: NonBlankString,
    rubric: NonBlankString,
  }),
]);

export type TestGenCase = z.infer<typeof TestGenCaseSchema>;

/**
 * Structured output contract for the `test-gen` LLM stage.
 */
export const TestGenOutputSchema = z.object({
  cases: z.array(TestGenCaseSchema).min(1),
});

export type TestGenOutput = z.infer<typeof TestGenOutputSchema>;

/**
 * Structured output contract for the single pairwise quality judge (`judge-pairwise`).
 */
export const JudgePairwiseOutputSchema = z.object({
  winner: z.enum(["A", "B", "tie"]),
  reason: NonBlankString,
});

export type JudgePairwiseOutput = z.infer<typeof JudgePairwiseOutputSchema>;
