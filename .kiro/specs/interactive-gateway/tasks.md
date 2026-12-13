---
depends_on: [requirements.md, design.md]
---
# Kế hoạch Hiện thực: `interactive-gateway`

- [x] 1. Hợp đồng dữ liệu tương tác
- [x] 1.1 (P) Định nghĩa schema `InteractionPlan`, `InteractionDecisions`, `InteractionRecord`
  - Tạo `src/core/interaction/types.ts` với ba Zod schema `schema_version: "1.0"`, type suy ra, và hằng số phiên bản.
  - Thêm `interaction-recorded`/`interaction-decided` vào `PipelineEventType` (additive).
  - Hoàn thành quan sát được: typecheck sạch; schema từ chối dữ liệu thiếu trường và chấp nhận payload hợp lệ.
  - _Boundary: src/core/interaction/types.ts, src/core/ports/interfaces.ts_
  - _Requirements: 2.1, 3.1, 7.2_

- [x] 1.2 (P) Xây dựng planner chỉ đọc cho `plan`
  - Phân loại từng `--source` (file/directory/markdown/docx/pdf/code/mcp), kiểm tra tồn tại, sinh `warnings`/`questions` cho nguồn thiếu và MCP bị đóng cổng; tính `impact` và `stages`.
  - Tính `planId` = sha256 của payload chuẩn hoá (skillName, flags, sources đã sắp xếp, impact) để tái lập.
  - Hoàn thành quan sát được: `buildInteractionPlan` không ghi tệp, không gọi port; cùng đầu vào cho cùng `planId`.
  - _Boundary: src/core/interaction/planner.ts_
  - _Requirements: 1.1, 1.2, 1.3_

- [x] 1.3 (P) Xây dựng bộ nạp và hợp nhất quyết định
  - `loadDecisions` đọc + kiểm định Zod, lỗi kèm `filePath`; `mergeDecisions` ưu tiên cờ CLI và sinh `changes[]`.
  - Hỗ trợ `--strict-plan`: `planId` lệch thành `CONFIG_INVALID`, mặc định chỉ cảnh báo.
  - Hoàn thành quan sát được: decisions hợp lệ áp đúng; decisions hỏng ném `CONFIG_INVALID`; cờ CLI thắng và được ghi vào `changes`.
  - _Boundary: src/core/interaction/decisions.ts_
  - _Requirements: 2.1, 2.2, 2.3, 2.4_

- [x] 1.4 (P) Xây dựng `InteractionStore` ghi nguyên tử và redact
  - Khởi tạo/đọc/append `interaction.json` qua `StateStore`; redact mọi chuỗi bằng `SecretRedactor` trước khi ghi; tệp hỏng → `read()` trả `null`.
  - Hoàn thành quan sát được: khởi tạo rồi append hai lần giữ nguyên dữ liệu trước; chuỗi `sk-ant-…` bị thay bằng `[REDACTED:…]`.
  - _Boundary: src/core/interaction/record.ts_
  - _Requirements: 3.1, 3.2, 3.4_

- [x] 2. Lệnh CLI
- [x] 2.1 (P) Lệnh `plan --json`
  - Đăng ký lệnh trong `src/cli/index.ts`, dùng `buildInteractionPlan`, in bảng hoặc JSON, không tạo run.
  - Hoàn thành quan sát được: `plan --source ./docs --json` in đúng một JSON; thiếu `--source` → exit 2.
  - _Boundary: src/cli/commands/plan-command.ts, src/cli/index.ts_
  - _Requirements: 1.1, 1.4_

- [x] 2.2 Truyền `--decisions` vào `build`/`eval`/`resume`
  - Nạp decisions trong `pipeline-commands`, hợp nhất với cờ CLI, truyền `interaction` xuống orchestrator; `--strict-plan` ánh xạ đúng.
  - Hoàn thành quan sát được: `build --decisions d.json` dùng skillName/sources từ tệp; tệp hỏng → exit 2 trước khi tạo run.
  - _Boundary: src/cli/commands/pipeline-commands.ts, src/cli/index.ts_
  - _Requirements: 2.2, 2.3, 7.1_

- [x] 2.3 (P) Lệnh `decide <run-id>`
  - Ghi `confirmations[]`/`postRun` qua `InteractionStore`, kiểm tra run tồn tại, phát `interaction-decided`, hỗ trợ `--json`, `--actor`, `--note`.
  - Hoàn thành quan sát được: `decide --decision publish` cập nhật `postRun`; run không tồn tại → exit 2.
  - _Boundary: src/cli/commands/decide-command.ts_
  - _Requirements: 5.1, 5.2, 5.3, 5.4_

- [x] 2.4 (P) Bộ asset skill/agent và lệnh `agent install`
  - Tạo `assets/claude/skills/skillbuilder-build/SKILL.md` + 2 references và `assets/claude/agents/skillbuilder-build.md`; lệnh cài copy vào `.claude/`, không ghi đè khi thiếu `--force`.
  - Hoàn thành quan sát được: `agent install` tạo `.claude/skills/skillbuilder-build/SKILL.md` và `.claude/agents/skillbuilder-build.md`; lần hai trả `skipped` và giữ nguyên nội dung.
  - _Boundary: assets/claude/**, src/cli/commands/agent-command.ts_
  - _Requirements: 6.1, 6.2, 6.3, 6.4_

- [x] 3. Ghi nhận trong pipeline
- [x] 3.1 Orchestrator khởi tạo và ghi xác nhận
  - Thêm `interaction` vào 3 options; ghi record trước `ImpactConfirmer`; ghi `impact`/`scripts`/`hitl` với `approved` tương ứng; từ chối → `ABORTED` kèm bản ghi.
  - Hoàn thành quan sát được: run có `interaction.json` với request/plan/decisions và ít nhất một confirmation; từ chối impact ghi `approved:false`.
  - _Boundary: src/core/pipeline/orchestrator.ts, src/core/interaction/record.ts_
  - _Requirements: 4.1, 4.2, 4.3, 4.4_

- [x] 3.2 `status --json` trả kèm interaction và cập nhật barrel
  - Đọc `interaction.json` an toàn trong `local-commands`; export các module mới ở `src/core/index.ts`.
  - Hoàn thành quan sát được: `status <run-id> --json` có trường `interaction`; build vẫn xanh.
  - _Boundary: src/cli/commands/local-commands.ts, src/core/index.ts_
  - _Requirements: 3.3_

- [x] 4. Kiểm thử
- [x] 4.1 (P) Unit test cho planner, decisions, record
  - Phủ: phân loại nguồn, warning MCP/không tồn tại, `planId` tất định, ưu tiên CLI, `--strict-plan`, redact, đọc tệp hỏng.
  - Hoàn thành quan sát được: các test mới xanh; coverage nhánh `src/core/**` giữ ≥ 85%.
  - _Boundary: tests/core/interaction/*.test.ts_
  - _Requirements: 1.1–1.3, 2.1–2.4, 3.1–3.2_

- [x] 4.2 (P) Unit test cho 3 lệnh mới
  - Phủ `plan` (JSON, thiếu source), `decide` (hợp lệ/không tồn tại), `agent install` (copy, không ghi đè, JSON).
  - Hoàn thành quan sát được: test CLI mới xanh.
  - _Boundary: tests/cli/{plan-command,decide-command,agent-command}.test.ts_
  - _Requirements: 5.1–5.4, 6.3_

- [x] 4.3 Test tích hợp đầu-cuối
  - `plan --json` → `decisions.json` → `build --decisions` (orchestrator giả) → `decide --decision publish` → `status --json`; kiểm chứng `interaction.json` đầy đủ và hành vi không đổi khi không có decisions.
  - Hoàn thành quan sát được: `npm run test:integration` xanh, không cần mạng/CLI thật.
  - _Boundary: tests/integration/interactive-gateway-e2e.test.ts_
  - _Requirements: 2.2, 3.1, 4.1–4.4, 5.1, 7.1_

- [x] 5. Đồng bộ tài liệu và spec
- [x] 5.1 Cập nhật spec-graph và tài liệu kỹ thuật
  - Thêm node `interactive-gateway` vào spec-graph (`module-design`, parent `skillbuilder-architecture`, depends-on `build-and-mcp`), cập nhật `architecture.md`, và bổ sung mục CLI/tài liệu HTML nếu cần.
  - Hoàn thành quan sát được: `spec_validate` không lỗi; `architecture.md` liệt kê module mới.
  - _Boundary: .kiro/specs/interactive-gateway/**, architecture.md_
  - _Requirements: 7.1_
