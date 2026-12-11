# Brief: build-and-mcp

## Problem
Sau khi có bộ máy đánh giá (`core-and-eval`), đội ngũ vẫn cần tự động hóa việc gom tài liệu phân tán (Markdown, code, DOCX, PDF cục bộ và nguồn ngoài qua Claude MCP), tổng hợp thành Agent Skill đúng chuẩn 3-level Progressive Disclosure (`SKILL.md` ≤ 500 dòng + `references/`), tối ưu hóa có kiểm soát chống overfit trên tập holdout, và đóng gói kèm tài liệu thiết kế `SKILL_DESIGN.md` sẵn sàng phân phối.

## Current State
- `core-and-eval` cung cấp nền tảng hexagonal, `StateStore`, `BudgetTracker`, `SecretScanner`, `ClaudeCliAdapter`, `CliLlmProvider`, `test-gen` và `eval`.
- Thiết kế hiện tại tại `docs/designs/skill-builder-agent.md` đang có 7 stage (tách `analyze` và `design`), bật script generation mặc định, 4 điểm xác nhận rời rạc và rủi ro leo thang đặc quyền ghi/xóa qua `--allowedTools "mcp__<server>"` (T41).

## Desired Outcome
- Hoàn thiện pipeline headless 6 bước (`ingest → design → test-gen → eval → optimize → package`) phục vụ **CUJ 1 (`build`)** và **CUJ 2 (`resume`)**.
- Sinh ra thư mục skill chuẩn `.claude/skills/<name>/` (đạt `agentskills-validator`) và `SKILL_DESIGN.md` sinh tất định bằng code (sơ đồ Mermaid + bảng Progressive Disclosure).
- An toàn mặc định: tắt sinh/chạy script (`allowScriptGeneration: false`, `skillCreator.allowScripts: false`), cấm `allowed-tools` trong skill sinh ra, 1 lần xác nhận impact ở đầu lệnh (`ImpactConfirmer`), và `resume` tiếp tục từ skill tốt nhất hiện có (`runs/<run-id>/skill/`).
- Tích hợp `AgentMcpSource` như một slice tách biệt ở cuối spec, chỉ kích hoạt khi Phase 0 xác nhận `claude -p` hỗ trợ allowlist read-only theo từng tool MCP.

## Approach
- **Local Ingest**: `LocalFileConnector` (`globby` tôn trọng `.gitignore`, `isbinaryfile`, `mammoth` + `turndown` + `turndown-plugin-gfm` cho DOCX, `unpdf` cho text PDF và cảnh báo bỏ qua scanned PDF), qua `SecretScanner` và header-based `chunker` tạo `01-sources/*.md`.
- **Authoring & Optimization**: Gộp `analyze` vào `design`; `SkillCreatorAuthor` ủy quyền sinh/sửa skill cho `skill-creator` (phiên bản ghim) qua `claude -p`; `OptimizeController` điều khiển vòng lặp tối ưu (circuit breakers: `maxIterations: 5`, plateau window 2 / minDelta 0.02, ngân sách từ `BudgetTracker`, holdout gate chạy 1 lần ở cuối, hỗ trợ `PAUSED_HITL` và `resume` từ `runs/<run-id>/skill/`).
- **Packaging & Orchestration**: `agentskills-validator` kiểm tra chuẩn `agentskills.io` (frontmatter, progressive disclosure, cấm `allowed-tools`); sinh `SKILL_DESIGN.md` tất định; `PipelineOrchestrator` điều phối 6 stage với 1 lần gọi `ImpactConfirmer` duy nhất ở đầu lệnh (chỉ hỏi lại trước `eval` nếu có `scripts/`).
- **Gated MCP Slice**: `AgentMcpSource` (triển khai port `SourceConnector`) đọc danh sách allowlist từng tool read-only do người dùng cấu hình cho mỗi MCP server, chỉ nhận ref dạng URL/ID, trích `toolResults` từ JSONL stream, ghi rõ secret redaction chạy sau lời gọi LLM đầu tiên (T51). Nếu Phase 0 không xác nhận được lọc từng tool, vô hiệu hóa/hoãn slice này mà không ảnh hưởng luồng local.

## Scope
- **In Scope**:
  - `LocalFileConnector` (MD, code, DOCX, text PDF) + header-based `chunker`.
  - Stage `ingest` và stage `design` (đã gộp `analyze`, bỏ `03-design.spec.json` và schema LLM thừa theo T48).
  - `SkillCreatorAuthor` (tắt scripts mặc định theo T45).
  - `OptimizeController` (anti-overfit loop, plateau/budget circuit breakers, holdout gate 1 lần, `PAUSED_HITL`, `resume` từ best skill so far + phục hồi `ABORTED` theo T58).
  - `agentskills-validator` (kiểm tra cấu trúc `.claude/skills/<name>/`, cấm `allowed-tools`).
  - Bộ sinh `SKILL_DESIGN.md` tất định ở bước `package` (không có lệnh CLI `package` rời).
  - `PipelineOrchestrator` + `ImpactConfirmer` thống nhất (1 lần xác nhận ở đầu lệnh, bỏ `HostExecGuard`/`ExecutionRuntime` theo T50).
  - Slice cuối có cổng Phase 0: `AgentMcpSource` với per-tool read-only allowlist (T41).
- **Out of Scope**:
  - Đánh giá cơ sở (`promptfoo`, `scorer`, `test-gen`, `eval`) — thuộc `core-and-eval`.
  - GitHub/GHES Registry, lệnh CLI `commander`, Ink `dashboard` — thuộc `registry-and-cli`.
  - OCR cho scanned PDF, nhúng SDK/OAuth Confluence/Notion/Backlog, Docker sandbox, `userTestCommand` và `fixtures`.

## Boundary Candidates
- `local-ingest`: `LocalFileConnector` (MD/code/DOCX/PDF) + `chunker` + `ingest` stage.
- `skill-authoring`: `design` stage + `SkillCreatorAuthor` (tắt script mặc định).
- `optimize-and-package`: `OptimizeController`, `agentskills-validator`, `skill-design-doc` (`SKILL_DESIGN.md`), `package` stage.
- `pipeline-orchestration`: `PipelineOrchestrator` + `ImpactConfirmer` + luồng `resume`/HITL.
- `mcp-external-source` *(Phase-0 gated)*: `AgentMcpSource` với per-tool read-only allowlist + URL/ID-only refs.

## Out of Boundary
- Không sửa đổi lõi `StateStore`, `BudgetTracker`, `ClaudeCliAdapter` hay `EvalEngine` (chỉ gọi qua contract của `core-and-eval`).
- Không chứa logic gọi GitHub API (`@octokit/rest`) hay render CLI/Ink UI.
- Không mở rộng phạm vi sang Web UI (V2) hoặc CI eval gate.

## Upstream / Downstream
- **Upstream**: Phụ thuộc `core-and-eval` (ports, Zod schemas, `StateStore`, `BudgetTracker`, `SecretScanner`, `ClaudeCliAdapter`, `CliLlmProvider`, `test-gen`, `eval`, và kết quả Phase 0 cho cổng MCP).
- **Downstream**: `registry-and-cli` gọi `PipelineOrchestrator` (`build`, `resume`), `eval` và đọc đầu ra `.claude/skills/<name>/` + `evalSummary` để `publish`.

## Existing Spec Touchpoints
- Phụ thuộc trực tiếp vào các contract, schemas và ports định nghĩa trong `core-and-eval`.

## Constraints
- Ngôn ngữ tài liệu spec: Tiếng Việt (`vi`).
- Bắt buộc tuân thủ ranh giới Hexagonal từ `core-and-eval` (`src/core/` không import `globby`, `mammoth`, `turndown`, `unpdf`).
- Bắt buộc giữ an toàn mặc định: `allowScriptGeneration: false`, `skillCreator.allowScripts: false`, cấm `allowed-tools` trong skill sinh ra; `AgentMcpSource` tuyệt đối không dùng wildcard `mcp__<server>` cho phép tool ghi/xóa (T41).
- `test-gen` đọc trực tiếp từ `01-sources/*.md` do `ingest` tạo ra (T55).
