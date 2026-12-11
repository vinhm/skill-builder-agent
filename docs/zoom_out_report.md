# Stage 5: Xem lại phạm vi và độ đơn giản — `SkillBuilderAgent` (review lần 2)

*   **Tài liệu được review:** `docs/designs/skill-builder-agent.md`, toàn bộ (dòng 1–743). Đây là bản sau 6 vòng sửa.
*   **Reviewer:**
    *   Reviewer phạm vi và độ đơn giản (`egm-zoom-out`), chuẩn `zoom-out-standard` — mã **A**
    *   Reviewer tìm thỏa hiệp sai (`egm-inventive-catalyst`, chế độ REVIEW) — mã **B**
*   **Ngữ cảnh nền:** `concepts_brief.md`; `goldfish_context/` (bài Anthropic, README của `agentskills`, `anthropics/skills`, `promptfoo`).
*   **Ngày:** 2026-12-11. Báo cáo lần review trước nằm trong `review-1/`.
*   **Kết luận:**
    *   **Không còn lỗi chặn.**
    *   Reviewer phạm vi: 10 lỗi lớn, 4 lỗi nhỏ.
    *   Reviewer thỏa hiệp sai: 7 lỗi lớn, 4 lỗi nhỏ. Thiết kế vẫn có thỏa hiệp sai, nên kết luận **không phải** "No false compromise detected".

Mức độ: 🔴 Chặn · 🟡 Lớn · 🟢 Nhỏ.

## Điểm hai reviewer cùng tìm ra độc lập

| Vấn đề | Phạm vi (A) | Thỏa hiệp sai (B) |
| :--- | :--- | :--- |
| Che secret "trước mọi lượt gửi LLM" sai với nguồn MCP: Claude Code đã thấy nội dung thô trước khi SkillBuilder che | A-M8 | B-11 |
| Bộ test và skill sinh từ cùng một nguồn, nên chỉ số tự chấm chính mình | A-M9 | B-2 |
| OQ4 (cấu hình cấp user làm nhiễu số đo) cần giải trước khi dựng | A-M7 | B-5 |
| Xác nhận tác động: điểm hỏi chưa rõ; `--yes` bỏ qua tất cả | A-M10 | B-8 |
| Holdout và tập `optimization` quá nhỏ hoặc chia chưa hợp lý | A-N2 (cấu hình) | B-1 |

## Các phần cả hai reviewer cho là nên giữ

*   Đọc nguồn ngoài qua MCP của Claude Code.
*   Dùng `skill-creator` để soạn skill.
*   Một package thay vì monorepo, có test chứng minh luật ranh giới import.
*   Kho không có file chỉ mục chung.
*   Holdout chỉ chấm một lần.
*   `maxAgentCalls` luôn có hiệu lực.
*   NG6 nói thẳng "đồng ý có hiểu biết, không phải bảo vệ".
*   `SKILL_DESIGN.md` sinh bằng code.
*   Phase 0 là cổng phải qua trước khi dựng kiến trúc.

--------------------------------------------------------------------------------

## Phần A — Reviewer phạm vi và độ đơn giản

**Đánh giá:** Đủ ngữ cảnh. Hướng giải quyết vấn đề gốc đúng. Nhưng V1 vẫn ôm nhiều phần không phục vụ trực tiếp nút thắt chính (đo chất lượng skill), và lớp eval tự viết gần hết logic mà vẫn kéo theo `promptfoo`.

### 🟡 A-M1. `promptfoo` làm rất ít; SkillBuilder tự viết gần hết

*   **Vị trí:** "### 5. Eval bằng `promptfoo`…" → "Dùng `promptfoo` cho phần nào"; "#### 13."; NG2.
*   **Trích:** "*`promptfoo` làm:* chạy ma trận case × provider"; "baseline cache cho nhánh không skill (vì chưa chắc cache sẵn có của `promptfoo` áp dụng cho custom provider — cần xác minh)"
*   **Vấn đề:**
    *   Brief chọn `promptfoo` vì nó hỗ trợ nhiều provider và chạy được trên CI. V1 đã bỏ cả Copilot (NG8) lẫn CI (NG7).
    *   SkillBuilder vẫn tự viết: custom provider, nhận biết kích hoạt, baseline cache, bộ chấm so cặp, scorer, chuyển đổi config.
    *   Phần `promptfoo` thực sự làm chỉ là vòng lặp case × 2 nhánh. Đổi lại phải gánh một dependency lớn, rủi ro telemetry, và nhiều chỗ "cần xác minh".
    *   Mục 5 và mục 13 mô tả hai đường chấm khác nhau, không cùng tồn tại được: mục 5 nói `select-best` với `runner.judgeModel`; mục 13 nói `judge-pairwise` qua `LlmProvider`.
*   **Đề xuất:** Chọn một trong hai.
    *   (a) Bỏ `promptfoo`; `EvalEngine` thành vòng lặp nhỏ dùng `ClaudeCliAdapter` và `LlmProvider`; sửa NG2. Reviewer cho cách này đơn giản hơn với phạm vi V1.
    *   (b) Giữ `promptfoo` nhưng dùng thật cache và grader của nó, và kiểm chứng ở Phase 0.

### 🟡 A-M2. Lý do loại Alternative A (dùng `skill-creator` làm lõi) đã lỗi thời

*   **Vị trí:** "### Alternative A"; G1; mục 4.
*   **Trích:** "Viết bằng Python và gắn cứng với `claude` CLI (không hỗ trợ GitHub Copilot CLI); nếu dùng làm lõi thì mọi máy dev phải cài cả Node.js và Python"
*   **Vấn đề:**
    *   Copilot đã hoãn sang sau V1.
    *   Bản thân `skill-creator` vốn "gồm hướng dẫn soạn skill và các script Python", nên đường chạy bình thường đã cần Python.
    *   Theo Alternative A, `skill-creator` có sẵn `run_eval.py`, `run_loop.py`, `improve_description.py`. Holdout, HITL và xác nhận tác động chỉ là các lớp bọc bên ngoài.
*   **Đề xuất:** Viết lại lý do loại. Thêm vào Phase 0 một phép so: đo cùng một skill bằng script eval của `skill-creator` và bằng harness dự kiến. Nếu kết quả tương đương, V1 chỉ cần bọc các script đó.

### 🟡 A-M3. Thứ tự phase không theo nút thắt chính

*   **Vị trí:** "### Thứ tự thực hiện theo phase"; CUJ 5.
*   **Trích:** "### CUJ 5: Đo chất lượng một skill viết tay sẵn có (ưu tiên đầu tiên của V1)"; điểm kiểm tra Phase 4: "chạy CUJ 5 trên 1 skill viết tay ra được `eval.report.json`"
*   **Vấn đề:** CUJ 5 được ghi là ưu tiên đầu tiên, nhưng phải tới Phase 4 mới chạy với Claude thật. Trước đó, Phase 2 dựng lõi 7 bước với adapter giả, và Phase 3 làm phần nguồn. Phần có giá trị nhất và nhiều điều chưa chắc nhất lại được kiểm chứng sau cùng.
*   **Đề xuất:** Làm theo từng lát dọc:
    1.  Phase 0.
    2.  `eval <skill-dir>` chạy thật.
    3.  `optimize`.
    4.  `build` với nguồn local, rồi nguồn MCP.
    5.  `package`/`publish`.
    6.  Các lệnh tra cứu kho.

### 🟡 A-M4. `resume` và `PAUSED_HITL` trùng với `eval --suite`; khóa `.lock` là phòng xa

*   **Vị trí:** "### 2. …" → "Chạy tiếp (`resume`)", "Lần chạy và cách ghi file"; Bảng lệnh.
*   **Trích:** "Resume luôn chạy lại `eval` từ vòng 0"; "File khóa `.lock` (PID, tên máy, thời điểm)"
*   **Vấn đề:** Resume thực chất là "chạy eval + optimize trên skill và bộ test có sẵn", gần như `eval <dir> --suite <file>`. Hai đường vào cùng một vòng lặp. Khóa có PID và tên máy là thừa cho một CLI một người dùng.
*   **Đề xuất:** Dùng một đường chung: `build --hitl-review` dừng và in sẵn lệnh tiếp theo. `resume`, nếu giữ, chỉ là bí danh mỏng. Bỏ `.lock`, hoặc dùng một khóa đơn giản.

### 🟡 A-M5. Dashboard TUI, cache chỉ mục, rollback qua lịch sử commit vượt nhu cầu V1

*   **Vị trí:** "### 6. …" → "Tra cứu và cache", "Giao diện CLI và dashboard"; CUJ 4; G6; "#### 1.".
*   **Trích:** "`skillbuilder dashboard` mở giao diện TUI tương tác (`ink`) **chỉ khi phát hiện TTY**"; "Khi kho không đổi, mỗi lần tra cứu tốn 1 lời gọi API."
*   **Vấn đề:**
    *   TUI chỉ hiển thị lại những gì `list` và `inspect` đã in, nhưng kéo theo `ink`, `react`, `jsx`.
    *   Cache theo SHA là tối ưu khi chưa có số đo cho thấy cần.
    *   `rollback` duyệt lịch sử commit, trong khi `history` đã có số PR: cùng một thông tin ở hai nguồn.
    *   Không chỉ số nào trong S1–S3 đo các phần này.
*   **Đề xuất:** V1 giữ `list`/`inspect --json` đọc thẳng manifest, không cache. Hoãn `dashboard`. Với rollback: hoặc hoãn, hoặc đi từ `history[].prNumber` tới merge commit.
*   **Ghi chú của người tổng hợp:** Ở vòng 2, tác giả đã quyết giữ registry, dashboard và rollback ở V1.

### 🟡 A-M6. Bố cục kho tự đặt; người dùng cài bằng cách chép tay

*   **Vị trí:** "### CUJ 3"; "### Alternative I"; "### 6.".
*   **Trích:** "thành viên khác cài skill bằng cách chép `skills/<name>/` vào `.claude/skills/<name>/` của dự án (hoặc bằng `gh skill install` nếu bố cục kho tương thích — cần xác minh)"
*   **Vấn đề:** `gh skill` và plugin marketplace đều là chuẩn phân phối có sẵn, nhưng cả hai còn "cần xác minh". Nếu chốt bố cục kho trước rồi mới thấy không tương thích, người dùng mắc lại ở bước chép tay. Đổi bố cục khi kho đã nhiều skill sẽ tốn công.
*   **Đề xuất:** Ở Phase 0, xác minh bố cục mà `gh skill install` và marketplace đọc được, kể cả với GHES private repo. Chọn bố cục kho theo chuẩn đó; manifest của SkillBuilder chỉ là file đi kèm.

### 🟡 A-M7. Phase 0 thiếu các kiểm chứng có thể làm đổi kiến trúc

*   **Vị trí:** "### Phase 0"; OQ4; Risks.
*   **Trích:** "Cần xác minh tùy chọn tắt các nguồn này của `claude`."; "Chưa có cách tắt chắc chắn"
*   **Vấn đề:** Phase 0 thiếu bốn kiểm chứng:
    1.  OQ4. Lựa chọn (b) có thể không dùng được với người dùng gói thuê bao không có API key.
    2.  Các khả năng của `promptfoo` (A-M1).
    3.  Bố cục `gh skill` và marketplace (A-M6).
    4.  `dontAsk` cộng `--allowedTools` có thật sự chặn tool ngoài danh sách không. Đây là nền của mô hình an toàn G5 và NG6.
*   **Đề xuất:** Thêm 4 mục này vào Phase 0, mỗi mục có tiêu chí đạt và hướng xử lý khi không đạt. Phép thử trigger phải chạy trên máy có skill cấp user.

### 🟡 A-M8. Cam kết "che secret trước mọi lượt gửi LLM" sai với nguồn MCP

*   **Vị trí:** "### 3. …" → "Cổng làm sạch", "Nguồn qua MCP"; NFR Security & Privacy.
*   **Trích:** "Toàn bộ nội dung đi qua `SecretRedactor` trước khi ghi `01-sources/*.md` và trước mọi lượt gửi lên LLM."
*   **Vấn đề:** Với `AgentMcpSource`, chính Claude Code gọi tool MCP. Kết quả tool đã nằm trong ngữ cảnh của model trước khi SkillBuilder đọc stream JSON và che secret. Tài liệu mô tả sai luồng dữ liệu.
*   **Đề xuất:** Viết lại ranh giới: với nguồn MCP, nội dung thô tới model ngay trong lượt đọc; `SecretRedactor` chỉ bảo vệ các lượt sau, file trên đĩa, transcript và `publish`. Thêm một dòng vào bảng Risks.

### 🟡 A-M9. Chỉ số thành công tự chấm chính mình; không đo nút thắt số 1

*   **Vị trí:** Goals → "Chỉ số thành công của V1"; mục 5; CUJ 5.
*   **Trích:** "trung vị `triggerF1` của tập `holdout` ≥ `0.8`"; "`holdout` (một phần các case được sinh, …)"
*   **Vấn đề:**
    *   S2 và S3 đo trên holdout mà phần lớn do chính hệ thống sinh ra. Ở CUJ 5, bộ test còn sinh từ chính skill.
    *   S1 gần như luôn đúng, vì `publish` đã chặn khi chưa `PASSED`.
    *   Không có chỉ số nào cho nút thắt 1 ("tốn thời gian").
*   **Đề xuất:** Tính S2/S3 trên case do người viết, hoặc báo tách hai con số. Thêm chỉ số thời gian từ nguồn tới skill đạt, so với làm tay trên 2–3 skill.

### 🟡 A-M10. Xác nhận tác động: điểm hỏi rải rác, dựng sai tầng; `ExecutionRuntime` là phần sót lại

*   **Vị trí:** mục 5 → "Xác nhận tác động trước khi chạy (`HostExecGuard`, …)"; mục 3; mục 4; "#### 4."; "#### 6."; "#### 13.".
*   **Trích:** orchestrator "gọi `ImpactConfirmer` trước `eval`/`optimize`"; mục 3 và mục 4: "Lượt gọi này cũng đi qua bảng tác động (G5)"
*   **Vấn đề:**
    *   Một lần `build` có thể hỏi xác nhận ở bước đọc MCP, ở `design`, rồi ở `eval`, nhưng orchestrator chỉ ghi việc hỏi trước `eval`/`optimize`.
    *   `ImpactSummary` dùng toàn dữ liệu của core, nhưng lại được dựng trong adapter, nên V2 sẽ thiếu phần này.
    *   `ExecutionRuntime` chỉ còn dùng cho `userTestCommand` (mặc định `null`, không CUJ nào dùng).
*   **Đề xuất:** Dựng `ImpactSummary` trong core. Chốt hai điểm hỏi cho `build`: trước lượt gọi agent đầu tiên, và trước `eval`. Hoãn `userTestCommand` cùng `ExecutionRuntime`, hoặc chạy nó thẳng qua `process-runner`.

### 🟢 A-N1. Artifact và schema còn sót lại

*   **Vị trí:** mục 2 (cây thư mục); "#### 3."; NFR Security.
*   **Trích:** "`03-design.spec.json`"; "Schema Zod cho đầu ra LLM của từng bước (`analyze`, `design`, `test-gen`, `optimize`, `judge-pairwise`)"
*   **Vấn đề:** Không bước nào còn ghi hay đọc `03-design.spec.json` / `SkillDesignSpecSchema`. `design` và `optimize` đi qua `SkillAuthor`, không qua `generateStructured`. Câu "không nhúng PAT vào URL lệnh `git`" cũng thừa, vì V1 không gọi `git`.
*   **Đề xuất:** Bỏ đi, hoặc ghi rõ ai tạo và ai đọc.

### 🟢 A-N2. Cấu hình mở rộng hơn mức cần

*   **Vị trí:** "#### 2."; mục 5.
*   **Trích:** "`scoring.triggerF1` | số trong [0,1] | `0.5` | —"
*   **Vấn đề:** Khoảng 28 khóa. Trọng số chỉnh được khi chưa có dữ liệu, nên điểm giữa các dự án không so được. Có 4 trần ngân sách.
*   **Đề xuất:** Cố định trọng số, chỉ cho chỉnh `passThreshold`. Giữ `maxAgentCalls` và `maxMinutes`. Để `plateauWindow`, `minDelta`, `holdoutRatio` và số case là hằng số.

### 🟢 A-N3. Phần kiến trúc tụt xuống chi tiết cài đặt và lặp thông tin

*   **Vị trí:** mục 2; mục 3; NFR.
*   **Trích:** "quét bằng `globby` với `gitignore: true`"; "`run-id` có dạng `YYYYMMDD-HHMMSS-<6 ký tự hex ngẫu nhiên>`"
*   **Vấn đề:** Tên thư viện, định dạng `run-id` và chi tiết khóa thuộc phần hiện thực. Mã thoát lặp ở 3 chỗ; `maxIterations` = 5 lặp ở 4 chỗ.
*   **Đề xuất:** Chuyển chi tiết xuống phần hiện thực; các chỗ khác chỉ trỏ về một nguồn.

### 🟢 A-N4. `SKILL_DESIGN.md` có sơ đồ Mermaid không gắn với nút thắt nào

*   **Vị trí:** G3; mục 4.
*   **Trích:** "Sinh `SKILL_DESIGN.md` (sơ đồ Mermaid, bảng vai trò và thời điểm nạp của từng file"
*   **Đề xuất:** V1 chỉ in cây file và danh sách link trong mô tả PR; để Mermaid cho V2.
*   **Ghi chú của người tổng hợp:** Ở vòng 5, tác giả đã chọn giữ file này.

--------------------------------------------------------------------------------

## Phần B — Reviewer tìm thỏa hiệp sai

### 🟡 B-1. Tập `holdout` quá nhỏ, nên cổng đạt gần như do một lần chấm quyết định

*   **Vị trí:** NFR → Performance & Token Economics; mục 5 → Vòng lặp; bảng cấu hình "#### 2.".
*   **Trích:** "khoảng 108 lượt nhánh có skill trên tập `optimization` (6 lần chấm × 18 case), 25 lượt nhánh không skill, 7 lượt chấm `holdout`"
*   **Thỏa hiệp sai:**
    *   Holdout mặc định có khoảng 3 case dương, 3 case âm và 1 case `quality`, nên `QualityWinRate` chỉ có thể là 0, 0.5 hoặc 1.
    *   Hòa thì cần `TriggerF1 ≥ 0.9`; thắng thì chỉ cần `≥ 0.4`.
    *   Tập chạy 6 lần lại lớn, còn tập chạy 1 lần để làm cổng lại nhỏ.
*   **Đề xuất:**
    *   **Đảo tỉ lệ:** tập `optimization` khoảng 10 case × 6 vòng = 60 lượt; holdout khoảng 22 case × 1 = 22 lượt. Tổng ít hơn hiện nay mà cổng có gấp khoảng 3 lần dữ liệu.
    *   Có thể chấm holdout theo đợt, dừng sớm khi kết quả không thể lật nữa, và báo kèm khoảng tin cậy.
*   **Cái giá:** bộ sửa thấy ít lỗi hơn; kết quả `FAILED` xuất hiện thường hơn nhưng trung thực hơn; người duyệt phải đọc nhiều case hơn.

### 🟡 B-2. Bộ test và skill sinh từ cùng một bản phân tích, nên lỗi chung không đo được

*   **Vị trí:** CUJ 5; "#### 7." `test-gen.ts`; mục 4; Risks.
*   **Trích:** "hệ thống sinh bộ test từ chính nội dung skill (`analyze` → `test-gen`)"; "Từ `AnalysisIR`, gọi `LlmProvider` (prompt `test-gen`)"
*   **Thỏa hiệp sai:**
    *   Nếu `analyze` bỏ sót một quy tắc, không test nào kiểm quy tắc đó, và skill thiếu nó vẫn đạt.
    *   `rubric` và skill dễ dùng cùng cách diễn đạt, nên câu trả lời có skill "thắng" theo cấu trúc.
    *   Ở CUJ 5, eval đo độ tự nhất quán của skill nhiều hơn là độ hữu ích.
*   **Đề xuất:**
    *   `test-gen` đọc thẳng `01-sources/*.md`, không thấy `AnalysisIR` hay thư mục skill; có thể dùng model khác.
    *   Case trượt sinh từ nguồn gốc là tín hiệu "`analyze` có thể đã bỏ sót", nên ghi vào `optimize-report.md`.
    *   Với CUJ 5, `rubric` của case `quality` nên do người duyệt.
*   **Cái giá:** tốn token hơn; test có thể chạm phần ngoài phạm vi skill; thêm prompt phải bảo trì.

### 🟡 B-3. Mỗi vòng chạy lại mọi case có skill, dù case trigger chỉ phụ thuộc frontmatter

*   **Vị trí:** mục 5 → Baseline Cache; mục 4 → Phase 1 Discovery; NFR Performance; "Chạy tiếp (`resume`)".
*   **Trích:** "nên nhánh không skill chỉ chạy một lần cho cả vòng lặp tối ưu"; "Agent chỉ nạp YAML frontmatter (`name`, `description`)"
*   **Thỏa hiệp sai:** Vòng nào chỉ sửa thân `SKILL.md` thì không cần chạy lại 14 trên 18 case trigger. Chạy lại còn có hại: với `repeats` = 1, kết quả trigger dao động ngẫu nhiên, nên điều kiện "đi ngang" và việc chọn vòng bám theo nhiễu.
*   **Đề xuất:**
    *   Cache nhánh có skill theo hash nội dung: case trigger khóa theo hash frontmatter; case quality khóa theo hash toàn thư mục skill.
    *   Tách bộ sửa làm hai lượt, một sửa `description`, một sửa phần thân.
    *   Lượt gọi tiết kiệm được dùng để tăng `repeats`.
*   **Cái giá:** giả định "kích hoạt chỉ phụ thuộc frontmatter" phải kiểm ở Phase 0; khóa cache phải gồm dấu vân tay môi trường; cache sẽ đóng băng nhiễu của mẫu đã lưu.

### 🟡 B-4. Hết hạn mức gói thuê bao bị coi là lỗi hạ tầng

*   **Vị trí:** NFR Performance; "Chạy tiếp (`resume`)".
*   **Trích:** "Nếu quá 10% số case lỗi hạ tầng thì lần chạy dừng với `ABORTED`."
*   **Thỏa hiệp sai:**
    *   Hết hạn mức là chuyện đoán trước được, nhưng `ABORTED` ở bước eval không resume được.
    *   Holdout chỉ có 7 case, nên 1 case lỗi đã là 14% và lần chạy bị `ABORTED`.
    *   Mỗi vòng có thể bỏ những case khác nhau, nhưng điểm của các vòng vẫn được đem ra so.
*   **Đề xuất:**
    *   Phân loại lỗi: lỗi mạng thì thử lại; hết hạn mức thì giảm tốc, lưu checkpoint và tạm dừng có thể resume; lỗi định dạng output thì dừng.
    *   Chỉ so điểm trên những case đã chạy xong ở cả hai vòng.
*   **Cái giá:** thêm trạng thái và mã thoát mới; thời gian chạy khó đoán; việc nhận ra lỗi hạn mức phụ thuộc định dạng output của CLI.

### 🟡 B-5. "Giữ phiên đăng nhập" và "môi trường đo sạch" bị coi là chỉ được chọn một

*   **Vị trí:** OQ4; mục 5 → Thư mục làm việc tạm; Risks.
*   **Trích:** "chọn giữa: (a) cảnh báo và chấp nhận sai lệch; (b) đổi `HOME` và đưa token qua biến môi trường."
*   **Thỏa hiệp sai:** Credential và cấu hình cùng nằm dưới `HOME`, nên tác giả chỉ thấy hai lựa chọn. Thêm nữa, 20 lượt case trigger ở nhánh không skill gần như luôn ra "không kích hoạt", nên không đóng góp gì.
*   **Đề xuất:**
    *   Tạo một "hồ sơ eval" riêng: thư mục cấu hình chỉ chứa credential, tạo một lần qua `doctor` (cần xác minh CLI có cho trỏ thư mục cấu hình qua biến môi trường không).
    *   Dùng 20 lượt nhánh không skill làm đầu dò môi trường bị nhiễm: ghi lại mọi lần tool `Skill` được gọi hoặc `SKILL.md` của skill khác được đọc, rồi gắn cờ vào `eval.report.json`.
*   **Cái giá:** phải đăng nhập thêm một lần; hồ sơ có thể bị trôi dần; đầu dò không bắt được ảnh hưởng ngầm của `CLAUDE.md`.

### 🟡 B-6. Cách ly bị coi là "container toàn phần hoặc không có gì"

*   **Vị trí:** NG6; Alternative G; mục 5 → HostExecGuard; "#### 13.".
*   **Trích:** "Đây là đồng ý có hiểu biết, không phải bảo vệ"; "Muốn cách ly thật phải đưa cả agent CLI vào container"
*   **Thỏa hiệp sai:** Bề mặt rủi ro có hai phần tách được: (i) tool đọc file của agent, (ii) tiến trình con do shell của agent chạy. Script do agent gọi dùng chung `HOME` thật.
*   **Đề xuất:**
    *   (i) Allowlist theo đường dẫn cho tool đọc file (cần xác minh CLI hỗ trợ).
    *   (ii) Mẫu shell chỉ cho phép gọi một shim của SkillBuilder. Shim chạy script với `HOME` tạm, env đã lọc, timeout, và sandbox cấp tiến trình của hệ điều hành nếu có.
*   **Cái giá:** cách chạy khi eval khác lúc dùng thật; Windows gần như không có sandbox cấp tiến trình; allowlist theo mẫu có thể bị lách bằng cách ghép lệnh.

### 🟡 B-7. Điểm do người publish tự khai, trong khi có thể gắn điểm với nội dung mà không cần CI

*   **Vị trí:** Risks; mục 6; "#### 3." `EvalReportSchema`.
*   **Trích:** "Điểm trong kho do máy người publish tự khai (không có CI)"; "`publish <run-id>` dùng được cho cả CUJ 5."
*   **Thỏa hiệp sai:** `EvalReportSchema` không có hash của skill hay bộ test, nên có thể đo bản A, sửa tay, rồi `publish` bản B.
*   **Đề xuất:**
    *   Ghi `skillDigest`, `suiteDigest`, `harnessVersion` vào `eval.report.json`; `publish` tính lại và từ chối nếu lệch.
    *   Lưu git blob SHA trong manifest, để đối chiếu không tốn thêm lời gọi API.
*   **Cái giá:** phải chuẩn hóa ký tự xuống dòng (CRLF) trước khi hash; hash không chặn được người cố tình làm giả báo cáo.

### 🟢 B-8. Xác nhận tác động chỉ có hai mức: hỏi mỗi lần, hoặc `--yes` bỏ qua tất cả

*   **Vị trí:** mục 5.
*   **Trích:** "Không có TTY thì dừng với mã `2`, trừ khi người dùng truyền `--yes`."
*   **Đề xuất:** Lưu phê duyệt theo hash danh sách tool và hash từng file `scripts/`; hash đổi thì bắt buộc hỏi lại; `--yes` chỉ áp dụng cho bề mặt đã duyệt.
*   **Cái giá:** thêm một kho phê duyệt cục bộ; vòng lặp bị ngắt nhiều hơn.

### 🟢 B-9. Đo va chạm giữa skill gần như không tốn thêm lượt gọi

*   **Vị trí:** mục 5.
*   **Trích:** "V1 chưa có test va chạm giữa các skill, nên precision đo được là cận trên."
*   **Đề xuất:** Thả vào thư mục tạm các skill "rỗng", chỉ có `name` và `description` của skill khác trong kho. Vì pha Discovery chỉ dùng frontmatter, việc này không tăng số lượt gọi.
*   **Cái giá:** eval phải truy cập kho; khóa cache phải gồm hash của bộ gây nhiễu.

### 🟢 B-10. Ước lượng token bằng "số ký tự / 4" không tự hiệu chỉnh

*   **Vị trí:** mục 3 → Ngân sách ngữ cảnh.
*   **Trích:** "Số token được ước lượng bằng số ký tự / 4."
*   **Đề xuất:** Tự hiệu chỉnh tỉ lệ từ `usage.inputTokens` đã ghi trong `metrics.json`; tiếng Việt và tiếng Nhật lệch nhiều so với tỉ lệ 4.

### 🟢 B-11. Giới hạn cố định chưa được ghi ra (không phải thỏa hiệp sai)

*   **Vị trí:** mục 3; NFR Security.
*   **Trích:** "`SecretRedactor` chạy bắt buộc trước khi gửi nội dung ingest lên LLM"
*   **Nhận xét:** Phiên `claude -p` đọc nguồn MCP nhận nguyên văn kết quả tool. Đây là giới hạn cố định của cách làm, vì lõi không có MCP client. Chỉ cần sửa lại câu khẳng định và thêm vào Risks (trùng A-M8).

### Điểm chung của B-3, B-4, B-7, B-8 (theo reviewer)

Thiết kế đã định danh kết quả theo hash nội dung ở baseline cache và registry cache, nhưng chưa áp dụng nhất quán. Nếu mọi kết quả (mỗi lượt gọi agent, mỗi phê duyệt, mỗi điểm eval) đều được khóa bằng hash của mọi đầu vào ảnh hưởng tới nó, thì resume và vòng lặp sẽ rẻ, phê duyệt có ý nghĩa, và điểm gắn đúng nội dung phát hành.

**Rủi ro chung:** khóa thiếu một đầu vào thì hệ thống trả kết quả cũ sai mà không báo.
