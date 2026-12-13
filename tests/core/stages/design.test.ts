import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SkillBuilderConfigSchema } from "../../../src/core/config/schema.js";
import { BudgetTracker } from "../../../src/core/pipeline/budget-tracker.js";
import { StateStore } from "../../../src/core/pipeline/state-store.js";
import { createSecretRedactor } from "../../../src/core/security/secret-redactor.js";
import { MetricsSchema } from "../../../src/core/schemas/artifacts.js";
import { runDesignStage } from "../../../src/core/stages/design.js";
import type { SkillAuthor } from "../../../src/core/ports/interfaces.js";

let projectDir: string;
let stateStore: StateStore;
let runId: string;
let config: ReturnType<typeof SkillBuilderConfigSchema.parse>;

function makeAuthor(skillName: string, body = "# Body\n"): SkillAuthor {
  return {
    skillCreatorVersion: "1.2.3",
    async draft({ targetSkillDir }) {
      await mkdir(path.join(targetSkillDir, "references"), { recursive: true });
      await writeFile(
        path.join(targetSkillDir, "SKILL.md"),
        `---\nname: ${skillName}\ndescription: Generated skill.\n---\n${body}`,
        "utf8",
      );
      await writeFile(path.join(targetSkillDir, "references", "guide.md"), "guide\n", "utf8");
      return { skillDir: targetSkillDir, usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.02 } };
    },
    async revise() {
      throw new Error("revise is not used by the design stage");
    },
  };
}

async function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-design-test-"));
  stateStore = new StateStore(projectDir);
  config = SkillBuilderConfigSchema.parse({});
  const manifest = await stateStore.createRun({
    kind: "build",
    config,
    cliVersions: { claude: "test" },
    gitSha: null,
    seed: 1,
    model: "claude-test",
  });
  runId = manifest.runId;
  await stateStore.writeArtifactText(runId, "01-sources/doc.md", "source content\n");
});

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true });
});

function budget(): BudgetTracker {
  return new BudgetTracker(stateStore, runId, {
    maxAgentCalls: 10,
    maxCostUsd: null,
    maxTokens: null,
    maxMinutes: 30,
  });
}

describe("runDesignStage", () => {
  it("drafts, validates, and publishes the starting skill to runs/<run-id>/skill", async () => {
    const tracker = budget();
    const result = await runDesignStage(
      { runId, skillName: "my-skill", config },
      {
        stateStore,
        author: makeAuthor("my-skill"),
        redactor: createSecretRedactor(),
        budget: tracker,
      },
    );

    const runSkillDir = path.join(stateStore.getRunDir(runId), "skill");
    expect(result.skillDir).toBe(runSkillDir);
    expect(result.skillName).toBe("my-skill");
    expect(result.validation.ok).toBe(true);

    const skillMd = await readFile(path.join(runSkillDir, "SKILL.md"), "utf8");
    expect(skillMd).toContain("name: my-skill");
    expect(await exists(path.join(runSkillDir, "references", "guide.md"))).toBe(true);

    const manifest = await stateStore.readManifest(runId);
    expect(manifest.skillCreatorVersion).toBe("1.2.3");
    expect(manifest.currentStage).toBe("design");
  });

  it("records agent usage in metrics.json", async () => {
    const tracker = budget();
    await runDesignStage(
      { runId, skillName: "my-skill", config },
      { stateStore, author: makeAuthor("my-skill"), redactor: createSecretRedactor(), budget: tracker },
    );

    const metrics = await stateStore.readArtifactJson(runId, "metrics.json", MetricsSchema);
    expect(metrics.agentCalls).toBe(1);
    expect(metrics.inputTokens).toBe(10);
    expect(metrics.costUsd).toBeCloseTo(0.02, 6);
  });

  it("fails when normalized sources are missing", async () => {
    const emptyRun = await stateStore.createRun({
      kind: "build",
      config,
      cliVersions: {},
      gitSha: null,
      seed: 1,
      model: null,
    });

    await expect(
      runDesignStage(
        { runId: emptyRun.runId, skillName: "my-skill", config },
        {
          stateStore,
          author: makeAuthor("my-skill"),
          redactor: createSecretRedactor(),
          budget: new BudgetTracker(stateStore, emptyRun.runId, {
            maxAgentCalls: 5,
            maxCostUsd: null,
            maxTokens: null,
            maxMinutes: 30,
          }),
        },
      ),
    ).rejects.toMatchObject({ kind: "SCHEMA_MISMATCH" });
  });

  it("rejects an invalid draft and aborts the run", async () => {
    const invalidAuthor: SkillAuthor = {
      skillCreatorVersion: null,
      async draft({ targetSkillDir }) {
        await mkdir(targetSkillDir, { recursive: true });
        await writeFile(
          path.join(targetSkillDir, "SKILL.md"),
          "---\nname: Wrong_Name\ndescription: x\nallowed-tools: Bash\n---\nbody\n",
          "utf8",
        );
        return { skillDir: targetSkillDir, usage: { inputTokens: 1, outputTokens: 1, costUsd: null } };
      },
      async revise() {
        throw new Error("unused");
      },
    };

    const error = await runDesignStage(
      { runId, config },
      { stateStore, author: invalidAuthor, redactor: createSecretRedactor(), budget: budget() },
    ).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ kind: "VALIDATION_ERROR" });
    const manifest = await stateStore.readManifest(runId);
    expect(manifest.state).toBe("ABORTED");
    expect(await exists(path.join(stateStore.getRunDir(runId), "skill"))).toBe(false);
  });
});
