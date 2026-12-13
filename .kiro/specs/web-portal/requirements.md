---
depends_on: [.kiro/steering/roadmap.md, .kiro/specs/interactive-gateway/requirements.md]
---
# Tài liệu Yêu cầu: `web-portal`

## Introduction

`web-portal` mở một **portal local** cho người dùng phi kỹ thuật (PM, Comtor, Manager): quản lý metadata của skill
(tên, mô tả, chức năng, cấu trúc, hướng dẫn sử dụng), sinh bộ tài liệu `.md` chuyên biệt khi build, và theo dõi
tiến trình build theo thời gian thực. Portal được mở bằng `skillbuilder portal` hoặc một lệnh trong Claude Code.

Yêu cầu này **đưa V2 lên phạm vi hiện tại**: `goal-and-requirements.md` trước đây ghi "Web UI / portal cho người dùng
phi kỹ thuật" là phi mục tiêu; thay đổi này chuyển nó thành năng lực chính thức.

## Boundary Context

- **In scope**:
  - `PortalSkillMetadata` (`schema_version: "1.0"`) lưu tại `.skillbuilder/portal/skills/<name>.json`, ghi nguyên tử.
  - Bộ sinh tài liệu tất định `USAGE.md`, `FUNCTIONS.md`, `STRUCTURE.md` trong `runs/<run-id>/docs/` khi build,
    và chèn vào mô tả PR khi publish.
  - HTTP server local (`node:http`, không framework) + SPA tĩnh: xem/soạn metadata, xem trước tài liệu, chạy
    `plan`/`build`/`resume`, ghi `decide`, `publish`, theo dõi `PipelineEvent` qua SSE.
  - Truy cập loopback (127.0.0.1) + token sinh mỗi phiên; `--host`/`--port`/`--token` tùy chọn.
  - Lệnh `skillbuilder portal` (mở browser) và asset lệnh Claude Code để mở portal từ hội thoại.
- **Out of scope**:
  - Đa người dùng, đăng nhập SSO, multi-tenant, triển khai server dùng chung.
  - Sửa trực tiếp artifact của pipeline (`manifest.json`, `04-eval.suite.yaml`, `interaction.json`).
  - Chỉnh sửa `SKILL.md`/`references/` bằng tay trong portal (việc đó thuộc pipeline).
- **Adjacent expectations**:
  - `core-and-eval` giữ nguyên schema artifact; spec này thêm artifact mới (`portal/skills/*.json`, `docs/*.md`).
  - `build-and-mcp` giữ nguyên `PipelineOrchestrator`; spec này gọi nó qua composition và bổ sung bước ghi docs.
  - `registry-and-cli` giữ nguyên 14 lệnh; spec này thêm `portal` và mở rộng mô tả PR.

## Requirements

### Requirement 1: Metadata skill cho người phi kỹ thuật
**Objective:** As a PM/Comtor, I want mô tả skill bằng ngôn ngữ nghiệp vụ (không phải YAML frontmatter), so that tôi quản lý được skill mà không cần đọc mã.

#### Acceptance Criteria
1. The Metadata Store shall lưu `PortalSkillMetadata` gồm `name`, `description`, `functions[]`, `structure`, `usage`, `audience`, `updatedAt`, `updatedBy` với `schema_version: "1.0"`, tại `.skillbuilder/portal/skills/<name>.json`, ghi nguyên tử (temp + rename).
2. When lưu metadata, the Portal shall kiểm định Zod (tên kebab-case ≤ 64, mô tả ≤ 500 ký tự, `functions` ≤ 20 mục), trả `VALIDATION_ERROR` kèm trường sai nếu không hợp lệ.
3. The Metadata Store shall redact secret trước khi ghi và từ chối tên skill chứa đường dẫn (`..`, `/`, `\`).
4. When metadata cho một skill đã tồn tại, the Portal shall giữ `createdAt` và chỉ cập nhật `updatedAt`/`updatedBy`.

### Requirement 2: Tài liệu `.md` chuyên biệt khi build
**Objective:** As a PM, I want tài liệu sử dụng/chức năng/cấu trúc đi kèm bản phát hành, so that người đọc không phải mở mã nguồn skill.

#### Acceptance Criteria
1. The Docs Generator shall sinh tất định ba tệp `USAGE.md`, `FUNCTIONS.md`, `STRUCTURE.md` từ metadata + cấu trúc thư mục skill; cùng đầu vào cho cùng nội dung.
2. When chạy `build` cho một `skillName` có metadata, the Pipeline shall ghi ba tệp vào `runs/<run-id>/docs/` trước giai đoạn `package` và ghi đường dẫn vào manifest reason/log.
3. The Portal shall cho xem trước ba tệp (`GET /api/skills/:name/docs`) mà không cần chạy build.
4. When publish một run có `docs/`, the PR body shall chèn mục "Tài liệu cho người dùng" với nội dung ba tệp; run không có docs thì bỏ qua an toàn.

### Requirement 3: Portal server và API
**Objective:** As a PM, I want một trang web local mở nhanh, so that tôi không phải dùng terminal.

#### Acceptance Criteria
1. When `skillbuilder portal`, the Portal Command shall khởi động HTTP server trên `127.0.0.1:<port>` (mặc định 4173, tự chọn cổng trống nếu bận), in URL kèm token và cố mở trình duyệt; `Ctrl+C` đóng sạch.
2. The Portal Server shall phục vụ API JSON (`/api/...`) và SPA tĩnh từ `assets/portal/`; mọi response có `Cache-Control: no-store`.
3. The Portal Server shall yêu cầu token cho mọi route trừ `/api/health` và asset tĩnh; sai/thiếu token → `401` JSON.
4. The Portal Server shall chỉ bind loopback trừ khi `--host` được truyền tường minh; khi bind khác loopback thì in cảnh báo.
5. The Portal Server shall không gọi `process.exit()`; lỗi được trả JSON `{ error: { kind, message } }` với HTTP status tương ứng (400/401/404/409/500).

### Requirement 4: Điều khiển pipeline từ portal
**Objective:** As a PM, I want bấm chạy và theo dõi, so that tôi không phụ thuộc dev.

#### Acceptance Criteria
1. When `POST /api/plan`, the Portal shall trả `InteractionPlan` (dùng `buildInteractionPlan`, không tạo run).
2. When `POST /api/builds`, the Portal shall tạo run mới và chạy `PipelineOrchestrator.runBuild` bất đồng bộ, trả `runId` ngay; chạy lại khi đang có build → `409`.
3. The Portal shall hỗ trợ `POST /api/builds/:runId/resume`, `POST /api/builds/:runId/decide` (ghi qua `InteractionStore`) và `POST /api/builds/:runId/publish` (gọi `publishViaPr` qua composition).
4. The Portal shall truyền `PipelineEvent` cho client qua SSE `GET /api/events`; khi mất kết nối, client tự nối lại và nhận snapshot trạng thái qua `GET /api/builds/:runId`.
5. The Portal shall ghi mọi thao tác ghi (build/decide/publish) vào `interaction.json` qua các lệnh lõi sẵn có, không tự sửa artifact.

### Requirement 5: Giao diện cho người phi kỹ thuật
**Objective:** As a Comtor, I want giao diện tiếng Việt rõ ràng, so that tôi dùng được mà không cần tài liệu kỹ thuật.

#### Acceptance Criteria
1. The SPA shall có ba khu vực: danh sách skill (tên, mô tả, lần cập nhật, trạng thái build gần nhất), chi tiết/soạn metadata, và bảng tiến trình build.
2. The SPA shall hiển thị tiến trình theo giai đoạn (ingest → design → test-gen → eval → optimize → package) với trạng thái, thời điểm và điểm số khi có.
3. The SPA shall hiển thị lỗi bằng tiếng Việt kèm mã thoát và một hành động đề xuất; không hiển thị stack trace.
4. The SPA shall hoạt động không cần build frontend (HTML/CSS/JS tĩnh, không bundler).

### Requirement 6: Mở portal từ Claude Code
**Objective:** As a Dev, I want mở portal ngay trong hội thoại, so that tôi không phải nhớ lệnh.

#### Acceptance Criteria
1. The Assets shall cung cấp `assets/claude/commands/skillbuilder-portal.md` mô tả lệnh `/skillbuilder-portal` (chạy `skillbuilder portal`, in URL).
2. When `skillbuilder agent install`, the Agent Install Command shall copy cả `commands/` vào `.claude/commands/`, giữ nguyên hành vi không ghi đè khi thiếu `--force`.

### Requirement 7: An toàn và tương thích
#### Acceptance Criteria
1. The Portal shall không bao giờ bind `0.0.0.0` mặc định và không log token vào file; token chỉ in ra stdout.
2. The Portal shall giới hạn body JSON ≤ 1 MiB và từ chối `Content-Type` khác `application/json` cho các route ghi.
3. The feature shall không đổi hành vi của 14 lệnh CLI hiện có; `skillbuilder --help` chỉ thêm một dòng `portal`.
