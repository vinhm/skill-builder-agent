import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildInteractionPlan } from "../../../src/core/interaction/planner.js";
import { SkillBuilderConfigSchema } from "../../../src/core/config/schema.js";

let workDir: string;
const config = SkillBuilderConfigSchema.parse({});

function planInput(overrides: Partial<Parameters<typeof buildInteractionPlan>[0]> = {}) {
  return {
    cwd: workDir,
    sources: [] as string[],
    hitlReview: false,
    autoApprove: false,
    forceOverwrite: false,
    allowScripts: false,
    config,
    mcpGateEnabled: false,
    ...overrides,
  };
}

beforeEach(async () => {
  workDir = await mkdtemp(path.join(os.tmpdir(), "sba-plan-test-"));
  await mkdir(path.join(workDir, "docs"), { recursive: true });
  await writeFile(path.join(workDir, "docs", "sop.md"), "# SOP\n", "utf8");
  await writeFile(path.join(workDir, "docs", "bieu-mau.docx"), "docx", "utf8");
  await writeFile(path.join(workDir, "docs", "huong-dan.pdf"), "pdf", "utf8");
  await writeFile(path.join(workDir, "docs", "main.ts"), "export {};\n", "utf8");
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe("buildInteractionPlan", () => {
  it("classifies local sources and keeps the plan ok when every path exists", async () => {
    const plan = await buildInteractionPlan(
      planInput({
        sources: [
          path.join(workDir, "docs"),
          path.join(workDir, "docs", "sop.md"),
          path.join(workDir, "docs", "bieu-mau.docx"),
          path.join(workDir, "docs", "huong-dan.pdf"),
          path.join(workDir, "docs", "main.ts"),
        ],
        skillName: "sop-onboarding",
      }),
    );

    expect(plan.ok).toBe(true);
    expect(plan.skillName).toBe("sop-onboarding");
    expect(plan.sources.map((source) => source.kind)).toEqual([
      "directory",
      "markdown",
      "docx",
      "pdf",
      "code",
    ]);
    expect(plan.sources.every((source) => source.exists)).toBe(true);
    expect(plan.stages.map((stage) => stage.id)).toEqual([
      "ingest",
      "design",
      "test-gen",
      "eval",
      "optimize",
      "package",
    ]);
  });

  it("never writes to .skillbuilder and never creates a run", async () => {
    await buildInteractionPlan(planInput({ sources: [path.join(workDir, "docs")] }));

    const skillbuilderDir = await stat(path.join(workDir, ".skillbuilder")).catch(() => null);
    expect(skillbuilderDir).toBeNull();
  });

  it("reports a missing path as a warning and flips ok to false", async () => {
    const plan = await buildInteractionPlan(
      planInput({ sources: [path.join(workDir, "missing-dir")] }),
    );

    expect(plan.ok).toBe(false);
    expect(plan.sources[0]?.exists).toBe(false);
    expect(plan.sources[0]?.warnings[0]).toContain("không tồn tại");
    expect(plan.questions.some((question) => question.includes("không tồn tại"))).toBe(true);
  });

  it("explains a closed MCP gate and a missing per-tool allowlist", async () => {
    const plan = await buildInteractionPlan(
      planInput({ sources: ["mcp:confluence:https://wiki/page/123"] }),
    );

    expect(plan.ok).toBe(false);
    expect(plan.sources[0]?.kind).toBe("mcp");
    const warnings = plan.sources[0]?.warnings.join(" ") ?? "";
    expect(warnings).toContain("Phase 0");
    expect(warnings).toContain("allowedReadTools");
  });

  it("accepts an MCP source when the gate is open and the allowlist is declared", async () => {
    const mcpConfig = SkillBuilderConfigSchema.parse({
      mcp: { allowedReadTools: { confluence: ["mcp__confluence__fetch"] } },
    });

    const plan = await buildInteractionPlan(
      planInput({
        sources: ["mcp:confluence:https://wiki/page/123"],
        mcpGateEnabled: true,
        config: mcpConfig,
      }),
    );

    expect(plan.ok).toBe(true);
    expect(plan.impact.allowedTools).toContain("mcp__confluence__fetch");
  });

  it("estimates agent calls from the eval sizes and iteration cap", async () => {
    const plan = await buildInteractionPlan(
      planInput({ sources: [path.join(workDir, "docs")], config }),
    );

    const perPass =
      config.eval.positiveCases + config.eval.negativeCases + config.eval.qualityCases * 2;
    expect(plan.impact.estimatedAgentCalls).toBe(perPass * (config.optimize.maxIterations + 2));
    expect(plan.impact.estimatedCostUsd).toBeNull();
    expect(plan.impact.workspaceRoot).toBe(path.resolve(workDir));
  });

  it("produces a stable planId for the same payload and a different one for changed flags", async () => {
    const base = planInput({ sources: [path.join(workDir, "docs")], skillName: "demo" });
    const first = await buildInteractionPlan(base);
    const second = await buildInteractionPlan(base);
    const changed = await buildInteractionPlan({ ...base, hitlReview: true });

    expect(first.planId).toBe(second.planId);
    expect(changed.planId).not.toBe(first.planId);
  });

  it("asks about the default skill name, scanned PDFs, and HITL", async () => {
    const plan = await buildInteractionPlan(
      planInput({ sources: [path.join(workDir, "docs", "huong-dan.pdf")] }),
    );

    expect(plan.skillName).toBe("generated-skill");
    const questions = plan.questions.join(" ");
    expect(questions).toContain("--name");
    expect(questions).toContain("PDF ảnh scan");
    expect(questions).toContain("--hitl-review");
  });
});
