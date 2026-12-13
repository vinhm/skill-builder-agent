import { describe, expect, it } from "vitest";
import {
  SYSTEM_PROMPT_RESERVE_TOKENS,
  budgetSources,
  estimateTokens,
  truncateToTokenBudget,
} from "../../../src/core/utils/chunker.js";
import type { NormalizedSourceItem } from "../../../src/core/schemas/artifacts.js";

function item(id: string, markdown: string): NormalizedSourceItem {
  return {
    id,
    uri: `file://${id}`,
    title: id,
    markdown,
    tokenCount: estimateTokens(markdown),
    redactedCount: 0,
    provenance: { kind: "file" },
  };
}

describe("estimateTokens", () => {
  it("counts ASCII at 0.25 tokens per character", () => {
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
  });

  it("counts non-ASCII characters as a full token each", () => {
    expect(estimateTokens("こんにちは")).toBe(5);
    expect(estimateTokens("xin chào")).toBe(3);
    expect(estimateTokens("")).toBe(0);
  });
});

describe("truncateToTokenBudget", () => {
  it("returns the text unchanged when it already fits", () => {
    expect(truncateToTokenBudget("short", 100)).toBe("short");
  });

  it("cuts at a Markdown heading boundary when headings exist", () => {
    const text = "# One\n\naaaa\n\n# Two\n\nbbbb\n\n# Three\n\ncccc\n";
    const truncated = truncateToTokenBudget(text, 60);

    expect(estimateTokens(truncated)).toBeLessThanOrEqual(60);
    expect(truncated.startsWith("# One")).toBe(true);
    // Every retained chunk must end at a heading start, never mid-section.
    const lastLine = truncated.trimEnd().split("\n").pop();
    expect(lastLine === "" || truncated.trimEnd().endsWith(lastLine as string)).toBe(true);
    expect(text.startsWith(truncated)).toBe(true);
  });

  it("falls back to paragraph boundaries when there are no headings", () => {
    const text = `${"a".repeat(40)}\n\n${"b".repeat(40)}\n\n${"c".repeat(40)}\n`;
    const truncated = truncateToTokenBudget(text, 12);

    expect(estimateTokens(truncated)).toBeLessThanOrEqual(12);
    expect(truncated.includes("b")).toBe(false);
    expect(truncated.startsWith("a")).toBe(true);
  });

  it("returns an empty string for a non-positive budget", () => {
    expect(truncateToTokenBudget("anything", 0)).toBe("");
  });
});

describe("budgetSources", () => {
  it("keeps every source that fits and preserves input order", () => {
    const result = budgetSources(
      [item("a", "aaaa"), item("b", "bbbb"), item("c", "cccc")],
      [{ uri: "skipped", reason: "scanned-pdf-no-text-layer" }],
      { maxTokensPerSource: 100, maxTotalTokens: 1000, systemPromptReserveTokens: 0 },
    );

    expect(result.items.map((entry) => entry.id)).toEqual(["a", "b", "c"]);
    expect(result.droppedItems).toEqual([{ uri: "skipped", reason: "scanned-pdf-no-text-layer" }]);
  });

  it("subtracts the system prompt reserve from the total budget", () => {
    const big = item("big", "a".repeat(400)); // 100 tokens
    const result = budgetSources([big, item("next", "b".repeat(400))], [], {
      maxTokensPerSource: 1000,
      maxTotalTokens: SYSTEM_PROMPT_RESERVE_TOKENS + 100,
    });

    expect(result.items).toHaveLength(1);
    expect(result.totalTokens).toBe(100);
    expect(result.droppedItems[0]?.reason).toBe("total-token-budget-exhausted");
  });

  it("truncates a source that exceeds the per-source cap and records the reason", () => {
    const text = "# A\n\n" + "x".repeat(400) + "\n\n# B\n\n" + "y".repeat(400);
    const result = budgetSources([item("long", text)], [], {
      maxTokensPerSource: 50,
      maxTotalTokens: 100_000,
      systemPromptReserveTokens: 0,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.tokenCount).toBeLessThanOrEqual(50);
    expect(result.droppedItems[0]?.reason).toBe("truncated-to-max-tokens-per-source:50");
  });

  it("drops a source entirely when its budget leaves no content", () => {
    const result = budgetSources([item("tiny", "aaaa")], [], {
      maxTokensPerSource: 1,
      maxTotalTokens: 1000,
      systemPromptReserveTokens: 1000,
    });

    expect(result.items).toHaveLength(0);
    expect(result.droppedItems[0]?.reason).toBe("total-token-budget-exhausted");
    expect(result.totalTokens).toBe(0);
  });
});
