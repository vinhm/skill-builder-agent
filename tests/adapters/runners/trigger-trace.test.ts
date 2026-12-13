import { describe, expect, it } from "vitest";
import { normalizePathForComparison, parseClaudeStreamJsonl } from "../../../src/adapters/runners/trigger-trace.js";

const SKILL_DIR = "C:\\tmp\\sba-eval-case-1-abc\\.claude\\skills\\my-skill";

function jsonl(events: readonly unknown[]): string {
  return events.map((event) => JSON.stringify(event)).join("\n");
}

const context = {
  caseId: "case-1",
  arm: "with-skill" as const,
  skillName: "my-skill",
  skillDir: SKILL_DIR,
};

describe("normalizePathForComparison", () => {
  it("converts backslashes to forward slashes", () => {
    expect(normalizePathForComparison("a\\b\\c.md")).toBe("a/b/c.md");
  });
});

describe("parseClaudeStreamJsonl", () => {
  it("detects activation through the Skill tool and collects references, scripts, usage", () => {
    const stream = jsonl([
      {
        type: "assistant",
        message: {
          model: "claude-sonnet-4",
          content: [
            { type: "text", text: "Loading the skill." },
            { type: "tool_use", id: "t1", name: "Skill", input: { skill: "my-skill" } },
          ],
        },
      },
      {
        type: "user",
        message: {
          content: [
            { type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "skill loaded" }] },
          ],
        },
      },
      {
        type: "assistant",
        message: {
          content: [
            { type: "tool_use", id: "t2", name: "Read", input: { file_path: `${SKILL_DIR}\\references\\guide.md` } },
          ],
        },
      },
      {
        type: "assistant",
        message: {
          content: [
            { type: "tool_use", id: "t3", name: "Bash", input: { command: `bash "${SKILL_DIR}\\scripts\\run.sh"` } },
          ],
        },
      },
      {
        type: "result",
        result: "final answer",
        usage: { input_tokens: 120, output_tokens: 30 },
        total_cost_usd: 0.012,
      },
    ]);

    const parsed = parseClaudeStreamJsonl(stream, context);

    expect(parsed.trace.activated).toBe(true);
    expect(parsed.trace.activationEvidence).toBe("skill-tool");
    expect(parsed.trace.referencesRead).toEqual(["references/guide.md"]);
    expect(parsed.trace.scriptsRun).toEqual(["scripts/run.sh"]);
    expect(parsed.trace.arm).toBe("with-skill");
    expect(parsed.trace.schema_version).toBe("1.0");
    expect(parsed.finalText).toBe("final answer");
    expect(parsed.usage).toEqual({ inputTokens: 120, outputTokens: 30, costUsd: 0.012 });
    expect(parsed.modelUsed).toBe("claude-sonnet-4");
    expect(parsed.toolResults).toHaveLength(3);
    expect(parsed.toolResults[0]).toMatchObject({ tool: "Skill", output: "skill loaded" });
  });

  it("detects activation by reading SKILL.md when the Skill tool is not used", () => {
    const stream = jsonl([
      {
        type: "assistant",
        message: {
          content: [
            { type: "tool_use", id: "t1", name: "Read", input: { file_path: `${SKILL_DIR}/SKILL.md` } },
          ],
        },
      },
    ]);

    const parsed = parseClaudeStreamJsonl(stream, { ...context, arm: "no-skill" });
    expect(parsed.trace.activated).toBe(true);
    expect(parsed.trace.activationEvidence).toBe("read-skill-md");
  });

  it("does not activate for another skill name or unrelated files", () => {
    const stream = jsonl([
      {
        type: "assistant",
        message: {
          content: [
            { type: "tool_use", id: "t1", name: "Skill", input: { skill: "other-skill" } },
            { type: "tool_use", id: "t2", name: "Read", input: { file_path: "C:\\repo\\README.md" } },
          ],
        },
      },
    ]);

    const parsed = parseClaudeStreamJsonl(stream, context);
    expect(parsed.trace.activated).toBe(false);
    expect(parsed.trace.activationEvidence).toBeNull();
    expect(parsed.trace.referencesRead).toEqual([]);
  });

  it("skips malformed lines and empty input", () => {
    const parsed = parseClaudeStreamJsonl("not json\n\n{\"type\":\"assistant\"}\n", context);
    expect(parsed.trace.activated).toBe(false);
    expect(parsed.finalText).toBe("");
    expect(parsed.usage).toEqual({ inputTokens: 0, outputTokens: 0, costUsd: null });

    const empty = parseClaudeStreamJsonl("", context);
    expect(empty.finalText).toBe("");
    expect(empty.toolResults).toEqual([]);
  });
});
