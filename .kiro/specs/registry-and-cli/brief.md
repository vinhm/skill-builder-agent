# Brief: registry-and-cli

## Problem
Các skill đã xây dựng và đánh giá cần được đóng gói thành giao diện dòng lệnh thân thiện, nhất quán về exit code cho Dev/QC/BrSE, đồng thời cần một kho lưu trữ tập trung trên GitHub / GitHub Enterprise Server (GHES) hỗ trợ quy trình duyệt PR, truy vấn nhanh, theo dõi dashboard và rollback theo phiên bản mà không phát sinh xung đột merge trên file index toàn cục.

## Current State
- `core-and-eval` cung cấp lỗi chuẩn (`SkillBuilderError`), config, `StateStore`, port `RegistryAdapter` và stage `eval`.
- `build-and-mcp` cung cấp `PipelineOrchestrator` (`build`, `resume`), đầu ra `.claude/skills/<name>/`, `SKILL_DESIGN.md` và `evalSummary`.
- Chưa có adapter GitHub/GHES, chưa có CLI binary (`skillbuilder`), các lệnh quản trị (`publish`, `rollback`, `list`, `inspect`, `dashboard`, `status`, `doctor`, `clean`), hay xử lý nhãn cảnh báo `onlyGeneratedTests`.

## Desired Outcome
- Hoàn thiện **CUJ 3 (`publish`, `rollback`)** và **CUJ 4 (`list`, `inspect`, `dashboard`, `status`, `doctor`, `clean`)** cùng điểm vào CLI `skillbuilder` cho toàn bộ V1 (`eval`, `build`, `resume` và các lệnh registry).
- Quản trị skill trên kho private GitHub/GHES bằng `skills/<name>/skill.manifest.json` (không có file index toàn cục → 0 xung đột PR; 1 API call qua branch SHA + tree/blob cache).
- Quy tắc governance khi `publish`: cho phép publish skill chỉ có test do AI sinh (`onlyGeneratedTests`), nhưng bắt buộc gắn nhãn cảnh báo rõ ràng trong PR description và `skill.manifest.json`.
- CLI ánh xạ mã thoát chính xác (`0`=PASSED, `1`=FAILED, `2`=ABORTED/config/auth/declined, `3`=BUDGET_EXCEEDED, `4`=PAUSED_HITL) và Ink `dashboard` có bảo vệ TTY (tự động fallback text thuần khi không phải TTY).

## Approach
- **GitHub/GHES Registry Adapter**: Triển khai port `RegistryAdapter` bằng `@octokit/rest` (hỗ trợ `GITHUB_API_URL` cho GHES, lấy token qua `gh auth token --hostname` hoặc `GITHUB_TOKEN`), dùng Git Data API để tạo nhánh/commit/PR nguyên tử cho `publish` và `rollback <skill>@<version>`, tương thích bố cục `gh skill` (T60), và dùng SHA + tree/blob cache cho `list`/`inspect`/`dashboard`.
- **CLI Layer**: Xây dựng `src/cli/bin.ts` bằng `commander` với `exitOverride()` (T62) để ánh xạ mọi `SkillBuilderError` và trạng thái pipeline sang exit codes 0–4; cung cấp đầy đủ subcommands (`doctor`, `eval`, `build`, `resume`, `publish`, `rollback`, `list`, `inspect`, `status`, `clean`) — không có lệnh `package` rời (T48).
- **Dashboard**: Dùng `ink`/`react` cho lệnh `dashboard` kèm TTY guard để hiển thị tóm tắt điểm đánh giá, phiên bản và trạng thái các skill từ registry/runs cục bộ.

## Scope
- **In Scope**:
  - `GitHubRegistryAdapter` (`@octokit/rest`, GHES `GITHUB_API_URL`, `gh auth token --hostname` / `GITHUB_TOKEN`, Git Data API, branch SHA + tree/blob cache).
  - Schema và quản lý `skills/<name>/skill.manifest.json` (bắt buộc có `evalSummary` không null, gắn nhãn cảnh báo nếu `onlyGeneratedTests`).
  - Luồng PR-based `publish` và `rollback <skill>@<version>`.
  - CLI entrypoint (`src/cli/bin.ts`, `commander` + `exitOverride()`, ánh xạ exit codes 0–4).
  - Các lệnh: `doctor` (kiểm tra Node, `claude`, `gh`, config, MCP), `eval`, `build`, `resume`, `publish`, `rollback`, `list`, `inspect`, `status`, `clean`, `dashboard` (Ink + TTY guard).
- **Out of Scope**:
  - Lõi đánh giá và thực thi Claude (`core-and-eval`).
  - Lõi ingest, authoring và tối ưu (`build-and-mcp`).
  - Web UI / Portal (V2), lệnh `import`, auto Git tags, GitHub Actions CI eval gate, lệnh `package` rời.

## Boundary Candidates
- `github-registry-adapter`: `@octokit/rest` client, auth (`gh auth token --hostname` / `GITHUB_TOKEN`), Git Data API PR `publish`/`rollback`, SHA/blob cache, `skill.manifest.json`.
- `cli-commands`: `commander` router, `exitOverride()`, error-to-exit-code mapper, các subcommands (`doctor`, `eval`, `build`, `resume`, `publish`, `rollback`, `list`, `inspect`, `status`, `clean`).
- `cli-dashboard`: Giao diện `ink`/`react` cho `dashboard` với TTY guard và fallback non-TTY.

## Out of Boundary
- Không chứa logic nghiệp vụ đánh giá, chấm điểm, ingest hay tối ưu skill (chỉ gọi orchestrator/use-cases từ `core-and-eval` và `build-and-mcp`).
- Không tạo hay duy trì file index toàn cục trong GitHub repo.
- Không chặn publish chỉ vì `onlyGeneratedTests` (chỉ gắn nhãn cảnh báo).

## Upstream / Downstream
- **Upstream**:
  - `core-and-eval` (`SkillBuilderError`, config schema, `StateStore`, `RegistryAdapter` port, `eval` stage).
  - `build-and-mcp` (`PipelineOrchestrator` cho `build`/`resume`, `ImpactConfirmer`, `agentskills-validator`, đầu ra skill + `SKILL_DESIGN.md`).
- **Downstream**: Người dùng cuối (Dev, QC/QA, BrSE) chạy trực tiếp CLI `skillbuilder`; nền tảng V2 Web UI sau này sẽ dùng lại Headless Core (`skillbuilder/core` + `skillbuilder/adapters`) mà không phụ thuộc lớp CLI.

## Existing Spec Touchpoints
- Tiêu thụ trực tiếp các ports, schemas, orchestrator và validator từ `core-and-eval` và `build-and-mcp`.

## Constraints
- Ngôn ngữ tài liệu spec: Tiếng Việt (`vi`).
- Bắt buộc không tạo file index toàn cục trên repo registry để tránh merge conflict khi nhiều PR mở song song.
- `publish` chỉ chấp nhận skill có `evalSummary` không null (S1); nếu `onlyGeneratedTests === true` thì gắn nhãn cảnh báo (không chặn).
- Không dùng biến môi trường `SKILLBUILDER_*` (T68); chỉ hỗ trợ `GITHUB_API_URL` / `GITHUB_TOKEN` và `gh auth token` cho xác thực GitHub/GHES.
- Mọi lỗi CLI đi qua `commander.exitOverride()` + `SkillBuilderError` mapping chuẩn exit codes 0–4 (T62).
