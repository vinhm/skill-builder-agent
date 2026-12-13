---
depends_on: [.kiro/steering/roadmap.md, .kiro/specs/build-and-mcp/requirements.md]
---
# Tài liệu Yêu cầu: `interactive-gateway`

## Introduction

`interactive-gateway` thêm **cổng tương tác** cho `SkillBuilderAgent`: một bộ **skill + subagent dùng trực tiếp trong Claude Code** chủ trì hội thoại với người dùng (thu thập yêu cầu → trình kế hoạch → nhận điều chỉnh → xác nhận), và một **hợp đồng dữ liệu** để agent chuyển các quyết định đó cho CLI (`plan --json`, `--decisions`, `decide`). Mọi quyết định được lưu vết trong `runs/<run-id>/interaction.json`.

Mục tiêu là bịt khoảng trống hiện tại: `build` chỉ có hai điểm chạm người dùng (bảng `ImpactSummary` yes/no và `PAUSED_HITL`) và không có chỗ để người dùng nói *vì sao* họ muốn khác, không xem kế hoạch trước khi tốn ngân sách, không ghi lại ai đã duyệt cái gì.

## Boundary Context

- **In scope**:
  - Lệnh `plan` chỉ đọc: phân tích `--source`, cờ, impact và câu hỏi mở; **không** tạo run, không lock, không gọi agent/LLM.
  - Hợp đồng `InteractionDecisions` (Zod) + cờ `--decisions <file>` cho `build`, `eval`, `resume`.
  - Bản ghi `runs/<run-id>/interaction.json` (`schema_version: "1.0"`) + hai loại `PipelineEvent` mới.
  - Lệnh `decide <run-id>` ghi quyết định hậu kiểm (duyệt HITL, publish/rollback/hold) vào bản ghi.
  - Bộ asset `assets/claude/skills/skillbuilder-build/**` và `assets/claude/agents/skillbuilder-build.md` + lệnh `agent install` để cài vào `.claude/`.
- **Out of scope**:
  - MCP server nội bộ, wizard readline/Ink trong CLI, giao diện web.
  - Thay đổi công thức đánh giá, ngưỡng, hay vòng lặp tối ưu.
  - Tự động publish không có xác nhận; ghi trực tiếp vào artifact của pipeline (`manifest.json`, `04-eval.suite.yaml`).
- **Adjacent expectations**:
  - `core-and-eval` giữ nguyên hợp đồng artifact; spec này chỉ **thêm** artifact mới và **mở rộng additive** union `PipelineEventType`.
  - `build-and-mcp` giữ nguyên `PipelineOrchestrator`; spec này bổ sung tham số tùy chọn `interaction` vào `BuildRunOptions`/`EvalCommandOptions`/`ResumeRunOptions`.
  - `registry-and-cli` giữ nguyên 11 lệnh cũ; spec này thêm 3 lệnh (`plan`, `decide`, `agent install`) và 1 cờ.

## Requirements

### Requirement 1: Kế hoạch chỉ đọc (`plan`)
**Objective:** As a Dev/BrSE, I want xem trước kế hoạch chạy (nguồn nào được nhận, cảnh báo gì, tốn bao nhiêu lượt gọi) trước khi pipeline tiêu ngân sách, so that tôi điều chỉnh được phạm vi mà không phải chạy lại từ đầu.

#### Acceptance Criteria
1. When người dùng chạy `skillbuilder plan --source <uri...>` (kèm `--name`, `--hitl-review`, `--json`), the Plan Command shall trả một `InteractionPlan` gồm `planId`, `skillName`, `flags`, `sources[]` (uri, kind, tồn tại hay không, cảnh báo), `impact` (allowedTools, estimatedAgentCalls, estimatedCostUsd), `stages[]` (6 giai đoạn + artifact kỳ vọng) và `questions[]` (câu hỏi mở cho agent).
2. The Plan Command shall **không** tạo `run-id`, không tạo `.lock`, không gọi `AgentRunnerAdapter`/`LlmProvider`/connector `ingest`, và không ghi bất kỳ tệp nào dưới `.skillbuilder/runs/`.
3. If một `--source` không tồn tại hoặc là URI `mcp:*` khi cổng Phase 0 đóng, then the Plan Command shall đưa mục đó vào `sources[].warnings`/`questions[]` thay vì thất bại, và đặt `ok: false`.
4. When `--json` được bật, the Plan Command shall in đúng một JSON document ra stdout, không lẫn văn bản khác.

### Requirement 2: Hợp đồng quyết định (`--decisions`)
**Objective:** As a subagent, I want ghi lại các quyết định đã chốt với người dùng vào một tệp có schema, so that CLI thực thi đúng ý mà không phải đoán từ ngôn ngữ tự nhiên.

#### Acceptance Criteria
1. The Decisions Contract shall định nghĩa `InteractionDecisions` (`schema_version: "1.0"`, `planId?`, `request?`, `skillName?`, `sources?`, `flags{hitlReview?, autoApprove?, forceOverwrite?, allowScripts?}`, `answers?`, `notes?`) và kiểm định bằng Zod.
2. While `--decisions <file>` cung cấp `sources` và CLI không truyền `--source`, the Build Command shall dùng danh sách nguồn từ tệp; nếu cả hai đều rỗng thì ném `CONFIG_INVALID`.
3. When `--decisions <file>` được truyền cho `build`/`eval`/`resume`, the CLI shall đọc và kiểm định tệp; tệp không tồn tại/hỏng/sai schema → `SkillBuilderError("CONFIG_INVALID")` với đường dẫn tệp, không chạy pipeline.
3. While cả cờ CLI và `decisions` cùng cung cấp một giá trị, the CLI shall ưu tiên **cờ CLI** và ghi lại giá trị bị ghi đè vào `changes[]` của bản ghi tương tác.
4. If `decisions.planId` khác `planId` hiện tại, then the CLI shall ghi cảnh báo vào bản ghi tương tác nhưng vẫn chạy (người dùng có thể đã sửa nguồn), trừ khi `--strict-plan` được bật.

### Requirement 3: Bản ghi tương tác (`interaction.json`)
**Objective:** As a QC/auditor, I want biết phiên chạy này được yêu cầu và duyệt bởi ai, với thay đổi nào, so that hậu kiểm không phụ thuộc vào lịch sử chat.

#### Acceptance Criteria
1. The Interaction Store shall ghi `runs/<run-id>/interaction.json` với `schema_version: "1.0"`, `runId`, `request{text,source,at}`, `plan{...}`, `decisions`, `changes[]`, `confirmations[]`, `postRun` và `updatedAt`, bằng ghi nguyên tử qua `StateStore`.
2. The Interaction Store shall redact mọi chuỗi trước khi ghi (dùng `SecretRedactor`) và không lưu token/URL credentials.
3. When `skillbuilder status <run-id> --json` được gọi, the Status Command shall trả kèm `interaction` nếu tệp tồn tại, và bỏ qua an toàn nếu tệp hỏng.
4. The Interaction Store shall chịu được ghi nối tiếp từ hai lệnh khác nhau (`build` đang chạy + `decide`) mà không mất bản ghi: mỗi lần ghi đọc lại tệp trong lock của run.

### Requirement 4: Orchestrator ghi nhận xác nhận
**Objective:** As a Dev, I want mỗi lần pipeline hỏi tôi đều để lại dấu vết, so that trạng thái `ABORTED`/`PAUSED_HITL` luôn giải thích được.

#### Acceptance Criteria
1. When `build`/`eval`/`resume` bắt đầu với `interaction` (từ `--decisions` hoặc request), the Pipeline Orchestrator shall ghi `request` + `plan` snapshot + `decisions` trước khi gọi `ImpactConfirmer`.
2. When `ImpactConfirmer.confirm()` trả `false`, the Orchestrator shall ghi một `confirmations[]` với `kind: "impact", approved: false` kèm lý do, phát `interaction-decided`, và dừng `ABORTED` như hiện tại.
3. When xác nhận script AI sinh bị từ chối, the Orchestrator shall ghi `kind: "scripts", approved: false` trước khi `ABORTED`.
4. When `--hitl-review` đặt run vào `PAUSED_HITL`, the Orchestrator shall ghi `kind: "hitl", approved: null` (đang chờ) và phát `interaction-decided`.

### Requirement 5: Quyết định hậu kiểm (`decide`)
**Objective:** As a QC, I want duyệt/từ chối và quyết định publish ngay sau khi xem điểm, so that vòng hội thoại khép kín mà không phải sửa tay tệp trạng thái.

#### Acceptance Criteria
1. When `skillbuilder decide <run-id> --decision approve|reject|hold|publish|rollback [--note <text>] [--json]`, the Decide Command shall nối một mục vào `confirmations[]`/`postRun` của `interaction.json` với `at`, `actor` (từ `--actor`, mặc định `claude-code`) và `note`.
2. The Decide Command shall ném `VALIDATION_ERROR` khi `run-id` không tồn tại hoặc `--decision` không thuộc danh sách cho phép.
3. The Decide Command shall phát `PipelineEvent` loại `interaction-decided` và in JSON khi `--json`.
4. The Decide Command shall **không** tự chạy `publish`/`resume`; nó chỉ ghi nhận quyết định — hành động vẫn do người dùng/agent gọi lệnh tương ứng.

### Requirement 6: Bộ skill + agent cho Claude Code
**Objective:** As a Dev dùng Claude Code, I want một lệnh slash hội thoại để chốt yêu cầu và chạy pipeline, so that tôi không phải nhớ 11 lệnh CLI và cờ của chúng.

#### Acceptance Criteria
1. The Assets shall cung cấp `assets/claude/skills/skillbuilder-build/SKILL.md` (trigger conditions, quy trình 6 bước, ranh giới an toàn) và `references/interaction-protocol.md`, `references/decisions-schema.md`.
2. The Assets shall cung cấp `assets/claude/agents/skillbuilder-build.md` mô tả subagent (mục tiêu, tool được dùng, những gì bị cấm: không `--yes` cho script AI sinh, không sửa manifest).
3. When `skillbuilder agent install [--force] [--json]`, the Agent Install Command shall copy skill/agent vào `<project>/.claude/skills/skillbuilder-build/` và `<project>/.claude/agents/skillbuilder-build.md`; nếu đích đã tồn tại và thiếu `--force` thì giữ nguyên và trả `skipped[]` thay vì ghi đè.
4. The skill shall hướng dẫn agent luôn chạy `plan --json` trước, trình bày kế hoạch cho người dùng, chỉ chạy `build --decisions` sau khi người dùng đồng ý, và gọi `decide` sau mỗi điểm dừng.

### Requirement 7: Tương thích ngược và sự kiện
**Objective:** As a maintainer, I want thay đổi này không phá hành vi hiện có, so that các lệnh và test cũ vẫn đúng.

#### Acceptance Criteria
1. While không có `--decisions` và không có `interaction`, the `build`/`eval`/`resume` shall giữ nguyên hành vi, exit code và artifact như trước.
2. The `PipelineEventType` shall được mở rộng **additive** với `interaction-recorded` và `interaction-decided`; consumer hiện có bỏ qua loại lạ mà không lỗi.
3. The Agent Install Command and all new commands shall honor the existing exit-code table (`0` thành công, `2` lỗi cấu hình/kiểm định).
