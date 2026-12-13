# /skillbuilder-portal

Mở **portal web local** của SkillBuilderAgent để quản lý skill và theo dõi build.

## Cách dùng

1. Chạy lệnh sau bằng tool `Bash` trong thư mục dự án:

   ```
   skillbuilder portal --json
   ```

2. Lệnh trả về JSON `{ "url": "http://127.0.0.1:<port>/?token=...", "port": ..., "token": ... }`.
   Đưa **URL đầy đủ (kèm token)** cho người dùng để họ mở bằng trình duyệt.

3. Nếu lệnh chạy nền, giữ tiến trình sống trong lúc người dùng làm việc; khi họ xong, dừng tiến trình
   (Ctrl+C ở terminal của họ hoặc kill tiến trình đã mở).

## Người dùng làm được gì trong portal

- Danh sách skill kèm mô tả nghiệp vụ, trạng thái lần build gần nhất.
- Soạn metadata: tên, mô tả, chức năng, cấu trúc, hướng dẫn sử dụng (dành cho PM/Comtor).
- Xem trước ba tệp tài liệu sẽ sinh khi build: `USAGE.md`, `FUNCTIONS.md`, `STRUCTURE.md`.
- Xem kế hoạch (`plan`) trước khi chạy, bắt đầu build, resume khi dừng HITL, ghi quyết định, publish.
- Theo dõi tiến trình sáu giai đoạn theo thời gian thực (SSE).

## Ranh giới an toàn

- Portal chỉ bind `127.0.0.1` trừ khi người dùng tự truyền `--host`; token phiên chỉ in ra stdout.
- Không sửa `manifest.json`, `04-eval.suite.yaml`, `interaction.json` bằng tay — mọi thao tác đi qua API của CLI.
- Không tự động publish: người dùng phải bấm publish (hoặc gọi `skillbuilder publish`).

## Khi không mở được portal

- `Không tìm thấy giao diện portal` → chạy lệnh trong thư mục repo có `assets/portal/`.
- Cổng bận → thêm `--port 4180` (hoặc để trống để tự chọn cổng trống).
- Không mở được trình duyệt → mở URL đã in ra bằng tay.
