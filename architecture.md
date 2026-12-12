---
id: skillbuilder-architecture
type: architecture-design
title: "SkillBuilderAgent — Architecture"
status: draft
parent: skillbuilder-goal
---

# SkillBuilderAgent — Architecture

**Trạng thái:** `draft` — dựng trong lúc import; chưa duyệt.

## Topology

Single TypeScript package (Node.js ≥ 22, ESM) với 3 subpath exports (`skillbuilder/core`, `skillbuilder/adapters`, `skillbuilder/cli`), chia 3 tầng:

- `src/cli` — Presentation (commander, ánh xạ mã thoát, Ink dashboard).
- `src/core` — Headless core (config, errors, schemas, ports, state/budget, scorer, secret-redactor, stages).
- `src/adapters` — Infrastructure (secretlint scanner, process-runner, `claude -p`, promptfoo, GitHub registry).

```mermaid
flowchart TD
    CLI[src/cli — Presentation] --> CORE[src/core — Headless]
    CORE -->|typed Ports| ADAPT[src/adapters — Infrastructure]
```

## Dependency rules (enforced)

- `src/core` **không** import `src/adapters`, `src/cli` hay gói hạ tầng (`@secretlint/*`, `execa`, `promptfoo`, `@octokit/*`, `commander`, `ink`, `globby`, ...) — cưỡng chế bằng ESLint `no-restricted-imports`.
- `src/adapters` hiện thực các port định nghĩa trong `src/core`; `src/cli` gọi lõi + adapter; không có phụ thuộc ngược.

## Feature decomposition

Ba module theo thứ tự phụ thuộc một chiều từ trên xuống:

| Module | Sở hữu | Depends-on |
|---|---|---|
| `core-and-eval` | Nền tảng hexagonal, hợp đồng/schema, trạng thái + ngân sách, secret, Phase 0 `claude -p`, eval engine + test-gen | — |
| `build-and-mcp` | Ingest local/MCP, pipeline 6 bước, tối ưu chống overfit, đóng gói + validator | `core-and-eval` |
| `registry-and-cli` | GitHub/GHES registry adapter, CLI đầy đủ + exit codes + dashboard | `core-and-eval`, `build-and-mcp` |

Giao tiếp giữa `core` và `adapters` luôn đi qua các port của `core-and-eval`; hai module trên chỉ tiêu thụ, không sửa nội bộ `core-and-eval`.

## Invariants

- Mọi artifact có `schema_version: "1.0"`, kiểm định bằng Zod trước khi chuyển giai đoạn.
- Ghi trạng thái nguyên tử (temp + rename) + `.lock` chống hai tiến trình cùng `run-id`.
- Ngân sách tập trung (`BudgetTracker`); mã thoát chuẩn `0`–`4`.
- Công thức điểm cố định `score = 0.5*triggerF1 + 0.5*qualityWinRate`; đạt khi `score ≥ passThreshold` (mặc định `0.7`) **và** `qualityWinRate ≥ 0.6`; `eval.repeats` phải lẻ.
- Bí mật được redact trước mọi lần ghi artifact / gửi LLM / publish.

## Source documents

Spec chi tiết từng module: `.kiro/specs/<feature>/design.md` (đã nhập làm node module-design). Tài liệu bổ trợ không nằm trong graph: `.kiro/specs/<feature>/requirements.md`, `research.md`, `brief.md`, và `docs/designs/skill-builder-agent.md` (thiết kế trước Review 2 — đã bị thay thế bởi các quyết định trong `.kiro/specs`).

## Implementation status

- `core-and-eval`: đã hiện thực một phần (xem node module).
- `build-and-mcp`, `registry-and-cli`: chưa hiện thực (xem node module).
