---
depends_on: [requirements.md]
---
# Nghiên cứu & Quyết định Thiết kế: `build-and-mcp`

## Summary
- **Feature**: `build-and-mcp`
- **Discovery Scope**: Extension (mở rộng trên nền tảng Hexagonal, ports, schemas và bộ máy đánh giá của `core-and-eval`)
- **Key Findings**:
  - Gộp `analyze` vào `design` (6 giai đoạn: `ingest → design → test-gen → eval → optimize → package`) giúp loại bỏ `02-analysis.ir.json`, `03-design.spec.json` và các schema LLM không có nơi tiêu thụ (`design`/`optimize`) khi `test-gen` đã đọc trực tiếp `01-sources/*.md` (Q8, T48, T55).
  - Cắt bỏ `HostExecGuard` và `ExecutionRuntime` (T49, T50), thay bằng một điểm dựng `ImpactSummary` và gọi `ImpactConfirmer` duy nhất ở đầu lệnh trong `PipelineOrchestrator`, chỉ hỏi lại trước `eval` khi skill thực sự có `scripts/`, đồng thời không cho `--yes` bỏ qua xác nhận đối với script do AI sinh (T45).
  - `AgentMcpSource` là lát cắt có cổng kiểm chứng Phase 0 (T41, T63): chỉ kích hoạt khi Phase 0 xác nhận `claude -p` lọc được `--allowedTools` theo từng tool MCP riêng lẻ; bắt buộc khai báo `mcp.allowedReadTools[server]` và chỉ chấp nhận tham chiếu URL hoặc ID.

## Research Log

### R1. Ranh giới an toàn và cổng Phase 0 cho `AgentMcpSource` (T41, T51, T63)
- **Context**: Thiết kế ban đầu dùng `--allowedTools "mcp__<server>"` và chấp nhận "mô tả ngắn" làm tham chiếu. Review 2 phát hiện rủi ro leo thang đặc quyền ghi/xóa trên Notion/Backlog/GitHub bằng danh tính OAuth của người dùng khi đọc trang chứa prompt injection.
- **Sources Consulted**: `docs/consolidated_review_report.md` (T41, T51, T63, Q7), `.kiro/specs/core-and-eval/design.md` (`ConfigLoader.mcp.allowedReadTools`, `Phase0Harness`).
- **Findings**:
  - `claude mcp add` mặc định gắn phạm vi `local`, nên khi chạy `claude -p` trong thư mục tạm rỗng, chỉ các MCP server cấu hình ở phạm vi `user` mới khả dụng.
  - Tham chiếu là URL chứa dấu `:` (`https://...`), nên quy tắc tách `mcp:<server>:<ref>` phải bỏ tiền tố `mcp:` rồi tách tại dấu `:` đầu tiên còn lại.
  - Một nguồn MCP thường cần nhiều lượt gọi tool liên tiếp; cần ghép toàn bộ `RunnerOutput.toolResults` thành công và ghi mảng `provenance.calls: { tool, input }[]`.
  - Dữ liệu thô từ MCP server đi qua model ngay trong lượt đọc đầu tiên trước khi `SecretRedactor` xử lý kết quả trả về — cần công bố minh bạch giới hạn này (T51).
- **Implications**: Đóng gói `AgentMcpSource` thành lát cắt cuối độc lập, đọc cờ cổng `mcpGateEnabled` (kết quả Phase 0), bắt buộc `mcp.allowedReadTools[server]` không rỗng và xác thực `<ref>` là URL hoặc ID không khoảng trắng.

### R2. Ước lượng token đa ngôn ngữ và chuyển đổi DOCX/PDF cục bộ (T64)
- **Context**: Công thức `chars / 4` ước lượng sai lệch lớn với tiếng Việt và tiếng Nhật (một ký tự CJK hoặc có dấu tốn nhiều token hơn ASCII), dễ vượt context window. Ngoài ra, bảng DOCX không có hàng tiêu đề dễ hỏng khi qua `turndown-plugin-gfm`, và tiêu chí bỏ PDF ảnh scan cần nhất quán.
- **Sources Consulted**: `docs/consolidated_review_report.md` (T64), `docs/designs/skill-builder-agent.md` (§3, file #10).
- **Findings**:
  - Dùng công thức ước lượng bảo thủ: ký tự ASCII tính `0.25` token/ký tự (`chars / 4`), ký tự ngoài ASCII (`codePoint > 127`) tính `1.0` token/ký tự (làm tròn lên), đồng thời trừ khoảng đệm an toàn cho system prompt (`SYSTEM_PROMPT_RESERVE_TOKENS = 4000`).
  - Với DOCX: tiền xử lý HTML do `mammoth` sinh ra — với mọi `<table>` chưa có `<thead>`/`<th>`, chuyển các ô `<td>` ở hàng `<tr>` đầu tiên thành `<th>` bọc trong `<thead>` trước khi đưa qua `turndown` + `turndown-plugin-gfm`. Bổ sung tệp khai báo kiểu `src/adapters/ingest/turndown-plugin-gfm.d.ts`.
  - Với PDF (`unpdf`): chỉ bỏ qua tệp khi tổng văn bản trích xuất sau `.trim()` của toàn bộ tệp rỗng (tránh bỏ oan PDF có 1 trang bìa ảnh nhưng các trang sau có chữ).
- **Implications**: Giảm thiểu lỗi tràn ngữ cảnh trên tài liệu tiếng Việt/Nhật, đảm bảo bảng DOCX luôn thành bảng GFM hợp lệ, và tiêu chí bỏ PDF nhất quán giữa spec và test.

### R3. Bản ghim `skill-creator`, tắt script mặc định và dự phòng `-p` (T45, T46)
- **Context**: Dùng `skill-creator` cài ở cấp người dùng gây nhiễu số đo trigger khi `eval` (vì giữ `HOME`), và script của `skill-creator` tự gọi `claude` ngoài `BudgetTracker`.
- **Sources Consulted**: `docs/consolidated_review_report.md` (T45, T46), `.kiro/specs/core-and-eval/design.md` (`ConfigLoader`).
- **Findings**:
  - Dùng duy nhất một bản ghim (từ `skillCreator.path` hoặc thư mục ghim `assets/skill-creator/` của gói) và chỉ sao chép vào `<workspaceDir>/.claude/skills/skill-creator/` cho bước `design` và `optimize`.
  - Mặc định `design.allowScriptGeneration = false` và `skillCreator.allowScripts = false`; không cấp quyền shell cho `skill-creator` khi `allowScripts = false`.
  - Nếu Phase 0 hoặc runtime cho thấy `skill-creator` không tương thích `-p` (hoặc không có bản ghim khả dụng), `SkillCreatorAuthor` tự động chuyển sang mẫu prompt soạn/sửa nội bộ từ `PromptRegistry` (`design` / `optimize`) mà không phá vỡ hợp đồng `SkillAuthor`.
- **Implications**: Đảm bảo mọi lượt gọi đều nằm trong `BudgetTracker` và `allowedTools`, không nhiễm môi trường eval.

### R4. Lưu trữ từng vòng tối ưu, `resume` từ bản tốt nhất và `SKILL_DESIGN.md` tất định (T48, T53, T58, T61, T67, N12)
- **Context**: Review 2 chỉ ra 4 điểm cần chốt rõ: (1) lưu bản sao skill đầy đủ ở mỗi vòng `iterations/iter-NN/skill/` để `holdout` và `resume` luôn có bản hoàn chỉnh; (2) `resume` hỗ trợ cả `ABORTED` khi artifact bước 1–4 hợp lệ và bắt đầu từ `runs/<run-id>/skill/`; (3) bảng luật `agentskills-validator` phân tách `error` / `warning` và cấm `allowed-tools` cho skill do `build` sinh; (4) `SKILL_DESIGN.md` phải nhận diện cả link Markdown lẫn tên tệp trần (`references/foo.md`).
- **Sources Consulted**: `docs/consolidated_review_report.md` (T48, T53, T58, T61, T67, N12), `.kiro/specs/core-and-eval/design.md` (`StateStore`, `RunManifestSchema`).
- **Findings**:
  - Khi `resume` trên `PAUSED_HITL`, `FAILED`, `BUDGET_EXCEEDED` hoặc `ABORTED`, `PipelineOrchestrator` gọi `StateStore.validateForResume(runId, requiredArtifacts)` kiểm tra `01-sources.bundle.json` (nếu `kind === "build"`), `skill/SKILL.md` và `04-eval.suite.yaml`, di chuyển `iterations/` sang `iterations.prev-<n>/`, rồi chạy lại từ `iter-00` trên chính `runs/<run-id>/skill/`.
  - `AgentSkillsValidator` tự viết bằng TypeScript thuần trong `src/core/package/` (chỉ dùng `yaml` và `SecretRedactor` đã có trong `src/core/`), không phụ thuộc gói ngoài chưa ổn định (`skills-ref-ts`).
- **Implications**: Loại bỏ hoàn toàn mơ hồ về trạng thái `resume`, bảo vệ thư mục `.claude/skills/<name>/` hiện có khi thiếu `--force`, và giữ `src/core/` 100% thuần khiết.

## Architecture Pattern Evaluation

| Option | Description | Strengths | Risks / Limitations | Notes |
|--------|-------------|-----------|---------------------|-------|
| Hexagonal Pipeline Stages + Adapters (Selected) | Đặt `chunker`, các stage (`ingest`, `design`, `optimize`, `package`), `validator`, `skill-design-doc`, `orchestrator` trong `src/core/`; đặt `LocalFileConnector`, `SkillCreatorAuthor`, `AgentMcpSource` trong `src/adapters/` | Tuân thủ tuyệt đối ranh giới ESLint của `core-and-eval`; kiểm thử toàn bộ 6 stage bằng adapter giả không tốn chi phí LLM; sẵn sàng cho V2 Web UI | Cần tuân thủ chặt chẽ chữ ký port từ `core-and-eval` | Khớp 100% `roadmap.md` và `core-and-eval/design.md` |
| Monolithic Orchestrator | Gọi trực tiếp `globby`/`mammoth`/`claude` trong orchestrator | Ít file hơn | Phá vỡ luật `no-restricted-imports`, không thể tái sử dụng lõi hoặc test không cần CLI thật | Bị loại |

## Design Decisions

### Decision: Gộp `analyze` vào `design` cho pipeline 6 giai đoạn (Q8, T48, T55)
- **Context**: `test-gen` ở `core-and-eval` đã chuyển sang đọc trực tiếp `01-sources/*.md` để tránh lỗi thiên lệch chung nguồn phân tích.
- **Alternatives Considered**:
  1. Giữ 7 giai đoạn với `02-analysis.ir.json` chỉ phục vụ `design`.
  2. Gộp `analyze` vào `design`, chỉ còn 6 giai đoạn (`ingest → design → test-gen → eval → optimize → package`).
- **Selected Approach**: Phương án 2 — 6 giai đoạn, không tạo `02-analysis.ir.json` hay `03-design.spec.json`.
- **Rationale**: Giảm 1 lượt gọi LLM + 1 artifact trung gian không còn giá trị chia sẻ, đồng thời loại bỏ hoàn toàn các schema LLM thừa theo T48.
- **Trade-offs**: `design` nhận trực tiếp `01-sources/*.md` (đã được `chunker` giới hạn token), nên cần đảm bảo `chunker` chừa đủ ngân sách cho system prompt.

### Decision: Một điểm `ImpactConfirmer` duy nhất trong `PipelineOrchestrator` (Q5, T45, T50)
- **Context**: Thiết kế cũ phân tán 4 điểm hỏi xác nhận và dùng `HostExecGuard` / `ExecutionRuntime` nhưng không chặn được lượt gọi qua `ProcessRunner`.
- **Selected Approach**: `PipelineOrchestrator` dựng `ImpactSummary` và gọi `ImpactConfirmer.confirm()` 1 lần ở đầu lệnh `build` / `eval` / `resume`; chỉ gọi lại 1 lần trước `eval` nếu skill sinh ra có tệp trong `scripts/` (và khi có script do AI sinh, không cho phép cờ `--yes` tự động bỏ qua).
- **Trade-offs**: Giảm phiền nhiễu cho người dùng nhưng vẫn giữ an toàn tuyệt đối cho mã sinh tự động.

### Decision: Cô lập `AgentMcpSource` sau cổng Phase 0 (Q7, T41, T63)
- **Context**: Chưa thể chắc chắn trước Phase 0 rằng `claude -p --allowedTools` lọc được từng tool MCP riêng lẻ thay vì cả server.
- **Selected Approach**: Triển khai `AgentMcpSource` ở lát cuối với cờ kích hoạt từ kết quả Phase 0 (`mcpGateEnabled`) và bắt buộc `mcp.allowedReadTools[server]` phải có ít nhất 1 tool đọc tường minh; từ chối `mcp__<server>` wildcard và mô tả tự do.
- **Follow-up**: Khi chạy `scripts/phase0-verify.ts` trên máy dev thật, cập nhật cờ kích hoạt tương ứng.

## Risks & Mitigations
- **Prompt injection qua nguồn MCP (T41, T51)** — Bắt buộc per-tool read-only allowlist `mcp.allowedReadTools[server]`, chỉ chấp nhận URL/ID, chạy trong thư mục tạm rỗng không nạp `.mcp.json` dự án, và công bố rõ giới hạn redaction sau lượt đọc đầu tiên.
- **Bộ sửa đọc trộm `holdout` qua đường dẫn tuyệt đối (T53)** — Không đặt `04-eval.suite.yaml` hay `holdout.report.json` trong thư mục làm việc của bộ sửa; áp dụng cờ chặn đường dẫn `.skillbuilder/**` nếu Phase 0 xác nhận CLI hỗ trợ; ghi nhận rõ giới hạn này trong tài liệu vận hành.
- **Ghi đè nhầm skill viết tay trong `.claude/skills/<name>/` (T61)** — Mặc định không ghi đè khi thư mục đích đã tồn tại; chỉ ghi đè khi có `force: true`, nếu không thì giữ nguyên bản tại `runs/<run-id>/skill/` và in đường dẫn rõ ràng.

## References
- `docs/designs/skill-builder-agent.md` — Đặc tả kỹ thuật và kế hoạch hiện thực gốc.
- `docs/consolidated_review_report.md` — Toàn bộ các mục Review 2 (T41, T45, T46, T48, T50, T51, T53, T55, T58, T61, T63, T64, T67, Q5–Q8, N12).
- `.kiro/specs/core-and-eval/design.md` — Hợp đồng ports, schemas, `StateStore`, `BudgetTracker`, `SecretRedactor`, `runTestGenStage` và `runEvalStage`.
