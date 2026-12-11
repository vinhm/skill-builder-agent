import { describe, expect, it } from "vitest";
import { FIXED_QUALITY_FLOOR } from "../../../src/core/config/schema.js";
import { isSkillBuilderError } from "../../../src/core/errors.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  EvalReportSchema,
  type EvalCaseResult,
} from "../../../src/core/schemas/artifacts.js";
import { computeEvalReport, type ScoreInput } from "../../../src/core/scoring/scorer.js";

function makeCase(overrides: Partial<EvalCaseResult> & Pick<EvalCaseResult, "caseId" | "kind">): EvalCaseResult {
  return {
    set: "optimization",
    origin: "generated",
    activated: overrides.kind === "trigger-positive",
    qualityScore: overrides.kind === "quality" ? 1 : null,
    ...overrides,
  };
}

function makeInput(overrides: Partial<ScoreInput> = {}): ScoreInput {
  return {
    set: "all",
    harnessVersion: "0.1.0",
    repeats: 1,
    passThreshold: 0.7,
    cases: [
      makeCase({ caseId: "pos-1", kind: "trigger-positive", activated: true }),
      makeCase({ caseId: "neg-1", kind: "trigger-negative", activated: false }),
      makeCase({ caseId: "qual-1", kind: "quality", qualityScore: 1 }),
    ],
    tokenUsage: { input: 1200, output: 450 },
    costUsd: 0.05,
    ...overrides,
  };
}

describe("UnifiedScorer (computeEvalReport)", () => {
  describe("minimum eval suite and config validation", () => {
    it("throws CONFIG_INVALID when trigger-positive cases are missing", () => {
      expect.assertions(2);
      try {
        computeEvalReport(
          makeInput({
            cases: [
              makeCase({ caseId: "neg-1", kind: "trigger-negative", activated: false }),
              makeCase({ caseId: "qual-1", kind: "quality", qualityScore: 1 }),
            ],
          }),
        );
      } catch (err) {
        expect(isSkillBuilderError(err)).toBe(true);
        if (isSkillBuilderError(err)) {
          expect(err.kind).toBe("CONFIG_INVALID");
        }
      }
    });

    it("throws CONFIG_INVALID when trigger-negative cases are missing", () => {
      expect.assertions(2);
      try {
        computeEvalReport(
          makeInput({
            cases: [
              makeCase({ caseId: "pos-1", kind: "trigger-positive", activated: true }),
              makeCase({ caseId: "qual-1", kind: "quality", qualityScore: 1 }),
            ],
          }),
        );
      } catch (err) {
        expect(isSkillBuilderError(err)).toBe(true);
        if (isSkillBuilderError(err)) {
          expect(err.kind).toBe("CONFIG_INVALID");
        }
      }
    });

    it("throws CONFIG_INVALID when cases list is empty", () => {
      expect.assertions(2);
      try {
        computeEvalReport(makeInput({ cases: [] }));
      } catch (err) {
        expect(isSkillBuilderError(err)).toBe(true);
        if (isSkillBuilderError(err)) {
          expect(err.kind).toBe("CONFIG_INVALID");
        }
      }
    });

    it("throws CONFIG_INVALID when repeats is even or thresholds are out of range", () => {
      expect(() => computeEvalReport(makeInput({ repeats: 2 }))).toThrowError();
      expect(() => computeEvalReport(makeInput({ passThreshold: 1.5 }))).toThrowError();
      expect(() => computeEvalReport(makeInput({ qualityFloor: -0.1 }))).toThrowError();
    });
  });

  describe("trigger precision, recall, F1, quality win rate, and combined score", () => {
    it("returns triggerPrecision = 0 instead of NaN when 0 positive triggers fired", () => {
      const report = computeEvalReport(
        makeInput({
          cases: [
            makeCase({ caseId: "pos-1", kind: "trigger-positive", activated: false }),
            makeCase({ caseId: "pos-2", kind: "trigger-positive", activated: false }),
            makeCase({ caseId: "neg-1", kind: "trigger-negative", activated: false }),
            makeCase({ caseId: "neg-2", kind: "trigger-negative", activated: false }),
            makeCase({ caseId: "qual-1", kind: "quality", activated: false, qualityScore: 0.5 }),
          ],
        }),
      );

      expect(report.triggerPrecision).toBe(0);
      expect(report.triggerRecall).toBe(0);
      expect(report.triggerF1).toBe(0);
      expect(report.qualityWinRate).toBe(0.5);
      expect(report.score).toBe(0.25);
      expect(report.passed).toBe(false);
    });

    it("computes precision, recall, F1 accurately with TP, FP, FN, TN and ignores quality cases in trigger metrics", () => {
      const report = computeEvalReport(
        makeInput({
          cases: [
            // 3 TP, 1 FN
            makeCase({ caseId: "pos-1", kind: "trigger-positive", activated: true }),
            makeCase({ caseId: "pos-2", kind: "trigger-positive", activated: true }),
            makeCase({ caseId: "pos-3", kind: "trigger-positive", activated: true }),
            makeCase({ caseId: "pos-4", kind: "trigger-positive", activated: false }),
            // 1 FP, 3 TN
            makeCase({ caseId: "neg-1", kind: "trigger-negative", activated: true }),
            makeCase({ caseId: "neg-2", kind: "trigger-negative", activated: false }),
            makeCase({ caseId: "neg-3", kind: "trigger-negative", activated: false }),
            makeCase({ caseId: "neg-4", kind: "trigger-negative", activated: false }),
            // Quality cases (1 win, 1 tie, 1 loss, 1 timedOut with null score -> 0)
            makeCase({ caseId: "qual-1", kind: "quality", activated: false, qualityScore: 1 }),
            makeCase({ caseId: "qual-2", kind: "quality", activated: true, qualityScore: 0.5 }),
            makeCase({ caseId: "qual-3", kind: "quality", activated: true, qualityScore: 0 }),
            makeCase({
              caseId: "qual-4",
              kind: "quality",
              activated: false,
              qualityScore: null,
              timedOut: true,
            }),
          ],
        }),
      );

      expect(report.triggerPrecision).toBeCloseTo(0.75, 10);
      expect(report.triggerRecall).toBeCloseTo(0.75, 10);
      expect(report.triggerF1).toBeCloseTo(0.75, 10);
      // (1 + 0.5 + 0 + 0) / 4 = 0.375
      expect(report.qualityWinRate).toBeCloseTo(0.375, 10);
      // 0.5 * 0.75 + 0.5 * 0.375 = 0.5625
      expect(report.score).toBeCloseTo(0.5625, 10);
      expect(report.passed).toBe(false);
    });

    it("handles asymmetric precision and recall and excludes unscored infraError quality cases", () => {
      const report = computeEvalReport(
        makeInput({
          cases: [
            makeCase({ caseId: "pos-1", kind: "trigger-positive", activated: true }),
            makeCase({ caseId: "pos-2", kind: "trigger-positive", activated: true }),
            makeCase({ caseId: "pos-3", kind: "trigger-positive", activated: true }),
            makeCase({ caseId: "pos-4", kind: "trigger-positive", activated: false }),
            makeCase({ caseId: "neg-1", kind: "trigger-negative", activated: false }),
            makeCase({ caseId: "qual-1", kind: "quality", qualityScore: 1 }),
            makeCase({ caseId: "qual-2", kind: "quality", qualityScore: 0.5 }),
            makeCase({
              caseId: "qual-err",
              kind: "quality",
              qualityScore: null,
              infraError: true,
            }),
          ],
        }),
      );

      // precision = 3/3 = 1, recall = 3/4 = 0.75, F1 = 2 * 1 * 0.75 / 1.75 = 6/7
      expect(report.triggerPrecision).toBe(1);
      expect(report.triggerRecall).toBe(0.75);
      expect(report.triggerF1).toBeCloseTo(6 / 7, 10);
      // (1 + 0.5) / 2 = 0.75
      expect(report.qualityWinRate).toBe(0.75);
      expect(report.score).toBeCloseTo(0.5 * (6 / 7) + 0.5 * 0.75, 10);
      expect(report.passed).toBe(true);
    });

    it("returns qualityWinRate = 0 when there are no scored quality cases", () => {
      const report = computeEvalReport(
        makeInput({
          passThreshold: 0.4,
          cases: [
            makeCase({ caseId: "pos-1", kind: "trigger-positive", activated: true }),
            makeCase({ caseId: "neg-1", kind: "trigger-negative", activated: false }),
          ],
        }),
      );

      expect(report.triggerF1).toBe(1);
      expect(report.qualityWinRate).toBe(0);
      expect(report.score).toBe(0.5);
      // Fails because qualityWinRate (0) < FIXED_QUALITY_FLOOR (0.6)
      expect(report.passed).toBe(false);
    });
  });

  describe("pass/fail gating with passThreshold and qualityFloor", () => {
    it("fails when score >= passThreshold but qualityWinRate < FIXED_QUALITY_FLOOR (0.6)", () => {
      expect(FIXED_QUALITY_FLOOR).toBe(0.6);
      const report = computeEvalReport(
        makeInput({
          passThreshold: 0.7,
          cases: [
            makeCase({ caseId: "pos-1", kind: "trigger-positive", activated: true }),
            makeCase({ caseId: "neg-1", kind: "trigger-negative", activated: false }),
            makeCase({ caseId: "qual-1", kind: "quality", qualityScore: 0.5 }),
          ],
        }),
      );

      // triggerF1 = 1, qualityWinRate = 0.5 -> score = 0.75 >= 0.7, but 0.5 < 0.6
      expect(report.score).toBe(0.75);
      expect(report.qualityWinRate).toBe(0.5);
      expect(report.passed).toBe(false);
    });

    it("fails when qualityWinRate >= qualityFloor but score < passThreshold", () => {
      const report = computeEvalReport(
        makeInput({
          passThreshold: 0.7,
          cases: [
            makeCase({ caseId: "pos-1", kind: "trigger-positive", activated: true }),
            makeCase({ caseId: "pos-2", kind: "trigger-positive", activated: false }),
            makeCase({ caseId: "neg-1", kind: "trigger-negative", activated: false }),
            // precision=1, recall=0.5, F1=2/3=0.6667
            // qualityWinRate=0.6 -> score = 0.5*(2/3) + 0.5*0.6 = 0.6333 < 0.7
            makeCase({ caseId: "qual-1", kind: "quality", qualityScore: 1 }),
            makeCase({ caseId: "qual-2", kind: "quality", qualityScore: 1 }),
            makeCase({ caseId: "qual-3", kind: "quality", qualityScore: 1 }),
            makeCase({ caseId: "qual-4", kind: "quality", qualityScore: 0 }),
            makeCase({ caseId: "qual-5", kind: "quality", qualityScore: 0 }),
          ],
        }),
      );

      expect(report.qualityWinRate).toBeCloseTo(0.6, 10);
      expect(report.score).toBeLessThan(0.7);
      expect(report.passed).toBe(false);
    });

    it("passes at exact threshold boundaries and supports custom qualityFloor", () => {
      const report = computeEvalReport(
        makeInput({
          passThreshold: 0.7,
          cases: [
            // precision = 1, recall = 2/3, F1 = 0.8
            makeCase({ caseId: "pos-1", kind: "trigger-positive", activated: true }),
            makeCase({ caseId: "pos-2", kind: "trigger-positive", activated: true }),
            makeCase({ caseId: "pos-3", kind: "trigger-positive", activated: false }),
            makeCase({ caseId: "neg-1", kind: "trigger-negative", activated: false }),
            // qualityWinRate = 0.6 -> score = 0.5*0.8 + 0.5*0.6 = 0.7
            makeCase({ caseId: "qual-1", kind: "quality", qualityScore: 1 }),
            makeCase({ caseId: "qual-2", kind: "quality", qualityScore: 1 }),
            makeCase({ caseId: "qual-3", kind: "quality", qualityScore: 1 }),
            makeCase({ caseId: "qual-4", kind: "quality", qualityScore: 0 }),
            makeCase({ caseId: "qual-5", kind: "quality", qualityScore: 0 }),
          ],
        }),
      );

      expect(report.triggerF1).toBeCloseTo(0.8, 10);
      expect(report.qualityWinRate).toBeCloseTo(0.6, 10);
      expect(report.score).toBeCloseTo(0.7, 10);
      expect(report.passed).toBe(true);

      const stricter = computeEvalReport(
        makeInput({
          passThreshold: 0.7,
          qualityFloor: 0.7,
          cases: report.cases,
        }),
      );
      expect(stricter.passed).toBe(false);
    });
  });

  describe("user-authored cases summary, onlyGeneratedTests flag, and schema conformance", () => {
    it("sets onlyGeneratedTests = true and userCasesSummary = null when all cases are generated", () => {
      const report = computeEvalReport(makeInput());

      expect(report.onlyGeneratedTests).toBe(true);
      expect(report.userCasesSummary).toBeNull();
      expect(report.schema_version).toBe(ARTIFACT_SCHEMA_VERSION);
      expect(() => EvalReportSchema.parse(report)).not.toThrow();
    });

    it("computes separate userCasesSummary and preserves full cases[] when user cases exist", () => {
      const inputCases: EvalCaseResult[] = [
        makeCase({ caseId: "gen-pos-1", kind: "trigger-positive", origin: "generated", activated: true }),
        makeCase({ caseId: "gen-neg-1", kind: "trigger-negative", origin: "generated", activated: false }),
        makeCase({ caseId: "gen-qual-1", kind: "quality", origin: "generated", qualityScore: 1 }),
        makeCase({ caseId: "usr-pos-1", kind: "trigger-positive", origin: "user", activated: false, set: "holdout" }),
        makeCase({ caseId: "usr-neg-1", kind: "trigger-negative", origin: "user", activated: false, set: "holdout" }),
        makeCase({ caseId: "usr-qual-1", kind: "quality", origin: "user", qualityScore: 0.5, set: "holdout", judgeReason: "Tie" }),
      ];

      const report = computeEvalReport(
        makeInput({
          set: "holdout",
          repeats: 3,
          cases: inputCases,
        }),
      );

      expect(report.onlyGeneratedTests).toBe(false);
      expect(report.userCasesSummary).toEqual({
        count: 3,
        triggerF1: 0,
        qualityWinRate: 0.5,
      });
      expect(report.cases).toHaveLength(6);
      expect(report.cases).toEqual(inputCases);
      expect(report.cases).not.toBe(inputCases);
      expect(() => EvalReportSchema.parse(report)).not.toThrow();
    });

    it("sets nullable fields in userCasesSummary when user subset lacks quality or trigger-positive cases", () => {
      const onlyQualityUser = computeEvalReport(
        makeInput({
          cases: [
            makeCase({ caseId: "gen-pos-1", kind: "trigger-positive", origin: "generated", activated: true }),
            makeCase({ caseId: "gen-neg-1", kind: "trigger-negative", origin: "generated", activated: false }),
            makeCase({ caseId: "usr-qual-1", kind: "quality", origin: "user", qualityScore: 1 }),
          ],
        }),
      );

      expect(onlyQualityUser.onlyGeneratedTests).toBe(false);
      expect(onlyQualityUser.userCasesSummary).toEqual({
        count: 1,
        triggerF1: null,
        qualityWinRate: 1,
      });

      const onlyNegativeUser = computeEvalReport(
        makeInput({
          cases: [
            makeCase({ caseId: "gen-pos-1", kind: "trigger-positive", origin: "generated", activated: true }),
            makeCase({ caseId: "gen-neg-1", kind: "trigger-negative", origin: "generated", activated: false }),
            makeCase({ caseId: "usr-neg-1", kind: "trigger-negative", origin: "user", activated: false }),
          ],
        }),
      );

      expect(onlyNegativeUser.onlyGeneratedTests).toBe(false);
      expect(onlyNegativeUser.userCasesSummary).toEqual({
        count: 1,
        triggerF1: null,
        qualityWinRate: null,
      });

      const onlyPositiveUser = computeEvalReport(
        makeInput({
          cases: [
            makeCase({ caseId: "gen-pos-1", kind: "trigger-positive", origin: "generated", activated: true }),
            makeCase({ caseId: "gen-neg-1", kind: "trigger-negative", origin: "generated", activated: false }),
            makeCase({ caseId: "usr-pos-1", kind: "trigger-positive", origin: "user", activated: true }),
          ],
        }),
      );

      expect(onlyPositiveUser.userCasesSummary).toEqual({
        count: 1,
        triggerF1: 1,
        qualityWinRate: null,
      });
    });

    it("throws VALIDATION_ERROR when output violates EvalReportSchema (e.g. blank harnessVersion)", () => {
      expect.assertions(2);
      try {
        computeEvalReport(makeInput({ harnessVersion: "   " }));
      } catch (err) {
        expect(isSkillBuilderError(err)).toBe(true);
        if (isSkillBuilderError(err)) {
          expect(err.kind).toBe("VALIDATION_ERROR");
        }
      }
    });
  });
});
