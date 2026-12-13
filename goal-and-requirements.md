---
id: skillbuilder-goal
type: goal-and-requirements
title: "SkillBuilderAgent — Goal & Requirements"
status: active
---

# SkillBuilderAgent — Goal & Requirements

**Trạng thái:** `active` — đã duyệt; chép lại từ các spec đã duyệt trong `.kiro/` (`.kiro/steering/roadmap.md` + `.kiro/specs/*/brief.md`).

## Goal

`skillbuilder` (SkillBuilderAgent) là CLI + lõi TypeScript không giao diện, tự động hóa vòng đời tạo → đánh giá định lượng → tối ưu chống overfit → đóng gói → phân phối **Agent Skills** (chuẩn `agentskills.io`) cho Claude Code, và quản trị chúng trên kho private GitHub / GitHub Enterprise Server (GHES).

## Problem

Tri thức vận hành (SOP, chuẩn code, hướng dẫn nghiệp vụ, tri thức xử lý lỗi) nằm phân tán ở Confluence, Notion, Backlog, GitHub, PDF/DOCX và mã nguồn. Chuyển tri thức đó thành Agent Skill theo cách thủ công gặp 5 nút thắt:

1. Soạn skill không đồng nhất — nhồi toàn bộ tài liệu vào một `SKILL.md` thay vì tách `references/` theo progressive disclosure.
2. Không có thước đo trước khi phát hành — không đo được độ chính xác kích hoạt và mức cải thiện so với baseline.
3. Tối ưu thủ công dễ rơi vào vòng lặp vô hạn hoặc overfit (AI tự sinh test rồi tự sửa skill).
4. Lệch chuẩn đóng gói và môi trường giữa local và CI.
5. Thiếu công cụ quản trị tập trung trên kho GitHub doanh nghiệp.

## Audience

Nhóm kỹ thuật — Developer (Dev), QC/QA Engineer, Bridge Software Engineer (BrSE) — thao tác qua CLI và quy trình Pull Request trên GitHub (bao gồm private repo và GHES), chạy trên máy dev cục bộ.

## Capabilities

- **Build skill từ nguồn đa dạng** — pipeline 6 giai đoạn `ingest → design → test-gen → eval → optimize → package`, đọc nguồn local (Markdown, codebase, DOCX, PDF có lớp chữ) và nguồn ngoài qua MCP của Claude Code; hỗ trợ `resume <run-id>`.
- **Đánh giá định lượng skill viết tay** (`eval <skill-dir>`) — chạy matrix `with-skill` / `no-skill` qua `promptfoo`, chấm pairwise duy nhất một đường qua `claude -p`, đo `triggerF1`, `qualityWinRate`, `score`.
- **Tối ưu chống overfit** — vòng lặp sửa skill có giới hạn (điều kiện dừng, trần ngân sách), tách tập `optimization` / `holdout` (holdout chỉ chấm một lần trên vòng tốt nhất).
- **Đóng gói chuẩn `agentskills.io`** — xuất `.claude/skills/<name>/`, kiểm định, sinh `SKILL_DESIGN.md` tất định bằng mã.
- **Phân phối qua PR** — `publish` / `rollback` / `list` / `inspect` / `dashboard` trên kho GitHub/GHES, layout `skills/<name>/skill.manifest.json` không có index toàn cục.
- **CLI nhất quán** — `doctor`, `eval`, `build`, `resume`, `publish`, `rollback`, `list`, `inspect`, `status`, `clean`, `dashboard`, cùng `plan`/`decide`/`agent install`; mã thoát chuẩn `0`–`4`.
- **Cổng tương tác** — bộ skill + subagent dùng trực tiếp trong Claude Code chủ trì hội thoại: xem kế hoạch (`plan --json`), chốt quyết định (`--decisions`), duyệt giữa chừng và hậu kiểm (`decide`), lưu vết trong `interaction.json`.
- **Portal web local** — `skillbuilder portal` mở giao diện cho PM/Comtor/Manager: quản lý metadata skill (tên, mô tả, chức năng, cấu trúc, hướng dẫn sử dụng), xem trước bộ tài liệu `USAGE/FUNCTIONS/STRUCTURE.md` sinh khi build, chạy và theo dõi tiến trình sáu giai đoạn theo thời gian thực; mở được từ CLI hoặc lệnh `/skillbuilder-portal` trong Claude Code.

> **Hiện trạng hiện thực:** mới có nền tảng `core-and-eval` (một phần) và hai feature còn lại chưa có mã — xem `architecture.md` và từng node module.

## Non-Goals

- Portal đa người dùng / triển khai server dùng chung: portal hiện là công cụ local (loopback + token), chưa có đăng nhập SSO hay multi-tenant.
- Tự xây framework eval hay package manager mới (giữ `promptfoo` và `git`/`gh skill`).
- Nhúng SDK/OAuth của Confluence, Notion, Backlog vào lõi (mọi tương tác qua MCP/CLI local).
- Chế độ vòng lặp tối ưu không giới hạn.
- OCR cho PDF ảnh scan (chỉ đọc PDF có lớp chữ).
- Cách ly mã AI sinh bằng Docker/sandbox (chạy trực tiếp trên máy dev với xác nhận tác động).
- Cổng eval trên CI / chặn merge tự động.
- Hỗ trợ GitHub Copilot (runner/đóng gói), lệnh `import`, tự tạo Git tag.

## Principles

- **Hexagonal** — `src/core` không giao diện, không import `src/adapters`/`src/cli` hay thư viện hạ tầng; mọi phụ thuộc hạ tầng đi qua port.
- **Một đường LLM duy nhất** — mọi lời gọi LLM qua `claude -p`, không cần API key riêng.
- **Hợp đồng dữ liệu có phiên bản** — mọi artifact mang `schema_version: "1.0"`, kiểm định bằng Zod.
- **Trạng thái an toàn** — ghi file nguyên tử + `.lock`; ngân sách tập trung; mã thoát chuẩn.
- **Làm sạch bí mật ở mọi cửa ngõ** — trước khi ghi artifact, gửi LLM, hay publish.
- **Xác nhận tác động trước khi chạy** — các bước có quyền cao (script, agent) in bảng tác động và chờ người dùng duyệt.
