import path from "node:path";
import {
  ARTIFACT_SCHEMA_VERSION,
  type ActivationEvidence,
  type TriggerTrace,
} from "../../core/schemas/artifacts.js";
import type { TokenUsage, ToolCallResult } from "../../core/ports/interfaces.js";

const READ_TOOL_NAMES = new Set([
  "Read",
  "read",
  "read_file",
  "readfile",
  "view",
  "View",
  "NotebookRead",
]);

const SHELL_TOOL_NAMES = new Set(["Bash", "bash", "Shell", "shell", "run_command"]);

const SKILL_TOOL_NAMES = new Set(["Skill", "skill"]);

export interface ParseContext {
  readonly caseId: string;
  readonly arm: "with-skill" | "no-skill";
  readonly skillName: string | null;
  readonly skillDir: string | null;
}

export interface ParsedStreamJsonl {
  readonly finalText: string;
  readonly trace: TriggerTrace;
  readonly toolResults: readonly ToolCallResult[];
  readonly usage: TokenUsage;
  readonly modelUsed: string | null;
}

interface PendingToolCall {
  readonly id: string;
  readonly tool: string;
  readonly input: Readonly<Record<string, unknown>>;
  output: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Normalizes a path to forward slashes for cross-platform comparison. */
export function normalizePathForComparison(value: string): string {
  return value.split("\\").join("/");
}

function toPosixRelative(rootDir: string, target: string): string | null {
  const root = normalizePathForComparison(path.resolve(rootDir));
  const candidate = normalizePathForComparison(path.resolve(target));
  if (candidate === root) {
    return "";
  }
  const prefix = root.endsWith("/") ? root : `${root}/`;
  if (!candidate.startsWith(prefix)) {
    return null;
  }
  return candidate.slice(prefix.length);
}

function readStringField(
  source: Readonly<Record<string, unknown>>,
  keys: readonly string[],
): string | null {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.length > 0) {
      return value;
    }
  }
  return null;
}

function stringifyOutput(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (isRecord(item) && typeof item["text"] === "string") {
          return item["text"];
        }
        return stringifyOutput(item);
      })
      .join("");
  }
  if (value === null || value === undefined) {
    return "";
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function extractToolPath(input: Readonly<Record<string, unknown>>): string | null {
  return readStringField(input, ["file_path", "filePath", "path", "notebook_path", "target_file"]);
}

function extractCommand(input: Readonly<Record<string, unknown>>): string | null {
  return readStringField(input, ["command", "cmd", "script"]);
}

function extractSkillName(input: Readonly<Record<string, unknown>>): string | null {
  return readStringField(input, ["skill", "skillName", "skill_name", "name"]);
}

function isUnderSkillDir(candidate: string, skillDir: string | null): boolean {
  if (skillDir === null) {
    return false;
  }
  return toPosixRelative(skillDir, candidate) !== null;
}

function collectReferencePath(candidate: string, skillDir: string | null): string | null {
  if (skillDir === null) {
    return null;
  }
  const relative = toPosixRelative(skillDir, candidate);
  if (relative === null) {
    return null;
  }
  const normalized = normalizePathForComparison(relative);
  return normalized.startsWith("references/") ? normalized : null;
}

/**
 * Extracts `references/x.md` or `scripts/x.sh` mentions from a shell command string.
 * Only counted when the skill under test is known, so unrelated repos cannot be attributed to it.
 */
function extractSkillRelativeMentions(
  command: string,
  skillDir: string | null,
  prefix: "references/" | "scripts/",
): string[] {
  if (skillDir === null) {
    return [];
  }
  const normalizedCommand = normalizePathForComparison(command);
  // Matches `references/x.md` plus the absolute `<skillDir>/references/x.md` form.
  const escapedPrefix = prefix.replace(/\//g, "\\/");
  const pattern = new RegExp(`(?:^|[\\s"'=([,;])((?:\\S*\\/)?${escapedPrefix}[^\\s"',;)]+)`, "g");
  const mentions: string[] = [];
  for (const match of normalizedCommand.matchAll(pattern)) {
    const candidate = match[1];
    if (candidate === undefined) {
      continue;
    }
    const prefixIndex = candidate.indexOf(prefix);
    if (prefixIndex < 0) {
      continue;
    }
    mentions.push(candidate.slice(prefixIndex));
  }
  return mentions;
}

/**
 * Parses the `stream-json` JSONL emitted by `claude -p` into a normalized trigger trace,
 * tool results, and token usage. Malformed lines are skipped rather than failing the run.
 */
export function parseClaudeStreamJsonl(
  jsonl: string,
  context: ParseContext,
): ParsedStreamJsonl {
  const textParts: string[] = [];
  const pendingCalls: PendingToolCall[] = [];
  const completedCalls: ToolCallResult[] = [];
  const referencesRead = new Set<string>();
  const scriptsRun = new Set<string>();
  let activated = false;
  let activationEvidence: ActivationEvidence | null = null;
  let finalResultText: string | null = null;
  let modelUsed: string | null = null;
  let inputTokens = 0;
  let outputTokens = 0;
  let costUsd: number | null = null;

  const registerActivation = (evidence: ActivationEvidence): void => {
    activated = true;
    activationEvidence ??= evidence;
  };

  const handleToolUse = (block: Readonly<Record<string, unknown>>): void => {
    const tool = readStringField(block, ["name", "tool_name", "toolName"]);
    if (tool === null) {
      return;
    }
    const rawInput = block["input"];
    const input = isRecord(rawInput) ? rawInput : {};
    const id = readStringField(block, ["id", "tool_use_id", "toolUseId"]) ?? `call-${pendingCalls.length}`;

    pendingCalls.push({ id, tool, input, output: "" });

    if (SKILL_TOOL_NAMES.has(tool)) {
      const requested = extractSkillName(input);
      if (
        context.skillName === null ||
        requested === null ||
        normalizePathForComparison(requested) === normalizePathForComparison(context.skillName)
      ) {
        registerActivation("skill-tool");
      }
    }

    const toolPath = extractToolPath(input);
    if (toolPath !== null && READ_TOOL_NAMES.has(tool)) {
      const normalized = normalizePathForComparison(toolPath);
      if (isUnderSkillDir(toolPath, context.skillDir) && normalized.endsWith("/SKILL.md")) {
        registerActivation("read-skill-md");
      }
      const reference = collectReferencePath(toolPath, context.skillDir);
      if (reference !== null) {
        referencesRead.add(reference);
      }
    }

    const command = extractCommand(input);
    if (command !== null && SHELL_TOOL_NAMES.has(tool)) {
      const normalized = normalizePathForComparison(command);
      if (normalized.includes("SKILL.md")) {
        registerActivation("read-skill-md");
      }
      for (const mention of extractSkillRelativeMentions(command, context.skillDir, "references/")) {
        referencesRead.add(mention);
      }
      for (const mention of extractSkillRelativeMentions(command, context.skillDir, "scripts/")) {
        scriptsRun.add(mention);
      }
      // A shell command may also reference the skill by absolute path.
      if (context.skillDir !== null) {
        const skillPath = normalizePathForComparison(context.skillDir);
        if (normalized.includes(`${skillPath}/references/`)) {
          const after = normalized.slice(normalized.indexOf(`${skillPath}/references/`));
          const candidate = after.split(/[\s"']/)[0];
          if (candidate !== undefined) {
            referencesRead.add(candidate.slice(skillPath.length + 1));
          }
        }
        if (normalized.includes(`${skillPath}/scripts/`)) {
          const after = normalized.slice(normalized.indexOf(`${skillPath}/scripts/`));
          const candidate = after.split(/[\s"']/)[0];
          if (candidate !== undefined) {
            scriptsRun.add(candidate.slice(skillPath.length + 1));
          }
        }
      }
    }
  };

  const handleToolResult = (block: Readonly<Record<string, unknown>>): void => {
    const id = readStringField(block, ["tool_use_id", "toolUseId", "id"]);
    const output = stringifyOutput(block["content"] ?? block["output"] ?? "");
    const target = pendingCalls.find((call) => call.id === id && call.output === "");
    if (target !== undefined) {
      target.output = output;
    } else {
      pendingCalls.push({ id: id ?? "unknown", tool: "unknown", input: {}, output });
    }
  };

  const handleContentBlocks = (content: unknown): void => {
    if (!Array.isArray(content)) {
      return;
    }
    for (const block of content) {
      if (!isRecord(block)) {
        continue;
      }
      const type = typeof block["type"] === "string" ? block["type"] : "";
      if (type === "text") {
        const text = typeof block["text"] === "string" ? block["text"] : "";
        if (text.length > 0) {
          textParts.push(text);
        }
        continue;
      }
      if (type === "tool_use") {
        handleToolUse(block);
        continue;
      }
      if (type === "tool_result") {
        handleToolResult(block);
      }
    }
  };

  for (const rawLine of jsonl.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0) {
      continue;
    }
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(event)) {
      continue;
    }

    const type = typeof event["type"] === "string" ? event["type"] : "";
    const topLevelToolUse = type === "tool_use" || (type.length === 0 && "name" in event && "input" in event);
    if (topLevelToolUse) {
      handleToolUse(event);
      continue;
    }
    if (type === "tool_result") {
      handleToolResult(event);
      continue;
    }

    const message = isRecord(event["message"]) ? event["message"] : null;
    if (message !== null) {
      const model = readStringField(message, ["model"]);
      if (model !== null) {
        modelUsed = model;
      }
      handleContentBlocks(message["content"]);
    }

    if (type === "result") {
      const resultText = event["result"];
      if (typeof resultText === "string" && resultText.length > 0) {
        finalResultText = resultText;
      }
      const usage = isRecord(event["usage"]) ? event["usage"] : null;
      if (usage !== null) {
        const input = usage["input_tokens"] ?? usage["prompt_tokens"] ?? usage["input"];
        const output = usage["output_tokens"] ?? usage["completion_tokens"] ?? usage["output"];
        if (typeof input === "number") {
          inputTokens = input;
        }
        if (typeof output === "number") {
          outputTokens = output;
        }
      }
      const totalCost = event["total_cost_usd"] ?? event["cost_usd"] ?? event["cost"];
      if (typeof totalCost === "number") {
        costUsd = totalCost;
      }
      const resultModel = readStringField(event, ["model"]);
      if (resultModel !== null) {
        modelUsed = resultModel;
      }
    }
  }

  for (const call of pendingCalls) {
    completedCalls.push({ tool: call.tool, input: call.input, output: call.output });
  }

  const trace: TriggerTrace = {
    schema_version: ARTIFACT_SCHEMA_VERSION,
    caseId: context.caseId,
    arm: context.arm,
    activated,
    activationEvidence,
    referencesRead: [...referencesRead].sort(),
    scriptsRun: [...scriptsRun].sort(),
  };

  const finalText =
    finalResultText ?? (textParts.length > 0 ? textParts.join("\n") : "");

  return {
    finalText,
    trace,
    toolResults: completedCalls,
    usage: { inputTokens, outputTokens, costUsd },
    modelUsed,
  };
}
