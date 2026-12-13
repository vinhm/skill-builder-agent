import type { ZodType } from "zod";
import type { PromptName } from "../prompts/registry.js";
import type {
  DroppedSourceItem,
  EvalReport,
  EvalSuite,
  NormalizedSourceItem,
  RegistryCache,
  SkillManifest,
  TriggerTrace,
} from "../schemas/artifacts.js";

export type { PromptName };

/**
 * Result of an adapter or dependency preflight readiness check.
 */
export interface PreflightStatus {
  readonly ok: boolean;
  readonly problems: readonly string[];
}

/**
 * Token and cost accounting returned by LLM providers and agent runners.
 */
export interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly costUsd: number | null;
}

/**
 * Byte/character span of a detected secret finding returned by a `SecretScanner`.
 */
export interface SecretFinding {
  readonly ruleId: string;
  readonly startIndex: number;
  readonly endIndex: number;
}

/**
 * Hexagonal port for secret detection adapters (e.g., Secretlint).
 */
export interface SecretScanner {
  scan(text: string): Promise<readonly SecretFinding[]>;
}

/**
 * Per-call options for structured LLM generation, including model override.
 */
export interface LlmGenerateOptions {
  readonly model?: string;
  readonly timeoutMs?: number;
}

/**
 * Structured response envelope returned by `LlmProvider.generateStructured`.
 */
export interface LlmStructuredResult<T> {
  readonly data: T;
  readonly usage: TokenUsage;
  readonly modelUsed: string;
}

/**
 * Hexagonal port for schema-validated structured LLM generation.
 */
export interface LlmProvider {
  generateStructured<T>(
    promptName: PromptName,
    vars: Readonly<Record<string, string>>,
    schema: ZodType<T>,
    opts?: LlmGenerateOptions,
  ): Promise<LlmStructuredResult<T>>;
}

/**
 * Execution inputs for running a single prompt via an `AgentRunnerAdapter`.
 */
export interface RunnerInput {
  readonly caseId: string;
  readonly arm: "with-skill" | "no-skill";
  readonly prompt: string;
  readonly skillDir: string | null;
  readonly allowedTools: readonly string[];
  readonly timeoutMs: number;
  readonly model?: string;
  /** Caller-managed workspace directory (e.g. `SkillCreatorAuthor`). When set, skips creating/deleting a temporary `CleanRoomWorkspace`. */
  readonly workspaceDir?: string;
  /** Additional CLI flags (e.g. flags blocking access to `.skillbuilder/**`). */
  readonly extraArgs?: readonly string[];
}

/**
 * Recorded tool invocation and output emitted during an agent runner execution.
 */
export interface ToolCallResult {
  readonly tool: string;
  readonly input: Readonly<Record<string, unknown>>;
  readonly output: string;
}

/**
 * Normalized result produced by `AgentRunnerAdapter.runPrompt`.
 */
export interface RunnerOutput {
  readonly finalText: string;
  readonly trace: TriggerTrace;
  readonly toolResults: readonly ToolCallResult[];
  readonly usage: TokenUsage;
  readonly transcriptJsonl: string;
  readonly timedOut: boolean;
  readonly modelUsed: string | null;
}

/**
 * Hexagonal port for executing agent prompts in isolated environments (e.g., `claude -p`).
 */
export interface AgentRunnerAdapter {
  readonly name: string;
  preflight(): Promise<PreflightStatus>;
  runPrompt(input: RunnerInput): Promise<RunnerOutput>;
}

/**
 * Configuration options for running an evaluation suite through `EvalEngine`.
 */
export interface EvalRunOptions {
  readonly runId: string;
  readonly set: "optimization" | "holdout" | "all";
  readonly repeats: number;
  readonly concurrency: number;
  readonly seed: number;
  readonly model?: string;
  readonly judgeModel?: string;
  readonly passThreshold: number;
  readonly allowedToolsWithSkill: readonly string[];
  readonly allowedToolsNoSkill: readonly string[];
  readonly timeoutMs: number;
}

/**
 * Aggregated outputs produced by `EvalEngine.runSuite`.
 */
export interface EvalRunOutput {
  readonly report: EvalReport;
  readonly traces: readonly TriggerTrace[];
  readonly transcripts: Readonly<Record<string, string>>;
  readonly infraErrorCount: number;
  readonly totalCaseCount: number;
}

/**
 * Hexagonal port for running evaluation matrices and pairwise quality judging.
 */
export interface EvalEngine {
  runSuite(
    skillDir: string,
    suite: EvalSuite,
    runner: AgentRunnerAdapter,
    llm: LlmProvider,
    opts: EvalRunOptions,
  ): Promise<EvalRunOutput>;
}

/**
 * Result of normalizing a source URI into Markdown items and dropped-item diagnostics.
 */
export interface IngestResult {
  readonly items: readonly NormalizedSourceItem[];
  readonly droppedItems: readonly DroppedSourceItem[];
}

/**
 * Hexagonal port for ingesting source material (local files, docs, MCP servers, etc.).
 */
export interface SourceConnector {
  canHandle(uri: string): boolean;
  ingest(uri: string, options: { readonly maxInputTokens: number }): Promise<IngestResult>;
  preflight(): Promise<PreflightStatus>;
}

/**
 * Pre-execution impact summary presented to the user before running high-impact or script-enabled stages.
 */
export interface ImpactSummary {
  readonly allowedTools: readonly string[];
  readonly scriptFiles: readonly { readonly path: string; readonly aiGenerated: boolean }[];
  readonly workspaceRoot: string;
  readonly estimatedAgentCalls: number;
  readonly estimatedCostUsd: number | null;
}

/**
 * Hexagonal port for obtaining user confirmation (CLI prompt, non-interactive auto-policy, or UI).
 */
export interface ImpactConfirmer {
  confirm(summary: ImpactSummary): Promise<boolean>;
}

/**
 * Hexagonal port for drafting and revising skill directories (e.g., `skill-creator` or LLM fallback).
 */
export interface SkillAuthor {
  readonly skillCreatorVersion?: string | null;
  draft(input: {
    readonly workspaceDir: string;
    readonly targetSkillDir: string;
    readonly skillName?: string;
  }): Promise<{ readonly skillDir: string; readonly usage: TokenUsage }>;
  revise(input: {
    readonly workspaceDir: string;
    readonly skillDir: string;
    readonly failureTracesDir: string;
  }): Promise<{ readonly skillDir: string; readonly diff: string; readonly usage: TokenUsage }>;
}

/**
 * Hexagonal port for fetching and publishing skills to a remote distribution registry via PRs.
 */
export interface SkillRegistry {
  fetchIndex(cache: RegistryCache | null): Promise<RegistryCache>;
  publishViaPr(input: {
    readonly skillDir: string;
    readonly manifest: SkillManifest;
    readonly evalReport: EvalReport;
    readonly designDocMarkdown: string;
    readonly bump: "patch" | "minor" | "major";
    readonly holdoutEvalCount?: number;
    readonly previousHoldoutScores?: ReadonlyArray<{
      readonly version: string;
      readonly score: number;
    }>;
    readonly scriptFiles?: readonly string[];
    readonly provenanceSources?: readonly string[];
  }): Promise<{ readonly prUrl: string; readonly version: string }>;
  rollbackViaPr(
    skillName: string,
    targetVersion: string,
  ): Promise<{
    readonly prUrl: string;
    readonly newVersion: string;
  }>;
}

/**
 * Discriminator for unified pipeline progress events consumed by CLI and future UI surfaces.
 */
export type PipelineEventType =
  | "stage-started"
  | "stage-finished"
  | "case-finished"
  | "iteration-finished"
  | "confirm-required"
  | "paused-hitl"
  | "interaction-recorded"
  | "interaction-decided";

/**
 * Unified progress event emitted by pipeline orchestrators and evaluation stages.
 */
export interface PipelineEvent {
  readonly type: PipelineEventType;
  readonly runId: string;
  readonly stage?: string;
  readonly caseId?: string;
  readonly iteration?: number;
  readonly score?: number;
  readonly timestamp: string;
}
