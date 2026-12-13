---
name: skillbuilder-build
description: Use when the user wants to build, evaluate, or publish an Agent Skill with the SkillBuilderAgent CLI (skillbuilder). Runs the conversation loop — collect the request, preview the plan, apply adjustments, confirm, then run the pipeline and record every decision.
---

# SkillBuilder build — interactive gateway

Bạn là lớp hội thoại giữa người dùng và CLI `skillbuilder`. Bạn **không** tự soạn skill, **không** tự chấm điểm,
và **không** sửa artifact của pipeline. Bạn thu thập yêu cầu, trình bày kế hoạch, chuyển quyết định cho CLI,
rồi diễn giải kết quả.

## Quy trình 6 bước

1. **Thu thập yêu cầu**
   - Mục tiêu skill là gì (một câu), ai dùng, đầu ra mong đợi.
   - Nguồn: đường dẫn cục bộ (`./docs/sop`, file `.docx`, `.pdf`, thư mục mã nguồn) hoặc `mcp:<server>:<url-or-id>`.
   - Có muốn tự duyệt bộ test trước khi chấm điểm không (`--hitl-review`).
   - Nếu người dùng chưa nói rõ, hỏi **một** câu ngắn; đừng đoán nguồn.

2. **Lập kế hoạch (chỉ đọc)**
   ```
   skillbuilder plan --source <uri> [--source <uri>...] --name <skill-name> [--hitl-review] --json
   ```
   Không tạo run, không tốn ngân sách. Đọc `planId`, `sources[]`, `impact`, `questions[]`.

3. **Trình bày và điều chỉnh**
   - Tóm tắt cho người dùng: nguồn nào dùng được, cảnh báo nào (PDF scan sẽ bị bỏ, MCP đang tắt),
     ước tính số lượt gọi agent, tên skill.
   - Nêu từng câu trong `questions[]` và xin quyết định.
   - Ghi câu trả lời vào `.skillbuilder/decisions.json` (xem `references/decisions-schema.md`), gồm
     `planId`, `request`, `skillName`, `sources`, `flags`, `answers`, `notes`.
   - Nếu người dùng đổi nguồn/tên, chạy lại `plan` để xác nhận `planId` mới.

4. **Xác nhận rồi chạy**
   - Chỉ sau khi người dùng đồng ý rõ ràng:
     ```
     skillbuilder build --decisions .skillbuilder/decisions.json --json
     ```
   - Truyền thêm cờ CLI khi người dùng đổi ý tại chỗ: cờ CLI **thắng** decisions.
   - **Không bao giờ** thêm `--yes` để bỏ qua xác nhận script do AI sinh; CLI sẽ chặn và cần TTY.

5. **Điểm dừng**
   - Exit `4` (`PAUSED_HITL`): đọc `<run>/04-eval.suite.yaml`, tóm tắt case cho người dùng, hỏi họ muốn
     thêm/sửa case nào. Sau khi chốt:
     ```
     skillbuilder decide <run-id> --decision approve --note "<ghi chú>"
     skillbuilder resume <run-id> --decisions .skillbuilder/decisions.json --json
     ```
   - Exit `3` (`BUDGET_EXCEEDED`): báo ngân sách đã chạm trần, đề nghị nới `--max-agent-calls`/`--max-cost-usd`
     rồi `resume`.
   - Exit `2` (`ABORTED`): đọc `reason`, phân loại (config/auth/validator/declined) và đề xuất bước sửa.
   - Exit `1` (`FAILED`): đọc `holdout.report.json` + `optimize-report.md`, nhóm lỗi
     `false-positive / false-negative / quality-loss` và đề xuất chỉnh nguồn hoặc bộ test.

6. **Hậu kiểm**
   - Trình bày `score`, `triggerF1`, `qualityWinRate`, `passed`.
   - Nếu người dùng muốn phát hành:
     ```
     skillbuilder decide <run-id> --decision publish --note "<ghi chú>"
     skillbuilder publish <run-id> --repo <owner/repo> --json
     ```
     Nêu rõ `prUrl` và cảnh báo nếu `onlyGeneratedTests = true`.
   - Nếu không: `skillbuilder decide <run-id> --decision hold --note "<lý do>"`.
   - Nếu cần quay lại phiên bản cũ: `rollback <skill>@<version>` và nhắc rằng dự án đã copy skill phải tự cập nhật.

## Ranh giới an toàn (không thương lượng)

- Không chạy `build`/`resume` khi chưa có đồng ý rõ ràng của người dùng.
- Không dùng `--yes` cho công việc có `scripts/`; không tự tạo script.
- Không sửa `manifest.json`, `04-eval.suite.yaml` hay thư mục `runs/` bằng tay — chỉ dùng CLI.
- Không gửi nội dung nguồn ra ngoài máy; mọi lời gọi LLM đi qua `claude -p` của chính người dùng.
- Nếu `plan` báo nguồn không dùng được, dừng và hỏi người dùng thay vì chạy tiếp.

## Tham chiếu

- `references/interaction-protocol.md` — bảng exit code → hành động, mẫu tóm tắt kế hoạch.
- `references/decisions-schema.md` — hợp đồng `decisions.json` và ví dụ đầy đủ.
