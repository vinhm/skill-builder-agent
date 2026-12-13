import { z } from "zod";

/** Version of every interaction artifact written by the interactive gateway. */
export const INTERACTION_SCHEMA_VERSION = "1.0" as const;

const SchemaVersion = z.literal(INTERACTION_SCHEMA_VERSION);

export const PlanSourceKindSchema = z.enum([
  "file",
  "directory",
  "markdown",
  "docx",
  "pdf",
  "code",
  "mcp",
]);
export type PlanSourceKind = z.infer<typeof PlanSourceKindSchema>;

export const PlanSourceSchema = z.object({
  uri: z.string().min(1),
  kind: PlanSourceKindSchema,
  exists: z.boolean(),
  warnings: z.array(z.string()),
});
export type PlanSource = z.infer<typeof PlanSourceSchema>;

export const PlanFlagsSchema = z.object({
  hitlReview: z.boolean(),
  autoApprove: z.boolean(),
  forceOverwrite: z.boolean(),
  allowScripts: z.boolean(),
});
export type PlanFlags = z.infer<typeof PlanFlagsSchema>;

export const PlanStageSchema = z.object({
  id: z.string().min(1),
  artifacts: z.array(z.string()),
});
export type PlanStage = z.infer<typeof PlanStageSchema>;

export const PlanImpactSchema = z.object({
  allowedTools: z.array(z.string()),
  estimatedAgentCalls: z.number().int().nonnegative(),
  estimatedCostUsd: z.number().nullable(),
  workspaceRoot: z.string(),
});
export type PlanImpact = z.infer<typeof PlanImpactSchema>;

export const InteractionPlanSchema = z.object({
  schema_version: SchemaVersion,
  planId: z.string().min(1),
  createdAt: z.string().min(1),
  ok: z.boolean(),
  skillName: z.string().min(1),
  flags: PlanFlagsSchema,
  sources: z.array(PlanSourceSchema),
  impact: PlanImpactSchema,
  stages: z.array(PlanStageSchema),
  questions: z.array(z.string()),
});
export type InteractionPlan = z.infer<typeof InteractionPlanSchema>;

export const InteractionDecisionsSchema = z.object({
  schema_version: SchemaVersion,
  planId: z.string().optional(),
  request: z.string().optional(),
  skillName: z.string().optional(),
  sources: z.array(z.string()).optional(),
  flags: z
    .object({
      hitlReview: z.boolean().optional(),
      autoApprove: z.boolean().optional(),
      forceOverwrite: z.boolean().optional(),
      allowScripts: z.boolean().optional(),
    })
    .optional(),
  answers: z.record(z.string(), z.string()).optional(),
  notes: z.string().optional(),
});
export type InteractionDecisions = z.infer<typeof InteractionDecisionsSchema>;

export const InteractionChangeSchema = z.object({
  at: z.string().min(1),
  field: z.string().min(1),
  from: z.string(),
  to: z.string(),
  note: z.string().optional(),
});
export type InteractionChange = z.infer<typeof InteractionChangeSchema>;

export const ConfirmationKindSchema = z.enum(["impact", "scripts", "hitl", "post-run"]);
export type ConfirmationKind = z.infer<typeof ConfirmationKindSchema>;

export const InteractionConfirmationSchema = z.object({
  at: z.string().min(1),
  kind: ConfirmationKindSchema,
  approved: z.boolean().nullable(),
  note: z.string().nullable(),
});
export type InteractionConfirmation = z.infer<typeof InteractionConfirmationSchema>;

export const PostRunDecisionSchema = z.enum([
  "approve",
  "reject",
  "hold",
  "publish",
  "rollback",
]);
export type PostRunDecision = z.infer<typeof PostRunDecisionSchema>;

export const InteractionPostRunSchema = z.object({
  decision: PostRunDecisionSchema,
  note: z.string().nullable(),
  actor: z.string(),
  at: z.string(),
});
export type InteractionPostRun = z.infer<typeof InteractionPostRunSchema>;

export const InteractionRecordSchema = z.object({
  schema_version: SchemaVersion,
  runId: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  request: z
    .object({
      text: z.string(),
      source: z.enum(["cli", "agent"]),
      at: z.string(),
    })
    .nullable(),
  plan: InteractionPlanSchema.nullable(),
  decisions: InteractionDecisionsSchema.nullable(),
  changes: z.array(InteractionChangeSchema),
  confirmations: z.array(InteractionConfirmationSchema),
  postRun: InteractionPostRunSchema.nullable(),
});
export type InteractionRecord = z.infer<typeof InteractionRecordSchema>;

/** Input the orchestrator/CLI hands to the interaction store at run start. */
export interface InteractionSeed {
  readonly request: InteractionRecord["request"];
  readonly plan: InteractionPlan | null;
  readonly decisions: InteractionDecisions | null;
  readonly changes: readonly InteractionChange[];
}
