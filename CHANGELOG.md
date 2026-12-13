# Changelog

Mọi thay đổi đáng chú ý của **SkillBuilderAgent** (`skillbuilder`) được ghi ở đây.

Định dạng theo [Keep a Changelog](https://keepachangelog.com/vi/1.1.0/), phiên bản theo
[Semantic Versioning](https://semver.org/lang/vi/). Commit theo
[Conventional Commits](https://www.conventionalcommits.org/).

## Unreleased

Chưa có thay đổi sau `0.1.0`.

## 0.1.0 — 2026-12-14

Bản V1 đầu tiên: pipeline 6 giai đoạn, bộ máy đánh giá định lượng, kho GitHub/GHES, CLI 15 lệnh,
cổng tương tác trong Claude Code và portal web local.

**Phạm vi:** 9 commit · 120 tệp thay đổi · +34 081 / −102 dòng.

### Added — Nền tảng lõi và đánh giá (`core-and-eval`)

- Hợp đồng dữ liệu Zod `schema_version: "1.0"` cho 10 nhóm artifact: manifest, eval suite/report,
  trigger trace, baseline cache, metrics, source bundle, optimize history, skill manifest, registry cache.
- Cấu hình `skillbuilder.config.json` (strict, CLI > `GITHUB_*` > file > mặc định; bỏ qua `SKILLBUILDER_*`),
  `SkillBuilderError` theo `ErrorKind`, PRNG có seed, prompt registry dạng hằng TS.
- `StateStore` ghi nguyên tử + `.lock` theo PID, tự tạo `.skillbuilder/.gitignore`; `BudgetTracker` với
  4 trần ngân sách, dự phòng holdout và `metrics.json` ghi tuần tự.
- `SecretRedactor` (port `SecretScanner` + 4 luật riêng) và `SecretlintScanner`; `assertNoSecrets` chặn publish.
- `UnifiedScorer`: `triggerF1` (0/0→0), `qualityWinRate`, `score = 0.5·F1 + 0.5·winRate`, sàn chất lượng 0.6.
- Stage `test-gen` (chia `optimization`/`holdout` theo seed) và `eval` (5 quy tắc CUJ 5, ngưỡng lỗi hạ tầng
  `>10% và ≥2`, redact + ghi `eval.report.json`/`trigger-trace.json`/`transcripts/`).

### Added — Adapter hạ tầng

- `ProcessRunner`: `extendEnv: false` + `ENV_ALLOWLIST`, prompt qua stdin, `maxBufferBytes`, timeout tự đếm và
  kill **cả cây tiến trình** (Windows `taskkill /T /F`, POSIX process group).
- `CleanRoomWorkspace` + `TriggerTraceParser` (JSONL → `TriggerTrace`, `referencesRead`, `scriptsRun`, `usage`).
- `ClaudeCliAdapter`: `stream-json`, `--permission-mode dontAsk`, allowlist theo nhánh, retry lỗi tạm thời,
  quota → `BUDGET_EXCEEDED`, timeout trả `timedOut`.
- `CliLlmProvider`: `--output-format json --tools ""`, redact trước khi gửi, retry sai schema ≤ 2.
- `PromptfooEvalEngine`: matrix 2 provider hàm, tắt telemetry/cache, baseline cache theo run, một đường judge.
- `phase0-verify.ts`: harness kiểm chứng `claude -p` (nhận biết kích hoạt, cờ cô lập, JSON hợp lệ), có `--dry-run`.

### Added — Pipeline build (`build-and-mcp`)

- `ContextChunker`: ước lượng token đa ngôn ngữ (ASCII ×0.25, ngoài ASCII ×1.0, trừ 4 000 đệm), cắt theo tiêu đề → đoạn → dòng.
- `LocalFileConnector`: globby + `.gitignore`, lọc binary, DOCX → GFM (chuẩn hoá bảng không header), PDF có lớp chữ;
  PDF scan vào `droppedItems` (`scanned-pdf-no-text-layer`).
- `AgentMcpSource` sau cổng Phase 0: cấm wildcard `mcp__<server>`, bắt buộc allowlist từng tool, nội dung chỉ từ `toolResults`.
- `IngestStage`, `DesignStage` (đọc trực tiếp `01-sources/*.md`, không tạo artifact phân tích trung gian),
  `OptimizeController` (4 điều kiện dừng, `sanitizeRevisionEdits`, holdout **một lần**), `PackageStage`.
- `AgentSkillsValidator` (8 luật error/warning) và `SKILL_DESIGN.md` sinh tất định bằng mã.
- `SkillCreatorAuthor`: bản ghim `skill-creator` + fallback prompt nội bộ; `Bash` chỉ khi bật script.

### Added — Kho phân phối GitHub/GHES (`registry-and-cli`)

- `resolveGitHubAuth`: `GITHUB_TOKEN` → `gh auth token`, không đọc `SKILLBUILDER_*`, token không lộ trong lỗi.
- `RegistryCacheStore` (atomic, theo `<host>/<owner>/<repo>`) và formatter PR (cảnh báo `onlyGeneratedTests` ở đầu,
  target rollback trong backtick).
- `GitHubRegistryAdapter` qua Git Data API: index **1 API call** khi kho không đổi, publish/rollback nguyên tử
  (blob → tree → commit → branch → PR), xoá tệp thừa bằng `sha: null`, map 401/403/404/5xx.

### Added — CLI

- Router `commander` với `exitOverride`, bảng mã thoát `0`–`4` (`PASSED`/`FAILED`/`ABORTED`/`BUDGET_EXCEEDED`/`PAUSED_HITL`).
- `CliImpactConfirmer`: luôn in bảng tác động; **script AI sinh luôn cần xác nhận TTY**, `--yes` không bỏ qua.
- 15 lệnh: `doctor`, `build`, `eval`, `resume`, `publish`, `rollback`, `list`, `inspect`, `status`, `clean`,
  `dashboard`, `plan`, `decide`, `portal`, `agent install`. Không có lệnh `package` rời.
- Dashboard TTY-guarded: bảng tĩnh khi non-TTY, Ink TUI khi có TTY.
- Barrel công khai `skillbuilder/core` (96 export) và `skillbuilder/adapters` (39 export).

### Added — Cổng tương tác (Claude Code)

- `plan` chỉ đọc (phân loại nguồn, cảnh báo, impact, `questions[]`, `planId` tất định) — không tạo run, không gọi agent.
- `InteractionDecisions` + `--decisions`/`--strict-plan` cho `build`/`eval`/`resume`; **cờ CLI thắng**, mỗi lần ghi đè vào `changes[]`.
- `interaction.json` (`schema_version: "1.0"`) lưu request, plan snapshot, decisions, confirmations, postRun; redact + ghi nguyên tử.
- `decide <run-id>` ghi quyết định hậu kiểm (approve/reject/hold/publish/rollback); hai event additive
  `interaction-recorded`/`interaction-decided`.
- Asset `assets/claude/skills/skillbuilder-build/**` + subagent, cài bằng `skillbuilder agent install`.

### Added — Portal web

- `PortalMetadataStore` (`.skillbuilder/portal/skills/<name>.json`): atomic, redact, chặn `..`/`/`/`\`, giữ `createdAt`.
- `generatePortalDocs` tất định sinh `USAGE.md`, `FUNCTIONS.md`, `STRUCTURE.md` vào `runs/<id>/docs/` khi build;
  publish chèn mục "Tài liệu cho người dùng" vào PR.
- `node:http` server: token mỗi phiên (`timingSafeEqual`), body ≤ 1 MiB, `Cache-Control: no-store`, SSE `PipelineEvent`,
  API cho skills/plan/build/resume/decide/publish, phục vụ SPA tĩnh.
- SPA ba khung tiếng Việt (danh sách skill · metadata + xem trước docs · tiến trình 6 giai đoạn với Resume/Decide/Publish).
- Lệnh `skillbuilder portal [--port --host --token --no-open --json]` và `/skillbuilder-portal` trong Claude Code.

### Changed

- `goal-and-requirements.md`: **Web UI/portal** chuyển từ phi mục tiêu V2 sang năng lực chính thức; non-goal mới chỉ còn
  "portal đa người dùng / SSO / multi-tenant".
- `PipelineEventType` mở rộng additive; consumer cũ bỏ qua loại lạ mà không lỗi.
- `build` không còn `requiredOption("--source")` — nguồn có thể đến từ `--decisions`; thiếu cả hai → `CONFIG_INVALID`.
- `publishRun` tách khỏi command để portal dùng lại cùng logic kiểm tra.
- Đường dẫn tương đối trong `plan`/`--decisions` resolve theo `cwd` của lệnh, không theo `process.cwd()`.
- `runCli` in `error: <message>` ra stderr khi exit khác 0 và lưu/khôi phục `process.exitCode` giữa các lần gọi.
- `agent install` copy thêm `commands/` vào `.claude/commands/`.
- ESLint bỏ qua `assets/**` (JS trình duyệt); Vitest nâng `testTimeout`/`hookTimeout` lên 30 s cho coverage.

### Security

- Redaction ở mọi cửa ngõ: trước khi ghi nguồn, gửi LLM, ghi transcript/báo cáo, trước publish.
- Tiến trình con không kế thừa credential (`ANTHROPIC_API_KEY`, `GITHUB_TOKEN` bị loại).
- Script AI sinh bắt buộc xác nhận tương tác; `allowed-tools` bị cấm trong skill do build sinh.
- Nguồn MCP mặc định tắt cho tới khi Phase 0 xác nhận lọc từng tool; cấm wildcard.
- Portal bind loopback + token ngẫu nhiên mỗi phiên; token chỉ in ra stdout.

### Documentation

- Ba spec V1 (`core-and-eval`, `build-and-mcp`, `registry-and-cli`) đánh dấu hoàn tất + ghi Implementation status.
- Hai spec mới: `.kiro/specs/interactive-gateway/`, `.kiro/specs/web-portal/` (requirements · design · tasks · spec.json).
- `goal-and-requirements.md` và `architecture.md` cập nhật 5 module, trạng thái hiện thực và các sai lệch có chủ đích.
- Tài liệu kỹ thuật HTML (`SkillBuilderAgent — Technical Design Document`) 20 mục, 9 hình, 11 tình huống —
  **lưu ngoài git** tại `.thinkrail/context/skillbuilder-technical-design.html`.

### Tests

- **369 test / 48 file** (trước bản này: 14 file / 143 test); coverage nhánh `src/core/**` **86,96%** (ngưỡng 85%).
- 5 suite tích hợp offline: `eval-e2e`, `build-pipeline-e2e`, `registry-cli-e2e`, `interactive-gateway-e2e`,
  `web-portal-e2e` — tất cả dùng fake adapter, không cần `claude` CLI hay mạng.
- HTTP server test bằng `fetch` thật (auth, CRUD, plan/build/decide/publish, 404/409, SSE).

### Known limitations

- **Phase 0 chưa chạy** trên `claude` CLI thật: nhận biết kích hoạt, cờ cô lập cấu hình user và tên sự kiện
  `stream-json` vẫn là giả định.
- `publish`/`rollback` **chưa kiểm chứng với GitHub/GHES thật** (test dùng Octokit in-memory).
- Portal **chưa thử trong trình duyệt thật** (mới kiểm chứng HTTP/SSE bằng `fetch`/`curl`).
- Không có sandbox: agent và script chạy với quyền người dùng; không OCR PDF scan; precision trigger là cận trên.

## Bản đồ commit

| Commit | Nhóm thay đổi |
|---|---|
| `d7da490` | chore(repo): dependencies, tsconfig, ESLint/Vitest config |
| `48a9436` | feat(adapters): process runner, clean room, trace, Claude runner, LLM provider, eval engine |
| `8566cea` | feat(build): ingest, design, optimize, package, validator, design doc |
| `52df515` | feat(core): orchestrator, interaction record, portal metadata |
| `4069fa2` | feat(registry): auth, cache, PR formatter, Git Data adapter |
| `96bc1bb` | feat(portal): HTTP/SSE server, SPA, Claude Code command |
| `32c69b8` | feat(cli): router, exit codes, 15 commands, barrels, skill assets |
| `e8f4738` | test(integration): five end-to-end suites |
| `dcadb0e` | docs(specs): V1 status, gateway + portal specs, goal/architecture |

