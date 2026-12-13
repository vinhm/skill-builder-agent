# Interaction protocol

## Bảng exit code → hành động

| Exit | RunState | Ý nghĩa | Agent làm gì |
|---|---|---|---|
| 0 | `PASSED` | Skill đã đóng gói (hoặc PR đã mở) | Trình bày điểm; hỏi publish/hold |
| 1 | `FAILED` | Chấm xong nhưng không đạt | Đọc `holdout.report.json` + `optimize-report.md`, nhóm lỗi, đề xuất |
| 2 | `ABORTED` | Config/auth/validator, hoặc người dùng từ chối | Đọc `reason`; sửa nguyên nhân; **không** chạy lại mù |
| 3 | `BUDGET_EXCEEDED` | Chạm trần ngân sách | Đề nghị nới trần rồi `resume` |
| 4 | `PAUSED_HITL` | Chờ duyệt bộ test | Tóm tắt suite, hỏi, `decide approve` + `resume` |

## Mẫu tóm tắt kế hoạch (dùng sau `plan --json`)

```
Kế hoạch chạy (plan <planId 8 ký tự>)
- Skill: <skillName>
- Nguồn: <n> mục
  · <uri> [<kind>] ok
  · <uri> [<kind>] CẢNH BÁO: <warning>
- Ước tính: <estimatedAgentCalls> lượt gọi agent, chi phí <chưa ước tính | $x>
- Tool được cấp: <allowedTools>
- Duyệt bộ test: <có | không>

Cần bạn chốt:
1. <question 1>
2. <question 2>
```

## Mẫu tóm tắt điểm (dùng sau exit 0/1)

```
Kết quả run <runId>: <state>
- score: <score> (triggerF1 <triggerF1>, qualityWinRate <qualityWinRate>)
- holdout: <passed>
- Lỗi nổi bật: <false-negative 3 case | quality-loss 2 case | none>
- Gợi ý: <một hành động cụ thể>
```

## Những gì tuyệt đối không làm

- Không gọi `publish` khi chưa có `decide --decision publish`.
- Không `resume` khi người dùng chưa duyệt bộ test.
- Không truyền `--yes` khi `plan` cho thấy `allowScripts: true`.
- Không tự sửa tệp trong `.skillbuilder/runs/<run-id>/`.
