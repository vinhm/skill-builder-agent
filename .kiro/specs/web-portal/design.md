---
depends_on: [requirements.md]
id: web-portal
type: module-design
title: "web-portal — local portal for non-technical users"
status: draft
parent: skillbuilder-architecture
depends-on: [interactive-gateway, build-and-mcp, registry-and-cli]
---
# Tài liệu Thiết kế Kỹ thuật: `web-portal`

## Implementation status (import)

> **Đã hiện thực đầy đủ.** Có sẵn: `src/core/portal/{metadata,docs}.ts`; `src/portal/server.ts` (node:http + token + SSE + SPA tĩnh); `src/cli/commands/portal-command.ts`; lệnh `skillbuilder portal`; asset `assets/portal/**` và `assets/claude/commands/skillbuilder-portal.md`; bước ghi `runs/<id>/docs/{USAGE,FUNCTIONS,STRUCTURE}.md` khi build có metadata; mục "Tài liệu cho người dùng" trong PR body; test đơn vị + HTTP + tích hợp.
>
> Sai lệch có chủ đích:
> - Server dùng `node:http` thuần (không framework), SPA không bundler, để chạy được ngay từ repo mà không thêm build pipeline.
> - `agent install` copy thêm thư mục `commands/` (lệnh `/skillbuilder-portal`).

## Overview
**Purpose**: Portal local (HTTP server + SPA tĩnh) cho người dùng phi kỹ thuật quản lý metadata skill, xem trước và
sinh bộ tài liệu `.md` khi build, và điều khiển/theo dõi pipeline theo thời gian thực — tất cả trên máy dev, không
có server dùng chung.

**Users**: PM, Comtor, Manager (đọc/soạn mô tả nghiệp vụ, bấm chạy, xem tiến trình), Dev (mở portal từ CLI/Claude Code).

### Goals
- Metadata nghiệp vụ tách khỏi frontmatter kỹ thuật, lưu local và redacted.
- Tài liệu `USAGE/FUNCTIONS/STRUCTURE.md` tất định, đi kèm run và PR.
- Một cổng duy nhất để chạy `plan`/`build`/`resume`/`decide`/`publish` + SSE tiến trình.
- Loopback + token mặc định; không thêm framework/bundler.

### Non-Goals
- Đa người dùng, SSO, multi-tenant; sửa `SKILL.md`/`references/` bằng tay; thay thế CLI.

---

## Boundary Commitments

### This Spec Owns
- `src/core/portal/metadata.ts` — `PortalSkillMetadata` schema + `PortalMetadataStore`.
- `src/core/portal/docs.ts` — `generatePortalDocs()` (tất định) + `writePortalDocsToRun()`.
- `src/portal/server.ts` — `createPortalServer()` (node:http, injectable deps) + `startPortalServer()`.
- `src/cli/commands/portal-command.ts` — `runPortalCommand()`.
- `assets/portal/{index.html,app.js,style.css}` — SPA tĩnh.
- `assets/claude/commands/skillbuilder-portal.md` — lệnh Claude Code.
- Mở rộng additive: `PublishPrBodyInput.docsMarkdown?`, `PublishViaPrExtendedInput.docsMarkdown?`, orchestrator ghi docs khi có metadata.

### Out of Boundary
- `StateStore`, `InteractionStore`, `PipelineOrchestrator`, `GitHubRegistryAdapter` giữ nguyên hành vi (chỉ thêm tham số tùy chọn).
- Không sửa schema artifact hiện có; artifact mới nằm ngoài `runs/` (`portal/`) hoặc trong `docs/` của run.

---

## Architecture

```text
Browser (SPA tĩnh)  ──HTTP/SSE──▶  PortalServer (node:http)
                                     ├─ /api/plan        → buildInteractionPlan (read-only)
                                     ├─ /api/builds      → PipelineOrchestrator.runBuild (async)
                                     ├─ /api/events      → PipelineEvent (SSE)
                                     ├─ /api/skills      → PortalMetadataStore + generatePortalDocs
                                     └─ /api/builds/:id  → StateStore.readManifest/report/interaction
                                            │
                                    composition root (cùng CLI)
```

- Server nhận **dependency đã dựng** (`PortalDeps`) để test bằng HTTP thật mà không cần `claude`.
- Một `BuildRegistry` trong bộ nhớ giữ build đang chạy (chống chạy song song cùng lúc) + `EventBus` phát sự kiện
  cho SSE; client vẫn đọc snapshot qua REST khi reconnect.

## Contracts

```typescript
// src/core/portal/metadata.ts
export const PORTAL_SCHEMA_VERSION = "1.0" as const;

export const PortalSkillMetadataSchema = z.object({
  schema_version: z.literal(PORTAL_SCHEMA_VERSION),
  name: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64),
  description: z.string().min(1).max(500),
  functions: z.array(z.string().min(1).max(200)).max(20).default([]),
  structure: z.string().max(4000).default(""),
  usage: z.string().max(4000).default(""),
  audience: z.string().max(200).default(""),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  updatedBy: z.string().min(1).default("portal"),
});
export type PortalSkillMetadata = z.infer<typeof PortalSkillMetadataSchema>;

export class PortalMetadataStore {
  constructor(projectRoot: string, redactor?: Pick<SecretRedactor, "redact">);
  list(): Promise<PortalSkillMetadata[]>;
  get(name: string): Promise<PortalSkillMetadata | null>;
  save(input: PortalSkillMetadataInput): Promise<PortalSkillMetadata>;   // giữ createdAt
}
```

```typescript
// src/core/portal/docs.ts
export interface PortalDocs {
  readonly usage: string;      // USAGE.md
  readonly functions: string;  // FUNCTIONS.md
  readonly structure: string;  // STRUCTURE.md
}
export function generatePortalDocs(
  metadata: PortalSkillMetadata,
  options?: { readonly skillDir?: string | null; readonly designDoc?: string | null },
): PortalDocs;
```

```typescript
// src/portal/server.ts
export interface PortalDeps {
  readonly projectRoot: string;
  readonly stateStore: StateStore;
  readonly metadata: PortalMetadataStore;
  readonly redactor: SecretRedactor;
  readonly plan: (input: { sources: string[]; skillName?: string; hitlReview: boolean }) => Promise<InteractionPlan>;
  readonly startBuild: (input: BuildRequest) => Promise<{ runId: string }>;
  readonly resumeBuild: (runId: string) => Promise<{ state: RunState }>;
  readonly decide: (runId: string, decision: PostRunDecision, note?: string) => Promise<void>;
  readonly publish: (runId: string, repo?: string, bump?: "patch" | "minor" | "major") => Promise<{ prUrl: string; version: string }>;
  readonly listRuns: () => Promise<readonly RunSummary[]>;
  readonly readRun: (runId: string) => Promise<RunDetail>;
  readonly subscribe: (listener: (event: PipelineEvent) => void) => () => void;
}
export interface PortalServerOptions { readonly token: string; readonly assetsDir: string; readonly host?: string; }
export function createPortalServer(deps: PortalDeps, options: PortalServerOptions): http.Server;
export function startPortalServer(deps: PortalDeps, options: PortalServerOptions & { readonly port: number }): Promise<{ server: http.Server; url: string; port: number; close: () => Promise<void> }>;
```

### API

| Method + path | Body | Kết quả |
|---|---|---|
| `GET /api/health` | — | `{ ok, version, projectRoot }` (không cần token) |
| `GET /api/skills` | — | `{ skills: [{ metadata, docs?, lastRun? }] }` |
| `GET /api/skills/:name` | — | `{ metadata, docs, installed }` |
| `PUT /api/skills/:name` | metadata | metadata đã lưu |
| `GET /api/skills/:name/docs` | — | `{ files: { "USAGE.md": "...", ... } }` |
| `POST /api/plan` | `{ sources, skillName?, hitlReview }` | `InteractionPlan` |
| `POST /api/builds` | `{ sources, skillName?, hitlReview, autoApprove }` | `{ runId }` (202) |
| `POST /api/builds/:runId/resume` | — | `{ state }` |
| `POST /api/builds/:runId/decide` | `{ decision, note? }` | `{ postRun }` |
| `POST /api/builds/:runId/publish` | `{ repo?, bump? }` | `{ prUrl, version }` |
| `GET /api/builds` | — | `{ runs: RunSummary[] }` |
| `GET /api/builds/:runId` | — | `{ manifest, metrics, report, interaction, stages }` |
| `GET /api/events?runId=` | — | SSE `event: pipeline` + `data: PipelineEvent` |

Chuẩn lỗi: `{ error: { kind, message } }`; `SkillBuilderError` → 400 (`CONFIG_INVALID`/`VALIDATION_ERROR`), `LOCK_CONFLICT` → 409, auth → 401, còn lại 500.

### Bảo mật
- Token: `crypto.randomBytes(24).toString("base64url")`, in ra stdout, so sánh bằng `timingSafeEqual`.
- Chấp nhận `?token=` (cho lần mở đầu) hoặc header `Authorization: Bearer`; SPA lưu token trong `sessionStorage`.
- Bind `127.0.0.1` mặc định; `--host` khác loopback → cảnh báo rõ trong stdout.
- Body ≤ 1 MiB, chỉ `application/json` cho route ghi; mọi response `Cache-Control: no-store`.

### Tài liệu khi build
- `runBuild` (orchestrator) sau `design` (đã biết `skillName`): nếu `PortalMetadataStore.get(skillName)` tồn tại →
  `generatePortalDocs(...)` và ghi `docs/USAGE.md`, `docs/FUNCTIONS.md`, `docs/STRUCTURE.md` qua `StateStore`.
- Publish: `registry-commands` đọc `docs/*.md` nếu có, truyền `docsMarkdown` xuống `publishViaPr`; formatter chèn mục
  "## Tài liệu cho người dùng" sau phần design.

## File Structure Plan

```text
src/core/portal/metadata.ts     # schema + store
src/core/portal/docs.ts         # generator + writeToRun
src/portal/server.ts            # HTTP + SSE + static + auth
src/cli/commands/portal-command.ts
assets/portal/index.html        # SPA (3 khung: danh sách, chi tiết/soạn, tiến trình)
assets/portal/app.js
assets/portal/style.css
assets/claude/commands/skillbuilder-portal.md
tests/core/portal/{metadata,docs}.test.ts
tests/portal/server.test.ts     # HTTP thật (fetch) với deps giả
tests/cli/portal-command.test.ts
```

Sửa: `src/core/index.ts` (export portal core), `src/cli/index.ts` (lệnh `portal`), `src/cli/commands/agent-command.ts`
(copy `commands/`), `src/core/pipeline/orchestrator.ts` (ghi docs), `src/adapters/registry/{pr-formatter,github-registry}.ts`
(`docsMarkdown?`), `src/cli/commands/registry-commands.ts` (đọc docs).

## Error Handling
| Tình huống | Xử lý |
|---|---|
| Thiếu/sai token | `401` + JSON, không log token |
| Body không phải JSON / quá 1 MiB | `400` (hoặc 413) + mô tả |
| Đang có build chạy | `409 CONFLICT` |
| Run không tồn tại | `404` |
| `SkillBuilderError` khác | map theo `kind`, message nguyên văn cho UI hiển thị tiếng Việt |

## Testing Strategy
- Unit: metadata (validate, giữ `createdAt`, redact, chặn path traversal), docs (tất định, ba tệp, rỗng an toàn).
- HTTP: `createPortalServer` trên cổng 0 với deps giả — auth 401/200, CRUD metadata, plan/build/decide/publish gọi
  đúng deps, SSE nhận ≥1 event, 404/409, body sai.
- CLI: `runPortalCommand` trả handle có `url` chứa token; `--json`; đóng server giải phóng cổng.
- Tích hợp: build với metadata có sẵn sinh `runs/<id>/docs/*.md`; publish PR body chứa mục tài liệu.
