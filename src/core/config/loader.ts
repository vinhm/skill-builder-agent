import { readFile } from "node:fs/promises";
import path from "node:path";
import type { z } from "zod";
import { createError } from "../errors.js";
import { SkillBuilderConfigSchema, type SkillBuilderConfig } from "./schema.js";

/**
 * Recursive partial type used for CLI configuration overrides.
 */
export type PartialDeep<T> = {
  [K in keyof T]?: T[K] extends ReadonlyArray<infer U>
    ? ReadonlyArray<U>
    : T[K] extends Record<string, unknown>
      ? PartialDeep<T[K]>
      : T[K];
};

export interface LoadConfigOptions {
  readonly cwd: string;
  readonly cliOverrides?: PartialDeep<SkillBuilderConfig>;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

const CONFIG_FILENAME = "skillbuilder.config.json";

const SECRET_TOKEN_PATTERNS: readonly RegExp[] = [
  /\bghp_[A-Za-z0-9]{10,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{10,}\b/g,
  /\bgh[ousr]_[A-Za-z0-9]{10,}\b/g,
  /\bsk-ant-[A-Za-z0-9_-]{8,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bsecret_[A-Za-z0-9]{10,}\b/g,
  /\bntn_[A-Za-z0-9]{10,}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepMergeObjects(
  base: Record<string, unknown>,
  override: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [key, overrideValue] of Object.entries(override)) {
    if (overrideValue === undefined) {
      continue;
    }
    const baseValue = result[key];
    if (isPlainObject(baseValue) && isPlainObject(overrideValue)) {
      result[key] = deepMergeObjects(baseValue, overrideValue);
    } else {
      result[key] = overrideValue;
    }
  }
  return result;
}

function formatZodIssueKey(issue: z.core.$ZodIssue): string {
  const pathSegments = issue.path.map((segment) => String(segment));
  if (issue.code === "unrecognized_keys" && issue.keys.length > 0) {
    const firstKey = issue.keys[0];
    if (firstKey !== undefined) {
      pathSegments.push(firstKey);
    }
  }
  return pathSegments.length > 0 ? pathSegments.join(".") : "<root>";
}

function redactSecretTokens(value: string): string {
  let sanitized = value;
  for (const pattern of SECRET_TOKEN_PATTERNS) {
    sanitized = sanitized.replace(pattern, "[REDACTED]");
  }
  return sanitized;
}

function stripUrlCredentials(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username !== "" || parsed.password !== "") {
      parsed.username = "";
      parsed.password = "";
      return redactSecretTokens(parsed.toString());
    }
  } catch {
    // Preserve non-URL values and still run token redaction below.
  }
  return redactSecretTokens(rawUrl);
}

function sanitizeOptionalString(value: string | null): string | null {
  return value === null ? null : redactSecretTokens(value);
}

async function readConfigFile(
  configPath: string,
): Promise<{ readonly data: Record<string, unknown>; readonly exists: boolean }> {
  let rawText: string;
  try {
    rawText = await readFile(configPath, "utf8");
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { readonly code?: unknown }).code === "ENOENT"
    ) {
      return { data: {}, exists: false };
    }
    throw createError("CONFIG_INVALID", `Failed to read config file at ${configPath}`, {
      filePath: configPath,
      cause: error,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    throw createError("CONFIG_INVALID", `Invalid JSON in config file at ${configPath}`, {
      filePath: configPath,
      cause: error,
    });
  }

  if (!isPlainObject(parsed)) {
    throw createError(
      "CONFIG_INVALID",
      `Config file at ${configPath} must contain a JSON object`,
      {
        filePath: configPath,
      },
    );
  }

  return { data: parsed, exists: true };
}

/**
 * Loads configuration using strict precedence:
 * `cliOverrides` > `env.GITHUB_API_URL` > `skillbuilder.config.json` > defaults.
 * Environment variables prefixed with `SKILLBUILDER_*` are intentionally ignored.
 */
export async function loadConfig(options: LoadConfigOptions): Promise<SkillBuilderConfig> {
  const configPath = path.join(options.cwd, CONFIG_FILENAME);
  const { data: fileConfig, exists: fileExists } = await readConfigFile(configPath);

  const envSource = options.env ?? process.env;
  const githubApiUrl = envSource["GITHUB_API_URL"];
  const envLayer: Record<string, unknown> =
    typeof githubApiUrl === "string" && githubApiUrl.trim().length > 0
      ? { github: { apiUrl: githubApiUrl } }
      : {};

  const cliLayer: Record<string, unknown> = isPlainObject(options.cliOverrides)
    ? options.cliOverrides
    : {};

  const mergedAfterEnv = deepMergeObjects(fileConfig, envLayer);
  const merged = deepMergeObjects(mergedAfterEnv, cliLayer);

  const parsed = SkillBuilderConfigSchema.safeParse(merged);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const configKey = firstIssue !== undefined ? formatZodIssueKey(firstIssue) : "<root>";
    const issueMessage = firstIssue !== undefined ? firstIssue.message : "Invalid configuration";
    throw createError("CONFIG_INVALID", `Invalid configuration for "${configKey}": ${issueMessage}`, {
      configKey,
      ...(fileExists ? { filePath: configPath } : {}),
      context: {
        issues: parsed.error.issues.map((issue) => ({
          key: formatZodIssueKey(issue),
          message: issue.message,
        })),
      },
    });
  }

  return parsed.data;
}

/**
 * Returns a deep-cloned, secret-free configuration snapshot safe to persist in `manifest.json`.
 * Only schema-defined fields are retained; URL credentials and token patterns are stripped.
 */
export function sanitizeConfigSnapshot(config: SkillBuilderConfig): SkillBuilderConfig {
  const allowedReadTools: Record<string, string[]> = {};
  for (const [server, tools] of Object.entries(config.mcp.allowedReadTools)) {
    allowedReadTools[redactSecretTokens(server)] = tools.map((tool) => redactSecretTokens(tool));
  }

  return {
    design: {
      allowScriptGeneration: config.design.allowScriptGeneration,
    },
    skillCreator: {
      path: sanitizeOptionalString(config.skillCreator.path),
      allowScripts: config.skillCreator.allowScripts,
    },
    optimize: {
      maxIterations: config.optimize.maxIterations,
    },
    budget: {
      maxAgentCalls: config.budget.maxAgentCalls,
      maxCostUsd: config.budget.maxCostUsd,
      maxTokens: config.budget.maxTokens,
      maxMinutes: config.budget.maxMinutes,
    },
    scoring: {
      passThreshold: config.scoring.passThreshold,
    },
    eval: {
      positiveCases: config.eval.positiveCases,
      negativeCases: config.eval.negativeCases,
      qualityCases: config.eval.qualityCases,
      holdoutRatio: config.eval.holdoutRatio,
      repeats: config.eval.repeats,
      concurrency: config.eval.concurrency,
      seed: config.eval.seed,
    },
    ingest: {
      maxTokensPerSource: config.ingest.maxTokensPerSource,
      maxTotalTokens: config.ingest.maxTotalTokens,
    },
    execution: {
      toolAllowlist: config.execution.toolAllowlist.map((tool) => redactSecretTokens(tool)),
      requireConfirm: config.execution.requireConfirm,
      timeoutMs: config.execution.timeoutMs,
    },
    runner: {
      model: sanitizeOptionalString(config.runner.model),
      judgeModel: sanitizeOptionalString(config.runner.judgeModel),
    },
    mcp: {
      allowedReadTools,
    },
    github: {
      apiUrl: stripUrlCredentials(config.github.apiUrl),
      registryRepo: sanitizeOptionalString(config.github.registryRepo),
      defaultBranch: sanitizeOptionalString(config.github.defaultBranch),
    },
  };
}
