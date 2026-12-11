import { z } from "zod";
import { SkillBuilderConfigSchema } from "../config/schema.js";

/**
 * Current artifact contract version required on every persisted run artifact.
 */
export const ARTIFACT_SCHEMA_VERSION = "1.0" as const;

const SchemaVersionSchema = z.literal(ARTIFACT_SCHEMA_VERSION);
const NonBlankString = z.string().regex(/\S/, "Must not be blank");
const SemVerSchema = z
  .string()
  .regex(
    /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-.]+)?(?:\+[0-9A-Za-z-.]+)?$/,
    "Must be a valid SemVer string",
  );

export const TokenUsageSchema = z.object({
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  costUsd: z.number().nonnegative().nullable(),
});

export type TokenUsageArtifact = z.infer<typeof TokenUsageSchema>;

// 1. RunManifestSchema (manifest.json)
export const RunStateSchema = z.enum([
  "RUNNING",
  "PAUSED_HITL",
  "PASSED",
  "FAILED",
  "BUDGET_EXCEEDED",
  "ABORTED",
]);

export type RunState = z.infer<typeof RunStateSchema>;

export const RunKindSchema = z.enum(["build", "eval"]);

export type RunKind = z.infer<typeof RunKindSchema>;

export const RunManifestSchema = z.object({
  schema_version: SchemaVersionSchema,
  runId: z
    .string()
    .regex(/^\d{8}-\d{6}-[0-9a-f]{6}$/, "runId must match YYYYMMDD-HHMMSS-<6 hex chars>"),
  kind: RunKindSchema,
  state: RunStateSchema,
  currentStage: NonBlankString,
  cliVersions: z.record(z.string(), z.string()),
  gitSha: z.string().nullable(),
  seed: z.number().int(),
  model: z.string().nullable(),
  skillCreatorVersion: z.string().nullable(),
  configSnapshot: SkillBuilderConfigSchema,
  reason: z.string().nullable(),
  holdoutEvalCount: z.number().int().min(0),
  createdAt: NonBlankString,
  updatedAt: NonBlankString,
});

export type RunManifest = z.infer<typeof RunManifestSchema>;

// 2. EvalSuiteSchema (04-eval.suite.yaml)
export const EvalCaseKindSchema = z.enum(["trigger-positive", "trigger-negative", "quality"]);
export type EvalCaseKind = z.infer<typeof EvalCaseKindSchema>;

export const EvalCaseSetSchema = z.enum(["optimization", "holdout"]);
export type EvalCaseSet = z.infer<typeof EvalCaseSetSchema>;

export const EvalCaseOriginSchema = z.enum(["generated", "user"]);
export type EvalCaseOrigin = z.infer<typeof EvalCaseOriginSchema>;

export const EvalCaseSchema = z.discriminatedUnion("kind", [
  z.object({
    id: NonBlankString,
    set: EvalCaseSetSchema,
    kind: z.literal("trigger-positive"),
    prompt: NonBlankString,
    rubric: NonBlankString.optional(),
    origin: EvalCaseOriginSchema,
  }),
  z.object({
    id: NonBlankString,
    set: EvalCaseSetSchema,
    kind: z.literal("trigger-negative"),
    prompt: NonBlankString,
    rubric: NonBlankString.optional(),
    origin: EvalCaseOriginSchema,
  }),
  z.object({
    id: NonBlankString,
    set: EvalCaseSetSchema,
    kind: z.literal("quality"),
    prompt: NonBlankString,
    rubric: NonBlankString,
    origin: EvalCaseOriginSchema,
  }),
]);

export type EvalCase = z.infer<typeof EvalCaseSchema>;

export const EvalSuiteSchema = z.object({
  schema_version: SchemaVersionSchema,
  seed: z.number().int(),
  cases: z.array(EvalCaseSchema),
});

export type EvalSuite = z.infer<typeof EvalSuiteSchema>;

// 3. TriggerTraceSchema (trigger-trace.json)
export const ActivationEvidenceSchema = z.enum(["skill-tool", "read-skill-md"]);
export type ActivationEvidence = z.infer<typeof ActivationEvidenceSchema>;

export const TriggerTraceSchema = z.object({
  schema_version: SchemaVersionSchema,
  caseId: NonBlankString,
  arm: z.enum(["with-skill", "no-skill"]),
  activated: z.boolean(),
  activationEvidence: ActivationEvidenceSchema.nullable(),
  referencesRead: z.array(z.string()),
  scriptsRun: z.array(z.string()),
});

export type TriggerTrace = z.infer<typeof TriggerTraceSchema>;

// 4. EvalReportSchema (iterations/iter-NN/eval.report.json & holdout.report.json)
export const EvalCaseResultSchema = z.object({
  caseId: NonBlankString,
  set: EvalCaseSetSchema,
  kind: EvalCaseKindSchema,
  origin: EvalCaseOriginSchema,
  activated: z.boolean(),
  qualityScore: z.number().min(0).max(1).nullable(),
  judgeReason: z.string().nullable().optional(),
  timedOut: z.boolean().optional(),
  infraError: z.boolean().optional(),
});

export type EvalCaseResult = z.infer<typeof EvalCaseResultSchema>;

export const UserCasesSummarySchema = z.object({
  count: z.number().int().min(0),
  triggerF1: z.number().min(0).max(1).nullable(),
  qualityWinRate: z.number().min(0).max(1).nullable(),
});

export type UserCasesSummary = z.infer<typeof UserCasesSummarySchema>;

export const EvalReportSchema = z.object({
  schema_version: SchemaVersionSchema,
  set: z.enum(["optimization", "holdout", "all"]),
  harnessVersion: NonBlankString,
  repeats: z
    .number()
    .int()
    .min(1)
    .refine((n) => n % 2 === 1, { message: "repeats must be odd" }),
  triggerPrecision: z.number().min(0).max(1),
  triggerRecall: z.number().min(0).max(1),
  triggerF1: z.number().min(0).max(1),
  qualityWinRate: z.number().min(0).max(1),
  score: z.number().min(0).max(1),
  passed: z.boolean(),
  onlyGeneratedTests: z.boolean(),
  userCasesSummary: UserCasesSummarySchema.nullable(),
  cases: z.array(EvalCaseResultSchema),
  tokenUsage: z.object({
    input: z.number().int().min(0),
    output: z.number().int().min(0),
  }),
  costUsd: z.number().nonnegative().nullable(),
});

export type EvalReport = z.infer<typeof EvalReportSchema>;

// 5. BaselineCacheSchema (baseline-cache.json — run-scoped)
export const BaselineCacheEntrySchema = z.object({
  finalText: z.string(),
  usage: TokenUsageSchema,
  cachedAt: NonBlankString,
});

export type BaselineCacheEntry = z.infer<typeof BaselineCacheEntrySchema>;

export const BaselineCacheSchema = z.object({
  schema_version: SchemaVersionSchema,
  modelId: z.string().nullable(),
  harnessVersion: z.string(),
  entries: z.record(z.string(), BaselineCacheEntrySchema),
});

export type BaselineCache = z.infer<typeof BaselineCacheSchema>;

// 6. MetricsSchema (metrics.json)
export const MetricsSchema = z.object({
  schema_version: SchemaVersionSchema,
  agentCalls: z.number().int().min(0),
  llmCalls: z.number().int().min(0),
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  costUsd: z.number().nonnegative().nullable(),
  totalDurationMs: z.number().nonnegative(),
  startedAt: NonBlankString,
  updatedAt: NonBlankString,
});

export type MetricsArtifact = z.infer<typeof MetricsSchema>;

// 7. Downstream artifact schemas (NormalizedSourceBundle, OptimizeHistory, SkillManifest, RegistryCache)
export const SourceProvenanceCallSchema = z.object({
  tool: NonBlankString,
  input: z.record(z.string(), z.unknown()),
});

export type SourceProvenanceCall = z.infer<typeof SourceProvenanceCallSchema>;

export const SourceProvenanceSchema = z.object({
  kind: z.enum(["file", "mcp"]),
  server: NonBlankString.optional(),
  calls: z.array(SourceProvenanceCallSchema).optional(),
});

export type SourceProvenance = z.infer<typeof SourceProvenanceSchema>;

export const NormalizedSourceItemSchema = z.object({
  id: NonBlankString,
  uri: NonBlankString,
  title: NonBlankString,
  markdown: z.string(),
  tokenCount: z.number().int().min(0),
  redactedCount: z.number().int().min(0),
  provenance: SourceProvenanceSchema,
});

export type NormalizedSourceItem = z.infer<typeof NormalizedSourceItemSchema>;

export const DroppedSourceItemSchema = z.object({
  uri: NonBlankString,
  reason: NonBlankString,
});

export type DroppedSourceItem = z.infer<typeof DroppedSourceItemSchema>;

export const NormalizedSourceBundleSchema = z.object({
  schema_version: SchemaVersionSchema,
  items: z.array(NormalizedSourceItemSchema),
  droppedItems: z.array(DroppedSourceItemSchema),
});

export type NormalizedSourceBundle = z.infer<typeof NormalizedSourceBundleSchema>;

export const OptimizeIterationEntrySchema = z.object({
  iteration: z.number().int().min(0),
  scoreOptimization: z.number().min(0).max(1),
  triggerF1: z.number().min(0).max(1),
  qualityWinRate: z.number().min(0).max(1),
  skillDir: NonBlankString,
  diffPath: NonBlankString.nullable(),
  reportPath: NonBlankString,
});

export type OptimizeIterationEntry = z.infer<typeof OptimizeIterationEntrySchema>;

export const HoldoutScoreRecordSchema = z.object({
  iteration: z.number().int().min(0),
  score: z.number().min(0).max(1),
  passed: z.boolean(),
  evaluatedAt: NonBlankString,
});

export type HoldoutScoreRecord = z.infer<typeof HoldoutScoreRecordSchema>;

export const OptimizeHistorySchema = z.object({
  schema_version: SchemaVersionSchema,
  iterations: z.array(OptimizeIterationEntrySchema),
  bestIteration: z.number().int().min(0),
  stoppedReason: z.enum(["passed", "max-iterations", "plateau", "budget-exceeded"]),
  holdoutEvalCount: z.number().int().min(0),
  holdoutScores: z.array(HoldoutScoreRecordSchema),
});

export type OptimizeHistory = z.infer<typeof OptimizeHistorySchema>;

export const SkillEvalSummarySchema = z.object({
  score: z.number().min(0).max(1),
  triggerF1: z.number().min(0).max(1),
  qualityWinRate: z.number().min(0).max(1),
  passed: z.boolean(),
  onlyGeneratedTests: z.boolean(),
});

export type SkillEvalSummary = z.infer<typeof SkillEvalSummarySchema>;

export const SkillHistoryEntrySchema = z.object({
  version: SemVerSchema,
  date: NonBlankString,
  score: z.number().min(0).max(1).nullable(),
  triggerF1: z.number().min(0).max(1).nullable().optional(),
  qualityWinRate: z.number().min(0).max(1).nullable().optional(),
  passed: z.boolean().nullable(),
  prNumber: z.number().int().positive().nullable(),
  note: z.string().optional(),
});

export type SkillHistoryEntry = z.infer<typeof SkillHistoryEntrySchema>;

export const SkillManifestSchema = z.object({
  schema_version: SchemaVersionSchema,
  skillName: NonBlankString,
  version: SemVerSchema,
  checksums: z.record(z.string(), z.string()),
  evalSummary: SkillEvalSummarySchema.nullable(),
  history: z.array(SkillHistoryEntrySchema),
});

export type SkillManifest = z.infer<typeof SkillManifestSchema>;

export const RegistryCacheEntrySchema = z.object({
  blobSha: NonBlankString,
  manifest: SkillManifestSchema,
});

export type RegistryCacheEntry = z.infer<typeof RegistryCacheEntrySchema>;

export const RegistryCacheSchema = z.object({
  schema_version: SchemaVersionSchema,
  repo: NonBlankString,
  branchSha: NonBlankString,
  manifests: z.record(z.string(), RegistryCacheEntrySchema),
});

export type RegistryCache = z.infer<typeof RegistryCacheSchema>;
