import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { createError, isSkillBuilderError } from "../errors.js";
import type { SecretFinding, SecretScanner } from "../ports/interfaces.js";

/**
 * Result of redacting secrets from an input string.
 */
export interface RedactResult {
  readonly sanitized: string;
  readonly redactedCount: number;
  readonly rules: readonly string[];
}

/**
 * Core service contract for redacting sensitive tokens and asserting secret-free skill directories.
 */
export interface SecretRedactor {
  redact(text: string): Promise<RedactResult>;
  assertNoSecrets(dirPath: string): Promise<void>;
}

/**
 * Definition of a built-in regular expression secret detection rule.
 */
export interface CustomSecretRule {
  readonly ruleId: string;
  readonly pattern: RegExp;
  readonly captureGroup?: number;
}

/**
 * Custom provider token rules augmenting the external `SecretScanner` port without false positives on hashes or UUIDs.
 */
export const CUSTOM_SECRET_RULES: readonly CustomSecretRule[] = [
  {
    ruleId: "notion-token",
    pattern: /\b(?:secret_[A-Za-z0-9]{43}|ntn_[A-Za-z0-9]{40,})\b/g,
  },
  {
    ruleId: "anthropic-api-key",
    pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    ruleId: "atlassian-api-token",
    pattern: /\bATATT3xFfGF0[A-Za-z0-9_=-]{20,}\b/g,
  },
  {
    ruleId: "backlog-api-key",
    pattern: /\b(?:backlog[_-]?api[_-]?key\s*[:=]\s*["']?)([A-Za-z0-9]{32,64})\b/gi,
    captureGroup: 1,
  },
] as const;

const NOOP_SCANNER: SecretScanner = {
  async scan(): Promise<readonly SecretFinding[]> {
    return [];
  },
};

const BINARY_PROBE_BYTES = 8192;
const STRICT_UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

interface NormalizedSpan {
  readonly ruleId: string;
  readonly startIndex: number;
  endIndex: number;
}

function collectCustomFindings(text: string): SecretFinding[] {
  const findings: SecretFinding[] = [];

  for (const rule of CUSTOM_SECRET_RULES) {
    const regex = new RegExp(rule.pattern.source, rule.pattern.flags);
    for (const match of text.matchAll(regex)) {
      if (match.index === undefined) {
        continue;
      }

      const fullMatch = match[0];
      if (rule.captureGroup !== undefined) {
        const captured = match[rule.captureGroup];
        if (captured === undefined || captured.length === 0) {
          continue;
        }
        const endIndex = match.index + fullMatch.length;
        const startIndex = endIndex - captured.length;
        findings.push({ ruleId: rule.ruleId, startIndex, endIndex });
      } else {
        findings.push({
          ruleId: rule.ruleId,
          startIndex: match.index,
          endIndex: match.index + fullMatch.length,
        });
      }
    }
  }

  return findings;
}

function normalizeFindings(
  findings: readonly SecretFinding[],
  textLength: number,
): NormalizedSpan[] {
  const normalized: NormalizedSpan[] = [];

  for (const finding of findings) {
    if (!Number.isFinite(finding.startIndex) || !Number.isFinite(finding.endIndex)) {
      continue;
    }
    const startIndex = Math.max(0, Math.floor(finding.startIndex));
    const endIndex = Math.min(textLength, Math.floor(finding.endIndex));
    if (endIndex <= startIndex) {
      continue;
    }
    const trimmedRule = finding.ruleId.trim();
    normalized.push({
      ruleId: trimmedRule.length > 0 ? trimmedRule : "unknown",
      startIndex,
      endIndex,
    });
  }

  return normalized;
}

function mergeOverlappingSpans(spans: readonly NormalizedSpan[]): {
  readonly merged: readonly NormalizedSpan[];
  readonly rules: readonly string[];
} {
  if (spans.length === 0) {
    return { merged: [], rules: [] };
  }

  const sorted = [...spans].sort((a, b) => {
    if (a.startIndex !== b.startIndex) {
      return a.startIndex - b.startIndex;
    }
    return b.endIndex - b.startIndex - (a.endIndex - a.startIndex);
  });

  const merged: NormalizedSpan[] = [];
  const matchedRules = new Set<string>();

  for (const span of sorted) {
    matchedRules.add(span.ruleId);
    const previous = merged[merged.length - 1];
    if (previous !== undefined && span.startIndex < previous.endIndex) {
      if (span.endIndex > previous.endIndex) {
        previous.endIndex = span.endIndex;
      }
    } else {
      merged.push({ ...span });
    }
  }

  return { merged, rules: Array.from(matchedRules) };
}

function decodeUtf8IfText(buffer: Buffer): string | null {
  if (buffer.length === 0) {
    return null;
  }

  const sample = buffer.subarray(0, Math.min(buffer.length, BINARY_PROBE_BYTES));
  if (sample.includes(0)) {
    return null;
  }

  try {
    return STRICT_UTF8_DECODER.decode(buffer);
  } catch {
    return null;
  }
}

async function collectFilesRecursively(dirPath: string): Promise<string[]> {
  const files: string[] = [];

  let entries;
  try {
    entries = await readdir(dirPath, { withFileTypes: true });
  } catch (error) {
    throw createError("INFRA_ERROR", `Failed to read directory during secret scan: ${dirPath}`, {
      filePath: dirPath,
      cause: error,
    });
  }

  const sortedEntries = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of sortedEntries) {
    if (entry.name === ".git" || entry.isSymbolicLink()) {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      const nested = await collectFilesRecursively(fullPath);
      files.push(...nested);
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }

  return files;
}

/**
 * Combines an async `SecretScanner` port with built-in provider rules to redact secrets
 * and block publication of directories containing unredacted credentials.
 */
export class DefaultSecretRedactor implements SecretRedactor {
  private readonly scanner: SecretScanner;

  constructor(scanner: SecretScanner = NOOP_SCANNER) {
    this.scanner = scanner;
  }

  async redact(text: string): Promise<RedactResult> {
    if (text.length === 0) {
      return { sanitized: text, redactedCount: 0, rules: [] };
    }

    const { merged, rules } = await this.scanMerged(text);
    if (merged.length === 0) {
      return { sanitized: text, redactedCount: 0, rules: [] };
    }

    const parts: string[] = [];
    let cursor = 0;

    for (const span of merged) {
      parts.push(text.slice(cursor, span.startIndex));
      parts.push(`[REDACTED:${span.ruleId}]`);
      cursor = span.endIndex;
    }
    parts.push(text.slice(cursor));

    return {
      sanitized: parts.join(""),
      redactedCount: merged.length,
      rules,
    };
  }

  async assertNoSecrets(dirPath: string): Promise<void> {
    let dirStat;
    try {
      dirStat = await stat(dirPath);
    } catch (error) {
      throw createError("VALIDATION_ERROR", `Skill directory does not exist: ${dirPath}`, {
        filePath: dirPath,
        cause: error,
      });
    }

    if (!dirStat.isDirectory()) {
      throw createError("VALIDATION_ERROR", `Path is not a directory: ${dirPath}`, {
        filePath: dirPath,
      });
    }

    const files = await collectFilesRecursively(dirPath);
    const violations: Array<{
      readonly filePath: string;
      readonly rules: readonly string[];
      readonly count: number;
    }> = [];

    for (const filePath of files) {
      let buffer: Buffer;
      try {
        buffer = await readFile(filePath);
      } catch (error) {
        throw createError("INFRA_ERROR", `Failed to read file during secret scan: ${filePath}`, {
          filePath,
          cause: error,
        });
      }

      const text = decodeUtf8IfText(buffer);
      if (text === null) {
        continue;
      }

      const { merged, rules } = await this.scanMerged(text);
      if (merged.length > 0) {
        violations.push({
          filePath,
          rules,
          count: merged.length,
        });
      }
    }

    const firstViolation = violations[0];
    if (firstViolation !== undefined) {
      const allRules = Array.from(new Set(violations.flatMap((v) => v.rules)));
      const totalCount = violations.reduce((sum, v) => sum + v.count, 0);
      const summaryFiles = violations.map((v) => path.relative(dirPath, v.filePath) || v.filePath);

      throw createError(
        "SECRET_DETECTED",
        `Detected ${totalCount} unredacted secret(s) (${allRules.join(", ")}) in: ${summaryFiles.join(", ")}`,
        {
          filePath: firstViolation.filePath,
          context: {
            rules: allRules,
            redactedCount: totalCount,
            violations,
          },
        },
      );
    }
  }

  private async scanMerged(text: string): Promise<{
    readonly merged: readonly NormalizedSpan[];
    readonly rules: readonly string[];
  }> {
    const customFindings = collectCustomFindings(text);

    let scannerFindings: readonly SecretFinding[];
    try {
      scannerFindings = await this.scanner.scan(text);
    } catch (error) {
      if (isSkillBuilderError(error)) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      throw createError("INFRA_ERROR", `Secret scanner failed: ${message}`, {
        cause: error,
      });
    }

    const normalized = normalizeFindings([...customFindings, ...scannerFindings], text.length);
    return mergeOverlappingSpans(normalized);
  }
}

/**
 * Factory creating a `SecretRedactor` backed by an optional `SecretScanner` port.
 */
export function createSecretRedactor(scanner: SecretScanner = NOOP_SCANNER): SecretRedactor {
  return new DefaultSecretRedactor(scanner);
}

/**
 * Convenience helper redacting secrets from `text` using custom rules and an optional `SecretScanner`.
 */
export async function redactSecrets(
  text: string,
  scanner: SecretScanner = NOOP_SCANNER,
): Promise<RedactResult> {
  return createSecretRedactor(scanner).redact(text);
}

/**
 * Convenience helper verifying that `dirPath` contains no unredacted secrets before publishing.
 */
export async function assertNoSecrets(
  dirPath: string,
  scanner: SecretScanner = NOOP_SCANNER,
): Promise<void> {
  return createSecretRedactor(scanner).assertNoSecrets(dirPath);
}
