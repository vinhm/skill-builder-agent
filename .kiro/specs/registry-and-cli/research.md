---
depends_on: [requirements.md]
---
# Nghiên cứu & Quyết định Thiết kế: `registry-and-cli`

## Summary
- **Feature**: `registry-and-cli`
- **Discovery Scope**: Complex Integration (tích hợp trên nền `core-and-eval` và `build-and-mcp`, làm việc với GitHub/GHES Git Data API, `commander` CLI và Ink/React TUI).
- **Key Findings**:
  - `SkillRegistry` port ở `core-and-eval` (`fetchIndex`, `publishViaPr`, `rollbackViaPr`) đã ổn định; `GitHubRegistryAdapter` có thể mở rộng tham số tùy chọn cho ngữ cảnh PR (`holdoutEvalCount`, `previousHoldoutScores`, `provenanceSources`, `scriptFiles`) mà vẫn tương thích cấu trúc TypeScript 100% với port gốc.
  - Chuỗi Git Data API của `@octokit/rest` (`getRef` → `getCommit` → `getTree` → `createBlob` → `createTree(base_tree)` → `createCommit` → `createRef` → `pulls.create`) cho phép ghi nguyên tử toàn bộ thư mục `skills/<name>/` và xóa tệp thừa bằng `{ sha: null }` trong 1 commit duy nhất mà không cần clone Git cục bộ hay cài đặt lệnh `git`.
  - `commander.exitOverride()` chặn mọi lời gọi `process.exit()` nội bộ của `commander`, giúp `src/cli/index.ts` hoàn toàn kiểm thử được và ánh xạ nhất quán `--help`/`--version` → `0`, lỗi cú pháp → `2`, kết hợp ánh xạ `RunState` và `SkillBuilderError` theo bảng mã thoát `0`–`4` (T62).
  - Bảo vệ TTY cho Ink `dashboard` bắt buộc kiểm tra đồng thời `process.stdout.isTTY && process.stdin.isTTY` (N11) để tránh treo khi đầu vào bị pipe hoặc chạy trong môi trường CI/non-interactive.

---

## Research Log

### 1. Bố cục Kho Skill & Đồng bộ Hóa `gh skill` (T60)
- **Context**: Cần quản trị nhiều skill trên kho private GitHub/GHES mà không sinh merge conflict khi nhiều PR mở song song, đồng thời tương thích với bố cục cài đặt `gh skill`.
- **Sources Consulted**: `docs/designs/skill-builder-agent.md` (§6, #15), `docs/consolidated_review_report.md` (T60), `.kiro/specs/core-and-eval/design.md`.
- **Findings**:
  - Đặt mỗi skill độc lập tại `skills/<name>/` cùng `skills/<name>/skill.manifest.json`. Không tồn tại tệp `index.json` toàn cục → hai PR phát hành `skills/a/` và `skills/b/` không chạm chung bất kỳ tệp nào.
  - Khi tra cứu (`list`, `inspect`, `dashboard`), bước 1 gọi `repos.getBranch` hoặc `git.getRef` (1 lời gọi) so với `branchSha` trong `.skillbuilder/registry-cache.json`. Nếu trùng → trả ngay cache cục bộ (tổng 1 API call). Nếu khác → gọi `git.getTree({ recursive: "true" })` (lời gọi thứ 2), lọc các đường dẫn `skills/<name>/skill.manifest.json`, và chỉ tải `git.getBlob` cho những manifest có `blobSha` khác với cache.
- **Implications**: Đảm bảo đúng mục tiêu hiệu năng 1 API call khi kho không đổi và tải tăng dần theo từng skill khi có thay đổi.

### 2. Chuỗi Git Data API cho `publish` và `rollback` (T60, OQ5)
- **Context**: Một skill có nhiều tệp (`SKILL.md`, `references/*`, `scripts/*`, `assets/*`, `skill.manifest.json`). Phiên bản mới có thể xóa tệp cũ, và `rollback` phải phục hồi tệp cũ nhưng giữ nguyên lịch sử `history[]` của manifest hiện hành.
- **Sources Consulted**: `docs/consolidated_review_report.md` (T48, T58, T59, T60, OQ5).
- **Findings**:
  - `publish` dùng bản skill tại `runs/<run-id>/skill/` (áp dụng đồng nhất cho cả phiên `build` và phiên `eval` CUJ 5), tự tính SemVer mới (`0.1.0` nếu mới, hoặc bump `patch`/`minor`/`major` từ bản trên nhánh chính) và checksum SHA-256 từng tệp.
  - Để xóa tệp từng tồn tại ở phiên bản trước nhưng không còn ở phiên bản mới, đọc danh sách đường dẫn hiện có dưới `skills/<name>/` từ `git.getTree(baseTreeSha, recursive: true)` và thêm entry `{ path, mode: "100644", type: "blob", sha: null }` vào `createTree`.
  - `rollback <skill>@<version>` duyệt `repos.listCommits({ path: "skills/<name>/skill.manifest.json" })`, đọc blob manifest tại từng commit để tìm đúng `version === targetVersion`, lấy cây `skills/<name>/` tại commit mục tiêu (bỏ qua `skill.manifest.json` cũ), nối mục lịch sử mới với mô tả ``rollback về `<version>` `` vào manifest hiện hành (tăng `patch`), rồi tạo commit và PR mới.
  - Theo quyết định OQ5: `publish` bắt buộc `evalSummary !== null` (S1), nhưng khi `onlyGeneratedTests === true` thì **không chặn** mà gắn nhãn cảnh báo rõ ràng trong PR description và `skill.manifest.json`.
- **Implications**: Tách bộ dựng nội dung PR thành mô-đun thuần `pr-formatter.ts` để dễ kiểm thử đơn vị cho mọi trường hợp cảnh báo (`onlyGeneratedTests`, `scripts/`, `holdoutEvalCount`, `rollback`).

### 3. Xác thực GitHub / GHES và Quy tắc Biến Môi trường (T60, T68)
- **Context**: Hỗ trợ cả `github.com` và GHES doanh nghiệp mà không dùng lớp `SKILLBUILDER_*` hay nhúng PAT vào URL.
- **Sources Consulted**: `docs/consolidated_review_report.md` (T60, T68), `.kiro/specs/core-and-eval/design.md`.
- **Findings**:
  - Thứ tự ưu tiên token: `process.env.GITHUB_TOKEN` (nếu không rỗng) → chạy `gh auth token --hostname <host>` qua `ProcessRunner` (`core-and-eval`).
  - `<host>` được suy từ `GITHUB_API_URL` / `config.github.apiUrl` (ví dụ `https://git.corp.example.com/api/v3` → `git.corp.example.com`), mặc định `github.com`.
  - Khi `baseUrl` khác mặc định `https://api.github.com`, truyền trực tiếp `baseUrl` vào `new Octokit({ auth, baseUrl })`.
- **Implications**: Đóng gói logic này vào `github-auth.ts` tách biệt khỏi `github-registry.ts` để test đơn vị không cần gọi `gh` thật.

### 4. Mô hình Lỗi, Mã Thoát CLI & Xác nhận Tác động (T48, T50, T62, N11)
- **Context**: Đảm bảo `src/cli/index.ts` import được trong test mà không thoát tiến trình, không tồn tại lệnh `package` rời, và `ImpactConfirmer` bảo vệ an toàn cho `scripts/` do AI sinh.
- **Sources Consulted**: `docs/consolidated_review_report.md` (T48, T50, T62, N2, N11), `.kiro/specs/build-and-mcp/design.md`.
- **Findings**:
  - `commander` với `.exitOverride()` ném `CommanderError` có trường `code` (`commander.helpDisplayed`, `commander.version` → mã `0`; các lỗi cú pháp/thiếu đối số → mã `2`).
  - `RunResult.state` ánh xạ trực tiếp: `PASSED` → `0`, `FAILED` → `1`, `ABORTED` → `2`, `BUDGET_EXCEEDED` → `3`, `PAUSED_HITL` → `4`.
  - `SkillBuilderError`: `BUDGET_EXCEEDED` → `3`; tất cả `ErrorKind` còn lại → `2`.
  - `CliImpactConfirmer`: kiểm tra `summary.scriptFiles.some(f => f.aiGenerated)`. Nếu có script do AI sinh, cờ `--yes` bị bỏ qua và buộc xác nhận TTY (trả `false` nếu không có TTY).
- **Implications**: Tập trung hóa bảng ánh xạ mã thoát vào `src/cli/exit-codes.ts` và tách `src/cli/bin.ts` chỉ làm vỏ bọc mỏng gọi `runCli(process.argv)`.

---

## Architecture Pattern Evaluation

| Option | Description | Strengths | Risks / Limitations | Notes |
|--------|-------------|-----------|---------------------|-------|
| Hexagonal Adapter + Thin CLI Presentation (Selected) | `GitHubRegistryAdapter` trong `src/adapters/registry/`, CLI trong `src/cli/` chỉ định tuyến, xác nhận tác động và hiển thị | Tuân thủ chặt ranh giới 3 tầng của `roadmap.md`; `src/cli/index.ts` dễ test bằng DI; tái sử dụng `core` + `adapters` cho V2 Web UI | Cần composition root nhỏ ở `src/cli/composition.ts` | Khớp 100% kiến trúc từ Wave 1 & Wave 2 |
| Gọi lệnh `git` + `gh pr create` trực tiếp | Clone repo kho cục bộ, chỉnh file, commit/push, gọi `gh pr create` | Quen thuộc với thao tác tay | Cần thư mục clone tạm, dễ lỗi trạng thái git trên Windows, khó xóa tệp thừa nguyên tử, phụ thuộc `git` + `gh` cho mọi lệnh | Đã bác bỏ (T60 chọn Git Data API qua `@octokit/rest`) |

---

## Design Decisions

### Decision: Mở rộng cấu trúc tùy chọn trên `GitHubRegistryAdapter.publishViaPr` mà không đổi `SkillRegistry` port
- **Context**: `SkillRegistry.publishViaPr` đã chốt ở `core-and-eval`, nhưng mô tả PR của `publish` cần thêm `holdoutEvalCount`, `previousHoldoutScores`, `provenanceSources`, `scriptFiles`.
- **Alternatives Considered**:
  1. Sửa `src/core/ports/interfaces.ts` ở `core-and-eval`.
  2. Giữ nguyên port ở `core-and-eval`; cho phép `GitHubRegistryAdapter.publishViaPr` nhận thêm các trường tùy chọn (`PublishPrMetadata`) trong tham số đầu vào.
- **Selected Approach**: Phương án 2.
- **Rationale**: Không vi phạm ranh giới sở hữu tệp của `core-and-eval`, giữ 100% tương thích kiểu TypeScript, tránh gây revalidation ngược sang Wave 1 và Wave 2.
- **Trade-offs**: Người gọi qua giao diện tổng quát `SkillRegistry` vẫn hoạt động bình thường; lệnh `publish.ts` truyền đầy đủ metadata để mô tả PR chi tiết nhất.
- **Follow-up**: Kiểm tra kiểu gán `const reg: SkillRegistry = new GitHubRegistryAdapter(...)` trong bài test biên dịch TypeScript.

### Decision: Tách `render-plain.ts` khỏi `tui.tsx` cho `dashboard`
- **Context**: `dashboard` cần chạy tương tác bằng Ink/React trên TTY và fallback bảng văn bản thuần khi `!stdout.isTTY || !stdin.isTTY`.
- **Alternatives Considered**:
  1. Dùng Ink render tĩnh ra chuỗi ngay cả khi không phải TTY.
  2. Tách hàm thuần `renderPlainDashboardTable(entries)` trong `render-plain.ts` và chỉ nạp/mount Ink khi cả `stdout.isTTY` và `stdin.isTTY` đều là `true`.
- **Selected Approach**: Phương án 2.
- **Rationale**: Tránh mã ANSI rác hoặc treo stdin khi chạy trong pipe/CI; dễ kiểm thử đơn vị cho cả chế độ non-TTY lẫn TTY.
- **Trade-offs**: Thêm một tệp nhỏ `render-plain.ts`, đổi lại độ tin cậy cao trên Windows và POSIX.

---

## Risks & Mitigations
- **Giới hạn rate-limit API khi `rollback` duyệt lịch sử dài** — Chỉ truy vấn lịch sử commit theo đường dẫn `skills/<name>/skill.manifest.json` (`per_page: 30`), dừng ngay khi tìm thấy phiên bản khớp.
- **Xung đột tên nhánh khi chạy `publish` hoặc `rollback` nhiều lần liên tiếp** — Gắn hậu tố ngắn ngẫu nhiên/timestamp (`skillbuilder/publish-<name>-v<version>-<shortId>`) cho tên nhánh PR.
- **Nhầm lẫn quyền khi chạy `clean` trên phiên đang chạy** — Kiểm tra khóa `.lock` kèm PID sống (`process.kill(pid, 0)`) trước khi liệt kê/xóa để không xóa phiên đang hoạt động.
- **Khác biệt hành vi TTY trên Windows PowerShell / Git Bash** — Kiểm tra đồng thời `Boolean(stdin.isTTY && stdout.isTTY)` và hỗ trợ tiêm stream giả (`stdin`/`stdout`) trong test để kiểm chứng cả hai nhánh.

---

## References
- `docs/designs/skill-builder-agent.md` (§6, Detailed Implementation Plan #15, #16)
- `docs/consolidated_review_report.md` (T48, T50, T58, T59, T60, T62, T68, OQ5, N2, N4, N11)
- `.kiro/specs/core-and-eval/design.md` (`CoreErrors`, `ConfigLoader`, `ArtifactSchemas`, `CorePorts`, `StateStore`, `ProcessRunner`)
- `.kiro/specs/build-and-mcp/design.md` (`AgentSkillsValidator`, `SkillDesignDocGenerator`, `PipelineOrchestrator`, `AgentMcpSource`)
