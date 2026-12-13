# `decisions.json` contract

Ghi tệp tại `.skillbuilder/decisions.json` (đường dẫn bất kỳ cũng được, miễn truyền đúng `--decisions`).
CLI kiểm định bằng Zod; sai schema → `CONFIG_INVALID` (exit 2) và **không** tạo run.

## Trường

| Trường | Kiểu | Bắt buộc | Ý nghĩa |
|---|---|---|---|
| `schema_version` | `"1.0"` | có | Phiên bản hợp đồng |
| `planId` | string | không | `planId` của lần `plan` gần nhất; lệch sẽ được ghi cảnh báo (hoặc fail với `--strict-plan`) |
| `request` | string | không | Yêu cầu gốc của người dùng, lưu vào `interaction.json` |
| `skillName` | string | không | Tên skill; cờ `--name` thắng nếu có |
| `sources` | string[] | không | Danh sách nguồn; cờ `--source` thắng nếu có |
| `flags.hitlReview` | boolean | không | Dừng sau `test-gen` |
| `flags.autoApprove` | boolean | không | Tương đương `--yes`; **không** bỏ qua xác nhận script AI sinh |
| `flags.forceOverwrite` | boolean | không | Tương đương `--force` khi cài `.claude/skills/<name>/` |
| `flags.allowScripts` | boolean | không | Cho phép sinh/chạy script (vẫn cần xác nhận TTY) |
| `answers` | record<string,string> | không | Câu trả lời cho từng `questions[]` của plan |
| `notes` | string | không | Ghi chú tự do (đã redact trước khi lưu) |

## Ví dụ đầy đủ

```json
{
  "schema_version": "1.0",
  "planId": "8f3c1a9d2b7e4c60a1d5e8f0b2c4d6e8",
  "request": "Chuyển SOP onboarding của team BrSE thành skill cho Claude Code",
  "skillName": "sop-onboarding",
  "sources": ["./docs/sop", "./docs/templates/bieu-mau.docx"],
  "flags": {
    "hitlReview": true,
    "autoApprove": false,
    "forceOverwrite": false,
    "allowScripts": false
  },
  "answers": {
    "PDF ảnh scan không có lớp chữ sẽ bị bỏ": "Chấp nhận, sẽ bổ sung bản text sau",
    "Tên skill sẽ là …": "Dùng sop-onboarding"
  },
  "notes": "Người dùng muốn giữ references/ theo từng phòng ban"
}
```

## Quy tắc hợp nhất

1. Cờ CLI **thắng** `flags`; mỗi lần ghi đè sinh một mục `changes[]` trong `interaction.json`.
2. `sources`/`skillName` từ decisions chỉ dùng khi CLI không truyền giá trị tương ứng.
3. `planId` lệch: mặc định chỉ cảnh báo; `--strict-plan` biến thành `CONFIG_INVALID`.
4. `flags.autoApprove: true` **không** thay thế xác nhận TTY cho script do AI sinh.

## Sau khi chạy

- Xem lại: `skillbuilder status <run-id> --json` → trường `interaction`.
- Ghi quyết định hậu kiểm: `skillbuilder decide <run-id> --decision publish|hold|rollback --note "..."`.
