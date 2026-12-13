---
depends_on: [requirements.md, design.md]
---
# Kế hoạch Hiện thực: `web-portal`

- [x] 1. Lõi portal
- [x] 1.1 (P) Metadata store cho người phi kỹ thuật
  - Tạo `PortalSkillMetadata` (Zod, `schema_version: "1.0"`) + `PortalMetadataStore` ghi nguyên tử tại `.skillbuilder/portal/skills/<name>.json`, giữ `createdAt`, redact trước khi ghi, chặn tên chứa `..`/`/`/`\`.
  - Hoàn thành quan sát được: lưu/đọc/liệt kê đúng; metadata sai bị từ chối kèm trường lỗi; chuỗi `sk-ant-…` bị redact.
  - _Boundary: src/core/portal/metadata.ts_
  - _Requirements: 1.1, 1.2, 1.3, 1.4_

- [x] 1.2 (P) Bộ sinh tài liệu `USAGE/FUNCTIONS/STRUCTURE.md`
  - Sinh tất định từ metadata + cấu trúc thư mục skill (nếu có); hàm ghi ba tệp vào `runs/<run-id>/docs/` qua `StateStore`.
  - Hoàn thành quan sát được: cùng đầu vào → cùng nội dung; metadata rỗng vẫn tạo tệp hợp lệ.
  - _Boundary: src/core/portal/docs.ts_
  - _Requirements: 2.1, 2.3_

- [x] 2. Tích hợp pipeline
- [x] 2.1 Ghi docs khi build và chèn vào PR
  - Orchestrator: sau `design`, nếu có metadata cho `skillName` thì ghi `docs/*.md`; registry formatter/adapter nhận `docsMarkdown?` và chèn mục "Tài liệu cho người dùng"; `registry-commands` đọc docs của run khi publish.
  - Hoàn thành quan sát được: build có metadata → run có `docs/`; publish có docs → PR body chứa mục tài liệu; run không có docs vẫn publish bình thường.
  - _Boundary: src/core/pipeline/orchestrator.ts, src/adapters/registry/pr-formatter.ts, src/adapters/registry/github-registry.ts, src/cli/commands/registry-commands.ts_
  - _Requirements: 2.2, 2.4_

- [x] 3. Portal server
- [x] 3.1 (P) HTTP server + auth + static + SSE
  - `createPortalServer` với deps injectable: route API theo bảng thiết kế, token bắt buộc (trừ health/asset), bind loopback mặc định, body ≤ 1 MiB, `Cache-Control: no-store`, lỗi JSON theo `kind`.
  - Hoàn thành quan sát được: HTTP thật qua `fetch` trả đúng 200/401/404/409; SSE nhận event; asset tĩnh phục vụ được.
  - _Boundary: src/portal/server.ts_
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 4.4_

- [x] 3.2 (P) SPA tĩnh 3 khung
  - `assets/portal/` gồm danh sách skill, form soạn metadata + xem trước docs, bảng tiến trình realtime; tiếng Việt, không bundler, lỗi kèm hành động đề xuất.
  - Hoàn thành quan sát được: mở trang bằng token trong URL, lưu metadata và thấy kết quả; bảng tiến trình cập nhật khi build chạy.
  - _Boundary: assets/portal/index.html, assets/portal/app.js, assets/portal/style.css_
  - _Requirements: 5.1, 5.2, 5.3, 5.4_

- [x] 4. Điều khiển từ CLI và Claude Code
- [x] 4.1 Lệnh `portal` và lệnh Claude Code
  - `runPortalCommand`: sinh token, chọn cổng trống, in URL, mở browser best-effort, chờ SIGINT; thêm `portal` vào router; asset `assets/claude/commands/skillbuilder-portal.md`; `agent install` copy cả `commands/`.
  - Hoàn thành quan sát được: `skillbuilder portal --json` trả `{ url, port, token }`; help có 15 lệnh; `agent install` tạo `.claude/commands/skillbuilder-portal.md`.
  - _Boundary: src/cli/commands/portal-command.ts, src/cli/index.ts, src/cli/commands/agent-command.ts, assets/claude/commands/skillbuilder-portal.md_
  - _Requirements: 3.1, 6.1, 6.2, 7.1, 7.3_

- [x] 5. Kiểm thử
- [x] 5.1 (P) Unit test metadata + docs
  - Phủ validate, giữ `createdAt`, redact, chặn path traversal; docs tất định, ba tệp.
  - Hoàn thành quan sát được: test mới xanh, coverage nhánh `src/core/**` giữ ≥ 85%.
  - _Boundary: tests/core/portal/{metadata,docs}.test.ts_
  - _Requirements: 1.1–1.4, 2.1, 2.3_

- [x] 5.2 (P) HTTP + CLI test
  - Server test bằng `fetch` trên cổng 0 với deps giả (auth, CRUD, plan/build/decide/publish, 404/409, body sai, SSE); CLI test `runPortalCommand --json` và đóng sạch.
  - Hoàn thành quan sát được: test server/CLI xanh, không cần `claude`/mạng.
  - _Boundary: tests/portal/server.test.ts, tests/cli/portal-command.test.ts_
  - _Requirements: 3.1–3.5, 4.1–4.5, 7.2_

- [x] 5.3 Test tích hợp
  - Build với metadata có sẵn sinh `docs/`; publish (Octokit giả) chèn mục tài liệu vào PR body.
  - Hoàn thành quan sát được: `npm run test:integration` xanh.
  - _Boundary: tests/integration/web-portal-e2e.test.ts_
  - _Requirements: 2.2, 2.4, 4.5_

- [x] 6. Đồng bộ tài liệu và spec
- [x] 6.1 Cập nhật goal doc, spec-graph và tài liệu HTML
  - Chuyển "Web UI/portal" từ phi mục tiêu sang năng lực trong `goal-and-requirements.md`; thêm node `web-portal` (module-design) vào spec-graph; cập nhật `architecture.md`; thêm mục portal vào tài liệu HTML.
  - Hoàn thành quan sát được: `spec_validate` sạch; goal doc không còn mâu thuẫn với tính năng đã có.
  - _Boundary: .kiro/specs/web-portal/**, goal-and-requirements.md, architecture.md, .thinkrail/context/skillbuilder-technical-design.html_
  - _Requirements: 7.3_
