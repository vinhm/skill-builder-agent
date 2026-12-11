# SkillBuilderAgent

* **Author:** VM
* **Date:** 2026-12-11

## Overview

**SkillBuilderAgent** là một hệ thống Agent + CLI xây dựng bằng TypeScript, đóng vai trò lớp điều phối (orchestrator) mỏng kết hợp các công cụ open-source theo chuẩn mở **Agent Skills** (`agentskills.io` — `SKILL.md` + `scripts/` + `references/` + `assets/`). Hệ thống tự động hóa toàn bộ vòng đời tạo và kiểm chứng Agent Skill:

`Ingest → Analyze → Design → Generate Test → Eval & Optimize → Package → GitHub Registry & Dashboard`

* **Người dùng mục tiêu:**
  * **V1 (CLI + GitHub):** Nhóm kỹ thuật — Developer (Dev), Quality Control / QA Engineer (QC), Bridge Software Engineer (BrSE).
  * **V2 (Web UI / PR-based workflow):** Mở rộng cho nhóm nghiệp vụ — Communicator / IT Translator (Comtor), Project Manager (PM), Manager.
* **Giá trị cốt lõi:** Chuyển đổi tri thức nội bộ (SOP dạng PDF/DOCX/Markdown, codebase, GitHub, Backlog, Notion, Confluence, lịch sử xử lý) thành Agent Skill đạt chuẩn, có kiểm chứng định lượng (độ chính xác trigger + chất lượng đầu ra so với baseline không có skill + chạy test thực trên code sinh ra) trước khi đóng gói và phân phối cho **Claude Code** và **GitHub Copilot** qua các kho lưu trữ GitHub doanh nghiệp (bao gồm private repo và GitHub Enterprise Server).

---

## Analysis

Tổng hợp và loại bỏ trùng lặp từ 7 lăng kính phản biện (Design, OSS/Codebase Details, YAGNI, UX/Comprehension, Implementation Readiness, Structural, và TRIZ Inventive Catalyst).

### 1. Các Mâu Thuẫn Cốt Lõi & Giải Pháp Sáng Tạo (TRIZ)

1. **"Orchestrator mỏng bằng TypeScript" vs. "Tự xây connector/parser tích hợp sâu" (Đã chốt giải pháp)**
   * *Vấn đề:* Tự xây và bảo trì connector cho Confluence (Cloud v2 vs. Server/DC v1, XHTML macro, SSO), Backlog, Notion, chat logs, PDF/Word, và codebase sẽ chiếm >70% công sức kỹ thuật, biến một CLI mỏng thành hệ thống ETL nặng nề. Đồng thời, dùng `markitdown` (Python), `skills-ref` (Python), và `anthropics/skills/skill-creator` (Python) sẽ ép mọi máy dev (đặc biệt trên Windows) và CI runner phải quản lý song song 2 runtime Node.js + Python.
   * *Giải pháp đã chốt (Extraction + Intermediary):* Tách hẳn tầng **Ingest** khỏi tầng **Analyze** qua định dạng trung gian chuẩn hóa duy nhất (`NormalizedSourceBundle`: Markdown + metadata nguồn gốc). Giữ lõi V1 **100% TypeScript/Node.js**: dùng thư viện thuần TS cho file nội bộ (`mammoth` + `turndown` cho DOCX, `unpdf`/`pdfjs-dist` cho PDF, đọc Markdown/codebase trực tiếp). Với các hệ thống ngoài (**GitHub, Backlog, Notion, Confluence, Chat**), không tự viết SDK/OAuth trong lõi — hệ thống tự động nạp (discover/load) và gọi thông qua các **MCP server hoặc CLI đã cài đặt sẵn trên máy local** (ví dụ `gh` CLI, Backlog MCP/CLI, Notion MCP/CLI) sau giao diện `SourceConnector`.
   * *Ideal Final Result (IFR):* Lõi điều phối không chứa code đặc thù của từng hệ thống nguồn và không phụ thuộc Python runtime; bất kỳ nguồn tri thức doanh nghiệp nào đều hoạt động ngay khi máy local hoặc CI có MCP server / CLI tương ứng xuất ra `NormalizedSourceBundle`.

2. **"Vòng lặp tự sửa không giới hạn mặc định" vs. "Chống overfit & An toàn chi phí" (Blocker)**
   * *Vấn đề:* Một vòng lặp Eval + Optimize gồm quét trigger dương/âm, chạy đối chứng `with-skill` vs. `no-skill` baseline, chấm điểm LLM-as-a-judge và viết lại `SKILL.md` có thể tiêu tốn 200k–1M+ token/vòng. Để mặc định không giới hạn sẽ gây cháy ngân sách API, chạm rate-limit seat cá nhân, hoặc treo GitHub Actions đến hết trần 6 giờ. Nghiêm trọng hơn, khi cùng một hệ thống vừa sinh test vừa sửa `SKILL.md`, nó dễ gian lận điểm số (nhồi từ khóa vào `description` làm hỏng trigger thực tế hoặc làm phình `SKILL.md` phá vỡ cơ chế progressive disclosure).
   * *Giải pháp (Segmentation + Beforehand Cushioning + Blessing in Disguise):*
     * **Tách tập dữ liệu kiểm thử:** Chia `EvalSuite` thành tập *Optimization* (bộ sửa được xem phản hồi) và tập *Holdout/Canary* (gồm prompt gây nhiễu near-miss negative triggers và bộ test thật do người dùng nộp — bộ sửa không được nhìn thấy, chỉ dùng chấm cổng cuối). Coi `EvalSuite` là **read-only** trong suốt pha `optimize`.
     * **Đảo mặc định an toàn:** Đặt circuit breaker mặc định (`maxIterations: 3–5`, trần token/USD, dừng sớm khi điểm đi ngang 2 vòng liên tiếp hoặc holdout tụt điểm). Cho phép bật chế độ không giới hạn qua config tường minh (`maxIterations: Infinity` hoặc `--unlimited`).
     * **Cache baseline:** Lưu cache kết quả `no-skill` theo `(testCaseHash, modelId, harnessVersion)` để không chạy lại baseline ở mỗi vòng tối ưu.
     * **Chuẩn hóa Human-in-the-Loop (HITL):** Biến trạng thái vòng lặp bị kẹt/đi ngang thành gói báo cáo diff + trace lỗi để chuyển sang bước duyệt tay theo cơ chế pause/resume dựa trên file (`--from eval` / `--eval-suite <path>`), tránh treo ở chế độ non-interactive trên CI.

3. **"Ưu tiên CLI cài sẵn trên máy local (`claude`, `copilot`)" vs. "Chạy ổn định trên GitHub Actions/CI & Không nhiễu môi trường" (Blocker)**
   * *Vấn đề:* `claude` và `copilot` CLI có cờ headless và định dạng JSONL khác nhau (`claude -p ... --output-format stream-json --permission-mode dontAsk` vs. `copilot -p ... --output-format=json --allow-all-tools`). Quan trọng hơn: (a) chạy trên máy local sẽ bị nhiễm cấu hình toàn cục (`~/.claude`, `~/.copilot`, `CLAUDE.md`, các skill và MCP server đang cài sẵn) khiến chỉ số trigger precision không thể tái lập; (b) trên GitHub Actions không có OAuth đăng nhập tương tác, nhiều tổ chức doanh nghiệp chặn token Copilot seat trong CI.
   * *Giải pháp (Intermediary + Cheap Dispensables):* Trừu tượng hóa sau giao diện `AgentRunnerAdapter` gồm `ClaudeCliAdapter`, `CopilotCliAdapter`, và một `HeadlessApiAdapter` (dùng API key / Agent SDK cho CI). Khi chạy CLI local, tạo thư mục `HOME` / `XDG_CONFIG_HOME` và workspace tạm (`os.tmpdir()` / git worktree) sạch hoàn toàn, chỉ mount đúng skill đang kiểm thử.

4. **"Không bật Docker sandbox mặc định" vs. "An toàn máy host khi chạy `scripts/` và test code do AI sinh" (Blocker)**
   * *Vấn đề:* Hệ thống nạp dữ liệu bán tin cậy (Confluence, PDF, chat logs — dễ bị indirect prompt injection), sau đó tự sinh `scripts/` thực thi và chạy với cờ cấp quyền cao (`dontAsk` / `--allow-all-tools`). Nếu tắt sandbox mặc định trên máy host, một lệnh lỗi hoặc mã độc có thể phá hỏng repo, truy cập `~/.ssh`, `GH_TOKEN`, hoặc dữ liệu nội bộ.
   * *Giải pháp (Dynamics + Preliminary Action):* Áp dụng cách ly phân tầng theo mức rủi ro thay vì một cờ bật/tắt đơn giản:
     * **Skill thuần hướng dẫn (`procedural`):** Chạy không cần Docker, trong thư mục làm việc tạm cô lập và lọc biến môi trường (xóa token/secret không liên quan).
     * **Skill có mã thực thi (`scripted`) hoặc chạy test code:** Mặc định yêu cầu Docker sandbox (`--network=none`, read-only root FS, giới hạn CPU/RAM/timeout). Nếu máy dev không có Docker, buộc dừng an toàn (fail closed) và chỉ chạy trên host khi người dùng truyền cờ tường minh (`--allow-host-exec`) kèm màn hình xem trước danh sách lệnh/script sẽ chạy; cấm tắt sandbox trong CI nếu chạy mã không tin cậy.

5. **"V1 CLI + GitHub cho nhóm kỹ thuật" vs. "V2 giao diện cho PM/Comtor/Manager" (Major)**
   * *Vấn đề:* Nếu V1 viết logic gắn chặt vào terminal I/O (`stdin`/TUI) và truyền Markdown tự do giữa các bước, V2 sẽ phải viết lại toàn bộ lõi điều phối.
   * *Giải pháp (Inversion):* Tách kiến trúc thành 2 lớp ngay từ V1: **Headless TypeScript Core** (state machine thuần, mọi giai đoạn đọc/ghi artifact có schema phiên bản rõ ràng bằng Zod/JSON Schema và dừng tại checkpoint `HumanInputRequired`) và **Presentation Layer** (V1 là CLI scriptable + TUI dashboard tùy chọn chỉ bật khi có TTY; V2 là Web UI / GitHub PR Bot dùng chung đúng lõi này).

---

### 2. Kiến Trúc Pipeline Chuẩn Hóa & Hợp Đồng Dữ Liệu

Thay vì gộp 6 bước có ranh giới mờ, tách thành 8 bước thuần (mỗi bước đọc/ghi artifact có `schema_version`, hỗ trợ `--resume <run-id>` và chạy từng bước độc lập):

| Giai đoạn | Trách nhiệm chính | Input Artifact | Output Artifact |
| :--- | :--- | :--- | :--- |
| **1. `ingest`** | Đọc nguồn local thuần TS (Markdown, Repo, DOCX/PDF) và tự động load MCP server / CLI trên máy local cho GitHub, Backlog, Notion, Confluence; làm sạch & cắt chunk theo giới hạn token | URI / đường dẫn nguồn + config MCP/CLI | `sources.bundle.json` + các file `.md` chuẩn hóa |
| **2. `analyze`** | Trích xuất luồng nghiệp vụ, quy tắc, biên giới lỗi; phân loại minh bạch `procedural` vs. `scripted` (cho phép ghi đè `--mode`) | `sources.bundle.json` | `analysis.ir.json` |
| **3. `design`** | Thiết kế cây thư mục chuẩn `agentskills.io`, tài liệu hóa trực quan quan hệ và thời điểm nạp progressive disclosure (Mermaid + bảng Markdown + cây terminal) | `analysis.ir.json` | `design.spec.json` + `SKILL_DESIGN.md` + bản nháp `SkillBundle` |
| **4. `test-gen`** | Sinh tiêu chí chấm điểm thống nhất, test trigger dương/âm, test chất lượng & test code; điểm dừng HITL cho phép người dùng duyệt/thay thế | `design.spec.json` + `SkillBundle` | `eval.suite.yaml` (bất biến ở bước optimize) + fixtures |
| **5. `eval`** | Chạy đối chứng `with-skill` vs. `no-skill` baseline (có cache) qua `promptfoo` + `AgentRunnerAdapter` trong workspace sạch | `SkillBundle` + `eval.suite.yaml` | `eval.report.json` + JSONL traces (đã ẩn secret) |
| **6. `optimize`** | Vòng lặp sửa `SKILL.md`/`references/`/`scripts/` có checkpoint, holdout check, circuit breaker và diff từng vòng | `SkillBundle` + `eval.suite.yaml` + `eval.report.json` | `SkillBundle` cập nhật + `optimize.history.json` |
| **7. `package`** | Biến đổi từ chuẩn `agentskills.io` sang target **Claude Code** (`.claude/skills/`) và **GitHub Copilot** (`.github/skills/`), cảnh báo mất tính năng frontmatter | `SkillBundle` đạt chuẩn | Dist packages + `package.manifest.json` (SemVer) |
| **8. `registry` & `dashboard`** | Quản lý phiên bản trên GitHub/GHES (PR-based, Git tags, `rollback`), dashboard CLI đọc từ manifest cache (`O(1)` API call) | `package.manifest.json` + `eval.report.json` | Trạng thái repo GitHub / CLI `list`, `inspect`, `status --json`, TUI tùy chọn |

---

### 3. Đối Chiếu Hệ Sinh Thái Open-Source & Chiến Lược Kết Hợp

| Nhóm chức năng | Dự án Open-Source tin cậy | Runtime | Đánh giá & Cách kết hợp trong `SkillBuilderAgent` |
| :--- | :--- | :--- | :--- |
| **Chuẩn định dạng Skill & Validator** | [`agentskills/agentskills`](https://github.com/agentskills/agentskills) (`skills-ref` / `skills-ref-ts`) | Spec / Python (`skills-ref`) / TS (`skills-ref-ts`) | **Nên dùng làm chuẩn lõi.** Dùng `skills-ref-ts` hoặc Zod schema thuần TS (~100 dòng) để kiểm tra frontmatter cơ bản, sau đó áp lớp chuyển đổi riêng cho Claude Code và Copilot (tránh xung đột các khóa mở rộng như `user-invocable`, cú pháp `allowed-tools`). |
| **Tạo & Tối ưu Skill (Meta-skill)** | [`anthropics/skills`](https://github.com/anthropics/skills) (`skill-creator`) | Python scripts + Markdown prompts | **Dùng làm bản thiết kế (blueprint), không gọi trực tiếp ở runtime.** `skill-creator` đã chứng minh mẫu thiết kế gồm `grader`, `comparator`, `analyzer`, kiểm tra trigger và vòng lặp cải thiện `description`, nhưng viết bằng Python và gắn cứng vào `claude` CLI (chưa hỗ trợ Copilot). Nên port quy trình sang TypeScript chạy trên `promptfoo`. |
| **Framework Kiểm thử & Chấm điểm** | [`promptfoo/promptfoo`](https://github.com/promptfoo/promptfoo) | TypeScript / Node.js | **Lựa chọn số 1 cho lõi Eval.** Thuần TS, đã hỗ trợ kiểm thử Agent Skills, so sánh ma trận `with_skill` vs. `without_skill`, có sẵn cơ chế custom provider cho `claude` CLI và `copilot` CLI, hỗ trợ kết hợp assertion định tính (LLM-as-judge) và định lượng (chạy unit/integration test, JSON schema), xuất báo cáo HTML/JSON và chạy tốt trên GitHub Actions. |
| **Eval runner chuyên biệt (so sánh)** | `darkrishabh/agent-skills-eval` | CLI | **Không dùng song song với `promptfoo`** để tránh trùng lặp tầng eval; chỉ tham khảo định dạng YAML test case. |
| **Phân phối & Cài đặt Skill** | **`gh skill`** (GitHub CLI ≥ v2.90), [`vercel-labs/skills`](https://github.com/vercel-labs/skills) (`npx skills`), [`numman-ali/openskills`](https://github.com/numman-ali/openskills) | Go (`gh`) / TypeScript (`skills`, `openskills`) | **Ưu tiên `@octokit/rest` + tương thích chuẩn `gh skill`.** Cả Claude Code (`.claude/skills/`) và GitHub Copilot (`.github/skills/`, hỗ trợ đọc `.claude/skills/`) đều nhận diện thư mục chuẩn trực tiếp. `openskills` hữu ích nếu cần xuất đồng bộ `AGENTS.md` cho các agent khác, nhưng không dùng làm tầng vận chuyển Git cho GHES private repo (dễ lỗi proxy/SSO/lộ PAT). `gh skill` đã hỗ trợ enterprise private repo qua `gh auth`. |
| **Chuyển đổi tài liệu (PDF/DOCX/HTML)** | Microsoft `markitdown` (Python) vs. `mammoth` + `turndown` + `unpdf` / `@markitdownjs/core` (TS) | Python vs. TypeScript | **Ưu tiên thuần TypeScript cho V1** (`mammoth` + `turndown` cho DOCX/Confluence HTML, `unpdf` cho PDF text) để không ép cài Python. Coi `markitdown` / `docling` là adapter tùy chọn cho các file PDF scan/nhiều cột phức tạp. |
| **Tham khảo Quản trị & Chấm điểm Skill** | Tessl Registry & Skill Optimizer | Platform / Plugins | **Tham khảo mô hình đánh giá** (chấm điểm đa trụ cột: best practices, activation rate, thực thi thực tế, quét bảo mật trước khi phát hành). |

---

### 4. Quan Sát & Vận Hành (Observability, Exit Codes & Enterprise Auth)

* **Nhật ký kiểm toán theo từng lần chạy (`.skillbuilder/runs/<run-id>/`):** Lưu `manifest.json` (phiên bản CLI, model, git SHA), `transcripts/<case-id>.jsonl` (đã ẩn secret/PAT), `trigger-trace.json` (xác nhận progressive disclosure có thực sự nạp `SKILL.md` → `references/` → `scripts/` hay không), `skill.diff`, và `metrics.json` (precision/recall, điểm baseline vs. treatment, token, chi phí, độ trễ).
* **Mã thoát (Exit Codes) chuẩn cho GitHub Actions:** `0` (đạt), `1` (eval không đạt), `2` (lỗi config/auth/preflight), `3` (vượt ngân sách/timeout/circuit breaker), `4` (cần người dùng duyệt HITL).
* **Preflight kiểm tra môi trường (`skillbuilder doctor`):** Xác minh phiên bản Node, `gh`, `claude`, `copilot`, Docker (nếu bật), trạng thái đăng nhập và kết nối `GITHUB_API_URL` (GHES) trước khi chạy pipeline.
* **Ranh giới bảo mật dữ liệu:** Tách tuyệt đối thư mục nháp/nguồn thô (`.skillbuilder/` — gitignored, chứa SOP thô, chat logs, trace debug) khỏi thư mục phát hành (`SKILL.md`, `references/`, `scripts/`, `eval.report.json` đã lọc dữ liệu nhạy cảm). Phát hành skill lên repo doanh nghiệp bắt buộc qua Pull Request + Git Tag (không push thẳng nhánh chính) và hỗ trợ `rollback <skill>@<version>`.

---

## Goals vs. Non-Goals

* **In-Scope Goals (V1):**
  * CLI + Headless TypeScript Core tự động hóa luồng `ingest → analyze → design → test-gen → eval → optimize → package → publish` theo chuẩn `agentskills.io`.
  * Xuất tài liệu trực quan giải thích kiến trúc skill và cơ chế progressive disclosure (Mermaid + Markdown + cây thư mục terminal).
  * Kiểm thử thống nhất trên `promptfoo` đo đồng thời trigger precision (có negative trigger + holdout split) và chất lượng đầu ra so với baseline (có cache).
  * Hỗ trợ đóng gói tương thích Claude Code và GitHub Copilot, phát hành theo cơ chế PR/SemVer tag trên GitHub và GitHub Enterprise Server private repo.
  * Cung cấp các lệnh quản lý scriptable (`list`, `inspect`, `status --json`, `doctor`, `rollback`) và tùy chọn TUI dashboard khi chạy trên TTY.
  * Chạy được trên cả máy dev local và GitHub Actions với các cơ chế chống overfit, giới hạn ngân sách và cô lập workspace.
* **Out-of-Scope Non-Goals (V1):**
  * Giao diện Web UI / Chat Bot cho nhóm PM, Comtor, Manager (dành cho **V2**, tái sử dụng Headless Core của V1).
  * Tự xây dựng lại một framework đánh giá LLM mới thay cho `promptfoo` hoặc một trình quản lý gói thay thế hoàn toàn `gh skill` / Git.
  * Tự xây dựng và bảo trì toàn bộ bộ connector API đặc thù cho mọi nền tảng chat/wiki doanh nghiệp ngay trong lõi V1 (được tách thành plugin/MCP adapter).
  * Chạy vòng lặp tự sửa không có trần bảo vệ trên CI hoặc thực thi mã sinh bởi AI trực tiếp trên thư mục repo thật mà không qua cách ly.

---

## Alternatives Weighed

1. **Dùng trực tiếp `anthropics/skills` (`skill-creator`) làm lõi thực thi thay vì port sang TypeScript:**
   * *Lý do loại:* Phụ thuộc cứng vào Python runtime và gắn chặt vào `claude` CLI, không hỗ trợ GitHub Copilot CLI và không phù hợp với yêu cầu đóng gói gọn bằng TypeScript cho môi trường Windows/Linux + CI. Chỉ giữ lại mẫu thiết kế (`grader`/`comparator`/`analyzer` + trigger eval).
2. **Dùng `markitdown` (Python) làm bộ parse tài liệu mặc định trong lõi:**
   * *Lý do loại:* Tạo gánh nặng cài đặt song song Node.js + Python cho toàn bộ Dev/QC/BrSE và CI runner; chất lượng parse PDF bảng/nhiều cột của `markitdown` vẫn hạn chế. Chuyển sang bộ parser thuần TypeScript (`mammoth` + `turndown` + `unpdf`) cho V1 và giữ `markitdown`/`docling` ở dạng adapter tùy chọn.
3. **Dùng `openskills` làm cơ chế vận chuyển Git và quản lý kho skill doanh nghiệp:**
   * *Lý do loại:* `openskills` gọi `git` thô và đồng bộ vào `AGENTS.md` cho các agent chưa hỗ trợ chuẩn native, dễ gặp lỗi với proxy/SSO/GHES và dư thừa khi cả Claude Code và Copilot đều đã đọc trực tiếp `.claude/skills/` và `.github/skills/`. Thay bằng `@octokit/rest` + tương thích `gh skill`.
4. **Chồng cả `promptfoo` và `agent-skills-eval` trong cùng pipeline:**
   * *Lý do loại:* Trùng lặp chức năng và tăng chi phí bảo trì adapter. Chuẩn hóa trên một động cơ eval duy nhất là `promptfoo`.
5. **Tự xây tất cả connector doanh nghiệp (Confluence, Backlog, Notion, Slack/Teams, PDF/Word) trực tiếp trong lõi V1:**
   * *Lý do loại (Rejected by author):* Mâu thuẫn trực tiếp với mục tiêu "orchestrator mỏng bằng TypeScript". Đã chốt giữ lõi V1 100% TypeScript cho file local (`Markdown`, `codebase`, `DOCX`, `text PDF`) và nạp dữ liệu từ GitHub, Backlog, Notion, Confluence thông qua MCP server hoặc CLI đã có sẵn trên máy local.

---

## Key Decisions & Staging for Next Steps

Các quyết định đã chốt bởi tác giả (VM) để đưa thẳng vào giai đoạn thiết kế chi tiết (`/egm-draft`):

1. **Lõi V1 100% TypeScript & Nạp công cụ local (MCP/CLI):** Lõi điều phối viết hoàn toàn bằng TypeScript/Node.js (không bắt buộc Python runtime). Tầng `ingest` xử lý trực tiếp file local (`Markdown`, `codebase`, `DOCX` qua `mammoth`+`turndown`, `text PDF` qua `unpdf`), còn các nền tảng ngoài (**GitHub, Backlog, Notion, Confluence**) được kết nối bằng cách tự động load các **MCP server hoặc CLI đã cấu hình sẵn trên máy local** thông qua `SourceConnector` adapter.
2. **Đảo mặc định an toàn cho Optimize Loop & Sandbox:**
   * *Optimize Loop:* Mặc định đặt circuit breaker (`maxIterations: 5`, phát hiện điểm đi ngang sau 2 vòng, tách tập *Holdout* chống overfit và cache kết quả `no-skill` baseline). Cho phép tắt giới hạn qua file config hoặc cờ `--unlimited`.
   * *Sandbox:* Cách ly thư mục tạm (`os.tmpdir()` / git worktree) và lọc biến môi trường cho skill `procedural`; bắt buộc Docker sandbox mặc định khi chạy `scripts/` hoặc test code do AI sinh (chỉ cho phép vượt qua ở local bằng `--allow-host-exec` + xác nhận lệnh, cấm chạy không sandbox trên CI).
3. **Tách lớp `AgentRunnerAdapter` cho Local & CI:** Hỗ trợ song song **Local CLI (`claude`/`copilot`) trong môi trường `HOME` sạch tạm thời** (cho máy dev) và **Headless API / Agent SDK** (cho GitHub Actions/CI khi không có OAuth tương tác hoặc tổ chức hạn chế seat CLI).
4. **Chuẩn hóa Eval & Packaging:** Chuẩn hóa một động cơ đánh giá duy nhất là `promptfoo` (port quy trình `grader`/`comparator`/`analyzer` của `anthropics/skills` sang TypeScript); đóng gói theo chuẩn `agentskills.io` kèm target adapter cho `.claude/skills/` và `.github/skills/`; quản lý phát hành trên GitHub/GHES private repo qua `@octokit/rest` + tương thích `gh skill` (PR-based, SemVer tag, hỗ trợ `rollback`).
5. **Tách Headless Core để sẵn sàng cho V2:** Toàn bộ state machine và artifact giữa 8 bước dùng schema có phiên bản (`schema_version`), hỗ trợ `--resume <run-id>` và checkpoint HITL dựa trên file, đảm bảo V2 (Web UI / PR workflow cho PM, Comtor, Manager) tái sử dụng nguyên lõi V1 mà không phải viết lại.
