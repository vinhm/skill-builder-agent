---
depends_on: [requirements.md]
id: interactive-gateway
type: module-design
title: "interactive-gateway — conversational gateway for Claude Code"
status: draft
parent: skillbuilder-architecture
depends-on: [build-and-mcp, registry-and-cli]
---
# Tài liệu Thiết kế Kỹ thuật: `interactive-gateway`

## Implementation status (import)

> **Đã hiện thực đầy đủ.** Có sẵn: `src/core/interaction/{types,planner,decisions,record}.ts`; `plan`, `decide`, `agent install` và cờ `--decisions`/`--strict-plan` trên `build`/`eval`/`resume`; `interaction.json` + hai event `interaction-recorded`/`interaction-decided`; asset `assets/claude/skills/skillbuilder-build/**` và `assets/claude/agents/skillbuilder-build.md`; test đơn vị + `tests/integration/interactive-gateway-e2e.test.ts`.
>
> Sai lệch có chủ đích:
> - `build` không còn `requiredOption("--source")`: nguồn có thể đến từ `--decisions`; thiếu cả hai → `CONFIG_INVALID`.
> - Planner/CLI resolve đường dẫn tương đối theo `cwd` của lệnh (không theo `process.cwd()`), vì connector nhận đường dẫn tuyệt đối.
> - `runCli` in `error: <message>` ra stderr khi exit code khác 0 để agent đọc được nguyên nhân.
> - Test đặt tại `tests/core/interaction/**`, `tests/cli/interactive-commands.test.ts`, `tests/integration/**`.

## Overview
**Purpose**: `interactive-gateway` bổ sung một **cổng tương tác** giữa người dùng và pipeline `SkillBuilderAgent`: bộ skill + subagent chạy trong Claude Code chủ trì hội thoại, còn CLI cung cấp ba thứ có thể kiểm định — `plan` (kế hoạch chỉ đọc), `--decisions` (quyết định đã chốt có schema) và `decide` (ghi nhận quyết định hậu kiểm). Mọi quyết định nằm trong `runs/<run-id>/interaction.json`.

**Users**: Dev/BrSE/QC dùng Claude Code để vận hành SkillBuilderAgent bằng hội thoại thay vì nhớ 11 lệnh CLI.

### Goals
- Xem trước kế hoạch (nguồn, cảnh báo, impact, câu hỏi) mà **không** tiêu ngân sách.
- Chuyển quyết định từ hội thoại sang CLI qua hợp đồng Zod, có ưu tiên rõ ràng giữa cờ CLI và `decisions`.
- Lưu vết kiểm toán cho từng xác nhận (impact, script, HITL, hậu kiểm publish/rollback).
- Cài đặt bộ skill/agent vào `.claude/` bằng một lệnh, không ghi đè ngầm.

### Non-Goals
- Không dựng MCP server nội bộ hay wizard TUI trong CLI.
- Không đổi công thức điểm, ngưỡng, vòng lặp tối ưu, hay hợp đồng artifact hiện có.
- Không cho agent tự publish/tự `resume` khi chưa có lệnh rõ ràng của người dùng.

---

## Boundary Commitments

### This Spec Owns
- `src/core/interaction/types.ts` — `InteractionPlan`, `InteractionDecisions`, `InteractionRecord` + Zod.
- `src/core/interaction/planner.ts` — `buildInteractionPlan()` (chỉ đọc filesystem, không gọi port nào).
- `src/core/interaction/record.ts` — `InteractionStore` (đọc/ghi `interaction.json` nguyên tử, redact trước khi ghi).
- `src/core/interaction/decisions.ts` — `loadDecisions()`, `mergeDecisions()` (cờ CLI thắng).
- `src/cli/commands/plan-command.ts`, `decide-command.ts`, `agent-command.ts`.
- Asset `assets/claude/skills/skillbuilder-build/**`, `assets/claude/agents/skillbuilder-build.md`.
- Mở rộng additive: `PipelineEventType` thêm `interaction-recorded`, `interaction-decided`; `BuildRunOptions`/`EvalCommandOptions`/`ResumeRunOptions` thêm `interaction?`.

### Out of Boundary
- `PipelineOrchestrator` vẫn là nơi duy nhất chuyển trạng thái; spec này chỉ bổ sung lời gọi ghi nhận.
- `GitHubRegistryAdapter`, `EvalStage`, `OptimizeController`, `DesignStage` không bị sửa.
- `manifest.json` giữ nguyên schema — không thêm trường tương tác.

### Allowed Dependencies
- Core: `node:fs/promises`, `zod`, `StateStore`, `SecretRedactor`, `SkillBuilderError`, `SkillBuilderConfig`.
- CLI: `commander`, `composition`, `exit-codes`; asset installer dùng `node:fs/promises`.

---

## Architecture

### Thành phần

```text
Claude Code
  ├─ skill: skillbuilder-build  ─┐  (hội thoại, trình bày, hỏi)
  └─ agent: skillbuilder-build  ─┤
                                 ▼
                        CLI (commander)
        plan --json      build --decisions      decide <run-id>
             │                  │                     │
             ▼                  ▼                     ▼
   buildInteractionPlan   mergeDecisions        InteractionStore
        (read-only)             │                     │
                                ▼                     ▼
                        PipelineOrchestrator   runs/<id>/interaction.json
                                │
                    ImpactConfirmer + stages
```

### Luồng hội thoại (6 bước trong SKILL.md)

1. **Thu thập**: mục tiêu, `--source`, tên skill, có cần duyệt suite không.
2. **Lập kế hoạch**: `skillbuilder plan --json ...` → agent trình bày `sources[]`, `warnings[]`, `impact`, `questions[]`.
3. **Điều chỉnh**: người dùng sửa nguồn/tên/cờ → agent ghi `decisions.json` và (tuỳ chọn) chạy lại `plan` để xác nhận.
4. **Xác nhận + chạy**: `skillbuilder build --decisions .skillbuilder/decisions.json --json`.
5. **Điểm dừng**: exit `4` (`PAUSED_HITL`) → agent đọc `04-eval.suite.yaml`, hỏi người dùng, gọi `decide --decision approve` rồi `resume --decisions`.
6. **Hậu kiểm**: exit `0` → trình bày điểm; nếu người dùng đồng ý phát hành → `decide --decision publish` + `publish <run-id>`; nếu không → `decide --decision hold`.

---

## Contracts

```typescript
// src/core/interaction/types.ts
export const INTERACTION_SCHEMA_VERSION = "1.0" as const;

export const PlanSourceSchema = z.object({
  uri: z.string().min(1),
  kind: z.enum(["file", "directory", "docx", "pdf", "markdown", "code", "mcp"]),
  exists: z.boolean(),
  warnings: z.array(z.string()),
});

export const InteractionPlanSchema = z.object({
  schema_version: z.literal(INTERACTION_SCHEMA_VERSION),
  planId: z.string().min(1),          // sha256 của payload chuẩn hoá
  createdAt: z.string().min(1),
  ok: z.boolean(),                    // false khi có source không dùng được
  skillName: z.string().min(1),
  flags: z.object({
    hitlReview: z.boolean(),
    autoApprove: z.boolean(),
    forceOverwrite: z.boolean(),
    allowScripts: z.boolean(),
  }),
  sources: z.array(PlanSourceSchema),
  impact: z.object({
    allowedTools: z.array(z.string()),
    estimatedAgentCalls: z.number().int().nonnegative(),
    estimatedCostUsd: z.number().nullable(),
    workspaceRoot: z.string(),
  }),
  stages: z.array(z.object({ id: z.string(), artifacts: z.array(z.string()) })),
  questions: z.array(z.string()),
});

export const InteractionDecisionsSchema = z.object({
  schema_version: z.literal(INTERACTION_SCHEMA_VERSION),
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

export const InteractionRecordSchema = z.object({
  schema_version: z.literal(INTERACTION_SCHEMA_VERSION),
  runId: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  request: z.object({ text: z.string(), source: z.enum(["cli", "agent"]), at: z.string() }).nullable(),
  plan: InteractionPlanSchema.nullable(),
  decisions: InteractionDecisionsSchema.nullable(),
  changes: z.array(z.object({ at: z.string(), field: z.string(), from: z.string(), to: z.string(), note: z.string().optional() })),
  confirmations: z.array(z.object({
    at: z.string(),
    kind: z.enum(["impact", "scripts", "hitl", "post-run"]),
    approved: z.boolean().nullable(),
    note: z.string().nullable(),
  })),
  postRun: z.object({
    decision: z.enum(["approve", "reject", "hold", "publish", "rollback"]),
    note: z.string().nullable(),
    actor: z.string(),
    at: z.string(),
  }).nullable(),
});
```

```typescript
// src/core/interaction/planner.ts
export interface PlanInput {
  readonly cwd: string;
  readonly sources: readonly string[];
  readonly skillName?: string;
  readonly hitlReview: boolean;
  readonly autoApprove: boolean;
  readonly forceOverwrite: boolean;
  readonly allowScripts: boolean;
  readonly config: SkillBuilderConfig;
  readonly mcpGateEnabled: boolean;
  readonly now?: () => Date;
}
export function buildInteractionPlan(input: PlanInput): Promise<InteractionPlan>;
```

```typescript
// src/core/interaction/record.ts
export class InteractionStore {
  constructor(stateStore: StateStore, runId: string);
  read(): Promise<InteractionRecord | null>;
  initialize(init: { request: InteractionRecord["request"]; plan: InteractionPlan | null; decisions: InteractionDecisions | null; changes: InteractionRecord["changes"] }): Promise<InteractionRecord>;
  appendConfirmation(entry: { kind: "impact" | "scripts" | "hitl" | "post-run"; approved: boolean | null; note?: string | null }): Promise<InteractionRecord>;
  setPostRun(entry: { decision: "approve" | "reject" | "hold" | "publish" | "rollback"; note?: string | null; actor?: string }): Promise<InteractionRecord>;
}
```

```typescript
// src/core/interaction/decisions.ts
export interface EffectiveBuildFlags {
  readonly skillName?: string;
  readonly sources: readonly string[];
  readonly hitlReview: boolean;
  readonly autoApprove: boolean;
  readonly forceOverwrite: boolean;
  readonly allowScripts: boolean;
}
export function loadDecisions(filePath: string): Promise<InteractionDecisions>;
export function mergeDecisions(
  cli: EffectiveBuildFlags,
  decisions: InteractionDecisions | null,
): { readonly effective: EffectiveBuildFlags; readonly changes: InteractionRecord["changes"] };
```

### CLI surface

| Lệnh | Cờ | Exit |
|---|---|---|
| `plan` | `--source <uri...>` (bắt buộc), `--name`, `--hitl-review`, `--yes`, `--json` | 0; 2 khi thiếu `--source` |
| `build` / `eval` / `resume` | thêm `--decisions <file>`, `--strict-plan`; `build` chấp nhận nguồn từ decisions khi không có `--source` | như hiện tại |
| `decide <run-id>` | `--decision approve\|reject\|hold\|publish\|rollback`, `--note`, `--actor`, `--json` | 0; 2 khi run không tồn tại/quyết định sai |
| `agent install` | `--force`, `--json` | 0; 2 khi thiếu asset |

### Quy tắc hợp nhất quyết định

- Cờ CLI **thắng** `decisions.flags`; mỗi lần ghi đè sinh một mục `changes[]`.
- `decisions.sources` chỉ dùng khi CLI **không** truyền `--source`.
- `decisions.skillName` chỉ dùng khi CLI không truyền `--name`.
- `decisions.request` trở thành `request.text` với `source: "agent"`; không có thì `source: "cli"` và `text` mô tả lệnh.
- `planId` lệch: cảnh báo ghi vào `changes[]`; `--strict-plan` biến cảnh báo thành `CONFIG_INVALID`.

### Ranh giới an toàn (kế thừa, không nới lỏng)

- `--yes` trong `decisions.flags.autoApprove` **không** bỏ qua xác nhận script AI sinh — `CliImpactConfirmer` vẫn chặn.
- `interaction.json` được redact bằng `SecretRedactor` trước khi ghi.
- `agent install` không ghi đè khi thiếu `--force`; không bao giờ ghi ra ngoài `.claude/`.

---

## File Structure Plan

```text
src/core/interaction/
├── types.ts          # 3 schema + type
├── planner.ts        # buildInteractionPlan (read-only)
├── decisions.ts      # loadDecisions + mergeDecisions
└── record.ts         # InteractionStore
src/cli/commands/
├── plan-command.ts
├── decide-command.ts
└── agent-command.ts
assets/claude/
├── skills/skillbuilder-build/SKILL.md
├── skills/skillbuilder-build/references/interaction-protocol.md
├── skills/skillbuilder-build/references/decisions-schema.md
└── agents/skillbuilder-build.md
tests/core/interaction/{planner,decisions,record}.test.ts
tests/cli/{plan-command,decide-command,agent-command}.test.ts
tests/integration/interactive-gateway-e2e.test.ts
```

Tệp sửa: `src/core/ports/interfaces.ts` (event union), `src/core/pipeline/orchestrator.ts` (tham số `interaction` + ghi nhận), `src/cli/index.ts` (3 lệnh + cờ), `src/cli/commands/pipeline-commands.ts` (truyền decisions), `src/cli/commands/local-commands.ts` (status trả `interaction`), `src/core/index.ts` + `src/adapters/index.ts` (barrel nếu cần), `package.json` (`files` giữ `dist`; asset đi kèm repo).

## Error Handling

| Tình huống | Lỗi | Exit |
|---|---|---|
| `plan` thiếu `--source` | `CONFIG_INVALID` | 2 |
| `decisions` không tồn tại/hỏng/sai schema | `CONFIG_INVALID` (kèm `filePath`) | 2 |
| `--strict-plan` + `planId` lệch | `CONFIG_INVALID` | 2 |
| `decide` với run không tồn tại | `VALIDATION_ERROR` | 2 |
| `agent install` thiếu asset | `VALIDATION_ERROR` | 2 |
| Người dùng từ chối impact/script | `ABORTED` + `confirmations[] approved=false` | 2 |

## Testing Strategy
- **Unit**: planner (phân loại source, warnings cho MCP/không tồn tại, impact ước lượng, planId ổn định theo payload); decisions (schema, ưu tiên CLI, `--strict-plan`); record (khởi tạo, append, redact, đọc lại sau khi hỏng tệp trả `null`); agent install (copy, không ghi đè).
- **Integration**: `plan --json` → `decisions.json` → `build --decisions` với orchestrator giả → `decide --decision publish` → `interaction.json` có đủ request/plan/confirmations/postRun; `status --json` trả kèm `interaction`; từ chối impact ghi `approved:false`.
