# Roadmap: SkillBuilderAgent (V1)

## Overview
`SkillBuilderAgent` (`skillbuilder`) là công cụ điều phối và CLI bằng TypeScript (Node.js ≥ 22, ESM) giúp đội ngũ kỹ thuật (Dev, QC/QA, BrSE) tự động hóa vòng đời tạo, đánh giá định lượng, tối ưu chống overfit và phân phối **Agent Skills** chuẩn `agentskills.io` (3-level Progressive Disclosure) cho **Claude Code** trên máy dev cục bộ, tích hợp kho lưu trữ private trên GitHub / GitHub Enterprise Server (GHES).

Ưu tiên số 1 của V1 là **CUJ 5 (`skillbuilder eval <skill-dir>`)** để đo lường định lượng các skill viết tay hiện có (`triggerF1`, `qualityWinRate`), sau đó hoàn thiện luồng `build` / `resume` và phân phối qua GitHub PR (`publish` / `rollback`).

## Approach Decision
- **Phương án đã chọn**: Phân rã thành **3 specs lớn theo thứ tự phụ thuộc** (`core-and-eval` → `build-and-mcp` → `registry-and-cli`) trong một single TypeScript package duy nhất (subpath exports: `skillbuilder/core`, `skillbuilder/adapters`, `skillbuilder/cli`).
- **Ngôn ngữ tài liệu spec**: Tiếng Việt (`vi`).
- **Quyết định chốt từ Review 2**:
  - Giữ **`promptfoo`** làm matrix runner (`with-skill` vs `no-skill`), nhưng dùng **1 đường chấm điểm duy nhất** qua `CliLlmProvider` pairwise judge (giải quyết T44).
  - Áp dụng các rút gọn an toàn: tắt mặc định `design.allowScriptGeneration` và `skillCreator.allowScripts` (`false`), cấm `allowed-tools` trong skill sinh ra (T45); baseline cache giới hạn theo từng run trong `.skillbuilder/runs/<run-id>/` (T47); hoãn `userTestCommand` và `fixtures` sang sau V1 (T49); bỏ các schema `design`/`optimize` không dùng, `03-design.spec.json` và lệnh `package` rời (T48).
  - Gộp `analyze` vào `design` (6 stages: `ingest → design → test-gen → eval → optimize → package`), `test-gen` đọc trực tiếp `01-sources/*.md` (T55); 1 lần xác nhận impact ở đầu lệnh (`ImpactConfirmer`); `resume` bắt đầu từ skill tốt nhất hiện có (`runs/<run-id>/skill/`).
  - **`AgentMcpSource`** nằm trong `build-and-mcp` nhưng là **slice có cổng kiểm soát (Phase-0 gated)**: chỉ triển khai/kích hoạt sau khi kiểm thử thực nghiệm Phase 0 xác nhận `claude -p` lọc được allowlist read-only theo từng tool MCP (tránh leo thang đặc quyền ghi/xóa T41); không chặn luồng ingest local files.
  - **Governance khi `publish`**: Chỉ gắn nhãn cảnh báo (`onlyGeneratedTests`) trong PR/manifest nếu skill chưa có test do người viết, không chặn publish.

## Scope
- **In Scope (V1)**:
  - Kiến trúc Hexagonal (`src/core/` tách biệt khỏi `src/adapters/` và `src/cli/`, kiểm soát bằng ESLint `no-restricted-imports`), `SecretScanner` port + `@secretlint/core` adapter (giải quyết T42).
  - Kiểm thử thực nghiệm Phase 0 với `claude -p` CLI thực tế.
  - Đánh giá định lượng skill (`eval`), sinh bộ test (`test-gen`) từ nguồn thô, chạy matrix qua `promptfoo` + pairwise judge qua `CliLlmProvider`.
  - Ingest file cục bộ (Markdown, code, DOCX, text PDF), sinh skill theo chuẩn Progressive Disclosure qua `skill-creator`, vòng lặp tối ưu chống overfit (`optimization` / `holdout` ~10 / ~22 cases), kiểm định `agentskills-validator`, sinh `SKILL_DESIGN.md` tất định.
  - Tích hợp nguồn ngoài qua Claude MCP (`AgentMcpSource`) có cổng Phase 0.
  - Registry trên GitHub/GHES (PR-based `publish`, `rollback`, `list`, `inspect`, không có file index toàn cục) và CLI (`commander` + Ink `dashboard`).
- **Out of Scope (V1)**:
  - Web UI / Portal cho PM, Comtor, Manager (V2).
  - Tự xây eval framework thay `promptfoo` hoặc package manager toàn cục.
  - Nhúng trực tiếp SDK/OAuth của Confluence, Notion, Backlog vào core.
  - Vòng lặp tối ưu không giới hạn ngân sách/số vòng.
  - OCR cho PDF dạng ảnh scan.
  - Docker / container sandbox cho eval cục bộ.
  - GitHub Actions CI eval gate, GitHub Copilot runner/packaging, lệnh `import`, auto Git tags.

## Constraints
- **Runtime & Stack**: Node.js ≥ 22, TypeScript ESM, `tsup`, `vitest`, `eslint`, Zod (`schema_version: "1.0"`), `execa` (`extendEnv: false` + `ENV_ALLOWLIST`), `commander`, `ink`/`react`, `@octokit/rest`, `@secretlint/core`, `promptfoo`.
- **LLM & Execution**: Mọi lời gọi LLM đi qua `claude -p` (`CliLlmProvider`, không cần API key riêng); eval chạy trong thư mục tạm cô lập (`os.tmpdir()/sba-eval-<id>`) giữ quyền xác thực cục bộ; không dùng Docker.
- **Safety & Budget**: Ghi file trạng thái nguyên tử (temp + rename) + `.lock`; tập trung `BudgetTracker` trong core (`maxIterations: 5`, `maxAgentCalls: 400`, `maxCostUsd: 10`, `maxMinutes: 120`); mã thoát chuẩn `0`=PASSED, `1`=FAILED, `2`=ABORTED/config/auth/declined, `3`=BUDGET_EXCEEDED, `4`=PAUSED_HITL.
- **Tài liệu nguồn tham chiếu**: `docs/designs/skill-builder-agent.md`, `docs/consolidated_review_report.md`, `docs/Equipping agents with Agent Skills _ Anthropic.mhtml`.

## Boundary Strategy
- **Tách dọc theo năng lực người dùng (vertical slices)** nhưng gom thành 3 spec lớn để giảm thủ tục phê duyệt giữa các spec:
  1. `core-and-eval` sở hữu toàn bộ nền tảng hexagonal, trạng thái, bảo mật/secret redaction, `process-runner`, `ClaudeCliAdapter`, `CliLlmProvider` và bộ máy đánh giá (`promptfoo` + scorer + `test-gen` + `eval`).
  2. `build-and-mcp` sở hữu toàn bộ luồng tạo và tối ưu skill (local ingest, chunker, `design`/`optimize` qua `skill-creator`, `OptimizeController`, validator, `SKILL_DESIGN.md`, `PipelineOrchestrator`, `ImpactConfirmer`) cùng sub-module `AgentMcpSource` tách biệt sau cổng Phase 0.
  3. `registry-and-cli` sở hữu giao diện người dùng (CLI `commander`, exit codes, Ink `dashboard`) và kho phân phối GitHub/GHES (`GitHubRegistryAdapter`, PR `publish`/`rollback`, truy vấn `list`/`inspect`).
- **Quy tắc phụ thuộc**: Chỉ phụ thuộc một chiều từ trên xuống (`registry-and-cli` → `build-and-mcp` → `core-and-eval`); mọi giao tiếp giữa `core` và `adapters` bắt buộc đi qua ports định nghĩa ở `core-and-eval`.

## Specs (dependency order)
- [x] core-and-eval -- Nền tảng hexagonal, trạng thái/ngân sách, bảo mật, kiểm thử Phase 0 Claude CLI, adapter chạy Claude và bộ máy đánh giá định lượng skill (promptfoo + pairwise judge + test-gen + eval). Dependencies: none
- [x] build-and-mcp -- Luồng ingest file cục bộ, pipeline 6 bước (ingest → design → test-gen → eval → optimize → package), vòng tối ưu chống overfit, đóng gói/kiểm định skill và nguồn ngoài AgentMcpSource có cổng Phase 0. Dependencies: core-and-eval
- [x] registry-and-cli -- Adapter GitHub/GHES Registry (publish/rollback qua PR, SHA/blob cache), CLI commander với exit codes chuẩn, đầy đủ subcommands và Ink dashboard. Dependencies: core-and-eval, build-and-mcp
