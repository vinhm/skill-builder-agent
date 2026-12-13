import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  EXIT_CODES,
  mapErrorToExitCode,
  mapRunStateToExitCode,
} from "../../src/cli/exit-codes.js";
import { CliImpactConfirmer } from "../../src/cli/impact-confirmer.js";
import {
  renderPlainDashboardTable,
  runDashboard,
  type DashboardSkillRow,
} from "../../src/cli/dashboard/render-plain.js";
import { createError } from "../../src/core/errors.js";
import { createCliContext } from "../../src/cli/composition.js";
import { runDoctorCommand } from "../../src/cli/commands/doctor.js";
import { ARTIFACT_SCHEMA_VERSION, type SkillManifest } from "../../src/core/schemas/artifacts.js";
import { StateStore } from "../../src/core/pipeline/state-store.js";
import { createTestIo } from "../fixtures/cli/io.js";

describe("exit codes", () => {
  it("maps every run state", () => {
    expect(mapRunStateToExitCode("PASSED")).toBe(EXIT_CODES.PASSED);
    expect(mapRunStateToExitCode("FAILED")).toBe(EXIT_CODES.FAILED);
    expect(mapRunStateToExitCode("ABORTED")).toBe(EXIT_CODES.ABORTED);
    expect(mapRunStateToExitCode("BUDGET_EXCEEDED")).toBe(EXIT_CODES.BUDGET_EXCEEDED);
    expect(mapRunStateToExitCode("PAUSED_HITL")).toBe(EXIT_CODES.PAUSED_HITL);
    expect(mapRunStateToExitCode("RUNNING")).toBe(EXIT_CODES.ABORTED);
  });

  it("maps commander, domain, and unknown errors", () => {
    expect(mapErrorToExitCode(Object.assign(new Error("help"), { code: "commander.helpDisplayed" }))).toBe(0);
    expect(mapErrorToExitCode(Object.assign(new Error("version"), { code: "commander.version" }))).toBe(0);
    expect(mapErrorToExitCode(Object.assign(new Error("bad flag"), { code: "commander.unknownOption", exitCode: 1 }))).toBe(2);
    expect(mapErrorToExitCode(createError("CONFIG_INVALID", "x"))).toBe(2);
    expect(mapErrorToExitCode(createError("BUDGET_EXCEEDED", "x"))).toBe(3);
    expect(mapErrorToExitCode(new Error("boom"))).toBe(2);
    expect(mapErrorToExitCode("string error")).toBe(2);
  });
});

describe("CliImpactConfirmer", () => {
  const summary = {
    allowedTools: ["Skill", "Read"],
    scriptFiles: [],
    workspaceRoot: "/repo",
    estimatedAgentCalls: 10,
    estimatedCostUsd: null,
  };

  it("always renders the impact table", async () => {
    const io = createTestIo();
    const confirmer = new CliImpactConfirmer({ autoApprove: true, stdin: io.stdin, stdout: io.stdout });
    await confirmer.confirm(summary);

    expect(io.output()).toContain("Impact summary");
    expect(io.output()).toContain("Allowed tools: Skill, Read");
    expect(io.output()).toContain("Estimated cost: not estimated");
  });

  it("auto-approves non-script work only with --yes", async () => {
    const io = createTestIo();
    const auto = new CliImpactConfirmer({ autoApprove: true, stdin: io.stdin, stdout: io.stdout });
    const manual = new CliImpactConfirmer({ autoApprove: false, stdin: io.stdin, stdout: io.stdout });

    expect(await auto.confirm(summary)).toBe(true);
    expect(await manual.confirm(summary)).toBe(false);
  });

  it("refuses AI-generated scripts without a TTY even when --yes is set", async () => {
    const io = createTestIo();
    const confirmer = new CliImpactConfirmer({ autoApprove: true, stdin: io.stdin, stdout: io.stdout });

    const approved = await confirmer.confirm({
      ...summary,
      scriptFiles: [{ path: "scripts/run.sh", aiGenerated: true }],
    });

    expect(approved).toBe(false);
    expect(io.output()).toContain("Refusing to run AI-generated scripts");
  });

  it("requires an explicit yes for AI-generated scripts in a TTY", async () => {
    const io = createTestIo({ stdinTty: true, stdoutTty: true });
    const confirmer = new CliImpactConfirmer({
      autoApprove: true,
      stdin: io.stdin,
      stdout: io.stdout,
      promptFn: async () => "n",
    });

    expect(
      await confirmer.confirm({ ...summary, scriptFiles: [{ path: "scripts/run.sh", aiGenerated: true }] }),
    ).toBe(false);

    const yes = new CliImpactConfirmer({
      autoApprove: true,
      stdin: io.stdin,
      stdout: io.stdout,
      promptFn: async () => "y",
    });
    expect(
      await yes.confirm({ ...summary, scriptFiles: [{ path: "scripts/run.sh", aiGenerated: true }] }),
    ).toBe(true);
  });
});

describe("dashboard", () => {
  const manifest: SkillManifest = {
    schema_version: ARTIFACT_SCHEMA_VERSION,
    skillName: "demo",
    version: "1.2.3",
    checksums: {},
    evalSummary: {
      score: 0.81,
      triggerF1: 0.9,
      qualityWinRate: 0.72,
      passed: true,
      onlyGeneratedTests: true,
    },
    history: [],
  };

  const rows: DashboardSkillRow[] = [
    {
      name: "demo",
      version: "1.2.3",
      triggerF1: 0.9,
      qualityWinRate: 0.72,
      score: 0.81,
      passed: true,
      onlyGeneratedTests: true,
      historyCount: 0,
      manifest,
    },
  ];

  it("renders a static table with the onlyGeneratedTests note", () => {
    const table = renderPlainDashboardTable(rows);
    expect(table).toContain("NAME");
    expect(table).toContain("demo");
    expect(table).toContain("0.810");
    expect(table).toContain("onlyGeneratedTests");
  });

  it("renders an empty-state message", () => {
    expect(renderPlainDashboardTable([])).toContain("No skills published");
  });

  it("prints the static table and never mounts the TUI without a TTY", async () => {
    const io = createTestIo();
    let tuiCalls = 0;

    const code = await runDashboard({
      loadRows: async () => rows,
      stdin: io.stdin,
      stdout: io.stdout,
      renderTui: async () => {
        tuiCalls += 1;
        return 0;
      },
    });

    expect(code).toBe(0);
    expect(tuiCalls).toBe(0);
    expect(io.output()).toContain("demo");
  });

  it("mounts the TUI when both streams are TTYs", async () => {
    const io = createTestIo({ stdinTty: true, stdoutTty: true });
    let tuiCalls = 0;

    const code = await runDashboard({
      loadRows: async () => rows,
      stdin: io.stdin,
      stdout: io.stdout,
      renderTui: async () => {
        tuiCalls += 1;
        return 0;
      },
    });

    expect(code).toBe(0);
    expect(tuiCalls).toBe(1);
  });
});

describe("doctor", () => {
  let projectDir: string;

  beforeEach(async () => {
    projectDir = await mkdtemp(path.join(os.tmpdir(), "sba-doctor-test-"));
  });

  afterEach(async () => {
    await rm(projectDir, { recursive: true, force: true });
  });

  it("passes required checks and warns about optional ones", async () => {
    const io = createTestIo();
    const ctx = await createCliContext(
      { cwd: projectDir, env: {}, io, stateStore: new StateStore(projectDir) },
      { json: false, autoApprove: false },
    );

    const code = await runDoctorCommand(ctx, {
      runProcessFn: async (command, args) => {
        if (command === "claude" && args[0] === "--version") {
          return { exitCode: 0, stdout: "claude 2.1.0", stderr: "", timedOut: false, durationMs: 1 };
        }
        return { exitCode: 1, stdout: "", stderr: "missing", timedOut: false, durationMs: 1 };
      },
    });

    expect(code).toBe(0);
    expect(io.output()).toContain("PASS  [required] node-version");
    expect(io.output()).toContain("PASS  [required] claude-cli");
    expect(io.output()).toContain("WARN  [warning] mcp-servers");
  });

  it("fails when the claude CLI is missing", async () => {
    const io = createTestIo();
    const ctx = await createCliContext(
      { cwd: projectDir, env: {}, io, stateStore: new StateStore(projectDir) },
      { json: true, autoApprove: false },
    );

    const code = await runDoctorCommand(ctx, {
      runProcessFn: async () => {
        throw new Error("ENOENT");
      },
    });

    expect(code).toBe(2);
    const report = JSON.parse(io.output()) as { ok: boolean; checks: { id: string; status: string }[] };
    expect(report.ok).toBe(false);
    expect(report.checks.find((check) => check.id === "claude-cli")?.status).toBe("fail");
  });
});
