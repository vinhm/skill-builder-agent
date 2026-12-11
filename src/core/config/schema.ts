import { z } from "zod";

/**
 * Fixed scoring weights for `score = 0.5 * triggerF1 + 0.5 * qualityWinRate`.
 */
export const FIXED_SCORING_WEIGHTS = {
  triggerF1: 0.5,
  qualityWinRate: 0.5,
} as const;

/**
 * Fixed anti-overfit optimization stopping constants.
 */
export const FIXED_OPTIMIZE_CONSTANTS = {
  plateauWindow: 2,
  minDelta: 0.02,
} as const;

/**
 * Minimum `qualityWinRate` required on holdout evaluation to pass.
 */
export const FIXED_QUALITY_FLOOR = 0.6 as const;

export const DesignConfigSchema = z.strictObject({
  allowScriptGeneration: z.boolean().default(false),
});

export const SkillCreatorConfigSchema = z.strictObject({
  path: z.string().min(1).nullable().default(null),
  allowScripts: z.boolean().default(false),
});

export const OptimizeConfigSchema = z.strictObject({
  maxIterations: z.number().int().min(0).default(5),
});

export const BudgetConfigSchema = z.strictObject({
  maxAgentCalls: z.number().int().min(1).default(100),
  maxCostUsd: z.number().positive().nullable().default(null),
  maxTokens: z.number().int().min(1).nullable().default(null),
  maxMinutes: z.number().int().min(1).default(30),
});

export const ScoringConfigSchema = z.strictObject({
  passThreshold: z.number().min(0).max(1).default(0.7),
});

export const EvalConfigSchema = z.strictObject({
  positiveCases: z.number().int().min(1).default(12),
  negativeCases: z.number().int().min(1).default(12),
  qualityCases: z.number().int().min(1).default(8),
  holdoutRatio: z.number().gt(0).lt(1).default(0.7),
  repeats: z
    .number()
    .int()
    .min(1)
    .refine((n) => n % 2 === 1, { message: "repeats must be odd" })
    .default(1),
  concurrency: z.number().int().min(1).default(2),
  seed: z.number().int().default(42),
});

export const IngestConfigSchema = z.strictObject({
  maxTokensPerSource: z.number().int().min(1).default(50000),
  maxTotalTokens: z.number().int().min(1).default(150000),
});

export const ExecutionConfigSchema = z.strictObject({
  toolAllowlist: z
    .array(z.string().min(1))
    .default(() => ["Skill", "Read", "Glob", "Grep"]),
  requireConfirm: z.boolean().default(true),
  timeoutMs: z.number().int().min(1).default(600000),
});

export const RunnerConfigSchema = z.strictObject({
  model: z.string().min(1).nullable().default(null),
  judgeModel: z.string().min(1).nullable().default(null),
});

export const McpConfigSchema = z.strictObject({
  allowedReadTools: z
    .record(z.string().min(1), z.array(z.string().min(1)))
    .default(() => ({})),
});

export const GitHubConfigSchema = z.strictObject({
  apiUrl: z.string().url().default("https://api.github.com"),
  registryRepo: z
    .string()
    .regex(/^[^/\s]+\/[^/\s]+$/, "registryRepo must be owner/repo")
    .nullable()
    .default(null),
  defaultBranch: z.string().min(1).nullable().default(null),
});

/**
 * Validated configuration schema for SkillBuilderAgent (`skillbuilder.config.json`).
 * Unknown/secret keys and unbounded loop settings are rejected.
 */
export const SkillBuilderConfigSchema = z.strictObject({
  design: DesignConfigSchema.prefault({}),
  skillCreator: SkillCreatorConfigSchema.prefault({}),
  optimize: OptimizeConfigSchema.prefault({}),
  budget: BudgetConfigSchema.prefault({}),
  scoring: ScoringConfigSchema.prefault({}),
  eval: EvalConfigSchema.prefault({}),
  ingest: IngestConfigSchema.prefault({}),
  execution: ExecutionConfigSchema.prefault({}),
  runner: RunnerConfigSchema.prefault({}),
  mcp: McpConfigSchema.prefault({}),
  github: GitHubConfigSchema.prefault({}),
});

export type SkillBuilderConfig = z.infer<typeof SkillBuilderConfigSchema>;
