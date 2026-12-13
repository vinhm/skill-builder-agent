import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ClaudeCliAdapter } from "../../../src/adapters/runners/claude-cli-adapter.js";
import { isSkillBuilderError } from "../../../src/core/errors.js";
import type { ProcessResult, RunProcessOptions } from "../../../src/adapters/runtime/process-runner.js";
import type { RunnerInput } from "../../../src/core/ports/interfaces.js";

const STREAM_OK = [
  JSON.stringify({
    type: "assistant",
    message: {
      model: "claude-test",
      content: [
        { type: "tool_use", id: "t1", name: "Skill", input: { skill: "my-skill" } },
      ],
    },
  }),
  JSON.stringify({
    type: "result",
    result: "done",
    usage: { input_tokens: 5, output_tokens: 3 },
    total_cost_usd: 0.001,
  }),
].join("\n");

function result(stdout: string, exitCode = 0, stderr = "", timedOut = false): ProcessResult {
  return { exitCode, stdout, stderr, durationMs: 1, timedOut };
}

function runnerInput(overrides: Partial<RunnerInput> = {}): RunnerInput {
  return {
    caseId: "case-1",
    arm: "with-skill",
    prompt: "hello",
    skillDir: null,
    allowedTools: ["Skill", "Read"],
    timeoutMs: 5_000,
    ...overrides,
  };
}

describe("ClaudeCliAdapter", () => {
  it("runs claude with stream-json, dontAsk, and the per-arm tool allowlist", async () => {
    const calls: Array<{ args: readonly string[]; options: RunProcessOptions }> = [];
    const adapter = new ClaudeCliAdapter({
      runProcessFn: async (_command, args, options) => {
        calls.push({ args, options });
        return result(STREAM_OK);
      },
    });

    const output = await adapter.runPrompt(runnerInput({ workspaceDir: undefined }));

    expect(output.finalText).toBe("done");
    expect(output.trace.activated).toBe(true);
    expect(output.usage).toEqual({ inputTokens: 5, outputTokens: 3, costUsd: 0.001 });
    expect(output.timedOut).toBe(false);

    const args = calls[0]?.args ?? [];
    expect(args).toContain("--output-format");
    expect(args[args.indexOf("--output-format") + 1]).toBe("stream-json");
    expect(args[args.indexOf("--permission-mode") + 1]).toBe("dontAsk");
    expect(args[args.indexOf("--allowedTools") + 1]).toBe("Skill,Read");
    expect(calls[0]?.options.input).toBe("hello");
  });

  it("copies the skill into a clean room for the with-skill arm and cleans up", async () => {
    const workDir = await mkdtemp(path.join(os.tmpdir(), "sba-claude-adapter-test-"));
    const skillDir = path.join(workDir, "my-skill");
    await mkdir(path.join(skillDir, "references"), { recursive: true });
    await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: my-skill\n---\nbody\n", "utf8");

    let observedSkillMd = "";
    let observedDir = "";
    try {
      const adapter = new ClaudeCliAdapter({
        runProcessFn: async (_command, _args, options) => {
          observedDir = options.cwd;
          observedSkillMd = await readFile(
            path.join(options.cwd, ".claude", "skills", "my-skill", "SKILL.md"),
            "utf8",
          );
          return result(STREAM_OK);
        },
      });

      const output = await adapter.runPrompt(runnerInput({ skillDir }));

      expect(observedSkillMd).toContain("my-skill");
      expect(observedDir.startsWith(path.join(os.tmpdir(), "sba-eval-case-1-"))).toBe(true);
      expect(output.trace.activated).toBe(true);
      await expect(stat(observedDir)).rejects.toThrow();
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it("does not copy a skill for the no-skill arm", async () => {
    let skillDirEntries: string[] = [];
    const adapter = new ClaudeCliAdapter({
      runProcessFn: async (_command, _args, options) => {
        const { readdir } = await import("node:fs/promises");
        skillDirEntries = await readdir(path.join(options.cwd, ".claude")).catch(() => []);
        return result(STREAM_OK);
      },
    });

    await adapter.runPrompt(runnerInput({ arm: "no-skill", allowedTools: ["Read"] }));
    expect(skillDirEntries).not.toContain("skills");
  });

  it("maps subscription quota errors to BUDGET_EXCEEDED without retrying", async () => {
    let attempts = 0;
    const adapter = new ClaudeCliAdapter({
      runProcessFn: async () => {
        attempts += 1;
        return result("", 1, "Claude usage limit reached. Try again later.");
      },
    });

    const error = await adapter.runPrompt(runnerInput()).catch((caught: unknown) => caught);

    expect(attempts).toBe(1);
    expect(isSkillBuilderError(error)).toBe(true);
    if (isSkillBuilderError(error)) {
      expect(error.kind).toBe("BUDGET_EXCEEDED");
    }
  });

  it("retries transient infrastructure failures with backoff", async () => {
    let attempts = 0;
    const sleeps: number[] = [];
    const adapter = new ClaudeCliAdapter({
      runProcessFn: async () => {
        attempts += 1;
        return attempts === 1 ? result("", 1, "read ECONNRESET") : result(STREAM_OK);
      },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    const output = await adapter.runPrompt(runnerInput());
    expect(attempts).toBe(2);
    expect(sleeps).toEqual([500]);
    expect(output.finalText).toBe("done");
  });

  it("gives up after the maximum attempts for a persistent non-transient failure", async () => {
    let attempts = 0;
    const adapter = new ClaudeCliAdapter({
      runProcessFn: async () => {
        attempts += 1;
        return result("", 3, "unknown cli failure");
      },
      sleep: async () => undefined,
    });

    const error = await adapter.runPrompt(runnerInput()).catch((caught: unknown) => caught);

    expect(attempts).toBe(1);
    expect(isSkillBuilderError(error)).toBe(true);
    if (isSkillBuilderError(error)) {
      expect(error.kind).toBe("INFRA_ERROR");
    }
  });

  it("returns a timedOut result instead of throwing when claude exceeds its timeout", async () => {
    const adapter = new ClaudeCliAdapter({
      runProcessFn: async () => result("", 124, "", true),
    });

    const output = await adapter.runPrompt(runnerInput());
    expect(output.timedOut).toBe(true);
    expect(output.finalText).toBe("");
  });

  it("reports preflight status from claude --version", async () => {
    const okAdapter = new ClaudeCliAdapter({
      runProcessFn: async () => result("claude 2.0.0"),
    });
    const failingAdapter = new ClaudeCliAdapter({
      runProcessFn: async () => result("", 127, "not found"),
    });

    await expect(okAdapter.preflight()).resolves.toEqual({ ok: true, problems: [] });
    const failing = await failingAdapter.preflight();
    expect(failing.ok).toBe(false);
    expect(failing.problems[0]).toContain("not found");
  });
});
