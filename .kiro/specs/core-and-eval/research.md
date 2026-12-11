---
depends_on: [requirements.md]
---
# Nghiên cứu & Quyết định Thiết kế: `core-and-eval`

---
**Mục đích**: Ghi lại các phát hiện khám phá kiến trúc, phân tích đánh đổi từ Review 2 (T41–T73) và các quyết định thiết kế nền tảng định hình `design.md` của spec `core-and-eval`.
---

## Summary
- **Feature**: `core-and-eval`
- **Discovery Scope**: New Feature (Greenfield — Spec nền tảng đầu tiên của `SkillBuilderAgent`)
- **Key Findings**:
  - Kiến trúc Hexagonal 3 lớp (`src/core/`, `src/adapters/`, `src/cli/`) trong một Single TypeScript Package với subpath exports (`skillbuilder/core`, `skillbuilder/adapters`, `skillbuilder/cli`) và cưỡng chế bằng ESLint `no-restricted-imports` giúp cô lập hoàn toàn tầng lõi khỏi hạ tầng, giải quyết triệt để mâu thuẫn `secretlint` trong lõi (T42).
  - Giữ `promptfoo` làm bộ chạy ma trận kiểm thử (`with-skill` vs `no-skill`, `concurrency`, `repeats`) nhưng tắt hoàn toàn chấm điểm nội bộ (`select-best`) và chỉ dùng **1 đường chấm điểm duy nhất** qua `CliLlmProvider` pairwise judge (T44) giúp tránh mâu thuẫn hai cơ chế chấm điểm và hỗ trợ kết quả hòa (`tie`).
  - Các quyết định cắt gọn an toàn từ Review 2 (baseline cache giới hạn theo run T47, tắt mặc định script T45, bỏ `userTestCommand`/`fixtures` T49, bỏ `SKILLBUILDER_*` env T68, tập trung `BudgetTracker` trong core T57, đóng gói prompt dạng hằng TS T66) giảm đáng kể bề mặt lỗi và độ phức tạp mà không làm mất giá trị cốt lõi của CUJ 5 (`eval <skill-dir>`).

## Research Log

### 1. Ranh giới Hexagonal & Tách `SecretScanner` (T42)
- **Context**: Thiết kế ban đầu đặt `secret-redactor.ts` trong `src/core/security/` nhưng bọc trực tiếp `secretlint`, mâu thuẫn với luật ESLint cấm `src/core/` import thư viện hạ tầng (`@secretlint/*`). Ngoài ra, cấu hình `paths` trong `no-restricted-imports` không chặn được wildcard `@secretlint/*`.
- **Sources Consulted**: `docs/designs/skill-builder-agent.md`, `docs/consolidated_review_report.md` (T42, T51).
- **Findings**:
  - `@secretlint/core` cung cấp API bất đồng bộ (`lintSource`), nên cổng `SecretScanner` cần trả `Promise<SecretFinding[]>`.
  - Luật ESLint cho `src/core/**` phải dùng `patterns` (`group: ["@secretlint/*", "**/adapters/**", "**/cli/**"]`) kết hợp `paths` cho các gói hạ tầng cụ thể.
  - Các luật regex đặc thù cho V1 (Notion `secret_`/`ntn_`, Atlassian, Backlog, Anthropic `sk-ant-`) không phụ thuộc thư viện ngoài và có thể đặt thuần TypeScript trong `src/core/security/secret-redactor.ts` song song với kết quả từ `SecretScanner`.
- **Implications**: Định nghĩa port `SecretScanner` trong `src/core/ports/interfaces.ts` và hiện thực `SecretlintScanner` trong `src/adapters/security/secretlint-scanner.ts`.

### 2. Giữ `promptfoo` làm Matrix Runner + 1 Đường Chấm Điểm Pairwise Judge (T44)
- **Context**: Tài liệu gốc mô tả đồng thời hai cách chấm `quality`: dùng assertion `select-best` của `promptfoo` (§5) và gọi `LlmProvider` từ `promptfoo-adapter.ts` (file #13). `select-best` không hỗ trợ kết quả `tie` và có nguy cơ gọi grader mặc định ngoài `claude -p`.
- **Sources Consulted**: `roadmap.md` (quyết định chốt Review 2), `docs/consolidated_review_report.md` (T44, N7).
- **Findings**:
  - `promptfoo` hỗ trợ API lập trình (`evaluate()`) với custom provider (object có `id()` và `callApi(prompt, context)`), điều khiển `maxConcurrency` và `repeat`, đồng thời tắt telemetry qua `PROMPTFOO_DISABLE_TELEMETRY=1` và đặt thư mục dữ liệu qua `PROMPTFOO_CONFIG_DIR` (cần đặt trước khi dynamic import `promptfoo`).
  - Chấm điểm `quality` được tách hoàn toàn ra khỏi assertion của `promptfoo`: sau khi `promptfoo` hoàn tất ma trận và trả về output của hai nhánh `with-skill` và `no-skill`, `PromptfooEvalEngine` gọi trực tiếp `LlmProvider.generateStructured(..., JudgePairwiseOutputSchema, { model: config.runner.judgeModel })` với thứ tự A/B xáo trộn bằng PRNG có seed.
  - Case `trigger-positive` và `trigger-negative` chỉ cần chạy nhánh `with-skill` (bỏ qua nhánh `no-skill` để tiết kiệm ~40% lượt gọi agent theo N7).
- **Implications**: Thêm tham số `opts?: { model?: string }` vào `LlmProvider.generateStructured`. Đặt biến môi trường tắt telemetry/cache của `promptfoo` trước khi nạp module.

### 3. Thực thi `claude -p` An Toàn, Clean-Room và Phase 0 (T52, T65)
- **Context**: `execa` mặc định kế thừa toàn bộ `process.env` (`extendEnv: true`), khiến biến như `ANTHROPIC_API_KEY` lọt vào tiến trình con và thay đổi cơ chế tính phí hoặc làm rò rỉ token. Ngoài ra, `--permission-mode dontAsk` cùng `--allowedTools` cần xác minh có cho phép tool `Skill` kích hoạt được hay không.
- **Sources Consulted**: `docs/designs/skill-builder-agent.md` (§5, Phase 0), `docs/consolidated_review_report.md` (T52, T65).
- **Findings**:
  - Bắt buộc đặt `extendEnv: false` trong `execa` và chỉ lọc qua `ENV_ALLOWLIST` tường minh (chỉ giữ biến hệ thống tối thiểu như `PATH`, `HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `TEMP`, `TMP`, `SystemRoot`, `ComSpec`, `LANG`, `TERM` để giữ phiên đăng nhập OAuth của `claude` nhưng loại bỏ hoàn toàn `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `AWS_*`).
  - Truyền prompt qua `stdin` (`input` của `execa`) để tránh giới hạn độ dài dòng lệnh trên Windows (~8191 ký tự với `cmd.exe` / 32KB `CreateProcess`).
  - Trên Windows dùng `taskkill /pid <pid> /T /F` khi timeout; trên POSIX dùng `detached: true` và `process.kill(-pid, "SIGKILL")` để diệt toàn bộ cây tiến trình.
  - Phase 0 kiểm chứng độc lập bằng script `scripts/phase0-verify.ts` chạy trực tiếp `claude -p`, không phụ thuộc thành phần chưa build (T43, T65).
- **Implications**: `ProcessRunner` cung cấp hợp đồng chặt chẽ cho mọi lời gọi `claude -p`. `ClaudeCliAdapter` sử dụng `CleanRoomWorkspace` (`os.tmpdir()/sba-eval-<id>`) và `TriggerTraceParser`.

### 4. Thống Kê Chống Overfit, Ngân Sách Tập Trung & Baseline Cache Theo Run (T47, T54, T57, T59)
- **Context**: Với tỷ lệ cũ 70/30 (~7 case holdout), chỉ 1 case đổi kết quả có thể làm lật cổng đạt/không đạt. Cache baseline dùng chung nhiều run tạo nhiều bài toán đồng bộ và khóa phức tạp trong khi mỗi lần `build` sinh bộ test mới.
- **Sources Consulted**: `docs/consolidated_review_report.md` (T47, T54, T57, T58, T59).
- **Findings**:
  - Đảo tỷ lệ mặc định: `eval.holdoutRatio = 0.7`, số case mặc định `positiveCases = 12`, `negativeCases = 12`, `qualityCases = 8` (tổng 32 case → ~10 `optimization`, ~22 `holdout` với `holdoutCount = max(1, floor(n * holdoutRatio))`).
  - `eval.repeats` chỉ chấp nhận số nguyên lẻ ≥ 1 để đa số kích hoạt không bao giờ hòa; PRNG `mulberry32` có seed cố định đảm bảo chia tập và xáo trộn A/B tái lập được.
  - Sàn chất lượng `qualityFloor = 0.6` (khớp chỉ số thành công S3 ≥ 0.6) và xử lý `0/0` bằng cách trả `triggerPrecision = 0` khi không có lần kích hoạt nào.
  - `BudgetTracker` tập trung trong core (`reserve()`, `record(usage)`, `reserveHoldoutMargin()`) là bên duy nhất ghi `metrics.json` qua `StateStore` (dùng hàng đợi ghi tuần tự để tránh race condition khi chạy song song).
  - Baseline cache lưu tại `.skillbuilder/runs/<run-id>/baseline-cache.json`, gắn `modelId` và `harnessVersion`; vô hiệu hóa khi `resume` đổi model.
- **Implications**: Loại bỏ hoàn toàn `.skillbuilder/cache/baselines/` toàn cục; giữ nguyên 5 quy tắc cho CUJ 5 (`kind: "eval"`, copy skill sang `runs/<run-id>/skill/`, chấm 1 lần không chia tập, không optimize/package).

## Architecture Pattern Evaluation

| Option | Description | Strengths | Risks / Limitations | Notes |
|--------|-------------|-----------|---------------------|-------|
| **Hexagonal (Ports & Adapters)** | Tách `src/core/` (thuần nghiệp vụ + ports + schemas) khỏi `src/adapters/` (CLI, promptfoo, secretlint, execa) và `src/cli/` | Test unit toàn bộ core không cần `claude` CLI; V2 Web UI tái sử dụng `skillbuilder/core`; cưỡng chế được bằng ESLint | Cần định nghĩa rõ các port và ánh xạ kiểu dữ liệu ở ranh giới | **Selected** — Khớp steering và roadmap |
| Layered MVC truyền thống | Tầng service gọi trực tiếp `execa`, `promptfoo`, `secretlint` | Ít file interface hơn | Không tách được core cho V2; khó mock; vi phạm yêu cầu cách ly hạ tầng | Bị loại |
| Monorepo nhiều package | Tách `@skillbuilder/core`, `@skillbuilder/adapters`, `@skillbuilder/cli` | Ranh giới vật lý ở cấp `package.json` | Phức tạp hóa build/publish/versioning cho V1 | Bị loại (OQ1 chốt Single Package + subpath exports) |

## Design Decisions (Synthesis Outcomes)

### Decision 1: Tách `SecretScanner` thành Port độc lập (Generalization & Boundary Fix — T42)
- **Context**: `src/core/` cần làm sạch bí mật nhưng không được import `@secretlint/core`.
- **Alternatives Considered**:
  1. Cho phép ngoại lệ ESLint cho `secretlint` trong `src/core/` — phá vỡ tính thuần khiết của core và kéo dependency nặng vào bundle core.
  2. Tách port `SecretScanner` trong `src/core/ports/` và hiện thực `SecretlintScanner` trong `src/adapters/security/`.
- **Selected Approach**: Phương án 2. `SecretRedactor` trong core nhận `SecretScanner` qua dependency injection, kết hợp kết quả quét từ adapter với bộ luật regex tùy chỉnh (Notion, Atlassian, Backlog, Anthropic).
- **Rationale**: Giữ `src/core/` hoàn toàn độc lập hạ tầng, dễ unit test với scanner giả và cho phép thay engine quét trong tương lai.
- **Trade-offs**: Hàm `redactSecrets` trở thành bất đồng bộ (`Promise<RedactResult>`).

### Decision 2: `promptfoo` Matrix Runner kết hợp Single Pairwise Judge qua `CliLlmProvider` (Build vs. Adopt — T44)
- **Context**: Cần chạy ma trận `with-skill` vs `no-skill` kèm lặp lại và song song, đồng thời chấm điểm `quality` công bằng có kết quả hòa (`tie`) thông qua `claude -p`.
- **Alternatives Considered**:
  1. Bỏ hoàn toàn `promptfoo`, tự viết vòng lặp concurrency.
  2. Dùng `promptfoo` cho cả chạy ma trận lẫn chấm điểm (`select-best`).
  3. Dùng `promptfoo` làm matrix runner (`with-skill` / `no-skill` custom providers) và chạy pairwise judge duy nhất qua `CliLlmProvider`.
- **Selected Approach**: Phương án 3 (theo quyết định chốt trong `roadmap.md`).
- **Rationale**: Tái sử dụng năng lực chạy ma trận, quản lý lặp và báo cáo thô của `promptfoo` (tuân thủ NG2) nhưng loại bỏ hoàn toàn mâu thuẫn hai đường chấm điểm và rủi ro rò rỉ dữ liệu sang grader mặc định của `promptfoo`.
- **Trade-offs**: Cần bọc cấu hình biến môi trường (`PROMPTFOO_DISABLE_TELEMETRY=1`, `PROMPTFOO_CONFIG_DIR`) trước khi dynamic import `promptfoo` và kiểm chứng API lập trình trong Phase 0 / integration test.

### Decision 3: Đơn giản hóa bề mặt Core (Simplification — T45, T47, T48, T49, T50, T68)
- **Context**: Review 2 chỉ ra nhiều thành phần dư thừa hoặc chưa có thiết kế đầy đủ cho V1 (`ExecutionRuntime`, `HostExecGuard`, global baseline cache, `userTestCommand`, `fixtures`, `SKILLBUILDER_*` env, schema `design`/`optimize`, `03-design.spec.json`, `07-package.manifest.json`).
- **Selected Approach**: Loại bỏ toàn bộ các thành phần thừa này khỏi `core-and-eval`. Giữ lại đúng tập tối thiểu các port và schema thực sự có bên tiêu thụ ở V1 (`core-and-eval`, `build-and-mcp`, `registry-and-cli`).
- **Rationale**: Giảm diện tích mã cần bảo trì, giảm rủi ro bảo mật mặc định (tắt script), và đảm bảo mọi schema/port đều được sử dụng 100%.

### Decision 4: Tập trung `BudgetTracker` & Chuẩn hóa `SkillBuilderError` trong Core (T57, T62)
- **Context**: Ghi `metrics.json` từ nhiều adapter gây mất dữ liệu khi chạy song song; các hàm core trước đây mô tả "trả mã thoát 2" gây lẫn trách nhiệm với tầng CLI.
- **Selected Approach**: `BudgetTracker` sống trong `src/core/pipeline/budget-tracker.ts`, là điểm duy nhất giữ chỗ (`reserve`), ghi nhận usage (`record`) và ghi nguyên tử `metrics.json` qua `StateStore`. Mọi lỗi trong core ném `SkillBuilderError` với `kind: ErrorKind`; tầng CLI ánh xạ `kind` / `RunState` sang mã thoát `0..4`.

## Risks & Mitigations
- **Rủi ro 1 — Hành vi thực tế của `claude -p` sai khác giả định (OQ4, `Skill` tool dưới `dontAsk`, định dạng `stream-json`)**: Giảm thiểu bằng Phase 0 Verification Harness (`scripts/phase0-verify.ts`) chạy trước khi hoàn thiện adapter thật, lưu fixture JSONL thực tế để khóa hành vi `TriggerTraceParser`.
- **Rủi ro 2 — `promptfoo` gửi telemetry hoặc ghi cache ngoài `.skillbuilder/`**: Giảm thiểu bằng cách đặt tường minh `PROMPTFOO_DISABLE_TELEMETRY=1`, `PROMPTFOO_CACHE_ENABLED=false`, `PROMPTFOO_CONFIG_DIR=<runDir>/promptfoo` trước khi dynamic import `promptfoo`, và kiểm tra bằng unit/integration test.
- **Rủi ro 3 — Rò rỉ biến môi trường nhạy cảm vào tiến trình con trên Windows/POSIX**: Giảm thiểu bằng `extendEnv: false` trong `execa` cùng `ENV_ALLOWLIST` tường minh và unit test xác minh biến ngoài danh sách (như `ANTHROPIC_API_KEY`) không xuất hiện trong tiến trình con.
- **Rủi ro 4 — Mất số liệu `metrics.json` hoặc hỏng artifact khi chạy `concurrency > 1`**: Giảm thiểu bằng ghi nguyên tử (temp + rename) trong `StateStore` và hàng đợi ghi tuần tự trong `BudgetTracker`.

## References
- `docs/designs/skill-builder-agent.md` — Tài liệu thiết kế tổng thể SkillBuilderAgent V1.
- `docs/consolidated_review_report.md` — Báo cáo Review 2 (T41–T73) và bảng truy vết quyết định.
- `.kiro/steering/roadmap.md` — Lộ trình 3 spec V1 và các quyết định đã chốt.
- `.kiro/specs/core-and-eval/brief.md` — Phạm vi, ranh giới và ràng buộc của `core-and-eval`.
