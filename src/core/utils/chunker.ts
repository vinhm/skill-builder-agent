import type { DroppedSourceItem, NormalizedSourceItem } from "../schemas/artifacts.js";

/** Headroom subtracted from the total budget for the system prompt. */
export const SYSTEM_PROMPT_RESERVE_TOKENS = 4000;

export interface BudgetSourcesOptions {
  readonly maxTokensPerSource: number;
  readonly maxTotalTokens: number;
  readonly systemPromptReserveTokens?: number;
}

export interface BudgetedSourcesResult {
  readonly items: readonly NormalizedSourceItem[];
  readonly droppedItems: readonly DroppedSourceItem[];
  readonly totalTokens: number;
}

const ASCII_MAX_CODE_POINT = 0x7f;
const ASCII_TOKEN_RATIO = 0.25;
const NON_ASCII_TOKEN_WEIGHT = 1;
const HEADING_LINE = /^#{1,6}\s/;

/**
 * Conservative multilingual token estimate: ASCII characters cost 0.25 tokens,
 * every non-ASCII code point (Vietnamese, Japanese, emoji) costs a full token.
 */
export function estimateTokens(text: string): number {
  let ascii = 0;
  let nonAscii = 0;
  for (const char of text) {
    if ((char.codePointAt(0) ?? 0) <= ASCII_MAX_CODE_POINT) {
      ascii += 1;
    } else {
      nonAscii += 1;
    }
  }
  return Math.ceil(ascii * ASCII_TOKEN_RATIO + nonAscii * NON_ASCII_TOKEN_WEIGHT);
}

interface BoundaryCandidate {
  readonly index: number;
  readonly kind: "heading" | "paragraph" | "line";
}

function collectBoundaries(text: string): BoundaryCandidate[] {
  const candidates: BoundaryCandidate[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const isLineStart = index === 0 || text[index - 1] === "\n";
    if (isLineStart && HEADING_LINE.test(text.slice(index, index + 8))) {
      candidates.push({ index, kind: "heading" });
    }
    if (text[index] === "\n" && text[index + 1] === "\n") {
      candidates.push({ index: index + 1, kind: "paragraph" });
    }
    if (text[index] === "\n") {
      candidates.push({ index: index + 1, kind: "line" });
    }
  }
  return candidates;
}

/**
 * Cuts `text` down to at most `maxTokens`, preferring Markdown heading boundaries,
 * then paragraph boundaries, then line boundaries. Falls back to a hard cut when the
 * first structural boundary already exceeds the budget.
 */
export function truncateToTokenBudget(text: string, maxTokens: number): string {
  if (maxTokens <= 0) {
    return "";
  }
  if (estimateTokens(text) <= maxTokens) {
    return text;
  }

  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (estimateTokens(text.slice(0, mid)) <= maxTokens) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  const cutoff = low;

  const boundaries = collectBoundaries(text);
  const preferredKinds: ReadonlyArray<BoundaryCandidate["kind"]> = boundaries.some(
    (candidate) => candidate.kind === "heading",
  )
    ? ["heading", "paragraph", "line"]
    : boundaries.some((candidate) => candidate.kind === "paragraph")
      ? ["paragraph", "line"]
      : ["line"];

  for (const kind of preferredKinds) {
    const fitting = boundaries
      .filter((candidate) => candidate.kind === kind && candidate.index <= cutoff)
      .map((candidate) => candidate.index);
    if (fitting.length > 0) {
      const best = Math.max(...fitting);
      if (best > 0) {
        return text.slice(0, best);
      }
    }
  }

  return text.slice(0, cutoff);
}

/**
 * Applies per-source and total token budgets, preserving input order and reporting every
 * truncation or dropped source in `droppedItems`.
 */
export function budgetSources(
  items: readonly NormalizedSourceItem[],
  initialDropped: readonly DroppedSourceItem[],
  options: BudgetSourcesOptions,
): BudgetedSourcesResult {
  const reserve = options.systemPromptReserveTokens ?? SYSTEM_PROMPT_RESERVE_TOKENS;
  const effectiveTotal = Math.max(0, options.maxTotalTokens - reserve);
  const dropped: DroppedSourceItem[] = [...initialDropped];
  const kept: NormalizedSourceItem[] = [];
  let remaining = effectiveTotal;
  let totalTokens = 0;

  for (const item of items) {
    if (remaining <= 0) {
      dropped.push({ uri: item.uri, reason: "total-token-budget-exhausted" });
      continue;
    }

    const allowed = Math.min(options.maxTokensPerSource, remaining);
    const itemTokens = estimateTokens(item.markdown);

    if (itemTokens <= allowed) {
      kept.push(item);
      remaining -= itemTokens;
      totalTokens += itemTokens;
      continue;
    }

    const truncatedMarkdown = truncateToTokenBudget(item.markdown, allowed);
    if (truncatedMarkdown.length === 0) {
      dropped.push({ uri: item.uri, reason: "source-token-budget-exhausted" });
      continue;
    }

    const truncatedTokens = estimateTokens(truncatedMarkdown);
    kept.push({
      ...item,
      markdown: truncatedMarkdown,
      tokenCount: truncatedTokens,
    });
    remaining -= truncatedTokens;
    totalTokens += truncatedTokens;
    dropped.push({
      uri: item.uri,
      reason:
        allowed === options.maxTokensPerSource
          ? `truncated-to-max-tokens-per-source:${allowed}`
          : `truncated-to-remaining-total-budget:${allowed}`,
    });
  }

  return { items: kept, droppedItems: dropped, totalTokens };
}
