# SkillBuilderAgent

*   **Author:** VM
*   **Status:** Proposed
*   **Date:** 2026-12-11

--------------------------------------------------------------------------------

## Overview

**SkillBuilderAgent** là một hệ thống Agent + CLI xây dựng bằng TypeScript (100% Node.js runtime ở V1), đóng vai trò lớp điều phối (orchestrator) mỏng kết hợp các công cụ open-source theo chuẩn mở **Agent Skills** (`agentskills.io`: thư mục gồm `SKILL.md`, `scripts/`, `references/`, `assets/`).

Hệ thống tự động hóa toàn bộ vòng đời xây dựng, kiểm thử định lượng, tối ưu và phân phối Agent Skill cho **Claude Code** và **GitHub Copilot** qua 8 giai đoạn chuẩn hóa có checkpoint:

`ingest → analyze → design → test-gen → eval → optimize → package → registry & dashboard`

*   **Phạm vi người dùng V1:** Nhóm kỹ thuật — Developer (Dev), Quality Control / QA Engineer (QC), Bridge Software Engineer (BrSE) tương tác qua CLI và quy trình Pull Request trên GitHub (bao gồm private repo và GitHub Enterprise Server).
*   **Định hướng V2:** Tái sử dụng nguyên lõi Headless TypeScript Core của V1 để gắn giao diện Web UI / PR workflow phục vụ nhóm nghiệp vụ — Communicator / IT Translator (Comtor), Project Manager (PM), Manager.

## The Problem

Các tổ chức phần mềm lưu giữ quy trình làm việc (SOP), tiêu chuẩn code, hướng dẫn nghiệp vụ và tri thức xử lý lỗi phân tán ở nhiều nguồn: tài liệu Confluence, Notion, Backlog, GitHub Issues, file PDF/Word, và mã nguồn nội bộ. Khi muốn chuyển đổi tri thức này thành Agent Skill để Claude Code hoặc GitHub Copilot thực thi lặp lại với độ chính xác cao, các nhóm kỹ thuật gặp 5 nút thắt thực tế:

1.  **Tạo skill thủ công tốn thời gian và không đồng nhất cấu trúc:** Người viết tự soạn `SKILL.md` theo cảm tính, dễ nhồi toàn bộ tài liệu vào một file duy nhất thay vì tách `references/` theo cơ chế nạp dần (progressive disclosure) của chuẩn `agentskills.io`, gây phình context window và giảm chất lượng phản hồi của model.
2.  **Không có thước đo định lượng trước khi phát hành:** Hầu hết skill được đưa vào sử dụng dựa trên kiểm tra cảm tính vài prompt mẫu. Đội ngũ không đo được hai chỉ số cốt lõi: (a) **độ chính xác khi kích hoạt (trigger precision/recall)** — skill có bật đúng lúc cần và im lặng ở các prompt gần giống nhưng sai ngữ cảnh hay không, và (b) **mức cải thiện đầu ra so với baseline không dùng skill**, bao gồm cả việc chạy unit/integration test trên code do agent sinh ra.
3.  **Tối ưu lặp lại thủ công dễ rơi vào vòng lặp vô hạn hoặc overfit:** Việc tự sửa `SKILL.md` theo cảm tính tốn nhiều công sức; ngược lại, để AI tự sinh test rồi tự sửa skill không kiểm soát sẽ dẫn đến gian lận điểm số (nhồi từ khóa vào `description`), đốt chi phí token trên CI, hoặc gây mất an toàn khi chạy `scripts/` do AI sinh trực tiếp trên máy host.
4.  **Lệch chuẩn đóng gói và môi trường giữa local và CI:** Claude Code (`.claude/skills/`) và GitHub Copilot (`.github/skills/`) có điểm khác biệt về trường mở rộng trong frontmatter và cách gọi CLI headless. Ngoài ra, chạy kiểm thử trên máy dev bị nhiễm cấu hình toàn cục (`~/.claude`, `~/.copilot`), trong khi GitHub Actions không thể dùng đăng nhập OAuth tương tác.
5.  **Thiếu công cụ quản trị tập trung trên kho GitHub doanh nghiệp:** Khi số lượng skill tăng lên trong các private repo / GitHub Enterprise Server (GHES), đội ngũ thiếu bảng điều khiển CLI để tra cứu trạng thái, lịch sử điểm eval, phiên bản phát hành và rollback khi một skill mới gây thoái lui chất lượng.

**Giải pháp đề xuất:** Xây dựng `SkillBuilderAgent` như một Headless TypeScript Core + CLI đóng gói quy trình phân tích tài liệu (tự động load MCP server / CLI có sẵn trên máy local cho GitHub, Backlog, Notion, Confluence), thiết kế cấu trúc skill trực quan, kiểm thử thống nhất trên `promptfoo` với cơ chế bảo vệ chống overfit và bước xác nhận tác động trước khi agent chạy trên máy local, đóng gói tương thích Claude Code + GitHub Copilot, và quản lý phát hành trên GitHub/GHES qua Pull Request + SemVer tag.

## Goals

*   **G1 — Tự động hóa 8 giai đoạn với lõi 100% TypeScript:** Mọi giai đoạn từ `ingest` đến `package`/`publish` chạy thuần trên Node.js/TypeScript không yêu cầu Python runtime; mỗi giai đoạn đọc/ghi artifact có `schema_version` và hỗ trợ khôi phục (`--resume <run-id>`).
*   **G2 — Nạp tri thức đa nguồn qua cơ chế local-first & MCP/CLI:** Đọc trực tiếp nguồn local (`Markdown`, `codebase`, `DOCX`, `text PDF`) bằng thư viện TypeScript, đồng thời tự động nạp các MCP server hoặc CLI đã cài đặt trên máy local để lấy dữ liệu từ GitHub, Backlog, Notion và Confluence mà không nhúng SDK/OAuth riêng lẻ vào lõi.
*   **G3 — Thiết kế trực quan theo chuẩn `agentskills.io`:** Xuất tài liệu kiến trúc skill (`SKILL_DESIGN.md` kèm sơ đồ Mermaid, bảng mô tả vai trò và thời điểm nạp progressive disclosure của từng file `SKILL.md` / `references/` / `scripts/` / `assets/`) cùng cơ chế phân loại minh bạch giữa skill thuần hướng dẫn (`procedural`) và skill có mã thực thi (`scripted`, cho phép ghi đè `--mode`).
*   **G4 — Kiểm thử thống nhất & vòng lặp tối ưu an toàn:** Chuẩn hóa bộ đánh giá trên `promptfoo` đo cả trigger precision/recall (kèm negative trigger) và chất lượng đầu ra so với baseline (có cache). Vòng lặp tối ưu mặc định có circuit breaker (`maxIterations: 5`, dừng khi điểm đi ngang 2 vòng, tách tập *Holdout* chống overfit, hỗ trợ cấu hình mở rộng qua file config) và hỗ trợ điểm dừng duyệt/nộp bộ test thật (HITL) dựa trên file.
*   **G5 — Chạy kiểm thử bằng CLI thật trên máy local, có xác nhận trước:** Eval chạy chính `claude` / `copilot` CLI trên máy dev, dùng phiên đăng nhập sẵn có của người dùng; mỗi test case chạy trong một thư mục làm việc tạm chỉ chứa skill đang kiểm thử. Trước mỗi lần chạy, CLI in bảng tác động (tool agent được dùng, các file `scripts/` có thể bị chạy, thư mục làm việc, số lượt gọi agent và chi phí ước tính) và chỉ chạy khi người dùng xác nhận. V1 không chạy trên CI (xem NG7).
*   **G6 — Đóng gói đa nền tảng & Quản trị trên GitHub doanh nghiệp:** Tự động xuất gói tương thích Claude Code và GitHub Copilot (có cảnh báo nếu mất tính năng frontmatter), phát hành lên GitHub/GHES private repo qua Pull Request + SemVer tag, hỗ trợ `rollback <skill>@<version>`, và cung cấp CLI quản lý (`list`, `inspect`, `status --json`, `doctor`, TUI dashboard tùy chọn khi có TTY).

## Non-Goals

*   **NG1 — Giao diện cho người dùng phi kỹ thuật trong V1:** Web UI, Slack/Teams bot, hoặc cổng duyệt trực quan dành cho PM, Comtor, Manager nằm ngoài phạm vi V1 (dành cho V2 dựa trên Headless Core của V1).
*   **NG2 — Tự xây dựng framework eval hoặc package manager mới:** Không viết lại công cụ chạy eval thay cho `promptfoo` và không thay thế `git` / `gh skill` làm trình cài đặt toàn cục.
*   **NG3 — Bảo trì SDK/OAuth doanh nghiệp trong lõi:** Không tự xây dựng client API hay luồng đăng nhập OAuth cho Confluence, Backlog, Notion, Slack/Teams bên trong gói lõi V1; toàn bộ tương tác này đi qua MCP server hoặc CLI trên máy local.
*   **NG4 — Chạy vòng lặp tối ưu không giới hạn theo mặc định:** Chế độ không giới hạn chỉ được bật tường minh qua config hoặc cờ dòng lệnh.
*   **NG5 — OCR / parse PDF dạng ảnh scan phức tạp trong lõi V1:** Parser thuần TS (`unpdf`) chỉ nhắm tới PDF có lớp text; PDF ảnh scan hoặc bảng phức tạp được để mở qua adapter tùy chọn (`markitdown`/`docling`) ngoài lõi.
*   **NG6 — Cách ly mã do AI sinh khỏi máy local trong V1:** V1 không dùng Docker hay sandbox. Agent CLI và `scripts/` chạy trực tiếp trên máy dev với quyền của người dùng, giới hạn bằng danh sách tool cho phép và bước xác nhận tác động (G5). Đây là đồng ý có hiểu biết, không phải bảo vệ: agent vẫn đọc được mọi file mà người dùng đọc được.
*   **NG7 — Cổng eval trên CI trong V1:** V1 không có workflow GitHub Actions, không có runner gọi API cho CI và không chặn merge tự động. Thiết kế CI để sau V1 (xem Future Improvements).

## Open Questions

*   *(Đã giải quyết OQ1 & OQ2 cùng tác giả: chọn Single TypeScript Package với subpath exports và cơ chế tự động quét cấu hình MCP từ các host sẵn có trên máy local.)*
*   **OQ3 — Ngưỡng điểm chấp nhận mặc định cho từng loại dự án:** Tỷ trọng mặc định trong công thức chấm điểm (`Trigger F1`, `Quality Delta`, `Test Pass Rate`) được thiết kế cấu hình linh hoạt trong `skillbuilder.config.json`; cần hiệu chỉnh ngưỡng pass mặc định sau 5–10 skill thử nghiệm đầu tiên trên repo thực tế của team.
*   **OQ4 — Tắt skill và cấu hình cấp user khi eval:** V1 giữ nguyên `HOME` để CLI dùng phiên đăng nhập sẵn có, nên CLI vẫn có thể nạp skill, `CLAUDE.md` và MCP cấp user, làm lệch số đo trigger. Cần xác minh tùy chọn tắt các nguồn này của `claude` và `copilot`. Nếu không có, chọn giữa: (a) cảnh báo và chấp nhận sai lệch; (b) đổi `HOME` và đưa token qua biến môi trường.

## Critical User Journeys (CUJs)

### CUJ 1: Dev/BrSE tạo và tối ưu Skill mới trên máy local từ tài liệu đa nguồn

*   **Given:** Máy dev đã cài Node.js, `claude` và/hoặc `copilot` CLI, `gh` CLI đã đăng nhập, và cấu hình sẵn MCP/CLI cho Notion hoặc Backlog. Thư mục dự án có file cấu hình `skillbuilder.config.json`.
*   **When:** Người dùng chạy `skillbuilder doctor` để xác minh môi trường, sau đó chạy `skillbuilder build --source ./docs/sop.docx --source mcp://notion/page-123 --target claude,copilot`.
*   **Then:**
    1.  Hệ thống chạy lần lượt `ingest → analyze → design`, tạo thư mục skill chuẩn `agentskills.io` kèm `SKILL_DESIGN.md` (sơ đồ Mermaid + bảng thời điểm nạp `references/`).
    2.  Hệ thống sinh `eval.suite.yaml` (chia tập Optimization và Holdout), in bảng tác động và chờ người dùng xác nhận, rồi chạy `eval` bằng CLI thật trong thư mục làm việc tạm (tự động cache baseline `no-skill`).
    3.  Nếu điểm chưa đạt ngưỡng, vòng lặp `optimize` tự sửa `SKILL.md` tối đa 5 vòng (dừng sớm nếu đi ngang hoặc holdout giảm), lưu đầy đủ diff và trace JSONL vào `.skillbuilder/runs/<run-id>/`.
    4.  Khi đạt chuẩn, hệ thống đóng gói ra bản phân phối cho Claude Code và GitHub Copilot kèm báo cáo điểm số và mã thoát `0`.

### CUJ 2: QC/Dev kiểm soát chống overfit bằng quy trình Human-in-the-Loop (HITL) cho bài toán phức tạp

*   **Given:** Một skill có nghiệp vụ phức tạp hoặc phân loại `scripted` (sinh kèm `scripts/` thực thi) cần bộ test thực tế của dự án để tránh AI tự sinh test quá dễ.
*   **When:** Người dùng chạy `skillbuilder build --source ./repo --hitl-review` (hoặc vòng lặp `optimize` bị dừng sớm do đi ngang và trả mã thoát `4` kèm gói trace lỗi).
*   **Then:**
    1.  Pipeline dừng sạch tại checkpoint sau bước `test-gen` và lưu `eval.suite.yaml` có thể chỉnh sửa trực tiếp.
    2.  QC/Dev rà soát, bổ sung test case thực tế hoặc fixture dự án vào tập Holdout của `eval.suite.yaml`.
    3.  Người dùng chạy `skillbuilder resume <run-id> --from eval`. Bộ tối ưu chạy tiếp với quyền **chỉ đọc** trên `eval.suite.yaml`. Trước khi chạy, CLI in lại bảng tác động (vì bộ test, và có thể cả `scripts/`, đã đổi) và chỉ chạy `scripts/` và test code trên máy local sau khi người dùng xác nhận.

### CUJ 3: Phát hành skill qua PR lên GitHub Enterprise

*   **Given:** Tổ chức dùng GitHub Enterprise Server (GHES) private repo làm kho skill chung; máy dev có `gh` đã đăng nhập (hoặc `GITHUB_TOKEN`) với quyền mở PR trên repo đó; skill đã có kết quả `eval` đạt ngưỡng ở local.
*   **When:** Developer chạy `skillbuilder publish --repo org/skills-registry`.
*   **Then:**
    1.  Hệ thống mở Pull Request chứa gói skill và bản tóm tắt `eval.report.json` của lần chạy local. V1 không chạy lại eval trên CI; người duyệt PR dựa vào bản tóm tắt này.
    2.  Khi PR được duyệt và merge, hệ thống tạo SemVer tag, cập nhật `skills-registry.json`, và đảm bảo các thành viên khác có thể cài đặt ngay bằng `gh skill` hoặc đồng bộ vào `.claude/skills/` và `.github/skills/`.

### CUJ 4: Quản lý, tra cứu trạng thái và Rollback skill qua CLI Dashboard

*   **Given:** Kho skill doanh nghiệp đã phát hành nhiều phiên bản skill cho Claude Code và GitHub Copilot với manifest `skills-registry.json` được cache cục bộ qua ETag.
*   **When:** BrSE/Dev chạy `skillbuilder dashboard` (trên terminal TTY) hoặc các lệnh scriptable `skillbuilder list --json`, `skillbuilder inspect <skill-name>`, và phát hiện phiên bản `v1.4.0` bị lỗi kích hoạt sai trong thực tế nên chạy `skillbuilder rollback <skill-name>@1.3.0`.
*   **Then:**
    1.  Dashboard hiển thị danh sách skill, phiên bản hiện tại, nền tảng hỗ trợ (Claude/Copilot), điểm trigger/quality gần nhất và lịch sử thay đổi chỉ với `O(1)` lời gọi GitHub API.
    2.  Lệnh `rollback` tạo Pull Request khôi phục chính xác bản đóng gói và manifest của `v1.3.0` mà không ghi đè lịch sử Git hoặc đẩy thẳng vào nhánh chính.

--------------------------------------------------------------------------------

## Technical Plan (Architecture)

### 1. Kiến trúc tổng thể & Ranh giới Module

`SkillBuilderAgent` được tổ chức theo cấu trúc **Single TypeScript Package** (`package.json` duy nhất, Node.js ≥ 20, ESM) với 3 phân lớp rõ ràng và subpath exports (`skillbuilder/core`, `skillbuilder/adapters`, `skillbuilder/cli`). Ranh giới phụ thuộc được ép cứng bằng ESLint (`no-restricted-imports`): `src/core` tuyệt đối không import từ `src/cli` hoặc các SDK bên ngoài, đảm bảo V2 Web UI có thể import trực tiếp `skillbuilder/core` mà không phải viết lại lõi.

```text
+-----------------------------------------------------------------------------+
|                        Presentation Layer (src/cli/)                        |
|  Commands: doctor | build | resume | eval | package | publish | rollback    |
|            list | inspect | status (--json) | dashboard (TTY-guarded TUI)   |
+--------------------------------------+--------------------------------------+
                                       | calls Headless Engine API
                                       v
+-----------------------------------------------------------------------------+
|                  Headless TypeScript Core (src/core/)                       |
|  Pipeline State Machine & Checkpointer (.skillbuilder/runs/<run-id>/)       |
|  [1.ingest] -> [2.analyze] -> [3.design] -> [4.test-gen] -> [HITL Pause?]   |
|  -> [5.eval] -> [6.optimize (read-only EvalSuite)] -> [7.package]           |
|  -> [8.registry/query]                                                      |
|  Schemas: Zod versioned IRs (schema_version) | Secret Redactor | Scorer     |
+--------------------------------------+--------------------------------------+
                                       | typed Ports (Interfaces)
                                       v
+-----------------------------------------------------------------------------+
|                       Adapters Layer (src/adapters/)                        |
|  +----------------------+  +--------------------+  +---------------------+  |
|  | Ingest & MCP/CLI     |  | Eval & Runners     |  | Package & Registry  |  |
|  | - Local TS Parsers   |  | - PromptfooAdapter |  | - ClaudeCodeTarget  |  |
|  |   (md/code/docx/pdf) |  | - ClaudeCliAdapter |  | - CopilotTarget     |  |
|  | - HostMcpDiscovery   |  | - CopilotCliAdapter|  | - GitHubRegistry    |  |
|  | - McpClientAdapter   |  | - HostExecGuard    |  |   (@octokit/rest +  |  |
|  | - LocalCliAdapter    |  |                    |  |    gh skill compat) |  |
|  +----------------------+  +--------------------+  +---------------------+  |
+-----------------------------------------------------------------------------+
```

### 2. Hợp đồng dữ liệu giữa 8 giai đoạn (Versioned Artifact Contracts)

Mọi lần chạy được lưu bền vững dưới `.skillbuilder/runs/<run-id>/` (thư mục `.skillbuilder/` mặc định nằm trong `.gitignore` để không commit dữ liệu thô hoặc trace debug). Mỗi artifact đều mang trường `schema_version: "1.0"` và được kiểm tra bằng Zod trước khi chuyển giai đoạn:

```text
.skillbuilder/
├── cache/
│   └── baselines/<hash>.json       # Cache kết quả no-skill baseline
├── registry-cache.json             # Cache skills-registry.json kèm ETag
└── runs/<run-id>/
    ├── manifest.json               # Config snapshot, CLI versions, git SHA, state
    ├── 01-sources.bundle.json      # NormalizedSourceBundle + provenance
    ├── 01-sources/*.md             # Nội dung nguồn đã chuẩn hóa & ẩn secret
    ├── 02-analysis.ir.json         # Flows, rules, edge cases, procedural|scripted
    ├── 03-design.spec.json         # Cây cấu trúc, progressive-disclosure map
    ├── 04-eval.suite.yaml          # Read-only trong pha optimize (opt + holdout)
    ├── iterations/
    │   └── iter-01/
    │       ├── eval.report.json    # Điểm trigger, baseline delta, test pass rate
    │       ├── trigger-trace.json  # Sự kiện nạp SKILL.md -> references/ -> scripts/
    │       ├── transcripts/*.jsonl # Raw agent trace (đã redact secret)
    │       └── skill.diff          # Unified diff thay đổi SKILL.md ở vòng này
    └── 07-package.manifest.json    # SemVer, checksum, target compatibility report
```

*   **Hỗ trợ Resume & HITL:** `manifest.json` lưu trạng thái máy trạng thái (`RUNNING | PAUSED_HITL | PASSED | FAILED | BUDGET_EXCEEDED`). Khi dừng ở bước `test-gen` (do cờ `--hitl-review` hoặc vòng `optimize` gặp điểm đi ngang), hệ thống ghi đường dẫn `04-eval.suite.yaml` và thoát với mã `4`. Người dùng chỉnh sửa bộ test rồi chạy `skillbuilder resume <run-id> --from eval` để tiếp tục mà không mất các bước trước.

### 3. Tầng Ingest thuần TypeScript & Tự động nạp MCP/CLI trên máy local

*   **Parser thuần TypeScript cho nguồn cục bộ (`LocalFileIngestor`):**
    *   `Markdown / Codebase`: quét bằng `fast-glob`, tôn trọng `.gitignore`, lọc file nhị phân và tóm tắt cây thư mục.
    *   `DOCX`: chuyển sang HTML bằng `mammoth` rồi sang Markdown sạch bằng `turndown`.
    *   `PDF`: trích xuất văn bản bằng `unpdf` (PDF.js thuần JS, không phụ thuộc Python). Nếu PDF không có lớp text (ảnh scan), phát cảnh báo rõ ràng và hướng dẫn dùng adapter ngoài tùy chọn.
*   **Tự động quét cấu hình MCP trên máy local (`HostMcpDiscovery`):**
    *   Quét theo thứ tự ưu tiên xác định từ hẹp đến rộng:
        1.  Project-level: `./.mcp.json`
        2.  Claude Code / Claude Desktop: `~/.claude.json`, `~/.claude/settings.json`
        3.  VS Code / GitHub Copilot: `%APPDATA%/Code/User/mcp.json` (Windows), `~/Library/Application Support/Code/User/mcp.json` (macOS), `~/.config/Code/User/mcp.json` (Linux)
    *   Dùng `@modelcontextprotocol/sdk` (stdio / Streamable HTTP) để liệt kê và gọi công cụ đọc dữ liệu từ các MCP server sẵn có (GitHub, Backlog, Notion, Confluence). Nếu phát hiện hai host khai báo trùng tên server, nguồn có độ ưu tiên cao hơn thắng và `skillbuilder doctor` in rõ danh sách server đã nạp cùng nguồn gốc file cấu hình.
*   **Cổng làm sạch & Kiểm soát ngân sách ngữ cảnh:** Trước khi đưa vào bước `analyze`, toàn bộ nội dung đi qua `SecretRedactor` (ẩn token, PAT, khóa bí mật theo regex + entropy) và bộ cắt chunk có giới hạn token theo nguồn để tránh tràn context window.

### 4. Thiết kế Skill trực quan & Cơ chế Progressive Disclosure

Bước `design` sinh ra thư mục skill chuẩn `agentskills.io` đồng thời xuất tài liệu `SKILL_DESIGN.md` phục vụ review kỹ thuật:

*   **Sơ đồ Mermaid & Bảng Progressive Disclosure:** Minh họa rõ 3 pha nạp ngữ cảnh của chuẩn Agent Skills:
    1.  *Phase 1 — Discovery (Startup):* Agent chỉ nạp YAML frontmatter (`name`, `description`) — giới hạn chặt số token để không làm nhiễu ngữ cảnh khi repo có hàng chục skill.
    2.  *Phase 2 — Activation:* Khi prompt khớp `description`, agent đọc phần thân `SKILL.md` (giới hạn mềm ≤ 500 dòng; đẩy tài liệu chi tiết sang `references/`).
    3.  *Phase 3 — Execution (On-demand):* Agent chỉ đọc từng file cụ thể trong `references/` hoặc thực thi script trong `scripts/` khi nhánh quy trình tương ứng được kích hoạt.
*   **Phân loại `procedural` vs. `scripted`:** Bước `analyze` gán nhãn minh bạch dựa trên tiêu chí xác định (ví dụ: cần tính toán/parse dữ liệu lặp lại, gọi lệnh hệ thống chuẩn hóa, hoặc sinh mã có kiểm thử tự động → `scripted`; chỉ là quy trình đánh giá/soạn thảo/checklist → `procedural`), in lý do ra terminal và cho phép người dùng ghi đè bằng `--mode auto|procedural|scripted`.

### 5. Động cơ Eval (`promptfoo`), Tối ưu chống Overfit & Cách ly thực thi

*   **`AgentRunnerAdapter` (chạy CLI thật trên máy local):**
    *   `ClaudeCliAdapter`: gọi `claude -p "<prompt>" --output-format stream-json --verbose --permission-mode dontAsk --allowedTools "<danh sách tool đã xác nhận>"` (tool ngoài danh sách bị từ chối, không hỏi — cần xác minh), phân tích sự kiện JSONL để ghi nhận skill nào được kích hoạt và file `references/` nào được đọc.
    *   `CopilotCliAdapter`: gọi `copilot -p "<prompt>" --output-format=json --allow-tool <từng tool đã xác nhận>` (không dùng `--allow-all-tools`; cần xác minh hành vi khi tool không nằm trong danh sách), ánh xạ sự kiện JSON về cùng schema `TriggerTrace`.
*   **Thư mục làm việc tạm cho từng test case:** Mỗi test case chạy trong `os.tmpdir()/sba-eval-<id>`, chỉ chứa skill đang kiểm thử, đặt ở thư mục skill cấp project của target (`.claude/skills/<name>/` hoặc `.github/skills/<name>/`). Không đổi `HOME`, để CLI dùng phiên đăng nhập sẵn có. Skill, `CLAUDE.md` và MCP cấp user được tắt bằng tùy chọn của CLI nếu có; `skillbuilder doctor` cảnh báo khi máy có skill cấp user, vì chúng làm lệch số đo trigger (xem OQ4).
*   **Xác nhận tác động trước khi chạy (`HostExecGuard`, hiện thực `ExecutionRuntime`):** V1 không dùng Docker. Agent CLI, `scripts/` và test code chạy trên máy local với quyền của người dùng. Trước mỗi lần `eval`, `optimize` hoặc `resume`, CLI in bảng tác động và chờ xác nhận:
    *   danh sách tool truyền cho CLI (mặc định: đọc file, tìm kiếm, và lệnh shell chỉ theo mẫu gọi `scripts/` của skill; không có tool mạng; cấu hình qua `execution.toolAllowlist`);
    *   danh sách file trong `scripts/`, đánh dấu file do AI sinh trong lần chạy này;
    *   thư mục làm việc tạm, kèm cảnh báo rằng agent vẫn đọc được mọi file người dùng đọc được bằng đường dẫn tuyệt đối;
    *   số lượt gọi agent (số test case × 2 nhánh có/không skill × số vòng tối đa) và chi phí ước tính.

    Không có TTY thì dừng với mã `2`, trừ khi người dùng truyền `--yes`. Nếu `optimize` sửa `scripts/` giữa các vòng, CLI dừng và hỏi lại.
*   **Vòng lặp tối ưu chống Overfit (`OptimizeController`):**
    *   `eval.suite.yaml` bị khóa **chỉ đọc** trong pha `optimize`, chia thành 2 tập: `optimization` (bộ sửa được xem trace lỗi) và `holdout` (gồm near-miss negative triggers, cross-skill collision tests và bộ test thật do người dùng nộp — ẩn hoàn toàn khỏi bộ sửa).
    *   *Công thức điểm mặc định* (cấu hình được trong `skillbuilder.config.json`):
        *   Với `procedural`: `Score = 0.50 * TriggerF1 + 0.50 * QualityDeltaVsBaseline`
        *   Với `scripted`: `Score = 0.35 * TriggerF1 + 0.35 * QualityDeltaVsBaseline + 0.30 * UnitTestPassRate`
    *   *Circuit Breakers mặc định:* `maxIterations: 5`, dừng sớm nếu điểm `optimization` không tăng quá `epsilon` (0.02) trong 2 vòng liên tiếp, dừng ngay và rollback về vòng tốt nhất nếu điểm `holdout` giảm, và hỗ trợ trần `maxCostUsd` / `maxTokens` (có thể đặt `maxIterations: Infinity` hoặc `--unlimited` khi cần).
    *   *Baseline Cache:* Kết quả chạy `no-skill` được cache theo khóa `(testCaseHash, modelId, harnessVersion)` để chỉ tính 1 lần duy nhất cho toàn bộ chuỗi vòng lặp tối ưu.

### 6. Đóng gói đa nền tảng, Quản trị GitHub Enterprise & CLI Dashboard

*   **Đóng gói từ chuẩn `agentskills.io` (`Packager`):**
    *   Kiểm tra cấu trúc lõi bằng Zod schema tương thích `agentskills.io` (tên lowercase tối đa 64 ký tự, `description` hợp lệ, không chứa secret).
    *   `ClaudeCodeTarget`: xuất vào `.claude/skills/<name>/`, giữ các trường mở rộng hợp lệ của Claude (`allowed-tools`, `model`, `context`).
    *   `CopilotTarget`: xuất vào `.github/skills/<name>/`, chuẩn hóa định dạng frontmatter tương thích GitHub Copilot và phát cảnh báo tường minh nếu skill dùng trường không được Copilot hỗ trợ.
*   **Quản trị kho GitHub / GHES (`GitHubRegistryAdapter`):**
    *   Sử dụng `@octokit/rest` với `baseUrl` cấu hình qua `GITHUB_API_URL` (hỗ trợ đầy đủ GitHub Enterprise Server private repo, proxy và `GITHUB_TOKEN` / `gh auth token`).
    *   Cấu trúc kho tuân thủ chuẩn tương thích `gh skill` để thành viên team có thể dùng trực tiếp `gh skill preview` / `gh skill install`.
    *   Mọi thao tác `publish` và `rollback <skill>@<version>` đều tạo nhánh và mở **Pull Request** kèm bản tóm tắt `eval.report.json`, sau đó gắn **SemVer Git tag** khi merge (không push thẳng vào nhánh chính).
    *   Duy trì file chỉ mục nhẹ `skills-registry.json` ở gốc repo (lưu danh sách skill, phiên bản, target hỗ trợ, điểm eval gần nhất) kết hợp cache cục bộ theo HTTP `ETag` giúp `skillbuilder list` và `skillbuilder dashboard` chỉ tốn `O(1)` lời gọi API.
*   **Giao diện CLI & Dashboard:**
    *   Tất cả lệnh quản lý (`list`, `inspect`, `status`, `doctor`) đều hỗ trợ `--json` để dùng trong script và CI.
    *   Lệnh `skillbuilder dashboard` mở giao diện TUI tương tác (dùng thư viện nhẹ như `ink` hoặc `blessed`) **chỉ khi phát hiện TTY**; nếu chạy trong pipe hoặc CI không có TTY, tự động fallback về bảng text/JSON tĩnh.

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Security & Privacy:**
    *   Giảm thiểu prompt injection gián tiếp bằng cách tách tầng dữ liệu nguồn khỏi lệnh hệ thống. V1 không chặn được hoàn toàn: nội dung nguồn có thể đi vào `SKILL.md` hoặc `scripts/`. Các lớp kiểm soát còn lại là danh sách tool cho phép, bước xác nhận tác động trước khi chạy (G5), và người duyệt PR khi phát hành.
    *   `SecretRedactor` chạy bắt buộc trước khi gửi nội dung ingest lên LLM và trước khi ghi `transcripts/*.jsonl` hoặc `eval.report.json`.
    *   Hỗ trợ endpoint doanh nghiệp (`GITHUB_API_URL`, custom LLM base URL cho Azure OpenAI / Bedrock / Vertex / private gateway) và không bao giờ nhúng PAT vào URL lệnh `git`.
*   **Performance & Token Economics:**
    *   Cache kết quả `no-skill` baseline giúp giảm ~40–50% chi phí token ở các vòng lặp tối ưu từ vòng 2 trở đi.
    *   Cắt chunk và áp trần token cho tầng `ingest` tránh vượt quá context window; in ước tính số test case / chi phí trước khi chạy vòng `optimize`.
    *   Tra cứu dashboard sử dụng `skills-registry.json` + ETag cache (`O(1)` API call), tránh chạm giới hạn 5.000 req/giờ của GitHub API.
*   **Observability & Mã thoát cố định:**
    *   Mỗi lần chạy lưu đầy đủ `manifest.json`, `trigger-trace.json`, `skill.diff`, `metrics.json` (token, chi phí, độ trễ, điểm từng vòng).
    *   Mã thoát cố định: `0` (đạt), `1` (eval không đạt ngưỡng), `2` (lỗi cấu hình/auth/preflight, hoặc người dùng không xác nhận bảng tác động), `3` (chạm trần vòng lặp/chi phí/timeout), `4` (cần người dùng duyệt HITL).
*   **Rollout, Backward Compatibility & Rollback:**
    *   Mọi artifact và manifest đều có `schema_version` để nâng cấp an toàn từ V1 lên V2.
    *   Hỗ trợ lệnh `skillbuilder import <path>` để tiếp nhận các skill viết tay sẵn có trong repo doanh nghiệp mà không ghi đè chỉnh sửa thủ công.
    *   Lệnh `skillbuilder rollback <skill>@<version>` tạo PR khôi phục chính xác bản đóng gói của tag trước đó.

--------------------------------------------------------------------------------

## Alternatives Considered

### Alternative A: Dùng trực tiếp `anthropics/skills` (`skill-creator`) làm lõi thực thi

*   **Pros:** Tận dụng ngay bộ script có sẵn (`run_eval.py`, `run_loop.py`, `improve_description.py`, `grader`/`comparator`/`analyzer`) do Anthropic phát hành, giảm công sức viết lại vòng lặp tối ưu.
*   **Cons:** Viết bằng Python và gắn cứng với `claude` CLI (không hỗ trợ GitHub Copilot CLI); ép mọi máy dev Windows/macOS và CI runner phải quản lý song song hai môi trường Node.js + Python; khó đóng gói gọn dưới dạng một công cụ CLI TypeScript.
*   **Reason for Rejection:** Rejected by author: Giữ lõi V1 100% TypeScript/Node.js để thống nhất runtime và hỗ trợ đồng thời Claude Code lẫn GitHub Copilot. Chỉ giữ lại mẫu thiết kế (`grader`/`comparator`/`analyzer` + trigger precision eval) để port sang TypeScript chạy trên `promptfoo`.

### Alternative B: Dùng Microsoft `markitdown` (Python) làm bộ parse tài liệu mặc định

*   **Pros:** Hỗ trợ nhiều định dạng tài liệu (PDF, DOCX, PPTX, XLSX, HTML) qua một lệnh CLI thống nhất.
*   **Cons:** Kéo theo phụ thuộc cứng Python runtime (`pip`/`uv`) cho toàn bộ Dev/QC/BrSE và CI; chất lượng trích xuất PDF nhiều cột hoặc bảng phức tạp qua `pdfminer` vẫn hạn chế.
*   **Reason for Rejection:** Rejected by author: Ưu tiên các thư viện thuần TypeScript (`mammoth` + `turndown` cho DOCX, `unpdf` cho text PDF) để V1 chạy 100% trên Node.js; giữ `markitdown`/`docling` ở dạng adapter mở rộng tùy chọn ngoài lõi cho các PDF scan.

### Alternative C: Tự xây các connector doanh nghiệp (Confluence, Backlog, Notion, Chat) trong lõi V1

*   **Pros:** Chủ động kiểm soát toàn bộ luồng gọi API, phân trang và định dạng dữ liệu ngay trong một codebase.
*   **Cons:** Chiếm phần lớn công sức kỹ thuật để bảo trì OAuth, SSO, phiên bản API khác nhau (Confluence Cloud vs. Server/DC, Backlog, Notion) và mâu thuẫn trực tiếp với mục tiêu "orchestrator mỏng".
*   **Reason for Rejection:** Rejected by author: Tách tầng kết nối ngoài thành `SourceConnector` tự động nạp các MCP server hoặc CLI đã có sẵn trên máy local (GitHub, Backlog, Notion, Confluence), giúp lõi `SkillBuilderAgent` không phải bảo trì SDK doanh nghiệp.

### Alternative D: Dùng `openskills` làm tầng vận chuyển Git & kết hợp song song `promptfoo` + `agent-skills-eval`

*   **Pros:** `openskills` có sẵn lệnh đồng bộ `AGENTS.md` cho nhiều loại agent; `agent-skills-eval` có sẵn định dạng YAML chuyên cho `agentskills.io`.
*   **Cons:** `openskills` gọi lệnh `git` thô (dễ lỗi proxy/SSO/GHES và rủi ro lộ PAT trong log) và bước đồng bộ `AGENTS.md` dư thừa vì cả Claude Code (`.claude/skills/`) lẫn GitHub Copilot (`.github/skills/`) đều đã đọc trực tiếp thư mục skill. Chồng hai framework eval (`promptfoo` và `agent-skills-eval`) làm tăng chi phí bảo trì adapter mà không thêm giá trị mới.
*   **Reason for Rejection:** Rejected by author: Chuẩn hóa trên một động cơ eval duy nhất là `promptfoo` và sử dụng `@octokit/rest` + chuẩn tương thích `gh skill` cho quản trị GitHub/GHES.

### Alternative E: Tổ chức mã nguồn dạng Monorepo (`pnpm workspaces`) ngay từ V1

*   **Pros:** Ép cứng ranh giới phụ thuộc giữa `@skillbuilder/core`, `@skillbuilder/adapters` và `@skillbuilder/cli` ở mức `package.json`, sẵn sàng ghép thêm `@skillbuilder/web` ở V2.
*   **Cons:** Tăng độ phức tạp cấu hình build, TypeScript project references và quy trình đóng gói npm ở giai đoạn V1 khi đội ngũ cần lặp nhanh.
*   **Reason for Rejection:** Rejected by author: Chọn Single TypeScript Package với cấu trúc thư mục tách biệt (`src/core/`, `src/adapters/`, `src/cli/`), subpath exports và luật ESLint `no-restricted-imports` để đạt cùng độ tách biệt kiến trúc với chi phí vận hành thấp hơn ở V1.

### Alternative F: Chỉ đọc file cấu hình MCP riêng (`.skillbuilder/mcp.json`) thay vì tự động quét host local

*   **Pros:** Hành vi cấu hình tường minh 100%, không phụ thuộc đường dẫn cấu hình của Claude Code hay VS Code/Copilot.
*   **Cons:** Bắt buộc mọi dev đã cấu hình sẵn MCP cho GitHub/Backlog/Notion/Confluence trong IDE hoặc Claude phải khai báo lặp lại cấu hình một lần nữa.
*   **Reason for Rejection:** Rejected by author: Chọn cơ chế tự động quét cấu hình MCP từ các host sẵn có trên máy local để giảm ma sát sử dụng cho Dev/QC/BrSE.

### Alternative G: Chạy mã do AI sinh trong Docker sandbox ngay từ V1

*   **Pros:** Cách ly máy dev khỏi `scripts/` do AI sinh và khỏi lệnh mà agent tự quyết; dùng lại được cùng môi trường khi có CI.
*   **Cons:** Agent CLI tự chạy `scripts/` bằng tool shell của nó, nên chỉ bọc `scripts/` trong Docker là không đủ. Muốn cách ly thật phải đưa cả agent CLI vào container, kèm credential và mở mạng tới endpoint model; phải dựng image và xử lý Docker Desktop/WSL2 trên Windows.
*   **Reason for Rejection:** V1 chạy trên máy local với danh sách tool cho phép và bước xác nhận tác động (G5, NG6). Đánh giá lại khi thiết kế CI.

--------------------------------------------------------------------------------

### Additional Resources

*   Anthropic Engineering — [Equipping agents for the real world with Agent Skills](https://www.anthropic.com/research/equipping-agents-for-the-real-world-with-agent-skills)
*   Agent Skills Open Standard — [`agentskills/agentskills`](https://github.com/agentskills/agentskills)
*   Anthropic Reference Skills & `skill-creator` — [`anthropics/skills`](https://github.com/anthropics/skills)
*   Evaluation Harness — [`promptfoo/promptfoo`](https://github.com/promptfoo/promptfoo)
*   GitHub CLI Agent Skills (`gh skill`) — GitHub CLI ≥ v2.90 documentation
*   Ideation Brief — [concepts_brief.md](../../concepts_brief.md)

### Future Improvements

*   **V2 Web UI & PR-based Approval Portal (PM / Comtor / Manager):** Bọc trực tiếp `skillbuilder/core` sau một ứng dụng web nhẹ để nhóm nghiệp vụ tải lên SOP, xem sơ đồ `SKILL_DESIGN.md`, duyệt bộ test HITL và theo dõi dashboard mà không cần dùng terminal.
*   **Adapter OCR / Complex PDF tùy chọn:** Bổ sung adapter ngoài cho `docling` hoặc dịch vụ OCR để xử lý các tài liệu SOP dạng PDF scan hoặc bảng biểu nhiều cột.
*   **OpenTelemetry Export & Cross-Repo Analytics:** Xuất metric độ chính xác trigger và chi phí token định kỳ sang hệ thống observability nội bộ của doanh nghiệp để theo dõi hiệu quả sử dụng skill theo thời gian.
*   **Cổng eval trên CI (GitHub Actions / GHES):** Để sau V1. Khi thiết kế cần giải quyết các điểm review đã nêu: (1) CI chạy cùng harness với local (chính CLI hoặc Claude Agent SDK), không gọi API thẳng; (2) bộ test, kể cả holdout, phải được commit ở nơi CI đọc được, vì `.skillbuilder/` bị gitignore; (3) cấu hình cổng và bộ test cần CODEOWNERS để chính PR không hạ chuẩn được; (4) mã do AI sinh trên runner cần cách ly (xem Alternative G); (5) token cho CI phải mở được PR ở repo khác và kích hoạt được workflow.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

Dự án được khởi tạo tại thư mục gốc `e:\Workspaces\Workspaces\SkillBuilderAgent` dưới dạng **Single TypeScript Package** (Node.js ≥ 20, ESM, `tsup` build, `vitest` test runner, `eslint` kiểm soát ranh giới import). Toàn bộ các file cần tạo được liệt kê dưới đây theo đúng thứ tự phụ thuộc từ cấu hình → lõi (`src/core/`) → adapter (`src/adapters/`) → giao diện CLI (`src/cli/`) → tài liệu & kiểm thử (`tests/`, `README.md`).

### Target Files to Create/Modify

#### 1. `package.json`, `tsconfig.json`, `tsup.config.ts`, `eslint.config.mjs`, `.gitignore` (Create)

*   **Type / Scope:** Project & Build Configuration
*   **Proposed Changes:**
    *   `package.json`: Khai báo `type: "module"`, `bin: { "skillbuilder": "./dist/cli/index.js" }`, subpath exports (`./core`, `./adapters`, `./cli`), dependencies thuần TypeScript (`zod`, `promptfoo`, `@modelcontextprotocol/sdk`, `@octokit/rest`, `commander`, `fast-glob`, `mammoth`, `turndown`, `unpdf`, `yaml`, `ink`/`react` cho TUI tùy chọn) và devDependencies (`typescript`, `tsup`, `vitest`, `eslint`, `@typescript-eslint/*`).
    *   `tsconfig.json`: Bật `strict: true`, `moduleResolution: "NodeNext"`, `noUncheckedIndexedAccess: true`.
    *   `tsup.config.ts`: Build 3 entry points (`src/core/index.ts`, `src/adapters/index.ts`, `src/cli/index.ts`) kèm file `.d.ts`.
    *   `eslint.config.mjs`: Cấu hình luật `no-restricted-imports` cấm `src/core/**` import từ `src/cli/**` hoặc trực tiếp từ các thư viện hạ tầng (`@octokit/rest`, `promptfoo`, `@modelcontextprotocol/sdk`, `mammoth`, `unpdf`).
    *   `.gitignore`: Bỏ qua `node_modules/`, `dist/`, `.skillbuilder/` (ngăn commit dữ liệu SOP thô, cache và trace debug).

#### 2. `skillbuilder.config.example.json` & `src/core/config/schema.ts` (Create)

*   **Type / Scope:** Configuration Schema & Example
*   **Proposed Changes:**
    *   Định nghĩa Zod schema `SkillBuilderConfigSchema` gồm: `targets` (`claude`, `copilot`), `mode` (`auto | procedural | scripted`), `optimize` (`maxIterations` mặc định `5`, `plateauWindow` mặc định `2`, `minDelta` mặc định `0.02`, `maxCostUsd`, `maxTokens`, `allowUnlimited`), `scoring` (trọng số `triggerF1`, `qualityDelta`, `testPassRate` và `passThreshold`), `execution` (`toolAllowlist`, `requireConfirm` mặc định `true`, `timeoutMs`), `runner` (`default`, `model`), `github` (`apiUrl`, `registryRepo`, `defaultBranch`).
    *   Cung cấp hàm `loadConfig(cwd, cliOverrides)` đọc từ `skillbuilder.config.json`, biến môi trường (`GITHUB_API_URL`, `ANTHROPIC_API_KEY`, ...) và tham số CLI.

#### 3. `src/core/schemas/artifacts.ts` (Create)

*   **Type / Scope:** Core Domain Artifact Contracts (Zod Schemas)
*   **Proposed Changes:**
    *   Định nghĩa toàn bộ schema có trường `schema_version: z.literal("1.0")` cho 8 giai đoạn:
        *   `NormalizedSourceBundleSchema` (`sources`, `provenance`, `tokenCount`, `redactedCount`).
        *   `AnalysisIRSchema` (`flows`, `rules`, `edgeCases`, `recommendedMode: "procedural" | "scripted"`, `modeRationale`).
        *   `SkillDesignSpecSchema` (`skillName`, `frontmatter`, `files`, `progressiveDisclosureMap` gồm 3 pha `discovery | activation | execution`).
        *   `EvalSuiteSchema` (`optimizationCases`, `holdoutCases`, `negativeTriggers`, `unitTests`, `lockedByHuman: boolean`).
        *   `EvalReportSchema` (`triggerPrecision`, `triggerRecall`, `triggerF1`, `baselineScore`, `treatmentScore`, `qualityDelta`, `unitTestPassRate`, `compositeScore`, `passed`, `tokenUsage`, `costUsd`).
        *   `TriggerTraceSchema` (danh sách sự kiện skill activation và file `references/`/`scripts/` thực tế được đọc).
        *   `OptimizeHistorySchema` & `RunManifestSchema` (`runId`, `state`, `currentStage`, `cliVersions`, `gitSha`, `iterations`).
        *   `PackageManifestSchema` (`skillName`, `version`, `targets`, `warnings`, `checksums`) và `RegistryIndexSchema` (`skills-registry.json`).

#### 4. `src/core/ports/interfaces.ts` (Create)

*   **Type / Scope:** Core Hexagonal Ports (TypeScript Interfaces)
*   **Proposed Changes:**
    *   Khai báo các interface không phụ thuộc hạ tầng để tách `core` khỏi `adapters`:
        *   `SourceConnector`: `canHandle(uri)`, `ingest(uri, options): Promise<NormalizedSourceItem[]>`, `preflight(): Promise<PreflightStatus>`.
        *   `LlmProvider`: `generateStructured<T>(prompt, schema): Promise<T>`.
        *   `AgentRunnerAdapter`: `name`, `preflight()`, `runPrompt(input: RunnerInput): Promise<RunnerOutput>` (trả về output, `TriggerTrace`, `tokenUsage`, `rawTranscriptJsonl`).
        *   `ExecutionRuntime`: `execute(command, workspaceDir, policy: ExecPolicy): Promise<ExecResult>`.
        *   `ImpactConfirmer`: `confirm(summary: ImpactSummary): Promise<boolean>` (CLI hiện thực bằng prompt trên TTY, hoặc tự đồng ý khi có `--yes`; core không tự hỏi người dùng).
        *   `EvalEngine`: `runSuite(skillDir, suite, runner, baselineCache): Promise<EvalReport>`.
        *   `TargetPackager`: `targetName`, `package(skillDir, outDir): Promise<TargetPackageResult>`.
        *   `SkillRegistry`: `fetchIndex(etag?)`, `publishViaPr(pkg, report)`, `rollbackViaPr(skillName, targetVersion)`.

#### 5. `src/core/security/secret-redactor.ts` & `src/core/utils/chunker.ts` (Create)

*   **Type / Scope:** Core Security & Context Budget Utilities
*   **Proposed Changes:**
    *   `secret-redactor.ts`: Hàm `redactSecrets(text): { sanitized: string; redactedCount: number }` quét và thay thế GitHub PAT, AWS key, Bearer token, private key block, chuỗi entropy cao trước khi gửi lên LLM hoặc ghi log/transcript.
    *   `chunker.ts`: Hàm `budgetSources(bundle, maxInputTokens)` cắt chunk theo tiêu đề Markdown và áp trần token cho mỗi nguồn, tránh tràn context ở bước `analyze`.

#### 6. `src/core/pipeline/state-store.ts` & `src/core/pipeline/orchestrator.ts` (Create)

*   **Type / Scope:** Headless Pipeline State Machine & Checkpointer
*   **Proposed Changes:**
    *   `state-store.ts`: Quản lý cấu trúc `.skillbuilder/runs/<run-id>/`, đọc/ghi artifact có kiểm tra Zod, quản lý `baseline` cache tại `.skillbuilder/cache/baselines/<hash>.json` và lưu `skill.diff` qua từng vòng tối ưu.
    *   `orchestrator.ts`: Điều phối tuần tự 8 bước (`ingest → analyze → design → test-gen → eval → optimize → package → registry`), phát sự kiện tiến trình có cấu trúc (`PipelineEventEmitter` cho cả CLI và V2 UI), hỗ trợ `resume(runId, fromStage)`, dừng sạch tại checkpoint HITL (trả mã `4`), gọi `ImpactConfirmer` trước `eval`/`optimize` (người dùng từ chối → mã `2`) và ánh xạ lỗi sang bảng Exit Code chuẩn (`0`–`4`).

#### 7. `src/core/stages/analyze.ts`, `src/core/stages/design.ts`, `src/core/stages/test-gen.ts` (Create)

*   **Type / Scope:** Core Skill Authoring Stages
*   **Proposed Changes:**
    *   `analyze.ts`: Tiêu thụ `NormalizedSourceBundle` (thuần túy, không gọi mạng), trích xuất flows/rules/edge cases và chạy bộ phân loại minh bạch `procedural` vs. `scripted` (tôn trọng `--mode`).
    *   `design.ts`: Sinh thư mục skill chuẩn `agentskills.io` (`SKILL.md` giới hạn mềm ≤ 500 dòng, tách chi tiết sang `references/`, sinh `scripts/` nếu ở chế độ `scripted`) và xuất `SKILL_DESIGN.md` chứa sơ đồ Mermaid + bảng progressive disclosure (Phase 1 Discovery, Phase 2 Activation, Phase 3 Execution).
    *   `test-gen.ts`: Port mẫu `grader`/`comparator`/`analyzer` của `anthropics/skills` sang TypeScript để sinh `04-eval.suite.yaml` gồm positive triggers, near-miss negative triggers, bài test chất lượng đối chứng baseline và khung unit/integration test (nếu `scripted`), chia sẵn tập `optimization` và `holdout`.

#### 8. `src/core/stages/optimize.ts` & `src/core/scoring/scorer.ts` (Create)

*   **Type / Scope:** Anti-Overfit Optimization Controller & Unified Scorer
*   **Proposed Changes:**
    *   `scorer.ts`: Tính `TriggerF1`, `QualityDeltaVsBaseline`, `UnitTestPassRate` và `compositeScore` theo trọng số trong config.
    *   `optimize.ts`: Chạy vòng lặp tối ưu với `04-eval.suite.yaml` ở chế độ **chỉ đọc**. Chỉ cấp trace lỗi của tập `optimization` cho bộ đề xuất sửa `SKILL.md`/`references/`/`scripts/`; chạy đánh giá tập `holdout` sau mỗi lần cải thiện. Thực thi các circuit breaker: `maxIterations` (mặc định 5), dừng khi điểm đi ngang 2 vòng liên tiếp, dừng và khôi phục phiên bản tốt nhất khi điểm `holdout` tụt, kiểm tra trần `maxCostUsd`/`maxTokens`, và đóng gói báo cáo leo thang HITL nếu không hội tụ.

#### 9. `src/core/index.ts` (Create)

*   **Type / Scope:** Core Public API Barrel (`skillbuilder/core`)
*   **Proposed Changes:** Export toàn bộ schemas, ports, `PipelineOrchestrator`, `StateStore` và sự kiện tiến trình làm hợp đồng ổn định cho cả V1 CLI và V2 Web UI.

#### 10. `src/adapters/ingest/local-file-connector.ts` (Create)

*   **Type / Scope:** Pure TypeScript Local Document & Codebase Connector
*   **Proposed Changes:** Hiện thực `SourceConnector` cho file cục bộ: đọc Markdown/codebase qua `fast-glob` (tôn trọng `.gitignore`), chuyển DOCX sang Markdown qua `mammoth` + `turndown`, trích xuất văn bản PDF qua `unpdf` (phát cảnh báo nếu PDF là ảnh scan không có lớp text).

#### 11. `src/adapters/ingest/host-mcp-discovery.ts` & `src/adapters/ingest/mcp-cli-connector.ts` (Create)

*   **Type / Scope:** Local Host MCP Auto-Discovery & Local CLI Connector
*   **Proposed Changes:**
    *   `host-mcp-discovery.ts`: Tự động quét cấu hình MCP trên máy local theo thứ tự ưu tiên `./.mcp.json` → `~/.claude.json` / `~/.claude/settings.json` → VS Code/Copilot `mcp.json` (theo OS). Phát hiện và báo cáo xung đột tên server cho `skillbuilder doctor`.
    *   `mcp-cli-connector.ts`: Hiện thực `SourceConnector` sử dụng `@modelcontextprotocol/sdk` (stdio / Streamable HTTP) để gọi các MCP server đã phát hiện (GitHub, Backlog, Notion, Confluence) và gọi các CLI local (`gh`) nhằm chuyển đổi issue/page thành `NormalizedSourceItem`.

#### 12. `src/adapters/runners/clean-room.ts`, `claude-cli-adapter.ts`, `copilot-cli-adapter.ts` (Create)

*   **Type / Scope:** Agent Runner Adapters & Per-Case Temp Workspace
*   **Proposed Changes:**
    *   `clean-room.ts`: Tạo thư mục làm việc tạm `os.tmpdir()/sba-eval-<id>`, chép skill đang kiểm thử vào thư mục skill cấp project của target, không đổi `HOME`, lọc biến môi trường nhạy cảm, dọn dẹp sau khi chạy.
    *   `claude-cli-adapter.ts`: Gọi `claude -p ... --output-format stream-json --verbose --permission-mode dontAsk --allowedTools "<danh sách tool đã xác nhận>"`, parse stream JSONL trích xuất `TriggerTrace` và token usage.
    *   `copilot-cli-adapter.ts`: Gọi `copilot -p ... --output-format=json --allow-tool <từng tool đã xác nhận>`, chuẩn hóa JSON output về `TriggerTrace`.

#### 13. `src/adapters/runtime/host-exec-guard.ts` & `src/adapters/eval/promptfoo-adapter.ts` (Create)

*   **Type / Scope:** Host Execution Guard & Promptfoo Eval Engine Adapter
*   **Proposed Changes:**
    *   `host-exec-guard.ts`: Hiện thực `ExecutionRuntime` chạy lệnh trên máy local trong thư mục tạm, với biến môi trường đã lọc và timeout. Tạo `ImpactSummary` (tool allowlist, file `scripts/`, thư mục làm việc, số lượt gọi agent, chi phí ước tính) cho bước xác nhận; không chạy lệnh nào khi chưa có xác nhận.
    *   `promptfoo-adapter.ts`: Hiện thực `EvalEngine` gọi programmatic API của `promptfoo`, gắn các `AgentRunnerAdapter` làm custom provider, thực thi ma trận `with_skill` vs. `no_skill` (đọc/ghi baseline cache), chạy đồng thời assertion định lượng (unit/integration test, JSON schema) và định tính (LLM-as-a-judge) rồi chuẩn hóa về `EvalReport`.

#### 14. `src/adapters/package/agentskills-validator.ts`, `claude-target.ts`, `copilot-target.ts` (Create)

*   **Type / Scope:** Multi-Target Skill Validator & Packagers
*   **Proposed Changes:**
    *   `agentskills-validator.ts`: Kiểm tra chuẩn `agentskills.io` thuần TypeScript (tên lowercase ≤ 64 ký tự, YAML frontmatter hợp lệ, cấu trúc thư mục, quét secret).
    *   `claude-target.ts` & `copilot-target.ts`: Hiện thực `TargetPackager` xuất lần lượt `.claude/skills/<name>/` và `.github/skills/<name>/`, chuyển đổi cú pháp `allowed-tools` / `user-invocable` và ghi nhận cảnh báo tương thích vào `PackageManifest`.

#### 15. `src/adapters/registry/github-registry.ts` & `src/adapters/index.ts` (Create)

*   **Type / Scope:** GitHub / GHES Private Repo Registry Adapter
*   **Proposed Changes:**
    *   `github-registry.ts`: Hiện thực `SkillRegistry` bằng `@octokit/rest` hỗ trợ `GITHUB_API_URL` (GHES), auth qua `GITHUB_TOKEN` hoặc `gh auth token`. Duy trì `skills-registry.json` kèm cache cục bộ theo HTTP `ETag` (`O(1)` API call). Thao tác `publishViaPr` và `rollbackViaPr` tạo nhánh + mở Pull Request kèm tóm tắt `eval.report.json`, hỗ trợ gắn SemVer tag và tuân thủ cấu trúc tương thích `gh skill`.
    *   `src/adapters/index.ts`: Export tập trung các adapter (`skillbuilder/adapters`).

#### 16. `src/cli/index.ts`, `src/cli/commands/*.ts`, `src/cli/dashboard/tui.tsx` (Create)

*   **Type / Scope:** CLI Entrypoint, Subcommands & TTY-Guarded Dashboard
*   **Proposed Changes:**
    *   `src/cli/index.ts`: Định tuyến lệnh qua `commander`, xử lý mã thoát chuẩn (`0`–`4`) và hiện thực `ImpactConfirmer` (prompt trên TTY; không có TTY thì cần `--yes`).
    *   `src/cli/commands/doctor.ts`: Kiểm tra preflight Node, `gh`, `claude`, `copilot`, danh sách MCP server tự động phát hiện từ host (cảnh báo trùng tên), kết nối `GITHUB_API_URL`, và cảnh báo khi có skill cấp user.
    *   `src/cli/commands/build.ts`, `resume.ts`, `eval.ts`, `package.ts`, `publish.ts`, `import.ts`, `rollback.ts`: Gọi `PipelineOrchestrator`, hỗ trợ `--mode`, `--hitl-review`, `--yes`, `--unlimited`, `--json`.
    *   `src/cli/commands/list.ts`, `inspect.ts`, `status.ts`: Lệnh quản lý scriptable đọc từ `skills-registry.json` cache (hỗ trợ `--json`).
    *   `src/cli/dashboard/tui.tsx`: Giao diện TUI tương tác (Ink) hiển thị danh sách skill, điểm trigger/quality, phiên bản và lịch sử; tự động fallback sang bảng tĩnh nếu `!process.stdout.isTTY`.

#### 17. `README.md` (Create)

*   **Type / Scope:** Developer Documentation
*   **Proposed Changes:**
    *   `README.md`: Hướng dẫn cài đặt, bảng yêu cầu môi trường, danh sách lệnh CLI, hướng dẫn cấu hình MCP local, luồng HITL, và giải thích bảng tác động cùng rủi ro khi chạy trên máy local.

#### 18. `tests/unit/**/*.test.ts` & `tests/integration/**/*.test.ts` (Create)

*   **Type / Scope:** Automated Unit & Integration Test Suites
*   **Proposed Changes:**
    *   `tests/unit/schemas.test.ts`: Kiểm tra Zod schema cho toàn bộ 8 artifact và phát hiện sai `schema_version`.
    *   `tests/unit/secret-redactor.test.ts`: Kiểm tra ẩn PAT, token, private key trên dữ liệu ingest và transcript.
    *   `tests/unit/optimize.test.ts`: Kiểm tra circuit breaker (`maxIterations`, plateau stop, holdout regression rollback, read-only `EvalSuite` guard, baseline cache hit).
    *   `tests/unit/host-exec-guard.test.ts`: Kiểm tra không chạy lệnh nào khi chưa xác nhận; dừng mã `2` khi không có TTY và không có `--yes`; bảng tác động liệt kê đủ tool và file `scripts/`; hỏi lại khi `scripts/` đổi giữa các vòng.
    *   `tests/unit/host-mcp-discovery.test.ts`: Kiểm tra thứ tự ưu tiên quét `.mcp.json` / Claude / VS Code trên mock filesystem Windows & POSIX và báo cáo xung đột tên.
    *   `tests/unit/packager.test.ts`: Kiểm tra chuyển đổi frontmatter cho Claude Code và GitHub Copilot kèm cảnh báo tương thích.
    *   `tests/integration/pipeline-e2e.test.ts`: Chạy trọn vẹn pipeline `ingest → analyze → design → test-gen → eval → optimize → package` dùng mock `AgentRunnerAdapter` + fixture DOCX/PDF/Markdown, xác minh checkpoint `--resume` và toàn bộ exit codes `0`–`4`.

### Verification Plan

*   **Compilation/Build:** `npm run build` (`tsup` build đủ 3 subpath exports không lỗi) và `npx tsc --noEmit`.
*   **Unit Tests:** `npm test` (`vitest run`) vượt qua 100% các bài test ở `tests/unit/`.
*   **Static Analysis & Linting:** `npm run lint` (xác minh 0 lỗi ESLint và kiểm tra riêng luật `no-restricted-imports` đảm bảo `src/core/` không import từ `src/cli/` hoặc hạ tầng adapter).
*   **Test Coverage Requirement:** Tối thiểu **85% branch coverage** cho toàn bộ `src/core/**` (đặc biệt `optimize.ts`, `scorer.ts`, `secret-redactor.ts`, `state-store.ts`).
*   **E2E/Integration:** Chạy `npm run test:integration` xác minh luồng đầy đủ với mock runner, kiểm tra `skillbuilder doctor` trên máy Windows và Linux, và chạy thử 1 bài kiểm chứng thực tế trên 1 skill mẫu bằng `ClaudeCliAdapter` và `CopilotCliAdapter` trên máy local.

--------------------------------------------------------------------------------

<!-- Provenance: Indicates initial structural drafting via EGM. -->

*Drafted with EGM*
