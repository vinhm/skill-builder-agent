import { describe, expect, it } from "vitest";
import {
  AgentMcpSource,
  parseMcpUri,
  validateMcpRef,
} from "../../../src/adapters/ingest/agent-mcp-source.js";
import type {
  AgentRunnerAdapter,
  RunnerInput,
  RunnerOutput,
} from "../../../src/core/ports/interfaces.js";

const runnerOutput = (toolResults: RunnerOutput["toolResults"], finalText = "ignored"): RunnerOutput => ({
  finalText,
  trace: {
    schema_version: "1.0",
    caseId: "mcp:notion",
    arm: "no-skill",
    activated: false,
    activationEvidence: null,
    referencesRead: [],
    scriptsRun: [],
  },
  toolResults,
  usage: { inputTokens: 1, outputTokens: 1, costUsd: null },
  transcriptJsonl: "",
  timedOut: false,
  modelUsed: "claude-test",
});

class FakeRunner implements AgentRunnerAdapter {
  readonly name = "fake";
  readonly calls: RunnerInput[] = [];
  constructor(private readonly output: RunnerOutput) {}

  async preflight() {
    return { ok: true, problems: [] as string[] };
  }

  async runPrompt(input: RunnerInput): Promise<RunnerOutput> {
    this.calls.push(input);
    return this.output;
  }
}

describe("parseMcpUri", () => {
  it("splits on the first colon after the prefix so URLs keep their colons", () => {
    expect(parseMcpUri("mcp:notion:https://www.notion.so/page-id")).toEqual({
      server: "notion",
      ref: "https://www.notion.so/page-id",
    });
    expect(parseMcpUri("mcp:backlog:PROJ-123")).toEqual({ server: "backlog", ref: "PROJ-123" });
  });

  it("rejects malformed URIs", () => {
    expect(() => parseMcpUri("local:file.md")).toThrow();
    expect(() => parseMcpUri("mcp:")).toThrow();
    expect(() => parseMcpUri("mcp:noseparator")).toThrow();
  });
});

describe("validateMcpRef", () => {
  it("accepts URLs and whitespace-free identifiers only", () => {
    expect(validateMcpRef("https://example.com/page")).toBe(true);
    expect(validateMcpRef("http://example.com")).toBe(true);
    expect(validateMcpRef("PROJ-123")).toBe(true);
    expect(validateMcpRef("not a url")).toBe(false);
    expect(validateMcpRef("the onboarding page please")).toBe(false);
    expect(validateMcpRef("")).toBe(false);
  });
});

describe("AgentMcpSource", () => {
  it("reports unavailable and rejects ingest when the Phase 0 gate is closed", async () => {
    const source = new AgentMcpSource(new FakeRunner(runnerOutput([])), {
      phase0PerToolFilterVerified: false,
      allowedReadTools: { notion: ["mcp__notion__fetch"] },
      timeoutMs: 1000,
    });

    expect(source.canHandle("mcp:notion:https://x.dev")).toBe(true);
    expect(source.canHandle("./local")).toBe(false);
    const preflight = await source.preflight();
    expect(preflight.ok).toBe(false);
    expect(preflight.problems[0]).toContain("Phase 0");

    await expect(
      source.ingest("mcp:notion:https://x.dev", { maxInputTokens: 100 }),
    ).rejects.toMatchObject({ kind: "CONFIG_INVALID" });
  });

  it("requires an explicit per-tool read allowlist without wildcards", async () => {
    const runner = new FakeRunner(runnerOutput([]));
    const wildcard = new AgentMcpSource(runner, {
      phase0PerToolFilterVerified: true,
      allowedReadTools: { notion: ["mcp__notion"] },
      timeoutMs: 1000,
    });
    const missing = new AgentMcpSource(runner, {
      phase0PerToolFilterVerified: true,
      allowedReadTools: {},
      timeoutMs: 1000,
    });

    await expect(
      wildcard.ingest("mcp:notion:https://x.dev", { maxInputTokens: 100 }),
    ).rejects.toMatchObject({ kind: "CONFIG_INVALID" });
    await expect(
      missing.ingest("mcp:notion:https://x.dev", { maxInputTokens: 100 }),
    ).rejects.toMatchObject({ kind: "CONFIG_INVALID" });
    expect(runner.calls).toHaveLength(0);
  });

  it("rejects a free-form reference", async () => {
    const source = new AgentMcpSource(new FakeRunner(runnerOutput([])), {
      phase0PerToolFilterVerified: true,
      allowedReadTools: { notion: ["mcp__notion__fetch"] },
      timeoutMs: 1000,
    });

    await expect(
      source.ingest("mcp:notion:the onboarding page", { maxInputTokens: 100 }),
    ).rejects.toMatchObject({ kind: "CONFIG_INVALID" });
  });

  it("builds the source from tool results only and records provenance", async () => {
    const runner = new FakeRunner(
      runnerOutput(
        [
          { tool: "mcp__notion__fetch", input: { page_id: "abc" }, output: "Page body text" },
          { tool: "mcp__notion__fetch", input: { page_id: "def" }, output: "Second page" },
        ],
        "agent summary that must be ignored",
      ),
    );
    const source = new AgentMcpSource(runner, {
      phase0PerToolFilterVerified: true,
      allowedReadTools: { notion: ["mcp__notion__fetch"] },
      timeoutMs: 1000,
      model: "claude-test",
    });

    const result = await source.ingest("mcp:notion:https://www.notion.so/abc", {
      maxInputTokens: 10_000,
    });

    expect(result.items).toHaveLength(1);
    const item = result.items[0];
    expect(item?.markdown).toContain("Page body text");
    expect(item?.markdown).toContain("Second page");
    expect(item?.markdown).not.toContain("agent summary");
    expect(item?.provenance.kind).toBe("mcp");
    expect(item?.provenance.server).toBe("notion");
    expect(item?.provenance.calls).toEqual([
      { tool: "mcp__notion__fetch", input: { page_id: "abc" } },
      { tool: "mcp__notion__fetch", input: { page_id: "def" } },
    ]);

    const call = runner.calls[0];
    expect(call?.allowedTools).toEqual(["mcp__notion__fetch"]);
    expect(call?.skillDir).toBeNull();
    expect(call?.model).toBe("claude-test");
  });

  it("fails when the MCP call returns no tool results", async () => {
    const source = new AgentMcpSource(new FakeRunner(runnerOutput([], "just text")), {
      phase0PerToolFilterVerified: true,
      allowedReadTools: { notion: ["mcp__notion__fetch"] },
      timeoutMs: 1000,
    });

    await expect(
      source.ingest("mcp:notion:https://x.dev", { maxInputTokens: 100 }),
    ).rejects.toMatchObject({ kind: "VALIDATION_ERROR" });
  });
});
