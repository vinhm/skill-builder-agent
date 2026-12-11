# Stage 6: Kiểm tra mức dễ hiểu — `SkillBuilderAgent`

## What this proposes

Tài liệu đề xuất làm mới một công cụ dòng lệnh viết bằng TypeScript, tên lệnh là `skillbuilder` (dự án `SkillBuilderAgent`).
- **Đầu vào:** tài liệu nội bộ, gồm file Markdown/DOCX/PDF, mã nguồn, và trang/issue lấy qua MCP server hoặc CLI có sẵn trên máy.
- **Đầu ra:** một Agent Skill theo chuẩn `agentskills.io` cho Claude Code và GitHub Copilot.
- **8 giai đoạn:**
  1. Đọc nguồn.
  2. Phân tích, và xếp skill vào loại `procedural` hoặc `scripted`.
  3. Thiết kế cấu trúc skill.
  4. Sinh bộ test.
  5. Chấm điểm bằng `promptfoo`. Điểm đo hai thứ: skill có bật đúng lúc không, và câu trả lời có tốt hơn so với khi không dùng skill không.
  6. Tự sửa skill trong một vòng lặp có giới hạn. Vòng lặp có tập test giữ riêng (holdout) để chống "học tủ".
  7. Đóng gói cho hai nền tảng.
  8. Phát hành vào repo GitHub/GHES qua Pull Request và tag SemVer.
- **Các cơ chế khác:**
  - Pipeline có thể dừng để người thật sửa bộ test (HITL).
  - Mã do AI sinh chạy trong Docker.
  - CI dùng API key thay cho đăng nhập CLI.
  - Có các lệnh `list`, `inspect`, `dashboard`, `rollback` để quản lý.
- **Phần Detailed Implementation Plan:** liệt kê 18 nhóm file cần tạo theo 3 lớp `src/core` / `src/adapters` / `src/cli`, và cách kiểm chứng (build, lint, unit test, 85% branch coverage cho core).

## How the existing system works, per this document

Chưa có hệ thống nào: mọi file trong kế hoạch đều ghi "Create", nên đây là dự án làm mới hoàn toàn. Tình hình hiện nay theo tài liệu:
- Các nhóm tự viết `SKILL.md` bằng tay, thử vài prompt rồi dùng luôn, không có số đo.
- Tri thức nằm rải rác ở Confluence, Notion, Backlog, GitHub Issues và file PDF/Word.
- Claude Code đọc skill từ `.claude/skills/`, Copilot đọc từ `.github/skills/`.
- Máy dev đã cấu hình MCP server trong Claude Code hoặc VS Code.
- `gh skill` đã có sẵn để cài skill.

Tài liệu không mô tả repo skill chung hiện có (nếu có) trông như thế nào.

--------------------------------------------------------------------------------

*   **Tài liệu được review:** `docs/designs/skill-builder-agent.md`
    *   Phần đặc tả tính năng (FeatureRange): dòng 1–295
    *   Phần kế hoạch hiện thực (DetailedRange): dòng 296–462
*   **Reviewer:** người đọc mới (`egm-comprehension`, chế độ REVIEW). Reviewer chỉ đọc tài liệu: không có ngữ cảnh nền, không có chuẩn tài liệu.
*   **Ngày:** 2026-12-11
*   **Kết luận:** Không có lỗi chặn, vì reviewer tóm tắt lại được mọi phần. Có **15 lỗi lớn** và **11 lỗi nhỏ**. Hầu hết lỗi lớn là chỗ tài liệu nói "cái gì" mà không nói "làm thế nào". Nặng nhất là 4 chỗ: CI đo việc kích hoạt skill ra sao (C-4), CI lấy bộ test ở đâu (C-10), cái gì chạy trong Docker (C-7), luồng dừng chờ người duyệt (C-2).

Hai đoạn tóm tắt ở trên là nguyên văn của reviewer. Cần so với ý định của tác giả: tóm tắt sai chỗ nào thì chỗ đó cũng là một lỗi.

Mức độ: 🔴 Chặn · 🟡 Lớn · 🟢 Nhỏ.

## Lỗi lớn

### 🟡 C-1. Giai đoạn thứ 8 có nhiều tên và không rõ làm gì

*   **Phạm vi:** cả hai phần.
*   **Mục:** "## Overview"; "## Goals" (G1); "### 1. Kiến trúc tổng thể & Ranh giới Module"; Detailed "#### 6." và "#### 18.".
*   **Trích:** "`→ package → registry & dashboard`"; "Mọi giai đoạn từ `ingest` đến `package`/`publish`"; "[8.registry/query]"
*   **Vấn đề:** Bước 8 có bốn tên khác nhau: registry & dashboard, registry/query, publish, registry. Không chỗ nào nói bước này làm gì trong một lần chạy `build`. CUJ 1 kết thúc ở bước đóng gói với mã `0`; phát hành là lệnh riêng (`skillbuilder publish`); `dashboard` là lệnh CLI chứ không phải bước của pipeline. Cây artifact chỉ có `01`–`04` và `07`, không có `05`, `06`, `08`. Test e2e ở mục 18 chỉ chạy 7 bước. Người đọc không biết "8 giai đoạn" có thật là 8 bước trong một lần chạy hay không.

### 🟡 C-2. Luồng dừng chờ người duyệt, điểm đi ngang và mã thoát không khớp nhau

*   **Phạm vi:** phần đặc tả (và Detailed "#### 8.").
*   **Mục:** "### 2. Hợp đồng dữ liệu giữa 8 giai đoạn" (ý "Hỗ trợ Resume & HITL"); "### CUJ 2"; "## Non-Functional Requirements".
*   **Trích:** "Khi dừng ở bước `test-gen` (do cờ `--hitl-review` hoặc vòng `optimize` gặp điểm đi ngang), hệ thống ghi đường dẫn `04-eval.suite.yaml` và thoát với mã `4`."
*   **Vấn đề:**
    *   `optimize` chạy sau `test-gen`, nên câu "dừng ở test-gen vì optimize đi ngang" không hiểu được. Hệ thống có quay lui không?
    *   Khi chạy `resume <run-id> --from eval`, các thay đổi `SKILL.md` mà optimize đã làm được giữ hay bỏ?
    *   Đi ngang trả mã `4`, còn chạm `maxIterations` trả "`3` (chạm trần vòng lặp/chi phí/timeout)".
    *   Khi holdout giảm, hệ thống "rollback về vòng tốt nhất". Sau đó đóng gói bản tốt nhất hay trả `1`?
    *   Nếu điểm đi ngang nhưng đã trên ngưỡng thì có còn dừng chờ duyệt không?
    *   Các trạng thái `RUNNING | PAUSED_HITL | PASSED | FAILED | BUDGET_EXCEEDED` không được nối với mã thoát.
    *   "gói trace lỗi" và "báo cáo leo thang HITL" không nói nằm ở file nào.

### 🟡 C-3. Công thức điểm dùng một đại lượng chưa định nghĩa

*   **Phạm vi:** phần đặc tả (và Detailed "#### 2.", "#### 13.").
*   **Mục:** "### 5. Động cơ Eval (`promptfoo`), Tối ưu chống Overfit & Cách ly thực thi".
*   **Trích:** "`Score = 0.50 * TriggerF1 + 0.50 * QualityDeltaVsBaseline`"
*   **Vấn đề:**
    *   `QualityDeltaVsBaseline` không được định nghĩa: chấm bằng gì, model nào chấm, có thể âm hoặc lớn hơn 1 không, có chuẩn hóa không. Chỉ Detailed mục 13 nhắc "LLM-as-a-judge", cũng không nói model nào.
    *   Không nói điểm so với ngưỡng ("Nếu điểm chưa đạt ngưỡng") là điểm của tập `optimization`, tập `holdout` hay gộp hai tập.
    *   Phần đặc tả có hai công thức (`procedural` và `scripted`), còn config ở Detailed mục 2 chỉ có một bộ "`scoring` (trọng số `triggerF1`, `qualityDelta`, `testPassRate` và `passThreshold`)". Không rõ cấu hình hai công thức thế nào.

### 🟡 C-4. CI dùng `HeadlessApiAdapter` mà không giải thích cách đo kích hoạt skill

*   **Phạm vi:** phần đặc tả (và Detailed "#### 12.").
*   **Mục:** "### 5" (`AgentRunnerAdapter` cho Local & CI); "## Goals" G5; "### CUJ 3".
*   **Trích:** "`HeadlessApiAdapter` (mặc định trên GitHub Actions/CI): gọi trực tiếp qua API key (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, hoặc `GITHUB_TOKEN` với GitHub Models) thông qua provider của `promptfoo`"
*   **Vấn đề:** Ở local, việc biết skill có bật hay không dựa vào sự kiện JSONL của CLI. Gọi thẳng API model thì không có cơ chế nạp skill. Tài liệu không nói CI giả lập bước Discovery/Activation thế nào, `TriggerTrace` lấy từ đâu, ai chạy `scripts/`. Chỗ này quan trọng vì CUJ 3 dùng điểm CI để chặn merge. "Agent SDK" (G5) chỉ xuất hiện một lần, không giải thích. `OPENAI_API_KEY` dùng cho target nào thì không nói. Sơ đồ ghi `HeadlessApiRunner`, chỗ khác ghi `HeadlessApiAdapter`.

### 🟡 C-5. Clean room bỏ `HOME`, nhưng không nói CLI lấy quyền đăng nhập ở đâu

*   **Phạm vi:** phần đặc tả (và Detailed "#### 12.").
*   **Mục:** "### 5" (Cô lập môi trường sạch).
*   **Trích:** "không kế thừa `~/.claude`, `~/.copilot`, `CLAUDE.md` hay MCP cá nhân"
*   **Vấn đề:** "The Problem" mục 4 ngầm cho biết ở local CLI dùng đăng nhập OAuth tương tác, mà thông tin đăng nhập nằm trong chính các thư mục bị bỏ. Không nói `claude`/`copilot` trong thư mục tạm lấy quyền gọi model bằng cách nào.

### 🟡 C-6. "cross-skill collision tests" chưa định nghĩa và mâu thuẫn với clean room

*   **Phạm vi:** phần đặc tả.
*   **Mục:** "### 5" (Vòng lặp tối ưu chống Overfit).
*   **Trích:** "gồm near-miss negative triggers, cross-skill collision tests và bộ test thật do người dùng nộp"
*   **Vấn đề:** Thuật ngữ không được giải thích. Nếu nghĩa là "skill có giành kích hoạt với skill khác không" thì phải có các skill khác cùng chạy, nhưng clean room "chỉ mount đúng skill đang kiểm thử". Không nói các skill khác lấy từ đâu. Đây là một trong ba thành phần của tập holdout, hàng rào chống overfit chính.

### 🟡 C-7. Không rõ cái gì chạy trong Docker

*   **Phạm vi:** cả hai phần.
*   **Mục:** "### 5" (Phân tầng Sandbox); Detailed "#### 13.".
*   **Trích:** "Mặc định chạy trong Docker container (`--network=none`, `--read-only`, `--cap-drop=ALL`, giới hạn CPU/RAM/timeout)"
*   **Vấn đề:**
    *   Nếu cả agent CLI chạy trong container thì `--network=none` chặn luôn lời gọi model.
    *   Nếu chỉ script chạy trong Docker: agent chạy trên host với `--permission-mode dontAsk` / `--allow-all-tools`. Khi agent tự gọi `scripts/` ở Phase 3, lệnh đó được chuyển vào container bằng cách nào?
    *   `ExecutionRuntime.execute(command, ...)` chỉ hợp với lệnh do hệ thống tự chạy, ví dụ unit test.
    *   "màn hình xác nhận danh sách lệnh": danh sách lấy từ đâu, khi agent chỉ quyết định lệnh lúc đang chạy?
    *   Image (`dockerImage`) chứa gì, ai cung cấp, cài thư viện thế nào khi không có mạng: đều không nói.

### 🟡 C-8. Cú pháp nguồn MCP/CLI chưa định nghĩa

*   **Phạm vi:** phần đặc tả (và Detailed "#### 11.").
*   **Mục:** "### CUJ 1"; "### 3. Tầng Ingest thuần TypeScript & Tự động nạp MCP/CLI trên máy local".
*   **Trích:** "`--source mcp://notion/page-123`"; "để liệt kê và gọi công cụ đọc dữ liệu từ các MCP server sẵn có"
*   **Vấn đề:** Dạng URI `mcp://...` không được định nghĩa: `notion` khớp với tên server nào, `page-123` truyền vào tool nào với tham số gì. Mỗi MCP server đặt tên tool khác nhau; tài liệu không nói hệ thống chọn đúng tool "đọc dữ liệu" bằng cách nào. Nguồn kiểu CLI ("gọi các CLI local (`gh`)") không có ví dụ cú pháp `--source`.

### 🟡 C-9. Lời gọi LLM để sinh skill nằm ở đâu?

*   **Phạm vi:** cả hai phần.
*   **Mục:** "### CUJ 1" (Given); "### 1. Kiến trúc tổng thể"; Detailed "#### 4." và các mục 10–15.
*   **Trích:** "`LlmProvider`: `generateStructured<T>(prompt, schema): Promise<T>`"
*   **Vấn đề:** Các bước `analyze`, `design`, `test-gen`, `optimize` cần gọi LLM. Tài liệu không nói gọi model nào, qua đường nào (`claude -p` hay API key), dùng khóa gì. Phần Given của CUJ 1 chỉ có các CLI đã đăng nhập, không có API key. Port `LlmProvider` có khai báo nhưng không file adapter nào hiện thực nó.

### 🟡 C-10. CI lấy bộ test ở đâu khi `.skillbuilder/` không được commit?

*   **Phạm vi:** phần đặc tả (và Detailed "#### 1.", "#### 17.").
*   **Mục:** "### 2. Hợp đồng dữ liệu..."; "### CUJ 3".
*   **Trích:** "thư mục `.skillbuilder/` mặc định nằm trong `.gitignore`"; "GitHub Actions chạy `skillbuilder eval --ci`"
*   **Vấn đề:** `04-eval.suite.yaml`, kể cả tập holdout QC viết tay ở CUJ 2, chỉ nằm trong `.skillbuilder/runs/<run-id>/`. PR phát hành chỉ kèm "bản tóm tắt `eval.report.json`". Vậy CI chấm theo bộ test nào, chạy ở repo dự án hay ở `org/skills-registry`? "Chặn merge nếu skill thoái lui chất lượng" là so với phiên bản trước; mã `1` "eval không đạt ngưỡng" là so với ngưỡng cố định. Không nói CI dùng tiêu chí nào, và lấy điểm của phiên bản trước từ đâu.

### 🟡 C-11. Cơ chế phát hành và tag còn mơ hồ

*   **Phạm vi:** phần đặc tả (và Detailed "#### 15.", "#### 17.").
*   **Mục:** "### CUJ 3"; "### 6" (Quản trị kho GitHub / GHES); "### Additional Resources".
*   **Trích:** "Khi PR được duyệt và merge, hệ thống tạo SemVer tag"; "Cấu trúc kho tuân thủ chuẩn tương thích `gh skill`"
*   **Vấn đề:**
    *   "Hệ thống" là thành phần nào? `publish` đã thoát sau khi mở PR, và workflow duy nhất được lên kế hoạch chạy trên Pull Request, không chạy lúc merge.
    *   Không nói ai chọn số phiên bản (major/minor/patch), tag đặt tên ra sao khi một repo chứa nhiều skill, rollback về `1.3.0` có tạo tag mới không.
    *   "Chuẩn tương thích `gh skill`" không được mô tả: repo trông thế nào, bản Claude và bản Copilot nằm ở đâu.
    *   Mục tham khảo "GitHub CLI ≥ v2.90 documentation" không có link.
    *   "đồng bộ vào `.claude/skills/` và `.github/skills/`" làm bằng lệnh nào thì không nói.

### 🟡 C-12. Biện pháp chống prompt injection chỉ có một câu mơ hồ

*   **Phạm vi:** phần đặc tả.
*   **Mục:** "## Non-Functional Requirements" (Security & Privacy).
*   **Trích:** "Chặn prompt injection gián tiếp bằng cách tách tầng dữ liệu nguồn khỏi lệnh hệ thống"
*   **Vấn đề:** Không nói "tách" bằng cách nào. Nội dung từ Confluence/Notion sẽ thành `SKILL.md`, tức thành chỉ dẫn cho một agent chạy `dontAsk` / `--allow-all-tools`. Đây là biện pháp duy nhất được nêu, nhưng người đọc không hiểu nó hoạt động ra sao, và không file nào ở phần Detailed hiện thực nó.

### 🟡 C-13. Hai phần nói khác nhau về việc optimize được sửa những gì

*   **Phạm vi:** cả hai phần.
*   **Mục:** "### CUJ 1" (Then 3); "### 2" (cây artifact); Detailed "#### 8.".
*   **Trích (đặc tả):** "vòng lặp `optimize` tự sửa `SKILL.md`"; "Unified diff thay đổi SKILL.md ở vòng này"
*   **Trích (Detailed):** "cho bộ đề xuất sửa `SKILL.md`/`references/`/`scripts/`"
*   **Vấn đề:** Hai phần trả lời khác nhau cho câu hỏi "bộ tối ưu được sửa những gì". Nếu được sửa cả `scripts/` thì `skill.diff` sẽ thiếu thay đổi.

### 🟡 C-14. Lệnh `import` gần như không được mô tả

*   **Phạm vi:** cả hai phần.
*   **Mục:** "## Non-Functional Requirements" (Rollout...); "### 1" (danh sách lệnh); Detailed "#### 16.".
*   **Trích:** "Hỗ trợ lệnh `skillbuilder import <path>` để tiếp nhận các skill viết tay sẵn có trong repo doanh nghiệp mà không ghi đè chỉnh sửa thủ công."
*   **Vấn đề:** `import` không có trong danh sách lệnh ở sơ đồ, không có CUJ, không thuộc giai đoạn nào. Không nói skill nhập vào đi qua những bước nào, và "không ghi đè chỉnh sửa thủ công" làm thế nào khi optimize vốn tự sửa `SKILL.md`. Detailed chỉ ghi tên file `import.ts`.

### 🟡 C-15. `grader`/`comparator`/`analyzer` chưa được giải thích và bị đặt sai bước

*   **Phạm vi:** phần Detailed.
*   **Mục:** "#### 7. `src/core/stages/analyze.ts`, `src/core/stages/design.ts`, `src/core/stages/test-gen.ts` (Create)".
*   **Trích:** "Port mẫu `grader`/`comparator`/`analyzer` của `anthropics/skills` sang TypeScript để sinh `04-eval.suite.yaml`"
*   **Vấn đề:** Ba vai trò này không được giải thích, chỉ có link tới cả repo. Alternative A port chúng "để ... chạy trên `promptfoo`", tức thuộc bước eval; Detailed lại đặt vào `test-gen` để sinh test. Người hiện thực `test-gen.ts` không biết phải port cái gì. Tên `analyzer` dễ lẫn với bước `analyze`.

## Lỗi nhỏ

*   🟢 **C-N1.** Phần đặc tả, "### CUJ 4" và "### 6". Trích: "lịch sử thay đổi chỉ với `O(1)` lời gọi GitHub API". `skills-registry.json` chỉ lưu "điểm eval gần nhất", không lưu lịch sử; không rõ lịch sử lấy từ đâu.
*   🟢 **C-N2.** Cả hai phần: tên thành phần không thống nhất. Sơ đồ ghi "HeadlessApiRunner", chỗ khác `HeadlessApiAdapter`. `LocalFileIngestor` ứng với file `local-file-connector.ts`. `McpClientAdapter` / `LocalCliAdapter` ứng với `mcp-cli-connector.ts`. `DockerSandbox` ứng với `tiered-sandbox.ts`. `GitHubRegistry` ứng với `GitHubRegistryAdapter`. Alternative C dùng "`SourceConnector`" trước khi nó được định nghĩa (chỉ có ở Detailed "#### 4.").
*   🟢 **C-N3.** Cả hai phần: tên cờ và tham số lệch nhau. "`--resume <run-id>`" (G1) khác "`skillbuilder resume <run-id> --from eval`" (CUJ 2). "`epsilon` (0.02)" khác "`minDelta` mặc định `0.02`".
*   🟢 **C-N4.** Cả hai phần: cây thư mục ở "### 2" thiếu artifact. Thiếu "`metrics.json`" (NFR có nhắc); không có file ứng với `OptimizeHistorySchema`; không nói `SKILL_DESIGN.md` và gói đầu ra ("xuất vào `.claude/skills/<name>/`") nằm trong repo dự án hay trong thư mục run.
*   🟢 **C-N5.** Cả hai phần: thuật ngữ nhỏ chưa giải thích: `harnessVersion`; `lockedByHuman: boolean` (suite vốn luôn chỉ đọc trong optimize, vậy cờ này đổi được gì?); `user-invocable` (chỉ có ở Detailed "#### 14."); "giới hạn chặt số token" ở Phase 1 là bao nhiêu.
*   🟢 **C-N6.** Cả hai phần: lệnh mơ hồ. "`status --json`" là trạng thái lần chạy hay kho skill? "`skillbuilder doctor --ci`" (Detailed "#### 17."): cờ `--ci` cho `doctor` không được giải thích.
*   🟢 **C-N7.** Phần đặc tả, "### CUJ 1" (Given). Trích: "Thư mục dự án có file cấu hình `skillbuilder.config.json`". Không có lệnh `init`; file mẫu chỉ xuất hiện ở Detailed "#### 2.".
*   🟢 **C-N8.** Phần Detailed, "## Detailed Implementation Plan". Trích: "`e:\Workspaces\Workspaces\SkillBuilderAgent`". Đường dẫn máy cá nhân, không có nghĩa với người đọc khác.
*   🟢 **C-N9.** Cả hai phần: ranh giới import của `src/core` được nói theo ba kiểu. "### 1": "`src/core` tuyệt đối không import từ `src/cli` hoặc các SDK bên ngoài". Detailed "#### 1.": một danh sách thư viện cụ thể, không cấm `src/adapters/**`. "### Verification Plan": "không import từ `src/cli/` hoặc hạ tầng adapter".
*   🟢 **C-N10.** Phần Detailed, "#### 7." và "#### 8.". Chỉ có file cho `analyze`, `design`, `test-gen`, `optimize`; không nói logic của `ingest`, `eval`, `package`, `registry` nằm ở đâu.
*   🟢 **C-N11.** Cả hai phần. "HITL" xuất hiện ở G4 trước khi được viết đầy đủ ở tiêu đề CUJ 2. "Backlog" không có link và không nói là sản phẩm nào. "*Drafted with EGM*": "EGM" không được giải thích.
