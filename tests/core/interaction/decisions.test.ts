import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadDecisions, mergeDecisions } from "../../../src/core/interaction/decisions.js";
import { INTERACTION_SCHEMA_VERSION } from "../../../src/core/interaction/types.js";
import { isSkillBuilderError } from "../../../src/core/errors.js";

let workDir: string;

function decisionsFile(overrides: Record<string, unknown> = {}) {
  return {
    schema_version: INTERACTION_SCHEMA_VERSION,
    planId: "plan-1",
    request: "Chuyển SOP thành skill",
    skillName: "sop-onboarding",
    sources: ["./docs/sop"],
    flags: { hitlReview: true, autoApprove: false },
    answers: { q1: "ok" },
    notes: "note",
    ...overrides,
  };
}

beforeEach(async () => {
  workDir = await mkdtemp(path.join(os.tmpdir(), "sba-decisions-test-"));
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe("loadDecisions", () => {
  it("loads a valid decisions file", async () => {
    const file = path.join(workDir, "decisions.json");
    await writeFile(file, JSON.stringify(decisionsFile()), "utf8");

    const loaded = await loadDecisions(file);
    expect(loaded.skillName).toBe("sop-onboarding");
    expect(loaded.flags?.hitlReview).toBe(true);
  });

  it("rejects a missing, malformed, or schema-invalid file with CONFIG_INVALID", async () => {
    const missing = await loadDecisions(path.join(workDir, "nope.json")).catch((error) => error);
    expect(isSkillBuilderError(missing)).toBe(true);
    expect(missing).toMatchObject({ kind: "CONFIG_INVALID" });

    const broken = path.join(workDir, "broken.json");
    await writeFile(broken, "{not json", "utf8");
    await expect(loadDecisions(broken)).rejects.toMatchObject({ kind: "CONFIG_INVALID" });

    const wrongSchema = path.join(workDir, "wrong.json");
    await writeFile(wrongSchema, JSON.stringify({ schema_version: "0.9" }), "utf8");
    await expect(loadDecisions(wrongSchema)).rejects.toMatchObject({ kind: "CONFIG_INVALID" });
  });
});

describe("mergeDecisions", () => {
  it("prefers CLI flags and records each override", () => {
    const { effective, changes } = mergeDecisions(
      { hitlReview: false, skillName: "cli-name" },
      {
        schema_version: INTERACTION_SCHEMA_VERSION,
        skillName: "file-name",
        sources: ["./docs"],
        flags: { hitlReview: true },
      },
    );

    expect(effective.hitlReview).toBe(false);
    expect(effective.skillName).toBe("cli-name");
    expect(effective.sources).toEqual(["./docs"]);
    expect(changes.map((change) => change.field).sort()).toEqual(["hitlReview", "skillName"]);
    expect(changes.find((change) => change.field === "hitlReview")).toMatchObject({
      from: "true",
      to: "false",
    });
  });

  it("falls back to decisions and then to false defaults", () => {
    const withDecisions = mergeDecisions(
      {},
      {
        schema_version: INTERACTION_SCHEMA_VERSION,
        flags: { hitlReview: true, forceOverwrite: true },
      },
    );
    expect(withDecisions.effective.hitlReview).toBe(true);
    expect(withDecisions.effective.forceOverwrite).toBe(true);
    expect(withDecisions.effective.autoApprove).toBe(false);

    const withoutDecisions = mergeDecisions({}, null);
    expect(withoutDecisions.effective).toEqual({
      skillName: undefined,
      sources: [],
      hitlReview: false,
      autoApprove: false,
      forceOverwrite: false,
      allowScripts: false,
    });
    expect(withoutDecisions.changes).toEqual([]);
  });

  it("warns on a stale planId and fails with --strict-plan", () => {
    const decisions = {
      schema_version: INTERACTION_SCHEMA_VERSION,
      planId: "old-plan",
    } as const;

    const lenient = mergeDecisions({}, decisions, { currentPlanId: "new-plan" });
    expect(lenient.changes.map((change) => change.field)).toContain("planId");

    expect(() =>
      mergeDecisions({}, decisions, { currentPlanId: "new-plan", strictPlan: true }),
    ).toThrow(/does not match/);
  });
});
