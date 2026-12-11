# SkillBuilderAgent

*   **Author:** VM
*   **Status:** Proposed
*   **Date:** 2026-12-11

--------------------------------------------------------------------------------

## Overview

**SkillBuilderAgent** là một hệ thống Agent + CLI xây dựng bằng TypeScript (lõi chạy trên Node.js, không cần Python; cần thêm `claude` CLI, `gh` CLI, và Python nếu muốn `skill-creator` chạy script), đóng vai trò lớp điều phối (orchestrator) mỏng — lõi không chứa client API hay luồng đăng nhập OAuth của các hệ thống nguồn — kết hợp các công cụ open-source theo chuẩn mở **Agent Skills** (`agentskills.io`: thư mục gồm `SKILL.md`, `scripts/`, `references/`, `assets/`).

Hệ thống tự động hóa các bước xây dựng, kiểm thử định lượng, tối ưu và phân phối Agent Skill cho **Claude Code** qua 7 giai đoạn có checkpoint, cộng các lệnh quản lý kho skill (`publish`, `list`, `inspect`, `dashboard`, `rollback`). GitHub Copilot để sau V1 (NG8):

`ingest → analyze → design → test-gen → eval → optimize → package` → lệnh `publish` (mở Pull Request lên kho skill)

*   **Phạm vi người dùng V1:** Nhóm kỹ thuật — Developer (Dev), Quality Control / QA Engineer (QC), Bridge Software Engineer (BrSE) tương tác qua CLI và quy trình Pull Request trên GitHub (bao gồm private repo và GitHub Enterprise Server).
*   **Định hướng V2:** Tái sử dụng lõi không giao diện (Headless TypeScript Core, `src/core/`) của V1 để gắn giao diện Web UI / PR workflow phục vụ nhóm nghiệp vụ — Communicator / IT Translator (Comtor), Project Manager (PM), Manager. Lõi V1 lưu trạng thái trên filesystem local và gọi `claude` CLI trên máy người dùng, nên khi chạy trên server cần thêm cách lưu trạng thái và cách cấp credential.

## The Problem

Các tổ chức phần mềm lưu giữ quy trình làm việc (SOP), tiêu chuẩn code, hướng dẫn nghiệp vụ và tri thức xử lý lỗi phân tán ở nhiều nguồn: tài liệu Confluence, Notion, Backlog (công cụ quản lý dự án của Nulab), GitHub Issues, file PDF/Word, và mã nguồn nội bộ. Khi muốn chuyển đổi tri thức này thành Agent Skill để Claude Code hoặc GitHub Copilot thực thi lặp lại với độ chính xác cao, các nhóm kỹ thuật gặp 5 nút thắt:

1.  **Tạo skill thủ công tốn thời gian và không đồng nhất cấu trúc:** Người viết tự soạn `SKILL.md` theo thói quen riêng, dễ nhồi toàn bộ tài liệu vào một file duy nhất thay vì tách `references/` theo cơ chế nạp dần (progressive disclosure) của chuẩn `agentskills.io`, gây phình context window và có thể làm giảm chất lượng phản hồi của model.
2.  **Không có thước đo định lượng trước khi phát hành:** Ở nhiều nhóm, skill được đưa vào sử dụng sau khi chỉ thử vài prompt mẫu, không có bộ test. Đội ngũ không đo được hai chỉ số cốt lõi: (a) **độ chính xác khi kích hoạt (trigger precision/recall)** — skill có bật đúng lúc cần và im lặng ở các prompt gần giống nhưng sai ngữ cảnh hay không, và (b) **mức cải thiện đầu ra so với baseline không dùng skill**, bao gồm cả việc chạy unit/integration test trên code do agent sinh ra.
3.  **Tối ưu lặp lại thủ công dễ rơi vào vòng lặp vô hạn hoặc overfit:** Việc tự sửa `SKILL.md` khi không có số đo tốn nhiều công sức; ngược lại, để AI tự sinh test rồi tự sửa skill không kiểm soát có thể dẫn đến gian lận điểm số (nhồi từ khóa vào `description`), tốn chi phí token, hoặc gây mất an toàn khi chạy `scripts/` do AI sinh trực tiếp trên máy local.
4.  **Lệch chuẩn đóng gói và môi trường giữa local và CI:** Claude Code (`.claude/skills/`) và GitHub Copilot (`.github/skills/`) có điểm khác biệt về trường mở rộng trong frontmatter và cách gọi CLI không tương tác. Ngoài ra, chạy kiểm thử trên máy dev bị nhiễm cấu hình toàn cục (`~/.claude`, `~/.copilot`), trong khi GitHub Actions không thể dùng đăng nhập OAuth tương tác.
5.  **Thiếu công cụ quản trị tập trung trên kho GitHub doanh nghiệp:** Khi số lượng skill tăng lên trong các private repo / GitHub Enterprise Server (GHES), đội ngũ thiếu bảng điều khiển CLI để tra cứu trạng thái, lịch sử điểm eval, phiên bản phát hành và rollback khi một skill mới gây thoái lui chất lượng.

## Goals

*   **G1 — Tự động hóa 7 giai đoạn với lõi TypeScript:** Mọi giai đoạn từ `ingest` đến `package`, cùng lệnh `publish`, chạy trên Node.js/TypeScript; lõi không yêu cầu Python runtime (Python chỉ cần nếu muốn `skill-creator` chạy các script của nó, xem mục 4); mỗi giai đoạn đọc/ghi artifact có `schema_version` và hỗ trợ chạy tiếp bằng `skillbuilder resume <run-id>` (mục 2).
*   **G2 — Nạp tri thức từ file local và qua MCP của Claude Code:** Đọc trực tiếp nguồn local (`Markdown`, `codebase`, `DOCX`, `text PDF`) bằng thư viện TypeScript. Với GitHub, Backlog, Notion, Confluence, SkillBuilder nhờ Claude Code đọc qua các MCP server mà người dùng đã cấu hình và đăng nhập sẵn, rồi lấy nội dung từ kết quả gọi tool; lõi không chứa MCP client hay luồng OAuth.
*   **G3 — Thiết kế trực quan theo chuẩn `agentskills.io`:** Sinh `SKILL_DESIGN.md` (sơ đồ Mermaid, bảng vai trò và thời điểm nạp của từng file `SKILL.md` / `references/` / `scripts/` / `assets/`) tự động từ thư mục skill cuối cùng, bằng code chứ không bằng LLM, nên luôn khớp với skill được phát hành. Bước soạn skill nhờ Claude Code dùng skill `skill-creator` của Anthropic, thay vì tự viết prompt soạn skill; `skill-creator` tự quyết định skill có cần `scripts/` hay không (tắt được bằng `--no-scripts`).
*   **G4 — Đo chất lượng skill và vòng lặp tối ưu có giới hạn:** Chuẩn hóa bộ đánh giá trên `promptfoo` đo cả trigger precision/recall (kèm negative trigger) và chất lượng đầu ra so với baseline (có cache). Vòng lặp tối ưu có điều kiện dừng (`maxIterations` mặc định 5, dừng khi đi ngang, trần ngân sách) và tập `holdout` chỉ chấm một lần ở cuối; có điểm dừng để người thật duyệt và nộp bộ test (HITL — human-in-the-loop) dựa trên file.
*   **G5 — Chạy kiểm thử bằng CLI thật trên máy local, có xác nhận trước:** Eval chạy chính `claude` CLI trên máy dev, dùng phiên đăng nhập sẵn có của người dùng; mỗi test case chạy trong một thư mục làm việc tạm chỉ chứa skill đang kiểm thử. Trước mỗi lần chạy, CLI in bảng tác động (tool agent được dùng, các file `scripts/` có thể bị chạy, thư mục làm việc, số lượt gọi agent và chi phí ước tính) và chỉ chạy khi người dùng xác nhận. V1 không chạy trên CI (xem NG7).
*   **G6 — Đóng gói cho Claude Code và quản trị kho skill trên GitHub doanh nghiệp:** Xuất thư mục skill theo chuẩn `agentskills.io` vào `.claude/skills/<name>/`. Phát hành lên GitHub/GHES private repo qua Pull Request, kèm `skill.manifest.json` (SemVer, checksum, tóm tắt eval, lịch sử phiên bản); cung cấp `list`, `inspect`, `status --json`, `doctor`, `rollback <skill>@<version>` và TUI dashboard khi có TTY.

**Chỉ số thành công của V1** (giá trị tạm, chốt lại theo OQ3 sau 5–10 skill thử nghiệm):

*   **S1 — Mọi skill phát hành đều có số đo:** 100% skill trong kho có `evalSummary` khác `null` trong `skill.manifest.json` (gắn với nút thắt số 2).
*   **S2 — Skill đạt mức kích hoạt chấp nhận được:** trên các skill thử nghiệm, trung vị `triggerF1` của tập `holdout` ≥ `0.8`.
*   **S3 — Skill giúp ích so với không có skill:** trên các skill thử nghiệm, trung vị `qualityWinRate` của tập `holdout` ≥ `0.6`.

## Non-Goals

*   **NG1 — Giao diện cho người dùng phi kỹ thuật trong V1:** Web UI, Slack/Teams bot, hoặc cổng duyệt trực quan dành cho PM, Comtor, Manager nằm ngoài phạm vi V1 (dành cho V2 dựa trên Headless Core của V1).
*   **NG2 — Tự xây dựng framework eval hoặc package manager mới:** Không viết lại công cụ chạy eval thay cho `promptfoo` và không thay thế `git` / `gh skill` làm trình cài đặt toàn cục.
*   **NG3 — Bảo trì SDK/OAuth doanh nghiệp trong lõi:** Không tự xây dựng client API hay luồng đăng nhập OAuth cho Confluence, Backlog, Notion, Slack/Teams bên trong gói lõi V1; toàn bộ tương tác này đi qua MCP server hoặc CLI trên máy local.
*   **NG4 — Chế độ vòng lặp tối ưu không giới hạn:** V1 không có chế độ này. Muốn nhiều vòng hơn thì đặt `optimize.maxIterations` lớn hơn; mọi lần chạy vẫn bị giới hạn bởi trần ngân sách (`budget`).
*   **NG5 — OCR / parse PDF dạng ảnh scan phức tạp trong V1:** Parser thuần TS (`unpdf`) chỉ đọc PDF có lớp text. V1 không có OCR: PDF không trích được chữ bị bỏ qua kèm cảnh báo (mục 3). Adapter OCR để sau (Future Improvements).
*   **NG6 — Cách ly mã do AI sinh khỏi máy local trong V1:** V1 không dùng Docker hay sandbox. Agent CLI và `scripts/` chạy trực tiếp trên máy dev với quyền của người dùng, giới hạn bằng danh sách tool cho phép và bước xác nhận tác động (G5). Đây là đồng ý có hiểu biết, không phải bảo vệ: agent vẫn đọc được mọi file mà người dùng đọc được.
*   **NG7 — Cổng eval trên CI trong V1:** V1 không có workflow GitHub Actions, không có runner gọi API cho CI và không chặn merge tự động. Thiết kế CI để sau V1 (xem Future Improvements).
*   **NG8 — Các phần hoãn sau V1:** Hỗ trợ GitHub Copilot (runner eval bằng `copilot` CLI, đóng gói `.github/skills/`); lệnh `import` (thay bằng `eval <skill-dir>`, xem CUJ 5); tự động tạo Git tag.

## Open Questions

*   *(Đã chốt: OQ1 — tổ chức mã nguồn: Single TypeScript Package với subpath exports (Alternative E). OQ2 — cách lấy nguồn từ hệ thống ngoài: nhờ Claude Code đọc qua các MCP server sẵn có (mục 3).)*
*   **OQ3 — Ngưỡng điểm chấp nhận mặc định cho từng loại dự án:** Tỷ trọng mặc định trong công thức chấm điểm (`triggerF1`, `qualityWinRate`, `passThreshold`) được thiết kế cấu hình linh hoạt trong `skillbuilder.config.json`; cần hiệu chỉnh ngưỡng pass mặc định sau 5–10 skill thử nghiệm đầu tiên trên repo thực tế của team.
*   **OQ4 — Tắt skill và cấu hình cấp user khi eval:** V1 giữ nguyên `HOME` để CLI dùng phiên đăng nhập sẵn có, nên CLI vẫn có thể nạp skill, `CLAUDE.md` và MCP cấp user, làm lệch số đo trigger. Cần xác minh tùy chọn tắt các nguồn này của `claude`. Nếu không có, chọn giữa: (a) cảnh báo và chấp nhận sai lệch; (b) đổi `HOME` và đưa token qua biến môi trường.
*   **OQ5 — Có bắt buộc test do người viết hoặc duyệt trước khi `publish` không?** Hiện kết quả chỉ được gắn nhãn `onlyGeneratedTests` trong báo cáo và manifest, chưa chặn phát hành.

## Critical User Journeys (CUJs)

### CUJ 1: Dev/BrSE tạo và tối ưu Skill mới trên máy local từ tài liệu đa nguồn

*   **Given:** Máy dev đã cài Node.js; `claude` CLI đã đăng nhập và đã cấu hình MCP server cho Notion hoặc Backlog; `gh` CLI đã đăng nhập. Thư mục dự án có thể có file `skillbuilder.config.json`; không có thì dùng giá trị mặc định (bảng cấu hình ở mục #2 của Detailed Implementation Plan).
*   **When:** Người dùng chạy `skillbuilder doctor` để xác minh môi trường, sau đó chạy `skillbuilder build --source ./docs/sop.docx --source mcp:notion:https://www.notion.so/<page-id>`.
*   **Then:**
    1.  Hệ thống chạy lần lượt `ingest → analyze → design`, nhờ `skill-creator` soạn thư mục skill chuẩn `agentskills.io`.
    2.  Hệ thống sinh `eval.suite.yaml` (chia tập `optimization` và `holdout`), in bảng tác động và chờ người dùng xác nhận, rồi chạy `eval` bằng CLI thật trong thư mục làm việc tạm (tự động cache baseline `no-skill`).
    3.  Nếu điểm tập `optimization` chưa đạt ngưỡng, vòng lặp `optimize` nhờ `skill-creator` sửa `SKILL.md` và `references/` tối đa 5 vòng (dừng sớm nếu đi ngang), rồi chấm tập `holdout` một lần trên vòng tốt nhất; diff và trace JSONL được lưu vào `.skillbuilder/runs/<run-id>/`.
    4.  Khi đạt chuẩn, hệ thống đóng gói thư mục skill vào `.claude/skills/<name>/`, sinh `SKILL_DESIGN.md` từ thư mục đó, kèm báo cáo điểm số và mã thoát `0`.

### CUJ 2: QC/Dev kiểm soát chống overfit bằng quy trình Human-in-the-Loop (HITL) cho bài toán phức tạp

*   **Given:** Một skill có nghiệp vụ phức tạp hoặc có `scripts/` thực thi, cần bộ test thực tế của dự án để tránh AI tự sinh test quá dễ.
*   **When:** Người dùng chạy `skillbuilder build --source ./repo --hitl-review` (nếu một lần chạy trước kết thúc với mã `1`, người dùng cũng có thể bổ sung bộ test rồi chạy `resume <run-id>`).
*   **Then:**
    1.  Pipeline dừng sạch tại checkpoint sau bước `test-gen` và lưu `eval.suite.yaml` có thể chỉnh sửa trực tiếp.
    2.  QC/Dev rà soát, bổ sung test case thực tế hoặc fixture dự án vào tập `holdout` của `eval.suite.yaml`.
    3.  Người dùng chạy `skillbuilder resume <run-id>`. Trước khi chạy, CLI in lại bảng tác động (vì bộ test đã đổi) và chỉ chạy sau khi người dùng xác nhận. Bộ sửa trong `optimize` không thấy file bộ test.

### CUJ 3: Phát hành skill qua PR lên GitHub Enterprise

*   **Given:** Tổ chức dùng GitHub Enterprise Server (GHES) private repo làm kho skill chung; máy dev có `gh` đã đăng nhập (hoặc `GITHUB_TOKEN`) với quyền mở PR trên repo đó; skill đã có kết quả `eval` đạt ngưỡng ở local.
*   **When:** Developer chạy `skillbuilder publish <run-id> --repo org/skills-registry`.
*   **Then:**
    1.  Hệ thống mở Pull Request chứa gói skill và bản tóm tắt `eval.report.json` của lần chạy local. V1 không chạy lại eval trên CI; người duyệt PR dựa vào bản tóm tắt này.
    2.  Khi PR được merge, thành viên khác cài skill bằng cách chép `skills/<name>/` vào `.claude/skills/<name>/` của dự án (hoặc bằng `gh skill install` nếu bố cục kho tương thích — cần xác minh). V1 không tự tạo Git tag; phiên bản và lịch sử nằm trong `skill.manifest.json`.

### CUJ 4: Quản lý, tra cứu trạng thái và Rollback skill qua CLI Dashboard

*   **Given:** Kho skill trên GHES đã có nhiều skill được phát hành qua PR; mỗi skill nằm ở `skills/<name>/` kèm `skill.manifest.json` (phiên bản hiện tại, tóm tắt eval, lịch sử phiên bản).
*   **When:** BrSE/Dev chạy `skillbuilder dashboard` (trên terminal TTY) hoặc các lệnh `skillbuilder list --json`, `skillbuilder inspect <skill-name>`, rồi phát hiện phiên bản `1.4.0` kích hoạt sai trong thực tế nên chạy `skillbuilder rollback <skill-name>@1.3.0`.
*   **Then:**
    1.  Dashboard và `list` hiển thị danh sách skill, phiên bản hiện tại và điểm trigger/quality gần nhất; `inspect` hiển thị thêm lịch sử phiên bản. Khi kho không đổi kể từ lần tra cứu trước, mỗi lần tra cứu chỉ tốn 1 lời gọi GitHub API (mục 6).
    2.  Lệnh `rollback` tìm commit trên nhánh chính có `skill.manifest.json` mang phiên bản `1.3.0`, lấy lại nội dung `skills/<name>/` tại commit đó, rồi mở Pull Request phát hành nội dung này thành phiên bản mới `1.4.1`. Lịch sử Git không bị ghi đè, và không đẩy thẳng vào nhánh chính.

### CUJ 5: Đo chất lượng một skill viết tay sẵn có (ưu tiên đầu tiên của V1)

*   **Given:** Repo dự án có sẵn một skill viết tay ở `.claude/skills/<name>/`; máy dev có `claude` CLI đã đăng nhập.
*   **When:** Người dùng chạy `skillbuilder eval .claude/skills/<name>/`, có thể kèm `--suite <file>` nếu đã có bộ test.
*   **Then:**
    1.  Nếu không có `--suite`, hệ thống sinh bộ test từ chính nội dung skill (`analyze` → `test-gen`); kèm `--hitl-review` thì dừng để người dùng duyệt bộ test trước (mã `4`).
    2.  Sau khi người dùng xác nhận bảng tác động, hệ thống chạy eval ở hai nhánh có và không skill, rồi in `triggerF1`, `qualityWinRate`, `score` và kết quả đạt/không đạt. Skill không bị sửa.

--------------------------------------------------------------------------------

## Technical Plan (Architecture)

### 1. Kiến trúc tổng thể và ranh giới module

`SkillBuilderAgent` được tổ chức theo cấu trúc **Single TypeScript Package** (`package.json` duy nhất, Node.js ≥ 22, ESM) với 3 phân lớp rõ ràng và subpath exports (`skillbuilder/core`, `skillbuilder/adapters`, `skillbuilder/cli`). Ranh giới phụ thuộc được kiểm tra bằng ESLint (`no-restricted-imports`) và lint chạy trước khi merge: `src/core` không import từ `src/cli`, `src/adapters` hay các thư viện hạ tầng (danh sách ở mục 1 của kế hoạch hiện thực). Nhờ vậy V2 Web UI có thể import `skillbuilder/core` mà không phải viết lại lõi.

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
|  Schemas: Zod versioned IRs (schema_version) | Secret Redactor | Scorer     |
+--------------------------------------+--------------------------------------+
                                       | typed Ports (Interfaces)
                                       v
+-----------------------------------------------------------------------------+
|                       Adapters Layer (src/adapters/)                        |
|  +----------------------+  +--------------------+  +---------------------+  |
|  | Ingest, LLM & Author |  | Eval & Runners     |  | Registry            |  |
|  | - Local TS Parsers   |  | - PromptfooAdapter |  | - GitHubRegistry    |  |
|  |   (md/code/docx/pdf) |  | - ClaudeCliAdapter |  |   (@octokit/rest)   |  |
|  | - AgentMcpSource     |  | - HostExecGuard    |  |                     |  |
|  | - CliLlmProvider     |  |                    |  |                     |  |
|  | - SkillCreatorAuthor |  |                    |  |                     |  |
|  +----------------------+  +--------------------+  +---------------------+  |
+-----------------------------------------------------------------------------+
```

*   **Gọi LLM (`LlmProvider`):** Các bước `analyze`, `design`, `test-gen`, bộ sửa trong `optimize` và bộ chấm điểm gọi LLM qua chính `claude` CLI đã đăng nhập (`claude -p`), không cần API key và không thêm SDK. Lời gọi chạy trong thư mục tạm rỗng, không cấp tool nào. Mỗi bước có một file prompt trong `src/core/prompts/` và một schema Zod cho đầu ra; đầu ra sai schema thì gửi lại kèm lỗi, tối đa 2 lần, rồi dừng với mã `2`. Model lấy từ `runner.model` (mặc định: model mặc định của CLI). Endpoint LLM doanh nghiệp (Bedrock, Vertex, gateway nội bộ) cấu hình trong chính Claude Code (cần xác minh).

### 2. Hợp đồng dữ liệu giữa 7 giai đoạn (Versioned Artifact Contracts)

Mọi lần chạy được lưu bền vững dưới `.skillbuilder/runs/<run-id>/` (thư mục `.skillbuilder/` mặc định nằm trong `.gitignore` để không commit dữ liệu thô hoặc trace debug). Mỗi artifact đều mang trường `schema_version: "1.0"` và được kiểm tra bằng Zod trước khi chuyển giai đoạn:

```text
.skillbuilder/
├── cache/
│   └── baselines/<hash>.json       # Cache kết quả no-skill baseline
├── registry-cache.json             # Chỉ mục kho skill, khóa theo SHA nhánh chính
└── runs/<run-id>/
    ├── manifest.json               # Config snapshot, CLI versions, git SHA, state
    ├── 01-sources.bundle.json      # NormalizedSourceBundle + provenance
    ├── 01-sources/*.md             # Nội dung nguồn đã chuẩn hóa & ẩn secret
    ├── 02-analysis.ir.json         # Flows, rules, edge cases
    ├── 03-design.spec.json         # Cây cấu trúc, progressive-disclosure map
    ├── 04-eval.suite.yaml          # Read-only trong pha optimize (opt + holdout)
    ├── iterations/
    │   └── iter-01/
    │       ├── eval.report.json    # Điểm trigger, baseline delta, test pass rate
    │       ├── trigger-trace.json  # Sự kiện nạp SKILL.md -> references/ -> scripts/
    │       ├── transcripts/*.jsonl # Raw agent trace (đã redact secret)
    │       └── skill.diff          # Unified diff của thư mục skill ở vòng này
    ├── skill/                      # Thư mục skill của vòng tốt nhất
    ├── optimize.history.json       # Điểm từng vòng, vòng tốt nhất
    ├── metrics.json                # Token, chi phí, độ trễ
    └── 07-package.manifest.json    # Bản sao skill.manifest.json (SemVer, checksum)
```

*   **Trạng thái, điểm dừng và mã thoát:** `manifest.json` lưu trạng thái của lần chạy. Bảng sau là nguồn duy nhất cho CUJ, NFR và CLI:

    | Khi nào | Trạng thái | Mã thoát | Đóng gói? |
    | :--- | :--- | :--- | :--- |
    | Đang chạy | `RUNNING` | — | — |
    | Có cờ `--hitl-review`, dừng sau `test-gen` để người dùng duyệt bộ test | `PAUSED_HITL` | `4` | Không |
    | Điểm `holdout` ở lần chấm cuối đạt điều kiện ở mục 5 | `PASSED` | `0` | Có |
    | Vòng lặp kết thúc (đạt ngưỡng tập `optimization`, hết `maxIterations`, hoặc đi ngang) nhưng `holdout` không đạt | `FAILED` | `1` | Không |
    | Chạm trần ngân sách (`budget.maxAgentCalls`, `budget.maxCostUsd`, `budget.maxTokens`, `budget.maxMinutes`) | `BUDGET_EXCEEDED` | `3` | Không |
    | Lỗi cấu hình, xác thực hoặc preflight; bộ test thiếu loại case; người dùng không xác nhận bảng tác động | `ABORTED` | `2` | Không |

*   **Chạy tiếp (`resume`):** `skillbuilder resume <run-id>` chạy tiếp từ `eval` khi trạng thái là `PAUSED_HITL`, `FAILED` hoặc `BUDGET_EXCEEDED` (ví dụ sau khi người dùng sửa `04-eval.suite.yaml`). Resume luôn chạy lại `eval` từ vòng 0: các vòng của lần trước được chuyển sang `iterations.prev-<n>/`, bộ đếm vòng và ngân sách tính lại, và lại phải qua bảng tác động. Các bước 1–4 không chạy lại. Nếu lần chạy dừng ở `ABORTED` trong bước 1–4 thì chạy lại `build`.
*   **Lần chạy và cách ghi file:**
    *   `run-id` có dạng `YYYYMMDD-HHMMSS-<6 ký tự hex ngẫu nhiên>`, nên sắp xếp được theo thời gian. `eval` cũng tạo một `run-id`.
    *   Mọi file trong thư mục run được ghi vào file tạm rồi đổi tên (`rename`), nên không có file ghi dở. `manifest.json` được cập nhật sau mỗi artifact.
    *   File khóa `.lock` (PID, tên máy, thời điểm) ngăn hai tiến trình cùng chạy một `run-id`; tiến trình sau dừng với `ABORTED`. Nếu tiến trình giữ khóa không còn sống, lần chạy sau được lấy lại khóa.
    *   Baseline cache dùng chung giữa các lần chạy cũng ghi bằng file tạm rồi đổi tên. Hai lần chạy ghi cùng một khóa thì bản ghi sau thắng, vì nội dung tương đương.
    *   Khi `resume`: nếu `schema_version` trong thư mục run khác phiên bản công cụ, hoặc thiếu hay hỏng artifact của bước 1–4, lệnh dừng với `ABORTED` và chỉ rõ file lỗi.

### 3. Tầng ingest bằng TypeScript và nguồn qua MCP của Claude Code

*   **Parser thuần TypeScript cho nguồn local (`LocalFileIngestor`):**
    *   `Markdown / Codebase`: quét bằng `globby` với `gitignore: true` (vì `fast-glob` không tự đọc `.gitignore`), bỏ file nhị phân bằng `isbinaryfile`, và tóm tắt cây thư mục.
    *   `DOCX`: chuyển sang HTML bằng `mammoth` rồi sang Markdown sạch bằng `turndown`.
    *   `PDF`: trích xuất văn bản bằng `unpdf` (PDF.js thuần JS, không phụ thuộc Python). Nếu không trích được chữ ở trang nào (PDF ảnh scan), file đó bị bỏ, ghi vào `droppedItems` kèm lý do, và CLI in cảnh báo.
*   **Nguồn qua MCP của Claude Code (`AgentMcpSource`):**
    *   Cú pháp: `--source mcp:<server>:<tham chiếu>`. `<server>` là tên MCP server trong cấu hình Claude Code của người dùng (xem bằng `claude mcp list`); `<tham chiếu>` là URL, ID hoặc mô tả ngắn của trang/issue cần đọc. Ví dụ: `mcp:notion:https://www.notion.so/<page-id>`.
    *   SkillBuilder chạy `claude -p` trong một thư mục tạm rỗng, chỉ cho phép tool của server đó (`--allowedTools "mcp__<server>"` — cần xác minh cú pháp), với prompt yêu cầu đọc nguồn được tham chiếu. Claude Code tự chọn tool và tự dùng phiên đăng nhập OAuth sẵn có; lõi không chứa MCP client hay luồng OAuth.
    *   Nội dung được lấy từ **kết quả gọi tool** trong stream JSON, không lấy từ câu trả lời của agent, để agent không tóm tắt hay thêm thắt (cần xác minh stream JSON có chứa đủ kết quả tool). Provenance ghi tên server, tên tool và tham số đã gọi.
    *   Vì chạy trong thư mục tạm, Claude Code không nạp `./.mcp.json` của repo đang làm việc; chỉ dùng MCP server cấp user mà người dùng đã cấu hình.
    *   Lượt gọi này cũng đi qua bảng tác động (G5): tool MCP được phép, số lượt gọi, chi phí ước tính.
    *   GitHub Issues cũng đọc theo cách này nếu người dùng có MCP server GitHub; V1 không gọi `gh` CLI để lấy nội dung.
*   **Cổng làm sạch:** Toàn bộ nội dung đi qua `SecretRedactor` trước khi ghi `01-sources/*.md` và trước mọi lượt gửi lên LLM.
    *   Dùng bộ luật có người bảo trì: `secretlint` với bộ luật khuyến nghị (`@secretlint/secretlint-rule-preset-recommend` — cần xác minh API gọi từ code), cộng luật riêng cho token của chính các nguồn V1 đọc: Notion (`secret_`, `ntn_`), Atlassian API token, Backlog API key, Anthropic (`sk-ant-`).
    *   Không dùng luật "chuỗi entropy cao" chung, vì dễ che nhầm hash, UUID hoặc base64 trong code.
    *   Chuỗi bị che được thay bằng `[REDACTED:<tên luật>]`; số lượng ghi vào `redactedCount`.
    *   Ngoài bước ingest, `SecretRedactor` còn chạy trước khi ghi `transcripts/*.jsonl` và `eval.report.json`, và trước `publish`: nếu thư mục skill còn chứa secret thì `publish` dừng với mã `2`.
*   **Ngân sách ngữ cảnh:** Số token được ước lượng bằng số ký tự / 4. Mỗi nguồn bị cắt ở ranh giới tiêu đề Markdown khi vượt `ingest.maxTokensPerSource` (mặc định `50000`); tổng các nguồn bị giới hạn bởi `ingest.maxTotalTokens` (mặc định `150000`), giữ theo thứ tự `--source` trên dòng lệnh. Phần bị bỏ được ghi vào `droppedItems` và in ra terminal. Nếu bị bỏ toàn bộ thì dừng với `ABORTED`. Muốn đưa cả repo vào thì nên thu hẹp `--source` thay vì tăng trần.

### 4. Thiết kế skill và cơ chế nạp dần (progressive disclosure)

Bước `design` sinh ra thư mục skill chuẩn `agentskills.io`. Bước `package` sinh `SKILL_DESIGN.md` từ thư mục skill cuối cùng (sau `optimize`), bằng code chứ không bằng LLM: đọc frontmatter, danh sách file, và các link từ `SKILL.md` tới `references/` và `scripts/`. File này nằm trong thư mục run và được chèn vào mô tả PR khi `publish`; nó không nằm trong thư mục skill phát hành, nên không bị lệch khi skill được sửa. Nội dung:

*   **Sơ đồ Mermaid và bảng thời điểm nạp:** Minh họa rõ 3 pha nạp ngữ cảnh của chuẩn Agent Skills:
    1.  *Phase 1 — Discovery (Startup):* Agent chỉ nạp YAML frontmatter (`name`, `description`) — chỉ tốn ít token, nên không làm nhiễu ngữ cảnh khi repo có hàng chục skill.
    2.  *Phase 2 — Activation:* Khi prompt khớp `description`, agent đọc phần thân `SKILL.md` (giới hạn mềm ≤ 500 dòng — cần xác minh nguồn khuyến nghị; `agentskills-validator` cảnh báo khi vượt; tài liệu chi tiết đặt ở `references/`).
    3.  *Phase 3 — Execution (On-demand):* Agent có thể chỉ đọc những file cần thiết trong `references/` hoặc thực thi script trong `scripts/` khi nhánh quy trình tương ứng được kích hoạt.
*   **Skill có `scripts/` hay không:** Do `skill-creator` quyết định khi soạn. Người dùng tắt việc sinh `scripts/` bằng `--no-scripts` (`design.allowScriptGeneration`). Mọi file `scripts/` đều hiện trong bảng tác động trước khi chạy.
*   **Soạn skill bằng `skill-creator` (`SkillCreatorAuthor`):**
    *   `skill-creator` là skill có sẵn của Anthropic (repo `anthropics/skills`), cài vào Claude Code dưới dạng plugin. Nó gồm hướng dẫn soạn skill và các script Python.
    *   Bước `design` chạy `claude -p` trong một thư mục tạm chỉ chứa `01-sources/*.md`, `02-analysis.ir.json` và thư mục đích của skill, với prompt yêu cầu dùng `skill-creator` để soạn skill. Tool được phép: đọc, ghi, sửa file trong thư mục tạm, và lệnh shell chỉ cho các script của `skill-creator` (cần xác minh tên script). Lượt chạy này cũng đi qua bảng tác động (G5).
    *   Kết quả luôn qua `agentskills-validator` và bộ chấm của SkillBuilder; `skill-creator` không quyết định đạt hay không đạt.
    *   Nguồn `skill-creator`: mặc định là bản người dùng đã cài vào Claude Code; `skillCreator.path` cho phép chỉ tới một bản đã ghim. Phiên bản (commit) được ghi vào `manifest.json` của lần chạy. Máy không có Python thì không cho chạy script, và `skill-creator` chỉ dùng phần hướng dẫn (cần xác minh nó vẫn soạn được skill khi đó).

### 5. Eval bằng `promptfoo`, tối ưu chống overfit và xác nhận trước khi chạy

*   **`AgentRunnerAdapter` (chạy `claude` CLI thật trên máy local):**
    *   `ClaudeCliAdapter`: gọi `claude -p "<prompt>" --output-format stream-json --verbose --permission-mode dontAsk --allowedTools "<danh sách tool đã xác nhận>"` (tool ngoài danh sách bị từ chối, không hỏi — cần xác minh), phân tích sự kiện JSONL để ghi nhận skill nào được kích hoạt và file `references/` nào được đọc.
    *   *Quy tắc nhận biết kích hoạt:* skill được tính là đã kích hoạt khi (a) có sự kiện gọi tool `Skill` với tên skill đang kiểm thử, hoặc (b) agent đọc `<skillDir>/SKILL.md` bằng tool đọc file hoặc lệnh shell. Một file `references/` được tính là đã đọc khi agent đọc đường dẫn nằm dưới `<skillDir>/references/`; một script được tính là đã chạy khi lệnh shell chứa đường dẫn `<skillDir>/scripts/`. Tên sự kiện cụ thể được chốt trong Phase 0 và lưu thành fixture (cần xác minh).
*   **Thư mục làm việc tạm cho từng test case:** Mỗi test case chạy trong `os.tmpdir()/sba-eval-<id>`, chỉ chứa skill đang kiểm thử, đặt ở `.claude/skills/<name>/` trong thư mục tạm. Không đổi `HOME`, để CLI dùng phiên đăng nhập sẵn có. Skill, `CLAUDE.md` và MCP cấp user được tắt bằng tùy chọn của CLI nếu có; `skillbuilder doctor` cảnh báo khi máy có skill cấp user, vì chúng làm lệch số đo trigger (xem OQ4).
*   **Xác nhận tác động trước khi chạy (`HostExecGuard`, hiện thực `ExecutionRuntime`):** V1 không dùng Docker. Agent CLI, `scripts/` và test code chạy trên máy local với quyền của người dùng. Trước mỗi lần `eval`, `optimize` hoặc `resume`, CLI in bảng tác động và chờ xác nhận:
    *   danh sách tool truyền cho CLI (mặc định: đọc file, tìm kiếm, và lệnh shell chỉ theo mẫu gọi `scripts/` của skill; không có tool mạng; cấu hình qua `execution.toolAllowlist`);
    *   danh sách file trong `scripts/`, đánh dấu file do AI sinh trong lần chạy này;
    *   thư mục làm việc tạm, kèm cảnh báo rằng agent vẫn đọc được mọi file người dùng đọc được bằng đường dẫn tuyệt đối;
    *   số lượt gọi agent dự kiến và chi phí ước tính (số lượt × chi phí trung bình mỗi lượt lấy từ `metrics.json` của các lần chạy gần nhất; chưa có số liệu thì ghi "chưa ước tính được").

    Không có TTY thì dừng với mã `2`, trừ khi người dùng truyền `--yes`. Bộ sửa không được đổi `scripts/` (xem bên dưới), nên bảng tác động không đổi giữa các vòng.
*   **Vòng lặp tối ưu chống Overfit (`OptimizeController`):**
    *   `eval.suite.yaml` không nằm trong thư mục làm việc của bộ sửa, và chia thành 2 tập: `optimization` (bộ sửa được xem trace lỗi) và `holdout` (một phần các case được sinh, chia theo seed cố định, cộng toàn bộ test do người dùng nộp — ẩn khỏi bộ sửa). V1 chưa có test va chạm giữa các skill, nên precision đo được là cận trên.
    *   *Bộ sửa:* mỗi vòng chạy `claude -p` với `skill-creator`, trong thư mục tạm chỉ chứa bản sao thư mục skill hiện tại và trace lỗi của tập `optimization`. File bộ test không nằm trong thư mục này, nên bộ sửa không đọc được tập `holdout`. Bộ sửa chỉ được sửa `SKILL.md` và `references/`; thay đổi trong `scripts/` bị loại bỏ kèm cảnh báo, vì đó là mã mới chưa ai duyệt.
    *   *Công thức điểm (một công thức cho mọi skill, trọng số cấu hình được trong `skillbuilder.config.json`):* `Score = 0.5 * TriggerF1 + 0.5 * QualityWinRate`.
        *   `TriggerF1`: tính trên các case `trigger-positive` và `trigger-negative`. Precision = số lần kích hoạt đúng / tổng số lần kích hoạt; recall = số lần kích hoạt đúng / tổng số case nên kích hoạt. Bộ test phải có ít nhất 1 case mỗi loại, nếu không dừng với mã `2`.
        *   `QualityWinRate`: với mỗi case `quality`, bộ chấm (LLM, qua `LlmProvider`) xem câu trả lời có skill và không skill theo thứ tự ngẫu nhiên, đối chiếu `rubric`, rồi chọn bên tốt hơn hoặc hòa. Thắng = 1, hòa = 0.5, thua = 0; lấy trung bình. Giá trị 0.5 nghĩa là skill không giúp gì.
        *   Nếu người dùng khai báo `userTestCommand` (ví dụ lệnh chạy unit test cho mã mà skill sinh ra), lệnh này phải chạy thành công thì mới đạt; nó không cộng vào `Score`.
        *   *Đạt* khi `Score ≥ passThreshold` **và** `QualityWinRate ≥ 0.5`, tính trên tập `holdout` ở lần chạy cuối. `passThreshold` tạm đặt `0.70`, hiệu chỉnh theo OQ3.
        *   Mỗi case chạy `eval.repeats` lần (mặc định `1`); kích hoạt tính theo đa số. Giá trị mặc định được chốt lại sau Phase 0, khi đã đo được độ dao động giữa các lần chạy.
    *   *Vòng lặp và điều kiện dừng:* Vòng 0 chấm skill vừa soạn trên tập `optimization`. Nếu chưa đạt `passThreshold`, mỗi vòng gọi bộ sửa rồi chấm lại tập `optimization`. Dừng khi: điểm tập `optimization` đạt `passThreshold`; hết `maxIterations` (mặc định `5`); điểm tốt nhất không tăng thêm ít nhất `minDelta` (mặc định `0.02`) trong `plateauWindow` (mặc định `2`) vòng liên tiếp; hoặc chạm trần ngân sách (`budget`). Sau đó chọn vòng có điểm tập `optimization` cao nhất và chấm tập `holdout` **một lần** trên vòng đó để quyết định đạt hay không. Vòng lặp không đọc điểm `holdout`, nên tập này không bị dùng mòn qua các vòng. Kết quả theo bảng trạng thái ở mục 2.
    *   *Baseline Cache:* Kết quả chạy `no-skill` được cache theo khóa `(testCaseHash, modelId, harnessVersion)` nên nhánh không skill chỉ chạy một lần cho cả vòng lặp tối ưu. `harnessVersion` là phiên bản `claude` CLI; `testCaseHash` là sha256 của `prompt`, `fixtures` và `rubric` của case.
*   **Dùng `promptfoo` cho phần nào:**
    *   *`promptfoo` làm:* chạy ma trận case × provider với hai provider `claude-with-skill` và `claude-no-skill` (đều là custom provider bọc `ClaudeCliAdapter`); lặp lại theo `eval.repeats` và giới hạn song song theo `eval.concurrency`; chạy assertion; lưu kết quả thô của từng case.
    *   *Assertion:* case `trigger-*` dùng assertion `javascript` đọc `TriggerTrace` trong metadata của output; case `quality` dùng assertion so sánh giữa hai provider để chọn câu trả lời tốt hơn (ví dụ `select-best` — cần xác minh), với prompt `judge-pairwise` và model `runner.judgeModel`.
    *   *SkillBuilder tự làm:* chuyển `EvalSuite` sang cấu hình `promptfoo`; baseline cache cho nhánh không skill (vì chưa chắc cache sẵn có của `promptfoo` áp dụng cho custom provider — cần xác minh); tính điểm theo công thức ở trên.
    *   *Dữ liệu:* tắt telemetry của `promptfoo` và đặt nơi lưu kết quả của nó vào `.skillbuilder/promptfoo/`, để nội dung nguồn không bị ghi ra ngoài `.skillbuilder/` (cần xác minh tên biến môi trường hoặc tùy chọn tương ứng). Ghim phiên bản `promptfoo` trong `package-lock.json`.

### 6. Đóng gói cho Claude Code, quản trị kho skill và CLI

*   **Đóng gói (`package`):**
    *   Kiểm tra chuẩn `agentskills.io` bằng `agentskills-validator` (tên lowercase tối đa 64 ký tự, `description` hợp lệ, không chứa secret).
    *   Xuất thư mục skill vào `.claude/skills/<name>/`, giữ các trường mở rộng của Claude Code (`allowed-tools`, `model`, `context`). V1 không xuất bản cho GitHub Copilot (NG8).
*   **Kho skill trên GitHub / GHES (`GitHubRegistryAdapter`):**
    *   Dùng `@octokit/rest` với `baseUrl` cấu hình qua `GITHUB_API_URL` (GHES private repo), xác thực bằng `gh auth token` hoặc `GITHUB_TOKEN`.
    *   Mỗi skill nằm ở `skills/<name>/` trong repo kho, kèm `skills/<name>/skill.manifest.json` gồm phiên bản hiện tại (SemVer), checksum, tóm tắt eval, và `history` (các phiên bản đã phát hành: phiên bản, ngày, điểm, đạt/không đạt, số PR). **Không có file chỉ mục chung**, nên PR phát hành các skill khác nhau không sửa chung file nào và không conflict với nhau.
    *   `publish` tạo nhánh, ghi `skills/<name>/` (thư mục skill, cộng manifest đã thêm một dòng `history`), rồi mở Pull Request kèm tóm tắt `eval.report.json`. Không push thẳng vào nhánh chính. Phiên bản: bản đầu `0.1.0`; `publish --bump patch|minor|major` (mặc định `patch`) tăng từ phiên bản đang có trên nhánh chính.
    *   Repo kho nên có `CODEOWNERS` bắt buộc người duyệt cho `skills/*/scripts/**`; `doctor` cảnh báo nếu chưa có. Mô tả PR của `publish` liệt kê các file `scripts/`, các nguồn đã dùng (provenance), và chèn `SKILL_DESIGN.md`, để người duyệt thấy cấu trúc skill và biết mã, nội dung đến từ đâu.
    *   `rollback <skill>@<version>` đọc lịch sử commit của `skills/<name>/skill.manifest.json` trên nhánh chính, tìm commit có manifest mang phiên bản cần quay về, lấy lại nội dung `skills/<name>/` tại commit đó, rồi mở PR phát hành nội dung này thành một phiên bản patch mới, ghi vào `history` là "rollback về <version>". PR rollback không chạy lại eval (V1 không có CI); mô tả PR kèm tóm tắt eval cũ lấy từ `history`.
    *   V1 không tự tạo Git tag. Nếu `gh skill install` cần tag (cần xác minh), người merge tạo tag theo mẫu `<skill>/v<version>`.
*   **Tra cứu và cache:** `list`, `inspect` và `dashboard` dựng chỉ mục ngay trên máy người dùng. Bước 1: lấy SHA đầu nhánh chính (1 lời gọi); nếu trùng SHA lưu trong `.skillbuilder/registry-cache.json` thì dùng cache. Bước 2: nếu khác, lấy cây thư mục của commit đó (1 lời gọi) và chỉ tải lại những `skill.manifest.json` có blob SHA đã đổi. Khi kho không đổi, mỗi lần tra cứu tốn 1 lời gọi API.
*   **Giao diện CLI và dashboard:**
    *   `list`, `inspect`, `status <run-id>`, `doctor` đều hỗ trợ `--json`.
    *   `skillbuilder dashboard` mở giao diện TUI tương tác (`ink`) **chỉ khi phát hiện TTY**; không có TTY thì in bảng text/JSON tĩnh.
*   **Bảng lệnh:**

    | Lệnh | Tham số | Cờ riêng | Mã thoát |
    | :--- | :--- | :--- | :--- |
    | `doctor` | — | `--json` | `0` khi mọi kiểm tra bắt buộc đạt (cảnh báo không đổi mã); `2` khi có kiểm tra bắt buộc không đạt |
    | `build` | — | `--source <đường dẫn hoặc mcp:<server>:<tham chiếu>>` (bắt buộc, lặp lại được), `--name <tên skill>`, `--hitl-review`, `--no-scripts` | Theo bảng trạng thái ở mục 2 |
    | `eval` | `<thư mục skill>` | `--suite <file>`, `--hitl-review` | Theo bảng trạng thái ở mục 2; không sửa và không đóng gói skill |
    | `resume` | `<run-id>` | — | Theo bảng trạng thái ở mục 2 |
    | `package` | `<run-id>` | — | `0`; `2` khi lần chạy chưa `PASSED` hoặc validator báo lỗi |
    | `publish` | `<run-id>` | `--repo <owner/repo>`, `--bump <patch, minor hoặc major>` | `0` khi đã mở PR; `2` khi lần chạy chưa `PASSED`, thư mục skill còn secret, hoặc thiếu quyền |
    | `list` | — | `--repo`, `--json` | `0`; `2` khi lỗi xác thực hoặc không tìm thấy repo |
    | `inspect` | `<tên skill>` | `--repo`, `--json` | `0`; `2` khi không tìm thấy skill |
    | `dashboard` | — | `--repo` | `0`; `2` như `list` |
    | `rollback` | `<tên skill>@<phiên bản>` | `--repo` | `0` khi đã mở PR; `2` khi không tìm thấy phiên bản |
    | `status` | `[<run-id>]` (bỏ trống: lần chạy gần nhất) | `--json` | `0`; `2` khi không tìm thấy lần chạy |
    | `clean` | — | `--older-than <số ngày>` (bắt buộc), `--yes` | `0`; `2` khi người dùng không xác nhận |

    Cờ chung cho `build`, `eval`, `resume`: `--yes`, `--max-iterations`, `--max-agent-calls`, `--max-cost-usd`, `--repeats`, `--seed`, `--model`, `--json` (bảng cấu hình ở mục #2 của Detailed Implementation Plan). Skill viết tay đo bằng `eval` cũng có `run-id`, nên `publish <run-id>` dùng được cho cả CUJ 5.

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Security & Privacy:**
    *   Giảm thiểu prompt injection gián tiếp bằng cách tách tầng dữ liệu nguồn khỏi lệnh hệ thống. V1 không chặn được hoàn toàn: nội dung nguồn có thể đi vào `SKILL.md` hoặc `scripts/`. Các lớp kiểm soát còn lại là danh sách tool cho phép, bước xác nhận tác động trước khi chạy (G5), và người duyệt PR khi phát hành (repo kho dùng `CODEOWNERS` cho `skills/*/scripts/**`).
    *   `skill-creator` là mã của bên thứ ba và có thể chạy script Python trên máy local; các lượt chạy này đi qua bảng tác động như mọi lượt gọi agent khác.
    *   `SecretRedactor` chạy bắt buộc trước khi gửi nội dung ingest lên LLM, trước khi ghi `transcripts/*.jsonl` hoặc `eval.report.json`, và trước `publish` (mục 3).
    *   `.skillbuilder/runs/` chứa nội dung nguồn đã che secret, transcript, và có thể cả test do người viết. SkillBuilder không tự xóa thư mục này; lệnh `skillbuilder clean --older-than <số ngày>` xóa các lần chạy cũ sau khi người dùng xác nhận.
    *   Hỗ trợ endpoint doanh nghiệp: `GITHUB_API_URL` cho GHES; endpoint LLM riêng (Bedrock, Vertex, gateway nội bộ) cấu hình trong chính Claude Code (cần xác minh). Không bao giờ nhúng PAT vào URL lệnh `git`.
*   **Performance & Token Economics:**
    *   Kết quả nhánh không skill được cache theo case, nên chỉ chạy một lần cho cả vòng lặp. Với cấu hình mặc định (25 case, chia 70/30, tối đa 5 vòng sửa, `repeats` = 1), một lần `build` gọi agent khoảng 170 lượt: khoảng 108 lượt nhánh có skill trên tập `optimization` (6 lần chấm × 18 case), 25 lượt nhánh không skill, 7 lượt chấm `holdout`, khoảng 23 lượt bộ chấm, 5 lượt bộ sửa và vài lượt soạn skill, chưa tính lượt đọc nguồn qua MCP. Chi phí thật được đo ở Phase 0.
    *   Trần ngân sách mặc định (giá trị tạm): `budget.maxAgentCalls` = `400`, `budget.maxCostUsd` = `10`, `budget.maxMinutes` = `120`, `budget.maxTokens` không đặt. Khi dùng `claude` bằng gói thuê bao, chi phí USD mà CLI báo có thể không phải tiền thật phải trả, và giới hạn thật là hạn mức sử dụng của gói (cần xác minh). Vì vậy `budget.maxAgentCalls` là trần luôn có hiệu lực. Ngân sách tính cho từng lần chạy `build` hoặc `resume`; mỗi lần đều phải qua bảng tác động.
    *   Lỗi tạm thời từ `claude` CLI (ví dụ quá hạn mức hoặc lỗi mạng): thử lại tối đa 2 lần với thời gian chờ tăng dần. Vẫn lỗi thì case đó được ghi là lỗi hạ tầng và không tính vào điểm. Một lượt gọi chạy quá `execution.timeoutMs` bị dừng cả cây tiến trình và cũng được tính là lỗi hạ tầng. Nếu quá 10% số case lỗi hạ tầng thì lần chạy dừng với `ABORTED`. `eval.concurrency` (mặc định `2`) giới hạn số lượt gọi chạy song song.
    *   Cắt chunk và áp trần token cho tầng `ingest` để không vượt context window (mục 3). Số lượt gọi và chi phí ước tính được in trong bảng tác động trước mỗi lần chạy.
    *   Tra cứu kho skill dùng cache theo SHA nhánh chính: 1 lời gọi GitHub API khi kho không đổi (mục 6).
*   **Observability và mã thoát cố định:**
    *   Mỗi lần chạy lưu đầy đủ `manifest.json`, `trigger-trace.json`, `skill.diff`, `metrics.json` (token, chi phí, độ trễ, điểm từng vòng).
    *   Mã thoát cố định theo bảng trạng thái ở mục 2: `0` đạt; `1` không đạt; `2` dừng vì cấu hình, xác thực, preflight, hoặc người dùng không xác nhận; `3` chạm trần chi phí, token hoặc thời gian; `4` dừng chờ người duyệt bộ test.
*   **Rollout, Backward Compatibility & Rollback:**
    *   Mọi artifact và manifest có `schema_version`, để phiên bản sau nhận biết được định dạng cũ. Quy tắc chuyển đổi được viết khi định dạng thay đổi lần đầu.
    *   Lệnh `skillbuilder rollback <skill>@<version>` mở PR phát hành lại nội dung của phiên bản cũ thành một phiên bản mới (mục 6).

## Risks & Mitigations

| Rủi ro | Ảnh hưởng | Biện pháp | Rủi ro còn lại |
| :--- | :--- | :--- | :--- |
| Định dạng output của `claude` CLI đổi theo phiên bản | Trích `TriggerTrace` hoặc `toolResults` sai, điểm sai | `doctor` kiểm tra phiên bản tối thiểu; fixture Phase 0 dùng làm contract test; ghi `cliVersions` vào `manifest.json` | Bản CLI mới có thể đổi định dạng trước khi có fixture mới |
| Điểm do LLM chấm dao động; bộ test mặc định nhỏ | Một case lật làm đổi kết quả đạt/không đạt | `eval.repeats` chốt từ số đo Phase 0; báo cáo `onlyGeneratedTests`; người duyệt PR | Vẫn nhiễu khi bộ test nhỏ |
| Bộ chấm và skill dùng cùng họ model | Bộ chấm thiên vị câu trả lời có skill | Trộn thứ tự hai câu trả lời; cho phép đặt model chấm khác qua `runner.judgeModel` | Vẫn có thể thiên vị |
| Prompt injection từ nguồn bán tin cậy | Chỉ dẫn độc đi vào `SKILL.md` hoặc `scripts/` | Danh sách tool cho phép, bảng tác động, `CODEOWNERS` cho `scripts/`, người duyệt PR | Không chặn được hoàn toàn |
| Agent chạy trên máy local với quyền người dùng (NG6) | Agent đọc file nhạy cảm bằng đường dẫn tuyệt đối | Danh sách tool hẹp, không có tool mạng, bảng tác động | Đồng ý có hiểu biết, không phải bảo vệ |
| `skill-creator` là mã bên thứ ba và có thể chạy Python | Chạy mã chưa được duyệt trên máy local | Bảng tác động; `skillCreator.allowScripts`; ghim phiên bản qua `skillCreator.path` | Bản người dùng tự cài có thể thay đổi nếu không ghim |
| Đọc nguồn qua MCP lấy thiếu nội dung | Skill thiếu quy tắc quan trọng | Lấy nội dung từ kết quả tool; ghi provenance; kiểm tra ở Phase 0 | Không đảm bảo lấy đủ nội dung nhiều trang |
| `SecretRedactor` bỏ sót hoặc che nhầm | Lộ secret lên LLM, hoặc nội dung skill bị sai | Chạy trước mọi lượt gửi LLM và trước khi ghi transcript | Có thể bỏ sót định dạng token lạ |
| `promptfoo` thuộc OpenAI | Telemetry hoặc kết quả lưu ra ngoài `.skillbuilder/` | Ghim phiên bản; tắt telemetry và đặt thư mục lưu kết quả (cần xác minh tùy chọn) | Phụ thuộc lộ trình của bên thứ ba |
| Điểm trong kho do máy người publish tự khai (không có CI) | Số liệu trên dashboard không được kiểm chứng | Hiển thị `onlyGeneratedTests`; người duyệt PR; CI để sau V1 | V1 vẫn là số tự khai |
| Chi phí token vượt dự kiến | Tốn tiền hoặc hết hạn mức gói thuê bao, chạy lâu | Trần `budget` (luôn có `maxAgentCalls`); bảng tác động có số lượt và chi phí ước tính | Ước tính chỉ sát thực tế sau Phase 0 |
| Claude Code nạp skill, `CLAUDE.md`, MCP cấp user khi eval (OQ4) | Số đo trigger bị lệch | `doctor` cảnh báo; tắt bằng tùy chọn của CLI nếu có | Chưa có cách tắt chắc chắn |

--------------------------------------------------------------------------------

## Alternatives Considered

### Alternative A: Dùng trực tiếp `anthropics/skills` (`skill-creator`) làm lõi thực thi

*   **Pros:** Tận dụng ngay bộ script có sẵn (`run_eval.py`, `run_loop.py`, `improve_description.py`, `grader`/`comparator`/`analyzer`) do Anthropic phát hành, giảm công sức viết lại vòng lặp tối ưu.
*   **Cons:** Viết bằng Python và gắn cứng với `claude` CLI (không hỗ trợ GitHub Copilot CLI); nếu dùng làm lõi thì mọi máy dev phải cài cả Node.js và Python, và không đóng gói được thành một CLI TypeScript duy nhất.
*   **Reason for Rejection:** Không dùng `skill-creator` làm *toàn bộ* lõi, nhưng V1 dùng nó cho phần soạn skill và bộ sửa (mục 4, mục 5). Không dùng nó làm lõi eval vì SkillBuilder cần một cổng chấm duy nhất có tập holdout, duyệt bộ test (HITL), xác nhận tác động và baseline cache, nên vẫn chấm bằng `promptfoo`. Bộ chấm so cặp dùng lại nội dung prompt `grader`/`comparator` của `skill-creator`. Phase 0 so sánh skill do `skill-creator` soạn với skill viết tay.

### Alternative B: Dùng Microsoft `markitdown` (Python) làm bộ parse tài liệu mặc định

*   **Pros:** Hỗ trợ nhiều định dạng tài liệu (PDF, DOCX, PPTX, XLSX, HTML) qua một lệnh CLI thống nhất.
*   **Cons:** Kéo theo phụ thuộc cứng Python runtime (`pip`/`uv`) cho toàn bộ Dev/QC/BrSE và CI; PDF nhiều cột hoặc bảng phức tạp vẫn khó trích xuất (V1 dùng `unpdf` cũng vậy, nên đây không phải điểm khác biệt).
*   **Reason for Rejection:** Ưu tiên các thư viện thuần TypeScript (`mammoth` + `turndown` cho DOCX, `unpdf` cho text PDF) để lõi V1 không cần Python. PDF scan không được hỗ trợ ở V1 (NG5); `markitdown`/`docling` có thể là adapter OCR tùy chọn sau này.

### Alternative C: Tự xây các connector doanh nghiệp (Confluence, Backlog, Notion, Slack/Teams) trong lõi V1

*   **Pros:** Chủ động kiểm soát toàn bộ luồng gọi API, phân trang và định dạng dữ liệu ngay trong một codebase.
*   **Cons:** Theo ước tính trong brief, chiếm hơn 70% công sức kỹ thuật để bảo trì OAuth, SSO, phiên bản API khác nhau (Confluence Cloud vs. Server/DC, Backlog, Notion) và mâu thuẫn trực tiếp với mục tiêu "orchestrator mỏng".
*   **Reason for Rejection:** Nguồn ngoài đi qua MCP server mà Claude Code của người dùng đã cấu hình (`AgentMcpSource`, mục 3), nên lõi không phải bảo trì SDK hay OAuth doanh nghiệp.

### Alternative D: Dùng `openskills` làm tầng vận chuyển Git

*   **Pros:** `openskills` (`numman-ali/openskills`) có sẵn lệnh đồng bộ `AGENTS.md` cho nhiều loại agent.
*   **Cons:** `openskills` gọi lệnh `git` trực tiếp, nên phụ thuộc cấu hình proxy/SSO của máy và có thể ghi PAT vào log nếu PAT nằm trong URL (cần xác minh). Bước đồng bộ `AGENTS.md` không cần thiết vì Claude Code đọc thẳng `.claude/skills/`.
*   **Reason for Rejection:** Kho skill được quản trị qua GitHub API bằng `@octokit/rest` (mục 6), không cần tầng vận chuyển Git riêng.

### Alternative D2: Chạy song song `promptfoo` và `agent-skills-eval`

*   **Pros:** `agent-skills-eval` (`darkrishabh/agent-skills-eval`) có sẵn định dạng YAML dành riêng cho `agentskills.io`.
*   **Cons:** Hai bộ chấm cho cùng một skill có thể cho hai kết quả khác nhau, và phải bảo trì hai adapter.
*   **Reason for Rejection:** V1 chỉ có một cổng chấm (`promptfoo`); có thể tham khảo định dạng YAML của `agent-skills-eval` khi viết `04-eval.suite.yaml`.

### Alternative E: Tổ chức mã nguồn dạng Monorepo (`pnpm workspaces`) ngay từ V1

*   **Pros:** Ép cứng ranh giới phụ thuộc giữa `@skillbuilder/core`, `@skillbuilder/adapters` và `@skillbuilder/cli` ở mức `package.json`, sẵn sàng ghép thêm `@skillbuilder/web` ở V2.
*   **Cons:** Tăng độ phức tạp cấu hình build, TypeScript project references và quy trình đóng gói npm ở giai đoạn V1 khi đội ngũ cần lặp nhanh.
*   **Reason for Rejection:** Chọn Single TypeScript Package với thư mục tách biệt (`src/core/`, `src/adapters/`, `src/cli/`), subpath exports và luật ESLint `no-restricted-imports`. Đây là đánh đổi: ranh giới yếu hơn monorepo, vì luật ESLint có thể bị tắt bằng `eslint-disable` và chỉ có hiệu lực khi lint chạy và chặn merge; đổi lại, cấu hình build đơn giản hơn ở V1.

### Alternative F: Chỉ đọc file cấu hình MCP riêng (`.skillbuilder/mcp.json`) thay vì tự động quét host local

*   **Pros:** Hành vi cấu hình tường minh, không phụ thuộc đường dẫn cấu hình của Claude Code hay VS Code/Copilot.
*   **Cons:** Bắt buộc mọi dev đã cấu hình sẵn MCP cho GitHub/Backlog/Notion/Confluence trong IDE hoặc Claude phải khai báo lại cấu hình.
*   **Reason for Rejection:** Không dùng file cấu hình MCP riêng, cũng không tự quét file cấu hình của các host: SkillBuilder nhờ Claude Code dùng chính cấu hình MCP của nó (mục 3). Cách này tránh rủi ro tự khởi chạy lệnh từ `./.mcp.json` của repo lạ mà review đã chỉ ra.

### Alternative G: Chạy mã do AI sinh trong Docker sandbox ngay từ V1

*   **Pros:** Cách ly máy dev khỏi `scripts/` do AI sinh và khỏi lệnh mà agent tự quyết; dùng lại được cùng môi trường khi có CI.
*   **Cons:** Agent CLI tự chạy `scripts/` bằng tool shell của nó, nên chỉ bọc `scripts/` trong Docker là không đủ. Muốn cách ly thật phải đưa cả agent CLI vào container, kèm credential và mở mạng tới endpoint model; phải dựng image và xử lý Docker Desktop/WSL2 trên Windows.
*   **Reason for Rejection:** V1 chạy trên máy local với danh sách tool cho phép và bước xác nhận tác động (G5, NG6). Đánh giá lại khi thiết kế CI.

### Alternative I: Phân phối skill qua Claude Code plugin marketplace thay vì kho skill riêng

*   **Pros:** Claude Code đã có sẵn cách thêm marketplace và cài plugin (`/plugin marketplace add`, `/plugin install` — README của `anthropics/skills`), nên người dùng không cần bước cài riêng.
*   **Cons:** Marketplace không hiển thị điểm eval, lịch sử điểm hay rollback theo phiên bản. Chưa xác minh được marketplace có dùng được với repo private trên GHES không.
*   **Reason for Rejection:** V1 giữ kho skill riêng để có điểm eval, lịch sử và rollback (G6). Cân nhắc bố cục repo kho sao cho cũng dùng được như một marketplace (cần xác minh định dạng), để người dùng cài bằng `/plugin` nếu muốn.

### Alternative J: Dùng `skills-ref` / `skills-ref-ts` làm validator thay vì tự viết

*   **Pros:** Bám sát spec `agentskills.io`, có người bảo trì (brief có nêu).
*   **Cons:** Chưa xác minh `skills-ref-ts` còn được bảo trì và kiểm tra đủ các luật cần thiết.
*   **Reason for Rejection:** Chưa loại. Phase 0 kiểm tra `skills-ref-ts`; nếu đủ thì `agentskills-validator.ts` chỉ bọc nó và thêm phần quét secret.

--------------------------------------------------------------------------------

## Additional Resources

*   Anthropic — [Equipping agents for the real world with Agent Skills](https://www.anthropic.com/research/equipping-agents-for-the-real-world-with-agent-skills)
*   Agent Skills Open Standard — [`agentskills/agentskills`](https://github.com/agentskills/agentskills)
*   Anthropic Reference Skills & `skill-creator` — [`anthropics/skills`](https://github.com/anthropics/skills)
*   Evaluation Harness — [`promptfoo/promptfoo`](https://github.com/promptfoo/promptfoo)
*   GitHub CLI Agent Skills (`gh skill`) — GitHub CLI ≥ v2.90 (cần bổ sung link tài liệu chính thức)
*   `openskills` — [`numman-ali/openskills`](https://github.com/numman-ali/openskills)
*   `agent-skills-eval` — [`darkrishabh/agent-skills-eval`](https://github.com/darkrishabh/agent-skills-eval)
*   Ideation Brief — [concepts_brief.md](../../concepts_brief.md)

## Future Improvements

*   **V2 Web UI & PR-based Approval Portal (PM / Comtor / Manager):** Bọc trực tiếp `skillbuilder/core` sau một ứng dụng web để nhóm nghiệp vụ tải lên SOP, xem sơ đồ `SKILL_DESIGN.md`, duyệt bộ test HITL và theo dõi dashboard mà không cần dùng terminal.
*   **Adapter OCR / Complex PDF tùy chọn:** Bổ sung adapter ngoài cho `docling` hoặc dịch vụ OCR để xử lý các tài liệu SOP dạng PDF scan hoặc bảng biểu nhiều cột.
*   **OpenTelemetry Export & Cross-Repo Analytics:** Xuất metric độ chính xác trigger và chi phí token định kỳ sang hệ thống observability nội bộ của doanh nghiệp để theo dõi hiệu quả sử dụng skill theo thời gian.
*   **Cổng eval trên CI (GitHub Actions / GHES):** Để sau V1. Khi thiết kế cần giải quyết các điểm review đã nêu: (1) CI chạy cùng harness với local (chính CLI hoặc Claude Agent SDK), không gọi API thẳng; (2) bộ test, kể cả holdout, phải được commit ở nơi CI đọc được, vì `.skillbuilder/` bị gitignore; (3) cấu hình cổng và bộ test cần CODEOWNERS để chính PR không hạ chuẩn được; (4) mã do AI sinh trên runner cần cách ly (xem Alternative G); (5) token cho CI phải mở được PR ở repo khác và kích hoạt được workflow.
*   **Hỗ trợ GitHub Copilot:** Runner eval bằng `copilot` CLI và đóng gói `.github/skills/`. Khi làm cần: xác minh Copilot có đọc `.claude/skills/` không (nếu có thì không cần bản riêng); quy tắc nhận biết kích hoạt từ output của `copilot`; nếu cần bản riêng thì eval phải chạy trên chính bản đó.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

Dự án được khởi tạo ở gốc repo `SkillBuilderAgent` — một repo git riêng, cùng cấp với thư mục `docs/` đang chứa tài liệu này — dưới dạng **Single TypeScript Package** (Node.js ≥ 22, ESM, `tsup` build, `vitest` test runner, `eslint` kiểm soát ranh giới import). Các file cần tạo được liệt kê dưới đây theo thứ tự phụ thuộc từ cấu hình → lõi (`src/core/`) → adapter (`src/adapters/`) → giao diện CLI (`src/cli/`) → tài liệu & kiểm thử (`tests/`, `README.md`).

### Phase 0: Thử nghiệm với `claude` CLI thật (làm trước mọi file bên dưới)

*   **Mục đích:** Kiểm chứng các giả định mà cả thiết kế dựa vào, trước khi dựng kiến trúc.
*   **Cách làm và tiêu chí đạt:**
    *   *Nhận biết kích hoạt:* 1 skill viết tay; 20 prompt (10 nên kích hoạt, 10 gần giống nhưng không nên); chạy mỗi prompt 3 lần, ở cả hai nhánh có và không skill; lưu nguyên output JSONL. Đạt khi quy tắc nhận biết kích hoạt (mục 5) khớp nhãn thủ công ở ít nhất 95% số lượt.
    *   *Đọc nguồn qua MCP:* đọc 3 trang/issue thật qua `AgentMcpSource`. Đạt khi stream JSON chứa nguyên văn kết quả tool, đủ để dựng lại nội dung.
    *   *Đầu ra JSON của `claude -p`:* 20 lượt gọi theo prompt `analyze`. Đạt khi ít nhất 90% lượt cho JSON hợp lệ ngay lần đầu.
    *   *`skill-creator` qua Claude Code:* soạn 1 skill từ nguồn mẫu và sửa 1 vòng. Ghi lại `skill-creator` chạy những script nào, có cần Python không, và có soạn được khi không cho chạy script không. Đạt khi skill soạn ra qua được `agentskills-validator`; ghi lại điểm của nó so với skill viết tay để quyết định có giữ bước này không.
    *   *`skills-ref-ts`:* kiểm tra gói này còn được bảo trì và có kiểm tra đủ các luật của spec không (Alternative J).
*   **Đầu ra:** fixture `tests/fixtures/runner-events/claude/*.jsonl` và `tests/fixtures/mcp-source/*.jsonl`; bảng tên sự kiện thật (cập nhật vào mục 12); phiên bản `claude` tối thiểu cho `doctor`; độ dao động giữa các lần chạy (để chốt `eval.repeats` và `minDelta`); chi phí trung bình mỗi lượt gọi (để ước tính chi phí trong bảng tác động).
*   **Nếu không đạt:** Ghi kết quả vào tài liệu này và quyết định lại trước khi làm tiếp.

### Thứ tự thực hiện theo phase

Mỗi phase phải build và test được trước khi sang phase sau. Số trong ngoặc là số mục ở "Target Files to Create/Modify".

| Phase | Nội dung | Điểm kiểm tra |
| :--- | :--- | :--- |
| 0 | Thử nghiệm với `claude` CLI thật (mục trên) | Đạt các tiêu chí của Phase 0 |
| 1 | Khung dự án, cấu hình, schema (1, 2, 3); file entry tạm cho `src/adapters/index.ts`, `src/cli/index.ts`, `src/cli/bin.ts` | `npm run build`, `npm run typecheck`, `npm run lint`, `tests/unit/schemas.test.ts`, `config.test.ts`, `import-boundary.test.ts` đều đạt |
| 2 | Lõi với adapter giả (4, 5, 6, 7, 8, 9) | `tests/unit/state-store.test.ts`, `optimize.test.ts`, `scorer.test.ts`, `secret-redactor.test.ts`, `chunker.test.ts`, và `tests/integration/pipeline-e2e.test.ts` với runner và LLM giả đều đạt |
| 3 | Nguồn (10; `agent-mcp-source.ts` ở 11) | `local-file-connector.test.ts`, `agent-mcp-source.test.ts` đạt; chạy tay `ingest` trên 1 DOCX, 1 PDF và 1 nguồn MCP thật |
| 4 | Chạy thật với Claude (`cli-llm-provider.ts`, `skill-creator-author.ts` ở 11; 12; 13) | `process-runner.test.ts`, `trigger-trace.test.ts`, `cli-llm-provider.test.ts`, `skill-creator-author.test.ts`, `host-exec-guard.test.ts` đạt; chạy CUJ 5 trên 1 skill viết tay ra được `eval.report.json` |
| 5 | Đóng gói, kho skill, CLI (14, 15, 16) | `validator.test.ts`, `skill-design-doc.test.ts`, `github-registry.test.ts`, `cli.test.ts` đạt; chạy tay `publish`, `list`, `inspect`, `rollback` trên một repo kho thử |
| 6 | Tài liệu và kiểm chứng (17, Verification Plan) | Mọi mục trong Verification Plan đạt |

### Target Files to Create/Modify

#### 1. `package.json`, `tsconfig.json`, `tsup.config.ts`, `vitest.config.ts`, `eslint.config.mjs`, `.gitignore` (Create)

*   **Type / Scope:** Project & Build Configuration
*   **Proposed Changes:**
    *   `package.json`:
        *   `name: "skillbuilder"`, `type: "module"`, `engines: { "node": ">=22" }` (Node 20 đã hết hỗ trợ — cần xác minh lịch).
        *   `bin: { "skillbuilder": "./dist/cli/bin.js" }`. `src/cli/bin.ts` là file chạy riêng, có shebang `#!/usr/bin/env node`; `src/cli/index.ts` chỉ export, không gọi `process.exit`, để V2 hoặc test import được mà không chạy CLI.
        *   `exports` cho `./core`, `./adapters`, `./cli`, mỗi mục có điều kiện `types` và `import`.
        *   `scripts`: `build` (`tsup`), `typecheck` (`tsc --noEmit`), `lint` (`eslint .`), `test:unit` (`vitest run --project unit`), `test:integration` (`vitest run --project integration`), `test` (= `test:unit`).
        *   `dependencies`: `zod` (v4, có sẵn `z.toJSONSchema`), `promptfoo`, `@octokit/rest`, `commander`, `globby`, `isbinaryfile`, `mammoth`, `turndown`, `turndown-plugin-gfm`, `unpdf`, `yaml`, `execa` (gọi CLI ổn định trên cả Windows), `secretlint` cùng `@secretlint/secretlint-rule-preset-recommend`, `ink`, `react`.
        *   `devDependencies`: `typescript`, `tsup`, `vitest`, `@vitest/coverage-v8`, `eslint`, `typescript-eslint`, `@types/node`, `@types/react`, `@types/turndown`.
        *   Phiên bản: dùng bản major hiện hành lúc bắt đầu Phase 1, ghim chính xác bằng `package-lock.json`. Riêng `ink` và `react` phải chọn cặp phiên bản tương thích.
    *   `tsconfig.json`: `target: "ES2023"`, `module: "NodeNext"`, `moduleResolution: "NodeNext"`, `jsx: "react-jsx"` (cho `tui.tsx`), `strict: true`, `noUncheckedIndexedAccess: true`, `declaration: true`, `rootDir: "src"`, `outDir: "dist"`, `include: ["src"]`. Import tương đối phải ghi đuôi `.js`.
    *   `tsup.config.ts`: Build 4 entry points (`src/core/index.ts`, `src/adapters/index.ts`, `src/cli/index.ts`, `src/cli/bin.ts`) kèm file `.d.ts`.
    *   `vitest.config.ts`: Hai project `unit` (`tests/unit/**`) và `integration` (`tests/integration/**`); coverage `v8` cho `src/core/**` với ngưỡng branch 85%.
    *   `eslint.config.mjs`: Dùng `typescript-eslint`. Với `src/core/**`, luật `no-restricted-imports` cấm theo `patterns` mọi import khớp `**/cli/**` và `**/adapters/**` (bắt cả import tương đối), và cấm theo `paths` các thư viện hạ tầng: `@octokit/rest`, `promptfoo`, `mammoth`, `turndown`, `unpdf`, `globby`, `isbinaryfile`, `execa`, `commander`, `ink`, `react`, `secretlint` và `@secretlint/*`.
    *   `.gitignore`: Bỏ qua `node_modules/`, `dist/`, `.skillbuilder/` (ngăn commit dữ liệu SOP thô, cache và trace debug).

#### 2. `skillbuilder.config.example.json` & `src/core/config/schema.ts` (Create)

*   **Type / Scope:** Configuration Schema & Example
*   **Proposed Changes:**
    *   Định nghĩa Zod schema `SkillBuilderConfigSchema` theo bảng dưới (giá trị mặc định là giá trị tạm, chốt lại sau Phase 0 và OQ3):

        | Khóa | Kiểu | Mặc định | Cờ CLI |
        | :--- | :--- | :--- | :--- |
        | `design.allowScriptGeneration` | boolean | `true` | `--no-scripts` |
        | `optimize.maxIterations` | số nguyên ≥ 0 | `5` | `--max-iterations` |
        | `optimize.plateauWindow` | số nguyên ≥ 1 | `2` | — |
        | `optimize.minDelta` | số ≥ 0 | `0.02` | — |
        | `budget.maxAgentCalls` | số nguyên ≥ 1 | `400` | `--max-agent-calls` |
        | `budget.maxCostUsd` | số hoặc `null` | `10` | `--max-cost-usd` |
        | `budget.maxTokens` | số nguyên hoặc `null` | `null` | — |
        | `budget.maxMinutes` | số nguyên ≥ 1 | `120` | — |
        | `scoring.triggerF1` | số trong [0,1] | `0.5` | — |
        | `scoring.qualityWinRate` | số trong [0,1] | `0.5` | — |
        | `scoring.passThreshold` | số trong [0,1] | `0.70` | — |
        | `eval.repeats` | số nguyên ≥ 1 | `1` | `--repeats` |
        | `eval.concurrency` | số nguyên ≥ 1 | `2` | — |
        | `eval.positiveCases` / `eval.negativeCases` / `eval.qualityCases` | số nguyên ≥ 1 | `10` / `10` / `5` | — |
        | `eval.holdoutRatio` | số trong (0,1) | `0.3` | — |
        | `eval.seed` | số nguyên | ngẫu nhiên, ghi vào `manifest.json` | `--seed` |
        | `eval.userTestCommand` | chuỗi hoặc `null` | `null` | — |
        | `ingest.maxTokensPerSource` | số nguyên | `50000` | — |
        | `ingest.maxTotalTokens` | số nguyên | `150000` | — |
        | `execution.toolAllowlist` | danh sách chuỗi | đọc file, tìm kiếm, lệnh shell theo mẫu gọi `scripts/` | — |
        | `execution.requireConfirm` | boolean | `true` | `--yes` (bỏ qua xác nhận) |
        | `execution.timeoutMs` | số nguyên | `600000` | — |
        | `runner.model` | chuỗi hoặc `null` | `null` (model mặc định của CLI) | `--model` |
        | `runner.judgeModel` | chuỗi hoặc `null` | `null` (dùng `runner.model`) | — |
        | `skillCreator.path` | đường dẫn hoặc `null` | `null` (bản đã cài trong Claude Code) | — |
        | `skillCreator.allowScripts` | boolean | `true` nếu máy có Python | — |
        | `github.apiUrl` | URL | `https://api.github.com` | — |
        | `github.registryRepo` | `owner/repo` | không có; bắt buộc cho `publish`, `list`, `inspect`, `rollback`, `dashboard` | `--repo` |
        | `github.defaultBranch` | chuỗi | nhánh mặc định của repo kho | — |

    *   Hàm `loadConfig(cwd, cliOverrides)` gộp theo thứ tự ưu tiên: cờ CLI > biến môi trường (`GITHUB_API_URL`, `SKILLBUILDER_*`) > `skillbuilder.config.json` > mặc định. Giá trị sai kiểu hoặc ngoài khoảng thì dừng với mã `2` và chỉ rõ khóa sai.
    *   Token và key (`GITHUB_TOKEN`, `ANTHROPIC_API_KEY`, …) không bao giờ nằm trong file cấu hình; chỉ đọc từ biến môi trường hoặc `gh auth token`, và không được ghi vào bản chụp cấu hình trong `manifest.json`.
    *   File JSON không có giá trị vô hạn; V1 không có chế độ vòng lặp không giới hạn (NG4).

#### 3. `src/core/schemas/artifacts.ts` & `src/core/schemas/llm-outputs.ts` (Create)

*   **Type / Scope:** Core Domain Artifact Contracts (Zod Schemas)
*   **Proposed Changes:**
    *   Định nghĩa các schema có trường `schema_version: z.literal("1.0")` cho 7 giai đoạn, cho manifest phát hành và cho cache kho skill:
        *   `NormalizedSourceBundleSchema`: `items: NormalizedSourceItem[]`, `droppedItems: { uri: string; reason: string }[]`. `NormalizedSourceItem` = `{ id: string; uri: string; title: string; markdown: string; tokenCount: number; redactedCount: number; provenance: { kind: "file" | "mcp"; server?: string; tool?: string } }`.
        *   `AnalysisIRSchema` (`flows`, `rules`, `edgeCases`).
        *   `SkillDesignSpecSchema` (`skillName`, `frontmatter`, `files`, `progressiveDisclosureMap` gồm 3 pha `discovery | activation | execution`).
        *   `EvalSuiteSchema`: `{ seed: number; userTestCommand?: string; cases: EvalCase[] }`. `EvalCase` = `{ id: string; set: "optimization" | "holdout"; kind: "trigger-positive" | "trigger-negative" | "quality"; prompt: string; rubric?: string; fixtures?: string[]; origin: "generated" | "user" }`; `rubric` bắt buộc khi `kind` là `quality`.
        *   `EvalReportSchema`: `{ set: "optimization" | "holdout"; harnessVersion: string; repeats: number; triggerPrecision: number; triggerRecall: number; triggerF1: number; qualityWinRate: number; userTestsPassed: boolean | null; score: number; passed: boolean; onlyGeneratedTests: boolean; tokenUsage: { input: number; output: number }; costUsd: number | null }`.
        *   `TriggerTraceSchema`: `{ caseId: string; arm: "with-skill" | "no-skill"; activated: boolean; activationEvidence: "skill-tool" | "read-skill-md" | null; referencesRead: string[]; scriptsRun: string[] }`.
        *   `RunManifestSchema` (`runId`, `state`, `currentStage`, `cliVersions`, `gitSha`) và `OptimizeHistorySchema` (`iterations: { n: number; scoreOptimization: number; scoreHoldout: number | null; diffPath: string }[]`, `bestIteration: number`).
        *   `SkillManifestSchema` (file `skill.manifest.json`, lưu thêm một bản thành `07-package.manifest.json` trong thư mục run): `{ skillName: string; version: string; checksums: Record<string, string>; evalSummary: { score: number; passed: boolean; onlyGeneratedTests: boolean } | null; history: { version: string; date: string; score: number | null; passed: boolean | null; prNumber: number | null; note?: string }[] }`. `version` theo SemVer; `checksums` là sha256 theo đường dẫn file.
        *   `RegistryCacheSchema` (file `.skillbuilder/registry-cache.json`): `{ branchSha: string; manifests: Record<string, { blobSha: string; manifest: SkillManifest }> }`.
    *   `src/core/schemas/llm-outputs.ts`: Schema Zod cho đầu ra LLM của từng bước (`analyze`, `design`, `test-gen`, `optimize`, `judge-pairwise`).

#### 4. `src/core/ports/interfaces.ts` (Create)

*   **Type / Scope:** Core Hexagonal Ports (TypeScript Interfaces)
*   **Proposed Changes:**
    *   Khai báo các interface không phụ thuộc hạ tầng để tách `core` khỏi `adapters`:
        *   `SourceConnector`: `canHandle(uri)`, `ingest(uri, options: { maxInputTokens: number }): Promise<NormalizedSourceItem[]>`, `preflight(): Promise<PreflightStatus>`. `PreflightStatus` = `{ ok: boolean; problems: string[] }`.
        *   `LlmProvider`: `generateStructured<T>(promptName: string, vars: Record<string, string>, schema: ZodType<T>): Promise<T>` (đọc prompt từ `src/core/prompts/<promptName>.md`).
        *   `AgentRunnerAdapter`: `name`, `preflight()`, `runPrompt(input: RunnerInput): Promise<RunnerOutput>`. `RunnerInput` = `{ prompt: string; workspaceDir: string; skillDir: string | null; allowedTools: string[]; timeoutMs: number; model?: string }`, trong đó `skillDir: null` là nhánh không skill. `RunnerOutput` = `{ finalText: string; trace: TriggerTrace; toolResults: { tool: string; input: unknown; output: string }[]; usage: { inputTokens: number; outputTokens: number; costUsd: number | null }; transcriptJsonl: string }`.
        *   `ExecutionRuntime`: `execute(command, workspaceDir, policy: ExecPolicy): Promise<ExecResult>`. `ExecPolicy` = `{ timeoutMs: number; envAllowlist: string[] }`; `ExecResult` = `{ exitCode: number; stdout: string; stderr: string; durationMs: number; timedOut: boolean }`.
        *   `ImpactConfirmer`: `confirm(summary: ImpactSummary): Promise<boolean>` (CLI hiện thực bằng prompt trên TTY, hoặc tự đồng ý khi có `--yes`; core không tự hỏi người dùng). `ImpactSummary` = `{ allowedTools: string[]; scriptFiles: { path: string; aiGenerated: boolean }[]; workspaceRoot: string; agentCalls: number; estimatedCostUsd: number | null }`.
        *   `EvalEngine`: `runSuite(skillDir, suite, runner, opts: { set: "optimization" | "holdout"; repeats: number }, baselineCache): Promise<EvalReport>`; chạy mỗi case ở cả hai nhánh có và không skill.
        *   `SkillAuthor`: `draft(input: { workspaceDir: string; skillName: string }): Promise<{ skillDir: string }>` và `revise(input: { workspaceDir: string; skillDir: string; failureTracesDir: string }): Promise<{ skillDir: string; diff: string }>`. `workspaceDir` do core chuẩn bị, chỉ chứa đúng các file được phép đọc.
        *   `SkillRegistry`: `fetchIndex(cache: RegistryCache | null): Promise<RegistryCache>`, `publishViaPr(skillDir, manifest: SkillManifest): Promise<{ prUrl: string }>`, `rollbackViaPr(skillName: string, targetVersion: string): Promise<{ prUrl: string; newVersion: string }>`.

#### 5. `src/core/security/secret-redactor.ts` & `src/core/utils/chunker.ts` (Create)

*   **Type / Scope:** Core Security & Context Budget Utilities
*   **Proposed Changes:**
    *   `secret-redactor.ts`: Hàm `redactSecrets(text): { sanitized: string; redactedCount: number; rules: string[] }` theo mục 3: bọc `secretlint` cùng bộ luật khuyến nghị, cộng luật riêng cho Notion, Atlassian, Backlog, Anthropic; thay chuỗi bị che bằng `[REDACTED:<tên luật>]`. Được gọi ở 4 chỗ: sau ingest, trước mọi lượt gửi LLM, trước khi ghi transcript và báo cáo, và trước `publish`.
    *   `chunker.ts`: Hàm `budgetSources(bundle, { maxTokensPerSource, maxTotalTokens })` ước lượng token bằng số ký tự / 4, cắt ở ranh giới tiêu đề Markdown, giữ theo thứ tự nguồn, và trả về `droppedItems` cho phần bị bỏ (mục 3).

#### 6. `src/core/pipeline/state-store.ts` & `src/core/pipeline/orchestrator.ts` (Create)

*   **Type / Scope:** Headless Pipeline State Machine & Checkpointer
*   **Proposed Changes:**
    *   `state-store.ts`: Tạo và đọc/ghi cấu trúc `.skillbuilder/runs/<run-id>/` (artifact được kiểm tra bằng Zod), giữ `baseline` cache tại `.skillbuilder/cache/baselines/<hash>.json` và lưu `skill.diff` qua từng vòng tối ưu. Tạo `run-id`, ghi file bằng file tạm rồi `rename`, giữ khóa `.lock`, và kiểm tra `schema_version` cùng artifact khi `resume` (mục 2).
    *   `orchestrator.ts`: Điều phối tuần tự 7 bước (`ingest → analyze → design → test-gen → eval → optimize → package`; `publish` là lệnh riêng), phát sự kiện tiến trình có cấu trúc (`PipelineEventEmitter` cho cả CLI và V2 UI), hỗ trợ `resume(runId)` theo mục 2, dừng sạch tại checkpoint HITL, gọi `ImpactConfirmer` trước `eval`/`optimize`, và trả `RunResult { state, reason }`. Core không tự chọn mã thoát.

#### 7. `src/core/stages/ingest.ts`, `analyze.ts`, `design.ts`, `test-gen.ts` và các prompt (Create)

*   **Type / Scope:** Core Skill Authoring Stages & Prompts
*   **Proposed Changes:**
    *   `src/core/stages/ingest.ts`: Nhận danh sách `--source` (đường dẫn file/thư mục, hoặc `mcp:<server>:<tham chiếu>`), gọi `SourceConnector` phù hợp, chạy `redactSecrets` rồi `budgetSources`, ghi `01-sources.bundle.json` (kèm `droppedItems`) và `01-sources/*.md`.
    *   `src/core/stages/analyze.ts`: Nhận đầu vào là `NormalizedSourceBundle` (không gọi nguồn ngoài; chỉ gọi LLM qua `LlmProvider` được tiêm vào), trích xuất flows/rules/edge cases.
    *   `src/core/stages/design.ts`: Chuẩn bị thư mục tạm (nguồn đã chuẩn hóa, `02-analysis.ir.json`), gọi `SkillAuthor.draft` để `skill-creator` soạn thư mục skill chuẩn `agentskills.io` (`SKILL.md` giới hạn mềm ≤ 500 dòng, tách chi tiết sang `references/`, chỉ sinh `scripts/` khi `design.allowScriptGeneration` bật).
    *   `src/core/stages/test-gen.ts`: Từ `AnalysisIR`, gọi `LlmProvider` (prompt `test-gen`) sinh `eval.positiveCases` case nên kích hoạt, `eval.negativeCases` case gần giống nhưng không nên kích hoạt, và `eval.qualityCases` bài kiểm tra chất lượng có `rubric`. Chia mỗi loại theo `eval.holdoutRatio` bằng `eval.seed` cố định; test do người dùng nộp luôn vào `holdout`. Ghi `04-eval.suite.yaml`.
    *   `src/core/prompts/analyze.md`, `design.md`, `test-gen.md`, `optimize.md`, `judge-pairwise.md`, `mcp-fetch.md`: Prompt cho từng bước. `design.md` và `optimize.md` là lời dặn để Claude Code dùng `skill-creator` (soạn skill; sửa skill theo trace lỗi). `judge-pairwise.md` dùng lại nội dung prompt `grader`/`comparator` của `skill-creator` trong repo `anthropics/skills` (cần đọc mã nguồn để lấy nguyên văn và kiểm tra giấy phép).

#### 8. `src/core/stages/eval.ts`, `optimize.ts`, `package.ts` & `src/core/scoring/scorer.ts` (Create)

*   **Type / Scope:** Anti-Overfit Optimization Controller & Unified Scorer
*   **Proposed Changes:**
    *   `src/core/stages/eval.ts`: Gọi `EvalEngine.runSuite`, ghi `iterations/iter-NN/eval.report.json`, `trigger-trace.json` và `transcripts/*.jsonl`.
    *   `src/core/stages/package.ts`: Chạy `agentskills-validator`, tính checksum, sinh `SKILL_DESIGN.md` vào thư mục run (bằng `skill-design-doc.ts`, theo mục 4), ghi `07-package.manifest.json`, và chép thư mục skill ra `.claude/skills/<name>/` của dự án.
    *   `scorer.ts`: Tính `triggerF1`, `qualityWinRate`, `score` và `passed` theo công thức ở mục 5; bộ test thiếu case `trigger-positive` hoặc `trigger-negative` thì báo lỗi cấu hình (mã `2`).
    *   `optimize.ts`: Chạy vòng lặp theo mục 5. Bộ sửa là `SkillAuthor.revise` (`skill-creator` qua Claude Code), chỉ nhận trace lỗi của tập `optimization`, được sửa `SKILL.md` và `references/`; thay đổi trong `scripts/` bị loại bỏ. Áp các điều kiện dừng, chọn vòng tốt nhất theo điểm tập `optimization`, chấm `holdout` một lần ở cuối, và ghi `optimize.history.json`. Khi kết quả là `FAILED`, ghi thêm `optimize-report.md` nhóm các case lỗi theo loại (kích hoạt nhầm, không kích hoạt, chất lượng thua baseline) để người dùng biết nên sửa bộ test hay sửa skill.

#### 9. `src/core/index.ts` (Create)

*   **Type / Scope:** Core Public API Barrel (`skillbuilder/core`)
*   **Proposed Changes:** Export schemas, ports, `PipelineOrchestrator`, `StateStore` và sự kiện tiến trình `PipelineEvent`: `stage-started`, `stage-finished`, `case-finished`, `iteration-finished`, `confirm-required`, `paused-hitl`; payload chung `{ runId: string; stage?: string; caseId?: string; iteration?: number; score?: number }`.

#### 10. `src/adapters/ingest/local-file-connector.ts` (Create)

*   **Type / Scope:** Pure TypeScript Local Document & Codebase Connector
*   **Proposed Changes:** Hiện thực `SourceConnector` cho file local: đọc Markdown/codebase qua `globby` (`gitignore: true`) và bỏ file nhị phân bằng `isbinaryfile`; chuyển DOCX sang Markdown qua `mammoth` + `turndown` + `turndown-plugin-gfm` (giữ bảng); trích xuất văn bản PDF qua `unpdf`, bỏ PDF không trích được chữ và ghi vào `droppedItems`.

#### 11. `src/adapters/ingest/agent-mcp-source.ts`, `src/adapters/llm/cli-llm-provider.ts` & `src/adapters/authoring/skill-creator-author.ts` (Create)

*   **Type / Scope:** Nguồn qua MCP, LLM Provider và soạn skill bằng `skill-creator` — đều qua `claude` CLI
*   **Proposed Changes:**
    *   `agent-mcp-source.ts`: Hiện thực `SourceConnector` cho `mcp:<server>:<tham chiếu>`. Gọi `ClaudeCliAdapter.runPrompt` với prompt `mcp-fetch`, thư mục tạm rỗng, `allowedTools: ["mcp__<server>"]`. Dựng `NormalizedSourceItem` từ `RunnerOutput.toolResults` (không từ `finalText`), ghi provenance gồm server, tool và tham số. Không có kết quả tool nào thì báo lỗi rõ ràng (mã `2`).
    *   `cli-llm-provider.ts`: Hiện thực `LlmProvider` bằng `claude -p`, chạy trong thư mục tạm rỗng, không cấp tool nào. Ghép prompt từ file với `vars`, yêu cầu trả về JSON, kiểm tra bằng schema Zod; sai schema thì gửi lại kèm lỗi, tối đa 2 lần, rồi báo lỗi (mã `2`). Ghi token và chi phí của mỗi lượt gọi vào `metrics.json`.
    *   `skill-creator-author.ts`: Hiện thực `SkillAuthor` bằng `ClaudeCliAdapter.runPrompt` với prompt `design` hoặc `optimize`, trong `workspaceDir` do core chuẩn bị. Tool được phép: đọc, ghi, sửa file trong `workspaceDir`, và lệnh shell chỉ cho script của `skill-creator` khi `skillCreator.allowScripts` bật. Dùng `skill-creator` người dùng đã cài, hoặc chép bản ở `skillCreator.path` vào `<workspaceDir>/.claude/skills/skill-creator/`; ghi phiên bản vào `manifest.json`.

#### 12. `src/adapters/runners/clean-room.ts` & `claude-cli-adapter.ts` (Create)

*   **Type / Scope:** Agent Runner Adapters & Per-Case Temp Workspace
*   **Proposed Changes:**
    *   `clean-room.ts`: Tạo thư mục làm việc tạm `os.tmpdir()/sba-eval-<id>`, chép skill đang kiểm thử vào `.claude/skills/<name>/` trong thư mục tạm, không đổi `HOME`, lọc biến môi trường nhạy cảm, dọn dẹp sau khi chạy.
    *   `claude-cli-adapter.ts`: Gọi qua `process-runner` (prompt truyền qua stdin — cần xác minh `claude -p` đọc prompt từ stdin) lệnh `claude -p --output-format stream-json --verbose --permission-mode dontAsk --allowedTools "<danh sách tool đã xác nhận>"`, parse stream JSONL để trích xuất `TriggerTrace` (theo quy tắc ở mục 5, tên sự kiện lấy từ Phase 0), kết quả gọi tool (`toolResults`) và token usage.


#### 13. `src/adapters/runtime/process-runner.ts`, `src/adapters/runtime/host-exec-guard.ts` & `src/adapters/eval/promptfoo-adapter.ts` (Create)

*   **Type / Scope:** Host Execution Guard & Promptfoo Eval Engine Adapter
*   **Proposed Changes:**
    *   `process-runner.ts`: Hàm `runProcess(cmd, args, { input, cwd, env, timeoutMs, maxBufferBytes })` dùng `execa`. Prompt được truyền qua stdin để tránh giới hạn độ dài dòng lệnh trên Windows. Output bị giới hạn bởi `maxBufferBytes` (mặc định 50 MB). Khi quá `timeoutMs`, dừng cả cây tiến trình: trên POSIX, tiến trình chạy trong process group riêng và cả nhóm bị dừng; trên Windows dùng `taskkill /T /F` (cần xác minh cách làm cùng `execa`). Trả `ExecResult` kèm `timedOut`. `ClaudeCliAdapter`, `cli-llm-provider` và `HostExecGuard` đều gọi qua hàm này.
    *   `host-exec-guard.ts`: Hiện thực `ExecutionRuntime` chạy lệnh trên máy local trong thư mục tạm, với biến môi trường đã lọc và timeout. Tạo `ImpactSummary` (tool allowlist, file `scripts/`, thư mục làm việc, số lượt gọi agent, chi phí ước tính) cho bước xác nhận; không chạy lệnh nào khi chưa có xác nhận.
    *   `promptfoo-adapter.ts`: Hiện thực `EvalEngine` theo mục 5 ("Dùng `promptfoo` cho phần nào"): chuyển `EvalSuite` sang cấu hình `promptfoo`, gọi API lập trình của nó (hàm cụ thể cần xác minh, ví dụ `evaluate()`), gắn `ClaudeCliAdapter` làm hai custom provider, chạy mỗi case ở hai nhánh có skill và không skill (nhánh không skill đọc/ghi baseline cache), chấm case `quality` bằng bộ chấm so cặp (prompt `judge-pairwise`, qua `LlmProvider`, thứ tự hai câu trả lời ngẫu nhiên), chạy `userTestCommand` nếu có, rồi chuẩn hóa về `EvalReport`.

#### 14. `src/core/package/agentskills-validator.ts` & `src/core/package/skill-design-doc.ts` (Create)

*   **Type / Scope:** Skill Validator & `SKILL_DESIGN.md` Generator
*   **Proposed Changes:** Kiểm tra chuẩn `agentskills.io` (tên lowercase ≤ 64 ký tự, YAML frontmatter hợp lệ, cấu trúc thư mục, quét secret, cảnh báo khi thân `SKILL.md` dài hơn 500 dòng). `skill-design-doc.ts` sinh `SKILL_DESIGN.md` từ thư mục skill theo mục 4, chỉ bằng code (không gọi LLM). Cả hai đặt trong `src/core/` vì không dùng thư viện hạ tầng; `package.ts` gọi trực tiếp.

#### 15. `src/adapters/registry/github-registry.ts` & `src/adapters/index.ts` (Create)

*   **Type / Scope:** GitHub / GHES Private Repo Registry Adapter
*   **Proposed Changes:**
    *   `github-registry.ts`: Hiện thực `SkillRegistry` bằng `@octokit/rest` hỗ trợ `GITHUB_API_URL` (GHES), xác thực bằng `gh auth token` hoặc `GITHUB_TOKEN`. `fetchIndex`: lấy SHA đầu nhánh chính; nếu khác cache thì lấy cây thư mục và chỉ tải lại `skill.manifest.json` có blob SHA đổi. `publishViaPr`: tạo nhánh, ghi `skills/<name>/` cùng manifest (thêm một dòng `history`), mở Pull Request kèm tóm tắt `eval.report.json`. `rollbackViaPr`: đọc lịch sử commit của `skills/<name>/skill.manifest.json`, tìm commit mang phiên bản cần quay về, ghi lại cây `skills/<name>/` tại commit đó lên nhánh mới với phiên bản patch mới, mở Pull Request. Không tự tạo Git tag.
    *   `src/adapters/index.ts`: Export tập trung các adapter (`skillbuilder/adapters`).

#### 16. `src/cli/index.ts`, các lệnh trong `src/cli/commands/` & `src/cli/dashboard/tui.tsx` (Create)

*   **Type / Scope:** CLI Entrypoint, Subcommands & TTY-Guarded Dashboard
*   **Proposed Changes:**
    *   `src/cli/index.ts`: Định tuyến lệnh qua `commander`, đổi `RunResult.state` sang mã thoát theo bảng ở mục 2, và hiện thực `ImpactConfirmer` (prompt trên TTY; không có TTY thì cần `--yes`).
    *   `src/cli/commands/doctor.ts`: Kiểm tra preflight Node, `gh`, `claude` (phiên bản tối thiểu lấy từ Phase 0), danh sách MCP server của Claude Code (qua `claude mcp list`), `skill-creator` có sẵn cho Claude Code (cần xác minh cách kiểm tra), Python (tùy chọn), kết nối `GITHUB_API_URL`, và cảnh báo khi có skill cấp user.
    *   `src/cli/commands/build.ts`, `resume.ts`, `eval.ts`, `package.ts`: Gọi `PipelineOrchestrator`; `eval.ts` nhận bất kỳ thư mục skill nào (kể cả skill viết tay, xem CUJ 5) và `--suite <file>` tùy chọn; tham số và cờ của từng lệnh theo bảng lệnh ở mục 6.
    *   `src/cli/commands/publish.ts`, `rollback.ts`: Gọi `SkillRegistry.publishViaPr` / `rollbackViaPr`; `publish` nhận `--bump patch|minor|major`.
    *   `src/cli/commands/clean.ts`: Xóa các lần chạy trong `.skillbuilder/runs/` cũ hơn `--older-than <số ngày>`, sau khi in danh sách và chờ người dùng xác nhận.
    *   `src/cli/commands/list.ts`, `inspect.ts`, `status.ts`: `list` và `inspect` đọc chỉ mục kho qua `SkillRegistry.fetchIndex` (cache theo SHA nhánh chính); `status [<run-id>]` in trạng thái một lần chạy (mặc định là lần gần nhất) từ `manifest.json`. Cả ba hỗ trợ `--json`.
    *   `src/cli/dashboard/tui.tsx`: Giao diện TUI tương tác (Ink) hiển thị danh sách skill, điểm trigger/quality, phiên bản và lịch sử; tự động fallback sang bảng tĩnh nếu `!process.stdout.isTTY`.

#### 17. `README.md` (Create)

*   **Type / Scope:** Developer Documentation
*   **Proposed Changes:**
    *   `README.md`: Hướng dẫn cài đặt, bảng yêu cầu môi trường, danh sách lệnh CLI, hướng dẫn cấu hình MCP local, luồng HITL, và giải thích bảng tác động cùng rủi ro khi chạy trên máy local.

#### 18. `tests/unit/**/*.test.ts` & `tests/integration/**/*.test.ts` (Create)

*   **Type / Scope:** Automated Unit & Integration Test Suites
*   **Proposed Changes:**
    *   `tests/unit/schemas.test.ts`: Kiểm tra Zod schema cho các schema ở mục 3 và phát hiện sai `schema_version`.
    *   `tests/unit/secret-redactor.test.ts`: Kiểm tra che GitHub PAT, AWS key, private key, token Notion/Atlassian/Backlog/Anthropic; không che nhầm hash hoặc UUID; `publish` dừng mã `2` khi thư mục skill còn secret.
    *   `tests/unit/local-file-connector.test.ts`: Kiểm tra tôn trọng `.gitignore`, bỏ file nhị phân, giữ bảng khi đổi DOCX, và bỏ PDF scan kèm lý do trong `droppedItems`.
    *   `tests/unit/chunker.test.ts`: Kiểm tra cắt ở ranh giới tiêu đề, trần theo nguồn và trần tổng, giữ thứ tự nguồn, và dừng `ABORTED` khi bị bỏ toàn bộ.
    *   `tests/unit/config.test.ts`: Kiểm tra thứ tự ưu tiên (cờ CLI > biến môi trường > file > mặc định), báo lỗi khi giá trị sai kiểu, và `manifest.json` không chứa secret.
    *   `tests/unit/import-boundary.test.ts`: Chạy ESLint trên một file mẫu cố ý import `src/adapters/` từ `src/core/` và kiểm tra luật báo lỗi.
    *   `tests/unit/optimize.test.ts`: Kiểm tra các điều kiện dừng ở mục 5 (đạt ngưỡng tập `optimization`, `maxIterations`, đi ngang, trần chi phí/token); chọn vòng tốt nhất theo điểm tập `optimization`; `holdout` chỉ được chấm một lần; bộ sửa không thấy file bộ test; thay đổi `scripts/` của bộ sửa bị loại bỏ; baseline cache được dùng lại.
    *   `tests/unit/host-exec-guard.test.ts`: Kiểm tra không chạy lệnh nào khi chưa xác nhận; dừng mã `2` khi không có TTY và không có `--yes`; bảng tác động liệt kê đủ tool và file `scripts/`; không có lượt chạy nào khi người dùng từ chối.
    *   `tests/unit/agent-mcp-source.test.ts`: Dựng nội dung từ fixture `tests/fixtures/mcp-source/` (lấy từ kết quả tool, không từ câu trả lời của agent), ghi đúng provenance, báo lỗi khi không có kết quả tool.
    *   `tests/unit/validator.test.ts`: Kiểm tra tên, frontmatter và cấu trúc thư mục.
    *   `tests/unit/skill-design-doc.test.ts`: Sinh `SKILL_DESIGN.md` từ một thư mục skill mẫu; kiểm tra đúng cây file và đúng thời điểm nạp theo link trong `SKILL.md`.
    *   `tests/unit/trigger-trace.test.ts`: Phân tích fixture JSONL từ Phase 0 theo quy tắc nhận biết kích hoạt; kết quả phải khớp nhãn thủ công.
    *   `tests/unit/scorer.test.ts`: Kiểm tra `triggerF1`, `qualityWinRate`, điều kiện đạt, và lỗi mã `2` khi bộ test thiếu loại case.
    *   `tests/unit/cli-llm-provider.test.ts`: Kiểm tra đầu ra sai schema được gửi lại tối đa 2 lần rồi báo lỗi mã `2`.
    *   `tests/unit/skill-creator-author.test.ts`: Với runner giả lập, kiểm tra `workspaceDir` chỉ chứa đúng file được phép (khi `revise` thì không có file bộ test), danh sách tool đúng theo `allowScripts`, và skill trả về được đưa qua validator.
    *   `tests/unit/state-store.test.ts`: Kiểm tra ghi file nguyên tử, khóa `.lock`, và kiểm tra `schema_version` khi `resume`.
    *   `tests/unit/process-runner.test.ts`: Kiểm tra timeout dừng cả cây tiến trình, giới hạn output, và truyền prompt qua stdin.
    *   `tests/unit/cli.test.ts`: Với `PipelineOrchestrator` và `SkillRegistry` giả, kiểm tra mã thoát của từng lệnh theo bảng lệnh ở mục 6, và `src/cli/index.ts` import được mà không gọi `process.exit`.
    *   `tests/unit/github-registry.test.ts`: Với HTTP giả lập, kiểm tra tra cứu chỉ tốn 1 lời gọi khi SHA không đổi; chỉ tải lại manifest đổi blob SHA; `publish` chỉ ghi dưới `skills/<name>/`; `rollback` tìm đúng commit theo phiên bản và tạo phiên bản patch mới.
    *   `tests/integration/pipeline-e2e.test.ts`: Chạy 7 giai đoạn `ingest → analyze → design → test-gen → eval → optimize → package` dùng mock `AgentRunnerAdapter` và mock `LlmProvider` (không cần đăng nhập CLI, không tốn chi phí) cùng fixture trong `tests/fixtures/sources/` (DOCX, PDF có lớp text, PDF scan, Markdown); xác minh `resume` và mọi dòng trong bảng trạng thái và mã thoát ở mục 2.
*   **Test case chính** (đầu vào là fixture trong `tests/fixtures/` hoặc adapter giả; mỗi dòng là một case):

    | File test | Case | Đầu vào | Kết quả mong đợi |
    | :--- | :--- | :--- | :--- |
    | `schemas` | Artifact hợp lệ | File mẫu của từng schema | Qua kiểm tra |
    | `schemas` | Sai `schema_version` | `schema_version: "2.0"` | Lỗi, chỉ rõ file và trường |
    | `schemas` | Case `quality` thiếu `rubric` | `EvalCase` không có `rubric` | Lỗi |
    | `config` | Thứ tự ưu tiên | File đặt `maxIterations` = 3, biến môi trường = 4, cờ `--max-iterations 5` | Giá trị cuối là 5; bỏ cờ thì là 4 |
    | `config` | Sai kiểu | `eval.holdoutRatio: 1.5` | Mã `2`, chỉ rõ khóa sai |
    | `config` | Không lộ secret | `GITHUB_TOKEN` có giá trị | `manifest.json` không chứa giá trị đó |
    | `secret-redactor` | Token đã biết | Văn bản có GitHub PAT, AWS key, private key, token Notion `secret_…`, `sk-ant-…` | Mỗi chuỗi thành `[REDACTED:<luật>]`; `redactedCount` đúng |
    | `secret-redactor` | Không che nhầm | Hash SHA-256, UUID, base64 trong code | Giữ nguyên |
    | `secret-redactor` | Chặn `publish` | Thư mục skill có file chứa PAT | `publish` trả mã `2` |
    | `local-file-connector` | `.gitignore` | Repo mẫu có `node_modules/` bị ignore | Không đọc file trong đó |
    | `local-file-connector` | File nhị phân | `.png`, `.zip` | Bị bỏ |
    | `local-file-connector` | DOCX có bảng | `table.docx` | Markdown có bảng |
    | `local-file-connector` | PDF scan | PDF không có lớp text | Nằm trong `droppedItems` kèm lý do |
    | `chunker` | Cắt theo tiêu đề | Một nguồn khoảng 80.000 token, trần 50.000 | Cắt tại tiêu đề gần nhất trước trần |
    | `chunker` | Trần tổng | 4 nguồn, mỗi nguồn 50.000 token | Giữ 3 nguồn đầu; nguồn 4 vào `droppedItems` |
    | `chunker` | Không còn nội dung | Mọi nguồn đều bị bỏ | `ABORTED`, mã `2` |
    | `agent-mcp-source` | Lấy từ kết quả tool | Fixture có `tool_result` và câu trả lời tóm tắt khác nội dung | Nội dung lấy từ `tool_result` |
    | `agent-mcp-source` | Provenance | Như trên | Ghi đúng server, tool, tham số |
    | `agent-mcp-source` | Không có kết quả tool | Agent chỉ trả lời bằng chữ | Mã `2` |
    | `trigger-trace` | Kích hoạt qua tool `Skill` | Fixture gọi tool `Skill` | `activated: true`, `activationEvidence: "skill-tool"` |
    | `trigger-trace` | Kích hoạt qua đọc `SKILL.md` | Fixture đọc `<skillDir>/SKILL.md` | `activationEvidence: "read-skill-md"` |
    | `trigger-trace` | Không kích hoạt | Fixture không đụng tới skill | `activated: false` |
    | `trigger-trace` | Đọc `references/`, chạy script | Fixture đọc `references/a.md`, chạy `scripts/x.py` | `referencesRead`, `scriptsRun` đúng |
    | `trigger-trace` | Khớp nhãn tay | Toàn bộ fixture của Phase 0 | Khớp ít nhất 95% |
    | `scorer` | F1 | 10 case dương (8 kích hoạt), 10 case âm (1 kích hoạt) | precision = 8/9, recall = 0.8, F1 ≈ 0.842 |
    | `scorer` | Win rate | 4 case: thắng, thắng, hòa, thua | `qualityWinRate` = 0.625 |
    | `scorer` | Không đạt vì chất lượng | `score` = 0.72, `qualityWinRate` = 0.45 | Không đạt |
    | `scorer` | Thiếu loại case | Không có case `trigger-negative` | Mã `2` |
    | `optimize` | Đạt ngay vòng 0 | Runner giả cho điểm 0.8 | Không gọi bộ sửa; chấm `holdout` 1 lần |
    | `optimize` | Đi ngang | Điểm các vòng 0.50, 0.51, 0.515, 0.52 | Dừng khi 2 vòng liền không tăng thêm ≥ 0.02 |
    | `optimize` | Hết vòng | Điểm tăng đều nhưng chưa đạt | Dừng sau vòng 5 |
    | `optimize` | Chọn vòng tốt nhất | Điểm 0.6, 0.7, 0.65 | `holdout` được chấm trên vòng có điểm 0.7 |
    | `optimize` | Bộ sửa đổi `scripts/` | Bộ sửa giả sửa `scripts/a.py` | Thay đổi bị bỏ, có cảnh báo |
    | `optimize` | Hết ngân sách | `budget.maxAgentCalls` = 10 | `BUDGET_EXCEEDED`, mã `3` |
    | `host-exec-guard` | Người dùng từ chối | `ImpactConfirmer` trả `false` | Không lệnh nào chạy; mã `2` |
    | `host-exec-guard` | Không có TTY | Không TTY, không `--yes` | Mã `2` |
    | `host-exec-guard` | Bảng tác động | Skill có 2 file `scripts/` | Bảng liệt kê đủ 2 file và danh sách tool |
    | `process-runner` | Quá thời gian | Lệnh giả chạy mãi, `timeoutMs` = 1000 | `timedOut: true`; tiến trình con cũng bị dừng |
    | `process-runner` | Output quá lớn | Lệnh in quá `maxBufferBytes` | Dừng, báo lỗi rõ |
    | `process-runner` | Prompt dài | Prompt 100 KB | Truyền qua stdin, không lỗi trên Windows |
    | `cli-llm-provider` | JSON hợp lệ | CLI giả trả JSON đúng schema | Trả về đối tượng |
    | `cli-llm-provider` | Sửa lại được | Lần 1 sai schema, lần 2 đúng | Thành công sau 2 lượt |
    | `cli-llm-provider` | Sai mãi | 3 lần đều sai schema | Mã `2` |
    | `skill-creator-author` | Thư mục khi `revise` | Gọi `revise` | Workspace không có `04-eval.suite.yaml` |
    | `skill-creator-author` | Tắt script | `allowScripts: false` | Danh sách tool không có shell |
    | `validator` | Tên sai | `name: My_Skill` | Lỗi |
    | `validator` | `SKILL.md` dài | 600 dòng | Cảnh báo, không lỗi |
    | `skill-design-doc` | Thời điểm nạp | `SKILL.md` có link tới `references/a.md` | Bảng ghi `a.md` ở pha 3 |
    | `github-registry` | Cache trúng | SHA nhánh chính không đổi | Đúng 1 lời gọi API |
    | `github-registry` | Một manifest đổi | 1 trong 3 manifest đổi blob SHA | Chỉ tải lại 1 manifest |
    | `github-registry` | `publish` | Skill `foo` | PR chỉ sửa file dưới `skills/foo/` |
    | `github-registry` | `rollback` | Lịch sử có 1.3.0 và 1.4.0 | PR mang nội dung của 1.3.0, phiên bản mới 1.4.1 |
    | `state-store` | Ghi nguyên tử | Tiến trình bị dừng giữa lúc ghi | Không có artifact ghi dở |
    | `state-store` | Khóa | Hai tiến trình cùng `run-id` | Tiến trình sau dừng, mã `2` |
    | `state-store` | Schema lệch khi `resume` | Thư mục run có `schema_version` cũ | `ABORTED`, mã `2` |
    | `cli` | Mã thoát | Mỗi lệnh × mỗi trường hợp trong bảng lệnh ở mục 6 | Đúng mã thoát |
    | `cli` | Import không chạy CLI | `import` từ `skillbuilder/cli` | Không gọi `process.exit` |
    | `import-boundary` | Vi phạm ranh giới | File mẫu trong `src/core/` import `../adapters/x.js` | ESLint báo lỗi |
    | `pipeline-e2e` | Đường đạt | Fixture nguồn; runner và LLM giả cho điểm cao | `PASSED`, mã `0`; có `.claude/skills/<name>/` và `SKILL_DESIGN.md` |
    | `pipeline-e2e` | Đường duyệt bộ test | `--hitl-review` | Mã `4`; `resume` sau đó chạy tiếp |
    | `pipeline-e2e` | Đường không đạt | Runner giả cho điểm thấp | `FAILED`, mã `1`; có `optimize-report.md` |

### Verification Plan

*   **Compilation/Build:** `npm run build` (`tsup` build đủ 4 entry không lỗi) và `npm run typecheck`.
*   **Unit Tests:** `npm run test:unit` vượt qua 100% các bài test ở `tests/unit/`.
*   **Static Analysis & Linting:** `npm run lint` (0 lỗi ESLint; `tests/unit/import-boundary.test.ts` chứng minh luật ranh giới import hoạt động).
*   **Test Coverage Requirement:** Tối thiểu **85% branch coverage** cho toàn bộ `src/core/**` (đặc biệt `optimize.ts`, `scorer.ts`, `secret-redactor.ts`, `state-store.ts`).
*   **E2E/Integration:** Phase 0 phải đạt trước. Chạy `npm run test:integration` xác minh luồng đầy đủ với mock runner và mock `LlmProvider`, kiểm tra `skillbuilder doctor` trên máy Windows và Linux, và chạy thử 1 bài kiểm chứng thực tế trên 1 skill mẫu bằng `ClaudeCliAdapter` trên máy local.

--------------------------------------------------------------------------------

<!-- Provenance: Indicates initial structural drafting via EGM. -->

*Soạn theo quy trình EGM (Elephant-Goldfish Model).*
