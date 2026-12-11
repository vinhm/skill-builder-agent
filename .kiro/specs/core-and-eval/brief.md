# Brief: core-and-eval

## Problem
Hiện tại đội ngũ kỹ thuật không có nền tảng lõi và công cụ đo lường định lượng cho các Agent Skills viết tay (CUJ 5: `skillbuilder eval <skill-dir>`). Không có khung trạng thái nguyên tử, kiểm soát ngân sách, lọc bí mật (secret redaction), cũng như cơ chế thực thi `claude -p` sạch và chấm điểm khách quan (`triggerF1`, `qualityWinRate`) khiến việc phát triển skill mang tính cảm tính và dễ rò rỉ dữ liệu hoặc chi phí.

## Current State
- Workspace mới hoàn toàn, chưa có mã nguồn TypeScript hay cấu hình dự án (`package.json`, `tsconfig.json`, `eslint`, `vitest`).
- Thiết kế chi tiết nằm tại `docs/designs/skill-builder-agent.md` và các điểm cần sửa (T41–T73) nằm tại `docs/consolidated_review_report.md`.
- Chưa có bộ kiểm thử thực nghiệm Phase 0 đối với hành vi thực tế của `claude -p` CLI (`stream-json`, `--permission-mode dontAsk` + tool `Skill`, `--tools ""`, `--strict-mcp-config`, lọc tool MCP theo tên và cô lập cấu hình người dùng OQ4).

## Desired Outcome
- Dự án TypeScript ESM (Node.js ≥ 22) hoạt động với ranh giới Hexagonal được cưỡng chế bởi ESLint (`src/core/` không import `src/adapters/`, `src/cli/` hay thư viện hạ tầng).
- Hoàn tất và ghi nhận kết quả kiểm thử thực nghiệm Phase 0 cho `claude -p`.
- Thực thi được toàn vẹn năng lực cốt lõi của **CUJ 5 (`eval <skill-dir>`)**: chạy song song/matrix `with-skill` vs `no-skill` bằng `promptfoo` với baseline cache theo từng run, chấm điểm pairwise bằng `CliLlmProvider` (1 đường chấm điểm duy nhất), tính `TriggerF1`, `QualityWinRate`, tổng điểm `Score = 0.5*TriggerF1 + 0.5*QualityWinRate`, và hỗ trợ sinh bộ test (`test-gen`) trực tiếp từ nguồn thô `01-sources/*.md`.

## Approach
- Xây dựng nền tảng Hexagonal (`src/core/` chứa ports, schemas Zod có `schema_version: "1.0"`, `SkillBuilderError`, `StateStore` ghi nguyên tử + `.lock`, `BudgetTracker` tập trung, `scorer` có PRNG seed và xử lý 0/0; `src/adapters/` chứa `SecretScanner` bọc `@secretlint/core`, `process-runner` dùng `execa` với `extendEnv: false` + `ENV_ALLOWLIST`, `ClaudeCliAdapter` + clean-room temp workspace, `CliLlmProvider`).
- Giữ `promptfoo` làm matrix runner (`with-skill` vs `no-skill`), tắt chấm điểm nội bộ của `promptfoo` (`select-best`) để dùng duy nhất pairwise judge qua `CliLlmProvider` (giải quyết T44).
- Áp dụng tỷ lệ chia `optimization` / `holdout` đảo (~10 opt / ~22 holdout) với số lần lặp lẻ (`repeats`) để hạn chế overfit (T54); đóng gói các prompt hệ thống dưới dạng hằng số TypeScript thay vì file `.md` rời (T66).

## Scope
- **In Scope**:
  - Khởi tạo package (`package.json`, `tsup`, `vitest`, `eslint` `no-restricted-imports`, subpath exports `skillbuilder/core`, `skillbuilder/adapters`, `skillbuilder/cli`).
  - Phase 0 empirical CLI checks script/harness cho `claude -p`.
  - Config schema (bỏ lớp biến môi trường `SKILLBUILDER_*` theo T68), `src/core/errors.ts`, Zod artifact schemas (`schema_version: "1.0"`), `StateStore` (atomic write, `.lock`, `run-id`), `BudgetTracker`.
  - Hexagonal ports (`LlmProvider`, `SkillRunner`, `SecretScanner`, `SourceConnector`, `RegistryAdapter`).
  - Adapters: `SecretRedactor` (`@secretlint/core` + custom rules Notion/Atlassian/Backlog/Anthropic), `process-runner` (`execa`, stdin, tree-kill, `extendEnv: false`, `ENV_ALLOWLIST`), `ClaudeCliAdapter` + clean-room workspace (`os.tmpdir()/sba-eval-<id>`), `TriggerTrace` parser, `CliLlmProvider` (structured JSON + retry).
  - Eval engine: tích hợp `promptfoo` matrix runner + baseline cache theo run trong `runs/<run-id>/`, pairwise judge qua `CliLlmProvider`, `scorer`, stage `test-gen` (đọc trực tiếp `01-sources/*.md`) và stage `eval` (đáp ứng 5 quy tắc CUJ 5 theo T59).
- **Out of Scope**:
  - Ingest file cục bộ (DOCX/PDF/MD) và nguồn ngoài MCP (`build-and-mcp`).
  - Vòng lặp tạo/tối ưu skill (`design`, `optimize`, `package`, `SkillCreatorAuthor`, `OptimizeController`, `agentskills-validator`) (`build-and-mcp`).
  - GitHub/GHES Registry và giao diện CLI/Ink dashboard (`registry-and-cli`).
  - `userTestCommand`, `fixtures`, baseline cache dùng chung nhiều run, Docker sandbox.

## Boundary Candidates
- `foundation-scaffold`: Cấu hình package, ESLint hexagonal rules, `errors.ts`, config loader, Zod schemas.
- `state-and-budget`: `StateStore` (atomic write, `.lock`, run artifacts) và `BudgetTracker` tập trung.
- `security-and-process`: Port `SecretScanner` + `@secretlint/core` adapter; `process-runner` (`execa` an toàn).
- `claude-runtime-adapters`: `ClaudeCliAdapter` + clean-room workspace, `TriggerTrace` parser, `CliLlmProvider`.
- `eval-and-testgen`: Tích hợp `promptfoo` matrix runner, run-scoped baseline cache, pairwise judge, `scorer`, stages `eval` & `test-gen`.

## Out of Boundary
- Không sở hữu file connectors (`LocalFileConnector`, `AgentMcpSource`) hay `chunker`.
- Không sở hữu `SkillCreatorAuthor`, `OptimizeController`, `PipelineOrchestrator`, `ImpactConfirmer`, `agentskills-validator`, `SKILL_DESIGN.md`.
- Không sở hữu `@octokit/rest`, GitHub/GHES API, `commander` CLI entrypoint hay Ink `dashboard`.

## Upstream / Downstream
- **Upstream**: Không có spec phụ thuộc trước (`Dependencies: none`). Phụ thuộc bên ngoài: `claude` CLI cài sẵn trên máy, Node.js ≥ 22, thư viện `promptfoo`, `execa`, `zod`, `@secretlint/core`.
- **Downstream**:
  - `build-and-mcp` tiêu thụ trực tiếp ports, `StateStore`, `BudgetTracker`, `SecretScanner`, `ClaudeCliAdapter`, `CliLlmProvider`, `test-gen` và `eval`.
  - `registry-and-cli` tiêu thụ `SkillBuilderError`, config schema, `StateStore`, `RegistryAdapter` port và kết quả `evalSummary`.

## Existing Spec Touchpoints
- Chưa có spec nào tồn tại (greenfield). Đây là spec nền tảng đầu tiên.

## Constraints
- ESLint phải cấm `src/core/` import `src/adapters/`, `src/cli/`, `@secretlint/*`, `execa`, `promptfoo`, `@octokit/rest`, `commander`, `ink`.
- Ngôn ngữ tài liệu spec: Tiếng Việt (`vi`).
- Bắt buộc xử lý đúng bài toán T42 (tách `SecretScanner` port ra khỏi `@secretlint/core`), T44 (chỉ 1 đường pairwise judge qua `CliLlmProvider`), T47 (baseline cache theo từng run), T52 (`extendEnv: false` + allowlist + tool `Skill` dưới `dontAsk`), T54 (tỷ lệ opt/holdout ~10/22, odd repeats, seeded PRNG), T55 (`test-gen` đọc `01-sources/*.md`), T57 (`BudgetTracker` trong core), T62 (`errors.ts`), T66 (prompts dạng TS constants).
