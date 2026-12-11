import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  JudgePairwiseOutputSchema,
  TestGenOutputSchema,
} from "../../../src/core/schemas/llm-outputs.js";

describe("LLM output schemas", () => {
  describe("TestGenOutputSchema", () => {
    it("accepts valid trigger-positive, trigger-negative, and quality cases with rubric", () => {
      const parsed = TestGenOutputSchema.parse({
        cases: [
          { kind: "trigger-positive", prompt: "Create a release checklist for service A" },
          { kind: "trigger-negative", prompt: "What is the weather in Tokyo?" },
          {
            kind: "quality",
            prompt: "Draft a deployment runbook",
            rubric: "Must include rollback steps and health checks.",
          },
        ],
      });

      expect(parsed.cases).toHaveLength(3);
      expect(parsed.cases[2]?.rubric).toBe("Must include rollback steps and health checks.");
    });

    it("rejects quality cases missing a rubric or with blank rubric", () => {
      const missing = TestGenOutputSchema.safeParse({
        cases: [{ kind: "quality", prompt: "Draft a deployment runbook" }],
      });
      expect(missing.success).toBe(false);

      const blank = TestGenOutputSchema.safeParse({
        cases: [{ kind: "quality", prompt: "Draft a deployment runbook", rubric: "   " }],
      });
      expect(blank.success).toBe(false);
    });

    it("rejects empty cases array, empty prompt, and unknown case kinds", () => {
      expect(TestGenOutputSchema.safeParse({ cases: [] }).success).toBe(false);
      expect(
        TestGenOutputSchema.safeParse({
          cases: [{ kind: "trigger-positive", prompt: "" }],
        }).success,
      ).toBe(false);
      expect(
        TestGenOutputSchema.safeParse({
          cases: [{ kind: "unknown", prompt: "Hello" }],
        }).success,
      ).toBe(false);
    });

    it("converts cleanly to JSON Schema via Zod v4 z.toJSONSchema", () => {
      const jsonSchema = z.toJSONSchema(TestGenOutputSchema);
      expect(jsonSchema).toBeTypeOf("object");
      expect(jsonSchema.type).toBe("object");
    });
  });

  describe("JudgePairwiseOutputSchema", () => {
    it("accepts winner A, B, or tie with a non-empty reason", () => {
      for (const winner of ["A", "B", "tie"] as const) {
        const parsed = JudgePairwiseOutputSchema.parse({
          winner,
          reason: `Selected ${winner} based on rubric criteria.`,
        });
        expect(parsed.winner).toBe(winner);
      }
    });

    it("rejects invalid winner values and empty reason", () => {
      expect(
        JudgePairwiseOutputSchema.safeParse({ winner: "C", reason: "Invalid winner" }).success,
      ).toBe(false);
      expect(JudgePairwiseOutputSchema.safeParse({ winner: "A", reason: "" }).success).toBe(false);
    });

    it("converts cleanly to JSON Schema via Zod v4 z.toJSONSchema", () => {
      const jsonSchema = z.toJSONSchema(JudgePairwiseOutputSchema);
      expect(jsonSchema).toBeTypeOf("object");
      expect(jsonSchema.type).toBe("object");
    });
  });
});
