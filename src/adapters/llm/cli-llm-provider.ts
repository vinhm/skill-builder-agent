import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z, type ZodType } from "zod";
import { createError } from "../../core/errors.js";
import type {
  LlmGenerateOptions,
  LlmProvider,
  LlmStructuredResult,
  PromptName,
  TokenUsage,
} from "../../core/ports/interfaces.js";
import { renderPrompt } from "../../core/prompts/registry.js";
import type { SecretRedactor } from "../../core/security/secret-redactor.js";
import { runProcess, type ProcessResult, type RunProcessOptions } from "../runtime/process-runner.js";

/** Injectable process runner, so tests never need the real `claude` CLI. */
export type RunProcessFn = (
  command: string,
  args: readonly string[],
  options: RunProcessOptions,
) => Promise<ProcessResult>;

export interface CliLlmProviderOptions {
  readonly redactor: SecretRedactor;
  readonly runProcessFn?: RunProcessFn;
  /** Executable name or absolute path; defaults to `claude`. */
  readonly command?: string;
  /** Wall-clock limit per attempt; defaults to 10 minutes. */
  readonly timeoutMs?: number;
  /** Root directory for the throwaway empty workspaces; defaults to `os.tmpdir()`. */
  readonly tmpRoot?: string;
  /** Maximum schema-retry rounds after the first attempt (design: 2). */
  readonly maxSchemaRetries?: number;
}

const DEFAULT_COMMAND = "claude";
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_MAX_SCHEMA_RETRIES = 2;
const WORKSPACE_PREFIX = "sba-llm-";

const EnvelopeSchema = z
  .object({
    result: z.string().optional(),
    usage: z
      .object({
        input_tokens: z.number().optional(),
        output_tokens: z.number().optional(),
      })
      .passthrough()
      .optional(),
    total_cost_usd: z.number().optional(),
    cost_usd: z.number().optional(),
    model: z.string().optional(),
  })
  .passthrough();

interface ExtractedJson {
  readonly value: unknown;
}

/**
 * Extracts the first balanced JSON object from model output, tolerating markdown fences
 * and prose around it.
 */
export function extractJsonObject(text: string): ExtractedJson | null {
  const firstBrace = text.indexOf("{");
  if (firstBrace < 0) {
    return null;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = firstBrace; index < text.length; index += 1) {
    const char = text[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === "{") {
      depth += 1;
      continue;
    }
    if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        const candidate = text.slice(firstBrace, index + 1);
        try {
          return { value: JSON.parse(candidate) as unknown };
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}

function readEnvelope(stdout: string): {
  readonly text: string;
  readonly usage: TokenUsage;
  readonly model: string | null;
} {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) {
    return { text: "", usage: { inputTokens: 0, outputTokens: 0, costUsd: null }, model: null };
  }

  let parsedEnvelope: z.infer<typeof EnvelopeSchema> | null = null;
  try {
    const parsed = EnvelopeSchema.safeParse(JSON.parse(trimmed) as unknown);
    if (parsed.success) {
      parsedEnvelope = parsed.data;
    }
  } catch {
    // Plain-text output: treat the whole stdout as the answer.
  }

  if (parsedEnvelope === null) {
    return { text: trimmed, usage: { inputTokens: 0, outputTokens: 0, costUsd: null }, model: null };
  }

  const usage: TokenUsage = {
    inputTokens: parsedEnvelope.usage?.input_tokens ?? 0,
    outputTokens: parsedEnvelope.usage?.output_tokens ?? 0,
    costUsd: parsedEnvelope.total_cost_usd ?? parsedEnvelope.cost_usd ?? null,
  };

  return {
    text: parsedEnvelope.result ?? trimmed,
    usage,
    model: parsedEnvelope.model ?? null,
  };
}

function describeZodIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `- ${issue.path.map(String).join(".") || "<root>"}: ${issue.message}`)
    .join("\n");
}

/**
 * `LlmProvider` backed by `claude -p` with no tools granted.
 * Each attempt runs in a throwaway empty directory, the rendered prompt is redacted
 * before it is piped through stdin, and schema violations are retried at most twice.
 */
export class CliLlmProvider implements LlmProvider {
  private readonly redactor: SecretRedactor;
  private readonly runProcessFn: RunProcessFn;
  private readonly command: string;
  private readonly timeoutMs: number;
  private readonly tmpRoot: string;
  private readonly maxSchemaRetries: number;

  constructor(options: CliLlmProviderOptions) {
    this.redactor = options.redactor;
    this.runProcessFn = options.runProcessFn ?? runProcess;
    this.command = options.command ?? DEFAULT_COMMAND;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.tmpRoot = options.tmpRoot ?? os.tmpdir();
    this.maxSchemaRetries = options.maxSchemaRetries ?? DEFAULT_MAX_SCHEMA_RETRIES;
  }

  async generateStructured<T>(
    promptName: PromptName,
    vars: Readonly<Record<string, string>>,
    schema: ZodType<T>,
    opts?: LlmGenerateOptions,
  ): Promise<LlmStructuredResult<T>> {
    const redactedVars: Record<string, string> = {};
    for (const [key, value] of Object.entries(vars)) {
      redactedVars[key] = (await this.redactor.redact(value)).sanitized;
    }
    const basePrompt = (await this.redactor.redact(renderPrompt(promptName, redactedVars))).sanitized;

    let prompt = basePrompt;
    let lastErrorDescription = "";

    for (let attempt = 0; attempt <= this.maxSchemaRetries; attempt += 1) {
      const workspace = await mkdtemp(path.join(this.tmpRoot, WORKSPACE_PREFIX));
      try {
        const args = ["-p", "--output-format", "json", "--tools", ""];
        if (opts?.model !== undefined && opts.model !== null && opts.model.length > 0) {
          args.push("--model", opts.model);
        }

        const result = await this.runProcessFn(this.command, args, {
          cwd: workspace,
          input: prompt,
          timeoutMs: opts?.timeoutMs ?? this.timeoutMs,
        });

        if (result.exitCode !== 0 && result.stdout.trim().length === 0) {
          throw createError(
            "INFRA_ERROR",
            `LLM provider "${promptName}" failed with exit code ${result.exitCode}: ${result.stderr.trim().slice(0, 500)}`,
            { context: { promptName, exitCode: result.exitCode, attempt } },
          );
        }

        const envelope = readEnvelope(result.stdout);
        const extracted = extractJsonObject(envelope.text);
        if (extracted === null) {
          lastErrorDescription = "Output did not contain a JSON object.";
        } else {
          const parsed = schema.safeParse(extracted.value);
          if (parsed.success) {
            return {
              data: parsed.data,
              usage: envelope.usage,
              modelUsed: envelope.model ?? opts?.model ?? this.command,
            };
          }
          lastErrorDescription = describeZodIssues(parsed.error);
        }
      } finally {
        await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
      }

      if (attempt < this.maxSchemaRetries) {
        prompt = `${basePrompt}\n\nYour previous answer was rejected. Fix these problems and return corrected JSON only:\n${lastErrorDescription}`;
      }
    }

    throw createError(
      "SCHEMA_MISMATCH",
      `LLM output for "${promptName}" failed schema validation after ${this.maxSchemaRetries + 1} attempt(s)`,
      {
        context: { promptName, maxAttempts: this.maxSchemaRetries + 1, lastError: lastErrorDescription },
      },
    );
  }
}

/**
 * Factory creating a `CliLlmProvider` implementing the `LlmProvider` port.
 */
export function createCliLlmProvider(options: CliLlmProviderOptions): LlmProvider {
  return new CliLlmProvider(options);
}
