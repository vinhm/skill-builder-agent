/**
 * Public entry point for the headless core: `skillbuilder/core`.
 * The core never imports adapters, the CLI, or infrastructure packages.
 */
export { SkillBuilderError, createError, isSkillBuilderError } from "./errors.js";
export type { ErrorKind, SkillBuilderErrorDetails } from "./errors.js";

export {
  FIXED_QUALITY_FLOOR,
  FIXED_OPTIMIZE_CONSTANTS,
  FIXED_SCORING_WEIGHTS,
  SkillBuilderConfigSchema,
} from "./config/schema.js";
export type { SkillBuilderConfig } from "./config/schema.js";
export { loadConfig, sanitizeConfigSnapshot } from "./config/loader.js";
export type { LoadConfigOptions, PartialDeep } from "./config/loader.js";

export * from "./schemas/artifacts.js";
export * from "./schemas/llm-outputs.js";

export type {
  AgentRunnerAdapter,
  EvalEngine,
  EvalRunOptions,
  EvalRunOutput,
  ImpactConfirmer,
  ImpactSummary,
  IngestResult,
  LlmGenerateOptions,
  LlmProvider,
  LlmStructuredResult,
  PipelineEvent,
  PipelineEventType,
  PreflightStatus,
  RunnerInput,
  RunnerOutput,
  SecretFinding,
  SecretScanner,
  SkillAuthor,
  SkillRegistry,
  TokenUsage,
  ToolCallResult,
} from "./ports/interfaces.js";

export { createPrng, mulberry32, shuffleWithSeed } from "./utils/prng.js";
export type { Prng } from "./utils/prng.js";

export { PROMPTS, getRequiredPromptVars, renderPrompt } from "./prompts/registry.js";
export type { PromptName } from "./prompts/registry.js";

export {
  CUSTOM_SECRET_RULES,
  DefaultSecretRedactor,
  assertNoSecrets,
  createSecretRedactor,
  redactSecrets,
} from "./security/secret-redactor.js";
export type { CustomSecretRule, RedactResult, SecretRedactor } from "./security/secret-redactor.js";

export { StateStore } from "./pipeline/state-store.js";
export type { CreateRunInput, LockFileInfo } from "./pipeline/state-store.js";

export { BudgetTracker } from "./pipeline/budget-tracker.js";
export type { BudgetCallType, BudgetLimits, BudgetTrackerOptions } from "./pipeline/budget-tracker.js";

export { computeEvalReport } from "./scoring/scorer.js";
export type { ScoreInput } from "./scoring/scorer.js";

export { runTestGenStage, splitSuiteCases } from "./stages/test-gen.js";
export type { SplitSuiteCasesOptions, TestGenDeps, TestGenInput } from "./stages/test-gen.js";

export { TriggerTraceBundleSchema, isInfraErrorThresholdExceeded, runEvalStage } from "./stages/eval.js";
export type { EvalStageDeps, EvalStageInput, TriggerTraceBundle } from "./stages/eval.js";

export { validateSkillDir } from "./package/agentskills-validator.js";
export type {
  ValidateSkillOptions,
  ValidationIssue,
  ValidationResult,
  ValidationSeverity,
} from "./package/agentskills-validator.js";

export { runDesignStage } from "./stages/design.js";
export type { DesignStageDeps, DesignStageInput, DesignStageResult } from "./stages/design.js";

export { OPTIMIZE_ARTIFACTS, runOptimizeStage, sanitizeRevisionEdits } from "./stages/optimize.js";
export type {
  OptimizeStageDeps,
  OptimizeStageInput,
  OptimizeStageResult,
  SanitizeRevisionResult,
} from "./stages/optimize.js";

export { snapshotDirectory, unifiedDirectoryDiff } from "./utils/unified-diff.js";
export type { DirectorySnapshot } from "./utils/unified-diff.js";

export {
  SYSTEM_PROMPT_RESERVE_TOKENS,
  budgetSources,
  estimateTokens,
  truncateToTokenBudget,
} from "./utils/chunker.js";
export type { BudgetSourcesOptions, BudgetedSourcesResult } from "./utils/chunker.js";

export { runIngestStage, toSourceFileName } from "./stages/ingest.js";
export type { IngestStageDeps, IngestStageInput } from "./stages/ingest.js";

export { generateSkillDesignDoc } from "./package/skill-design-doc.js";
export type { SkillDesignDocResult } from "./package/skill-design-doc.js";

export { runPackageStage } from "./stages/package.js";
export type { PackageStageDeps, PackageStageInput, PackageStageResult } from "./stages/package.js";

export { PipelineOrchestrator } from "./pipeline/orchestrator.js";
export type {
  BuildRunOptions,
  EvalCommandOptions,
  OrchestratorDeps,
  PipelineEventListener,
  RedactorFactory,
  ResumeRunOptions,
  RunResult,
} from "./pipeline/orchestrator.js";

export {
  INTERACTION_SCHEMA_VERSION,
  InteractionDecisionsSchema,
  InteractionPlanSchema,
  InteractionRecordSchema,
  ConfirmationKindSchema,
  PostRunDecisionSchema,
} from "./interaction/types.js";
export type {
  ConfirmationKind,
  InteractionChange,
  InteractionConfirmation,
  InteractionDecisions,
  InteractionPlan,
  InteractionPostRun,
  InteractionRecord,
  InteractionSeed,
  PlanFlags,
  PlanImpact,
  PlanSource,
  PlanSourceKind,
  PlanStage,
  PostRunDecision,
} from "./interaction/types.js";

export { buildInteractionPlan } from "./interaction/planner.js";
export type { PlanInput } from "./interaction/planner.js";

export { loadDecisions, mergeDecisions } from "./interaction/decisions.js";
export type {
  EffectiveBuildFlags,
  MergedDecisions,
  MergeDecisionsOptions,
  PartialBuildFlags,
} from "./interaction/decisions.js";

export { InteractionStore } from "./interaction/record.js";

export type { InteractionInput } from "./pipeline/orchestrator.js";

export {
  PORTAL_SCHEMA_VERSION,
  PortalMetadataStore,
  PortalSkillMetadataSchema,
} from "./portal/metadata.js";
export type { PortalSkillMetadata, PortalSkillMetadataInput } from "./portal/metadata.js";

export {
  PORTAL_DOC_FILES,
  generatePortalDocs,
  listSkillFilesSafely,
  readPortalDocsFromRun,
  writePortalDocsToRun,
} from "./portal/docs.js";
export type { PortalDocs } from "./portal/docs.js";
