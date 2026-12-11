# Stage 7: Phản biện phần đặc tả — `SkillBuilderAgent`

*   **Tài liệu được review:** `docs/designs/skill-builder-agent.md`, chỉ phần đặc tả tính năng (dòng 1–295)
*   **Reviewer (chạy song song, mỗi reviewer một lượt):**
    *   Reviewer thiết kế (`egm-design`), theo chuẩn `feature-spec-standard` — mã nguồn **TK**
    *   Reviewer cấu trúc (`egm-structural`), theo chuẩn `feature-spec-standard` — mã nguồn **CT**
    *   Reviewer văn phong (`egm-style`), không có chuẩn riêng — mã nguồn **VP**
*   **Ngữ cảnh nền:** `concepts_brief.md` và 4 file trong `goldfish_context/` (bài Anthropic + 3 README)
*   **Ngày:** 2026-12-11
*   **Kết luận:** **Chưa đạt.**

| Reviewer | Chặn | Lớn | Nhỏ |
| :--- | ---: | ---: | ---: |
| Thiết kế (TK) | 3 | 19 | 9 |
| Cấu trúc (CT) | 0 | 5 | 10 |
| Văn phong (VP) | 0 | 23 | 33 |
| **Sau khi gộp trùng** | **3** | **25** | **30** |

Mức độ: 🔴 Chặn (phải sửa trước khi làm) · 🟡 Lớn · 🟢 Nhỏ.

**Đối chiếu với chuẩn đặc tả (theo reviewer thiết kế và cấu trúc):**

| Mục chuẩn yêu cầu | Tình trạng |
| :--- | :--- |
| Problem Statement | Có. Nhưng mục này có lẫn phần giải pháp (K7-N4). |
| Goals & Non-Goals | Có. Nhưng không có chỉ số thành công (K7-20). |
| Proposed Architecture | Có. Nhưng thiếu cổng gọi LLM và luồng eval trên CI (K7-2, K7-3, K7-8). |
| Alternatives Considered | Có 6 phương án. Nhưng thiếu các lựa chọn lớn, và lý do loại chỉ ghi "Rejected by author:" mà không có link (K7-21). |
| Risks & Mitigations | **Không có** (K7-4). |

Các phần cấu trúc đạt: không có heading nhảy cấp; danh sách thống nhất; khối code đóng đúng; sơ đồ ASCII không vỡ (các dòng đều 79 ký tự); link `../../concepts_brief.md` trỏ đúng file.

Những ý dựa trên hiểu biết riêng của reviewer, mà tài liệu đi kèm không xác nhận được, được ghi **(cần xác minh)**.

--------------------------------------------------------------------------------

## 🔴 Lỗi chặn

### K7-1. Ranh giới sandbox không khép kín

*   **Nguồn:** TK-B1, VP-M17, VP-M18; CT-M1 nêu làm ví dụ rủi ro. Trùng với Stage 5 (A-B1, B-1) và Stage 6 (C-7).
*   **Mục:** "### 5. Động cơ Eval (`promptfoo`), Tối ưu chống Overfit & Cách ly thực thi" → "Phân tầng Sandbox (`ExecutionRuntime`)"; "## Non-Functional Requirements" → Security.
*   **Trích:** "`--permission-mode dontAsk`"; "`--allow-all-tools`"; "(`--network=none`, `--read-only`, `--cap-drop=ALL`, giới hạn CPU/RAM/timeout)"; "kèm màn hình xác nhận danh sách lệnh"
*   **Vấn đề:**
    *   Khi eval, chính agent CLI chạy `scripts/` và test bằng tool Bash của nó. Tài liệu không nói tiến trình CLI nằm ở đâu. Nếu nằm trong container thì `--network=none` chặn lời gọi LLM. Nếu nằm trên host thì không có cơ chế nào chuyển lệnh của agent vào container.
    *   Tầng `procedural` chỉ là thư mục tạm cộng lọc biến môi trường. Đổi `HOME` không chặn được đường dẫn tuyệt đối (ví dụ `.ssh`). Một `SKILL.md` thuần chữ vẫn bảo agent chạy shell được. Gọi đây là "Sandbox" hay "cô lập" khiến người chọn `--mode procedural` tưởng được bảo vệ như Docker (VP-M17).
    *   Nhãn `procedural`/`scripted` do LLM gán ở bước `analyze` từ dữ liệu bán tin cậy. Như vậy ranh giới bảo mật do LLM quyết định, và prompt injection có thể kéo skill xuống tầng không có Docker.
    *   "Xác nhận danh sách lệnh" không làm được, vì lệnh do LLM quyết định lúc đang chạy.
    *   Hai adapter dùng hai mức quyền (`dontAsk` và `--allow-all-tools`). Nếu `dontAsk` từ chối tool chưa được cho phép trước (cần xác minh), Claude có thể không chạy được `scripts/`, và điểm `scripted` của hai target không so được.
*   **Đề xuất:** Vẽ rõ tiến trình nào (agent CLI, script, test, MCP) nằm trong ranh giới nào. Đặt cả agent runner vào sandbox, chỉ cho đi mạng tới endpoint LLM qua proxy allowlist, chỉ mount skill và fixture. Dùng cùng một allowlist tool cho hai CLI. Trên CI dùng sandbox cho mọi tầng. Đổi lời hứa thành "xác nhận danh sách file `scripts/`". Đổi tên tầng `procedural` thành "thư mục làm việc tạm (không phải sandbox)" và ghi rủi ro còn lại ngay chỗ mô tả cờ `--mode`.

### K7-2. Cổng CI ở CUJ 3 đo một hệ khác với hệ người dùng thật sự chạy

*   **Nguồn:** TK-B2, VP-M6. Trùng với Stage 5 (A-B2, B-4) và Stage 6 (C-4).
*   **Mục:** "### CUJ 3"; "### 5. …" → `AgentRunnerAdapter` cho Local & CI; "## Goals" (G5).
*   **Trích:** "gọi trực tiếp qua API key (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, hoặc `GITHUB_TOKEN` với GitHub Models) thông qua provider của `promptfoo`"
*   **Vấn đề:**
    *   Gọi model thẳng qua provider thì không có filesystem và không có tool đọc `SKILL.md`, và tài liệu không mô tả harness giả lập. Vì vậy trigger precision/recall và `trigger-trace.json` trên CI hoặc vô nghĩa, hoặc không tạo ra được.
    *   `OPENAI_API_KEY` và GitHub Models không phải Claude Code hay Copilot, nên target Copilot thực tế không bao giờ được chặn cổng.
    *   G5 nói "Headless API / Agent SDK", còn mục 5 chỉ nói provider của promptfoo.
    *   GitHub Models là dịch vụ của github.com; trên GHES có thể không có (cần xác minh).
    *   Chữ "nhất quán" ở G5 vì vậy chưa có cơ sở.
*   **Đề xuất:** Trên CI chạy chính các CLI bằng key/token (Claude Code chạy headless được với `ANTHROPIC_API_KEY`; cách xác thực `copilot` cần xác minh), hoặc dùng Claude Agent SDK có nạp skill từ filesystem. Nếu Copilot không chạy được trên CI thì ghi rõ "Copilot không được chặn cổng trên CI". Ghi harness vào `eval.report.json` và cấm so điểm giữa các harness khác nhau. Ghi rõ phần nào giống nhau giữa local và CI (cùng suite, cùng công thức, cùng mã thoát).

### K7-3. CI không có bộ test để chạy, vì bộ test nằm trong thư mục bị gitignore

*   **Nguồn:** TK-B3. Trùng với Stage 6 (C-10).
*   **Mục:** "### 2. Hợp đồng dữ liệu giữa 8 giai đoạn (Versioned Artifact Contracts)"; "### CUJ 2"; "### CUJ 3".
*   **Trích:** "thư mục `.skillbuilder/` mặc định nằm trong `.gitignore`"; "04-eval.suite.yaml          # Read-only trong pha optimize (opt + holdout)"; "GitHub Actions chạy `skillbuilder eval --ci`"
*   **Vấn đề:** Bộ test chỉ được lưu ở `.skillbuilder/runs/<run-id>/`, và thư mục này không được commit. Điều này áp dụng cả với test thật QC nộp vào holdout ở CUJ 2. Hệ quả: CI ở CUJ 3 không có đầu vào, đồng đội không dùng lại được bộ test, baseline cache cũng mất trên CI. Với PR sửa skill bằng tay hoặc skill đưa vào bằng `import`, không có bộ test, nên hành vi của CI không được định nghĩa. Ngược lại, nếu commit bộ test ngay cạnh skill thì holdout lộ ra cho các lần optimize sau.
*   **Đề xuất:** Định nghĩa chỗ lưu bền vững cho bộ test của từng skill. Tách holdout sang chỗ bộ tối ưu không đọc được (nhánh/repo được bảo vệ, hoặc secret của CI). Thiếu bộ test thì CI trả mã `2`. Dùng cache của Actions cho baseline.

--------------------------------------------------------------------------------

## 🟡 Lỗi lớn

### Thiếu mục bắt buộc và tiêu chí đo

**K7-4. Thiếu mục "Risks & Mitigations"** — Nguồn: TK-M17, CT-M1.
*   **Mục:** cả phần đặc tả. Nội dung rủi ro chỉ nằm rải rác ở NFR, "### 3." và "### 5.".
*   **Trích (chuẩn):** "**Risks & Mitigations**: Identified security, scalability, or complexity risks."
*   **Rủi ro chưa được nêu:** tự chạy `./.mcp.json` của repo lạ; tầng `procedural` chạy trên host; `SecretRedactor` theo "regex + entropy" có thể bỏ sót; điểm do LLM chấm dao động, làm mã `1` trên CI chặn merge sai; cờ và định dạng JSON của `claude`/`copilot` đổi theo phiên bản làm parser gãy; model alias bị đổi làm điểm trôi; MCP server timeout hoặc hết hạn đăng nhập giữa chừng; giới hạn của GHES; giới hạn quy mô registry; phụ thuộc một eval engine. README promptfoo ghi "Promptfoo is now part of OpenAI", nên cần pin phiên bản và kiểm tra telemetry khi xử lý dữ liệu nội bộ.
*   **Đề xuất:** Thêm mục `## Risks & Mitigations` dạng bảng: rủi ro → ảnh hưởng → biện pháp → rủi ro còn lại. Khai báo dải phiên bản CLI được hỗ trợ và cho `doctor` kiểm tra. Viết contract test cho parser sự kiện.

**K7-20. Goals không có chỉ số thành công** — Nguồn: TK-M18, VP-M4.
*   **Mục:** "## Goals".
*   **Trích:** "**G4 — Kiểm thử thống nhất & vòng lặp tối ưu an toàn:**"
*   **Vấn đề:** G1–G6 chỉ liệt kê tính năng. Vấn đề 1 nói "tốn thời gian" nhưng không có mục tiêu về thời gian; vấn đề 2 không có ngưỡng; vấn đề 5 không có tiêu chí. Tiêu đề goal dùng tính từ không đo được: "thống nhất", "an toàn", "nhất quán", "trực quan".
*   **Đề xuất:** Thêm 3–5 chỉ số có số mục tiêu, gắn với 5 nút thắt. Ví dụ: "mọi skill phát hành có `eval.report.json` với Trigger F1 ≥ ngưỡng", "từ tài liệu đến PR ≤ N giờ", tỷ lệ rollback, chi phí mỗi skill.

### Điểm số và chống overfit

**K7-5. Công thức điểm và ngưỡng chưa đủ để ra quyết định** — Nguồn: TK-M7, CT-M4, VP-M20, VP-M9, VP-M16.
*   **Mục:** "### 5. …" → "Công thức điểm mặc định"; "## Open Questions" (OQ3).
*   **Trích:** "`Score = 0.50 * TriggerF1 + 0.50 * QualityDeltaVsBaseline`"; "không tăng quá `epsilon` (0.02) trong 2 vòng liên tiếp"; "**OQ3 — Ngưỡng điểm chấp nhận mặc định cho từng loại dự án:**"
*   **Vấn đề:**
    *   `QualityDeltaVsBaseline` không được định nghĩa: đo bằng gì, thang nào, có âm không, chuẩn hóa ra sao để cộng với F1 trong khoảng [0,1].
    *   Mục 5 mang tên `promptfoo` nhưng không nói `eval.suite.yaml` được chuyển thành cấu hình promptfoo thế nào, hay runner gắn vào promptfoo ra sao (CT-M4).
    *   Không có thiết kế thống kê: số lần chạy lặp mỗi test, cỡ bộ test tối thiểu, độ lệch. Nhiễu của LLM có thể vượt 0.02, gây dừng sớm hoặc rollback vì nhiễu.
    *   Khóa cache baseline thiếu tham số sampling, phiên bản CLI/system prompt và bộ skill đồng hành.
    *   OQ3 không phải câu hỏi; "loại dự án" chưa định nghĩa (công thức chia theo loại skill). Phần đặc tả không có ngưỡng mặc định nào, trong khi CUJ 1 và mã `1` cần nó.
    *   "ghi nhận chính xác skill nào được kích hoạt" không có dẫn chứng rằng output `stream-json` báo việc kích hoạt (VP-M16).
*   **Đề xuất:** Định nghĩa thang đo cho từng thành phần. Chạy lặp k lần, tổng hợp bằng trung bình kèm khoảng tin cậy. Gắn `epsilon` với độ lệch đo được. Viết OQ3 thành câu hỏi cụ thể và ghi ngưỡng tạm thời ngay trong đặc tả. Viết "suy ra skill được kích hoạt từ sự kiện [tên sự kiện]".

**K7-6. Holdout bị rò qua việc chọn vòng; mặc định mọi test do AI sinh** — Nguồn: TK-M6, VP-M19. Trùng với Stage 5 (B-5).
*   **Mục:** "### 5. …" → "Vòng lặp tối ưu chống Overfit (`OptimizeController`)", "Circuit Breakers mặc định"; "## Goals" (G4).
*   **Trích:** "ẩn hoàn toàn khỏi bộ sửa"; "dừng ngay và rollback về vòng tốt nhất nếu điểm `holdout` giảm"
*   **Vấn đề:** Điểm holdout được đọc mỗi vòng để dừng và chọn vòng, nên holdout thực chất là tập kiểm định và điểm cuối không còn khách quan; `--unlimited` làm rò càng nhiều. "Vòng tốt nhất" chưa định nghĩa theo tập nào. Ở đường mặc định (không `--hitl-review`), mọi test do cùng hệ thống sinh từ cùng tài liệu, đúng rủi ro brief đã cảnh báo. "Chỉ đọc" không có nghĩa là "không đọc được": bộ sửa là agent có quyền đọc file. Chưa có chốt chặn cho việc nhồi từ khóa vào `description`.
*   **Đề xuất:** Chia 3 tập: tối ưu, kiểm định (để dừng/chọn vòng), test cuối (chạy một lần). Để holdout ở file bộ sửa không truy cập được. Bắt buộc tối thiểu N test do người viết hoặc duyệt trước `publish`, hoặc gắn nhãn "chỉ có test AI sinh".

**K7-14. Chưa rõ bộ tối ưu được sửa những file nào** — Nguồn: TK-M14. Trùng với Stage 6 (C-13).
*   **Mục:** "### CUJ 1"; "### 2. …"; "### 5. …".
*   **Trích:** "vòng lặp `optimize` tự sửa `SKILL.md` tối đa 5 vòng"; "Unified diff thay đổi SKILL.md ở vòng này"
*   **Vấn đề:** Nếu chỉ sửa `SKILL.md` thì 30% điểm `UnitTestPassRate` của skill `scripted` không cải thiện được, vòng lặp sẽ đi ngang. Nếu được sửa cả `scripts/` (như brief viết) thì mỗi vòng sinh mã mới chưa ai duyệt.
*   **Đề xuất:** Ghi rõ tập file bộ tối ưu được sửa; diff và trace bao trọn tập đó; PR đánh dấu phần mã mới.

**K7-7. Máy trạng thái và mã thoát không khớp** — Nguồn: TK-M13, VP-M10, CT-N10. Trùng với Stage 5 (B-10) và Stage 6 (C-2).
*   **Mục:** "### 2. …" → "Hỗ trợ Resume & HITL"; "### 5. …"; "## Non-Functional Requirements"; "### CUJ 2".
*   **Trích:** "Khi dừng ở bước `test-gen` (do cờ `--hitl-review` hoặc vòng `optimize` gặp điểm đi ngang), … thoát với mã `4`."; "`3` (chạm trần vòng lặp/chi phí/timeout)"
*   **Vấn đề:** Đi ngang là một circuit breaker nhưng trả `4`, còn chạm trần trả `3`. `optimize` chạy sau `test-gen`, vậy mà khi optimize đi ngang lại "dừng ở bước `test-gen`". Holdout giảm dẫn tới rollback, và hết vòng mà vẫn dưới ngưỡng: cả hai không có trạng thái hay mã thoát. Sau khi người dùng sửa bộ test, chưa nói điểm cũ và baseline cũ còn hợp lệ không.
*   **Đề xuất:** Thêm một bảng: trạng thái → sự kiện → trạng thái tiếp → mã thoát, dùng đúng bảng đó ở CUJ 2, mục 2 và NFR. Nêu rõ `resume` giữ hay đặt lại bộ đếm vòng và ngân sách. Hủy điểm cũ khi hash bộ test đổi.

### Cổng LLM, chi phí, an toàn cổng CI

**K7-8. Không có cổng gọi LLM cho các bước sinh nội dung và chấm điểm** — Nguồn: TK-M5, VP-M23 (phần base URL). Trùng với Stage 5 (A-M8) và Stage 6 (C-9).
*   **Mục:** "### 1. Kiến trúc tổng thể & Ranh giới Module" (sơ đồ); "## Non-Functional Requirements".
*   **Trích:** "Adapters Layer (src/adapters/)" — sơ đồ chỉ có Ingest, Eval & Runners, Package & Registry; "custom LLM base URL cho Azure OpenAI / Bedrock / Vertex / private gateway"
*   **Vấn đề:** Không nói `analyze`, `design`, `test-gen`, `optimize` và bước chấm dùng model nào, qua API key hay seat CLI, ai trả tiền, dữ liệu nội bộ gửi đi đâu. CUJ 1 chỉ giả định CLI đã đăng nhập. Một họ model vừa sinh skill, vừa sinh test, vừa chấm nên dễ thiên lệch. Base URL tùy chỉnh chỉ xuất hiện ở NFR.
*   **Đề xuất:** Thêm cổng `LlmProvider` (model, endpoint, credential, giới hạn) vào sơ đồ. Cho phép model chấm khác model sinh.

**K7-16. Chi phí và hạn mức: không có ước tính, con số chưa có căn cứ** — Nguồn: TK-M8, VP-M22. Trùng với Stage 5 (A-N2, B-6).
*   **Mục:** "## Non-Functional Requirements" → "Performance & Token Economics".
*   **Trích:** "giúp giảm ~40–50% chi phí token ở các vòng lặp tối ưu từ vòng 2 trở đi"; "hỗ trợ trần `maxCostUsd` / `maxTokens`"
*   **Vấn đề:** Không có ước tính token, tiền hay thời gian cho một lần build (brief từng nêu "200k–1M+ token/vòng" nhưng đặc tả bỏ mất). "~40–50%" không có cách tính. Trần chi phí chỉ được "hỗ trợ", không có giá trị mặc định. Bỏ qua hạn mức seat, premium request của Copilot (cần xác minh), rate limit GitHub Models, chính sách retry/429, timeout job CI. Nếu `resume` đặt lại bộ đếm thì chạy `resume` lặp lại sẽ vượt được giới hạn.
*   **Đề xuất:** Thêm bảng ước tính cho một skill cỡ điển hình. Đặt `maxCostUsd` mặc định. Tính ngân sách cộng dồn theo `run-id`. Nêu mức chạy song song và chính sách retry. Hoặc ghi công thức tiết kiệm, hoặc bỏ con số.

**K7-17. Chính PR có thể hạ chuẩn của cổng CI** — Nguồn: TK-M9.
*   **Mục:** "## Open Questions" (OQ3); "## Non-Goals" (NG4); "### 5. …".
*   **Trích:** "được thiết kế cấu hình linh hoạt trong `skillbuilder.config.json`"
*   **Vấn đề:** Nếu CI đọc config và bộ test từ nhánh PR, người mở PR có thể hạ ngưỡng, đổi trọng số, xóa test khó, hoặc bật unlimited để đốt ngân sách CI.
*   **Đề xuất:** Ở `--ci`, đọc config cổng và holdout từ nhánh gốc hoặc từ đường dẫn có CODEOWNERS. Cấm `--unlimited` khi `--ci`.

**K7-18. "Chặn prompt injection" là khẳng định không có căn cứ; mã độc đi theo skill tới cả team** — Nguồn: TK-M10, VP-M21. Trùng với Stage 5 (ghi chú ngoài phạm vi) và Stage 6 (C-12).
*   **Mục:** "## Non-Functional Requirements" → Security & Privacy; "### CUJ 3".
*   **Trích:** "Chặn prompt injection gián tiếp bằng cách tách tầng dữ liệu nguồn khỏi lệnh hệ thống"
*   **Vấn đề:** Tách dữ liệu khỏi chỉ dẫn chỉ giảm rủi ro, không chặn được. Nội dung độc từ Confluence/Notion/Backlog có thể vào `SKILL.md`/`scripts/`, qua PR, rồi được cả team cài và chạy với quyền đầy đủ. Bài Anthropic cảnh báo đúng rủi ro này ("direct Claude to exfiltrate data"). Cơ chế "tách tầng" không được mô tả ở Technical Plan.
*   **Đề xuất:** Đổi "chặn" thành "giảm thiểu" và nêu cơ chế cụ thể. Quét trước khi publish (lệnh mạng, URL lạ, đường dẫn nhạy cảm). Bắt buộc người duyệt khi `scripts/` đổi (CODEOWNERS). Ghi nguồn gốc dữ liệu vào package manifest. Nêu review PR là lớp kiểm soát còn lại.

### Clean room, Docker, nguồn lớn

**K7-26. Clean room bằng `HOME` tạm dễ gãy và mâu thuẫn với test va chạm** — Nguồn: TK-M2. Trùng với Stage 5 (B-3) và Stage 6 (C-5, C-6).
*   **Mục:** "### 5. …" → "Cô lập môi trường sạch (Clean-Room Isolation)"; "### 4. …".
*   **Trích:** "với biến `HOME` / `XDG_CONFIG_HOME` cô lập (chỉ mount đúng skill đang kiểm thử, …"; "cross-skill collision tests"
*   **Vấn đề:** CLI lưu đăng nhập trong home hoặc keychain; đổi `HOME` có thể làm mất đăng nhập mà CUJ 1 cần. Trên Windows, thư mục home lấy từ `USERPROFILE`. Cấu hình cấp hệ thống/doanh nghiệp không nằm dưới HOME nên vẫn bị kế thừa (cần xác minh). "Chỉ mount đúng skill" đi ngược với test va chạm và với bối cảnh "hàng chục skill": precision đo với một skill sẽ lạc quan hơn thực tế. "tái lập được giữa các máy" bỏ qua tính ngẫu nhiên của model.
*   **Đề xuất:** Thử nghiệm nhỏ để xác minh cơ chế cấu hình và credential của từng CLI trên 3 hệ điều hành. Định nghĩa bộ "skill đồng hành" (bản chụp registry) để mount khi test va chạm. Hạ lời hứa thành "tái lập trong khoảng sai số".

**K7-15. Docker sandbox thiếu đặc tả để chạy được test thật** — Nguồn: TK-M15.
*   **Mục:** "### 5. …" → "Phân tầng Sandbox".
*   **Trích:** "`--network=none`, `--read-only`, `--cap-drop=ALL`"
*   **Vấn đề:** Không nói image nào, toolchain gì cho dự án Java/.NET/Python. `--network=none` chặn cài dependency; `--read-only` chặn ghi file build nếu không có vùng ghi. Không nhắc giấy phép Docker Desktop doanh nghiệp, yêu cầu WSL2 trên Windows, runner self-hosted của GHES có thể không có Docker (khi đó fail closed sẽ chặn mọi PR `scripted`).
*   **Đề xuất:** Image mặc định, cho thay bằng Dockerfile/devcontainer của dự án. Cài dependency lúc build image (có mạng), chạy test không mạng. Thêm vùng ghi tmpfs. Nêu yêu cầu đối với runner.

**K7-19. Nguồn lớn (cả repo) bị cắt mà không có chiến lược** — Nguồn: TK-M16.
*   **Mục:** "### 3. …" → Cổng làm sạch; "### CUJ 2".
*   **Trích:** "bộ cắt chunk có giới hạn token theo nguồn để tránh tràn context window"; "`--source ./repo`"
*   **Vấn đề:** Không nói khi vượt trần thì giữ phần nào, có tóm tắt nhiều tầng không, có báo phần bị bỏ không. Skill sinh ra có thể thiếu quy tắc quan trọng mà không ai biết.
*   **Đề xuất:** Định nghĩa chiến lược chọn/tóm tắt; ghi phần bị bỏ vào `01-sources.bundle.json` và in ra terminal; nêu giới hạn quy mô V1.

### MCP và nguồn dữ liệu

**K7-9. Tự động nạp MCP/CLI dựa trên giả định chưa được chứng minh** — Nguồn: TK-M3, VP-M5, VP-N19. Trùng với Stage 5 (A-M4) và Stage 6 (C-8).
*   **Mục:** "### 3. Tầng Ingest thuần TypeScript & Tự động nạp MCP/CLI trên máy local"; "## Goals" (G2); "## Non-Goals" (NG3); "### CUJ 1".
*   **Trích:** "Claude Code / Claude Desktop: `~/.claude.json`, `~/.claude/settings.json`"; "`--source mcp://notion/page-123`"; "tự động nạp các MCP server hoặc CLI đã cài đặt trên máy local"
*   **Vấn đề:** MCP server từ xa dùng OAuth giữ token trong kho bí mật của host, công cụ khác không đọc được, nên muốn dùng phải tự làm OAuth, trái NG3 (cần xác minh cho từng server). VS Code `mcp.json` có biến `${input:...}` cần hỏi người dùng. Claude Desktop dùng `claude_desktop_config.json` chứ không phải `~/.claude.json` (cần xác minh). `mcp://<server>/<id>` gọi tool nào, tham số gì, phân trang ra sao thì chưa định nghĩa, nên mỗi server cần mã ánh xạ riêng, tức connector đặc thù mà Alternative C đã loại. Phần "CLI" (`gh`, Backlog CLI…) không có cơ chế phát hiện hay chuyển đổi nào; `LocalCliAdapter` chỉ có trong sơ đồ.
*   **Đề xuất:** Liệt kê server mục tiêu của V1 kèm transport, kiểu auth, tool sẽ gọi. Đặc tả cú pháp URI `mcp://` và lớp ánh xạ. Tuyên bố V1 có hỗ trợ server OAuth hay không. Thêm cơ chế cho CLI, hoặc bỏ chữ "CLI" ở G2, mục 3, Alt C, Alt F.

**K7-10. Tự khởi chạy MCP từ `./.mcp.json` là chạy lệnh mà không ai duyệt** — Nguồn: TK-M4. Trùng với Stage 5 (B-2).
*   **Mục:** "### 3. …"; "### Alternative F: …".
*   **Trích:** "1.  Project-level: `./.mcp.json`"; "nguồn có độ ưu tiên cao hơn thắng"
*   **Vấn đề:** MCP stdio là chạy một lệnh tùy ý ghi trong file cấu hình, và file của project có ưu tiên cao nhất. Một repo clone về hoặc một nhánh PR có thể chạy lệnh bất kỳ trên máy dev, hoặc che server cùng tên mà người dùng tin để bơm nội dung độc vào ingest. Alternative F chỉ nêu lợi ích "giảm ma sát".
*   **Đề xuất:** Allowlist do người dùng xác nhận một lần; không tự chạy server của project khi chưa duyệt; trùng tên thì báo lỗi; trên CI chỉ đọc `SKILLBUILDER_MCP_CONFIG`.

### Đóng gói, phát hành, registry

**K7-11. Luồng publish/registry/rollback chưa rõ ai làm và làm khi nào** — Nguồn: TK-M11, VP-M11, VP-M12, CT-N7, VP-N16. Trùng với Stage 5 (A-M3, B-7) và Stage 6 (C-11, C-N1).
*   **Mục:** "### CUJ 3"; "### CUJ 4"; "### 6. Đóng gói đa nền tảng, Quản trị GitHub Enterprise & CLI Dashboard"; "### Additional Resources".
*   **Trích:** "Khi PR được duyệt và merge, hệ thống tạo SemVer tag, cập nhật `skills-registry.json`"; "lịch sử thay đổi chỉ với `O(1)` lời gọi GitHub API"; "GitHub CLI ≥ v2.90 documentation"
*   **Vấn đề:** Sau merge thì CLI đã thoát, cần workflow chạy sau merge; nếu workflow đó sửa `skills-registry.json` thì phải push thẳng vào nhánh chính hoặc mở thêm PR, mâu thuẫn với "không push thẳng vào nhánh chính". Mọi PR publish song song sửa cùng một file. Chưa có quy ước tên tag khi một repo chứa nhiều skill. Rollback chưa rõ phiên bản mới mang số gì và có qua lại cổng eval không. `O(1)` là ký hiệu độ phức tạp, không phải số lần gọi, và file chỉ mục không lưu lịch sử. 5.000 req/giờ là của github.com; trên GHES do admin đặt. Layout tương thích `gh skill` chưa được đặc tả và nguồn không có link; "đảm bảo", "đầy đủ" là khẳng định chưa kiểm chứng.
*   **Đề xuất:** Vẽ luồng PR → cổng → merge → workflow sau merge tạo tag. Sinh registry tự động từ tag, hoặc dùng manifest cho mỗi skill. Đặt quy ước tag. Coi rollback là bản vá mới mang nội dung cũ. Viết "1 request có điều kiện (`If-None-Match`), nhận 304 khi không đổi". Thêm link và layout cụ thể của `gh skill`, phiên bản `gh` và GHES đã/ sẽ thử.

**K7-12. Eval chạy trước đóng gói, nên bản phát hành chưa từng được chấm** — Nguồn: TK-M1. Trùng với Stage 5 (B-8).
*   **Mục:** "## Overview"; "### 6. …" → `Packager`.
*   **Trích:** "`... eval → optimize → package → registry & dashboard`"; "phát cảnh báo tường minh nếu skill dùng trường không được Copilot hỗ trợ"
*   **Vấn đề:** `package` biến đổi frontmatter theo target, nên bản gửi người dùng khác bản đã chấm. Không có quy tắc khi skill đạt trên Claude nhưng trượt trên Copilot.
*   **Đề xuất:** Đóng gói theo từng target trước, rồi eval từng gói; chặn cổng và báo cáo theo từng target.

**K7-13. Xuất cùng skill vào hai thư mục có thể làm Copilot thấy skill hai lần** — Nguồn: TK-M12. Trùng với Stage 5 (A-M9).
*   **Mục:** "### CUJ 3"; "### 6. …".
*   **Trích:** "đồng bộ vào `.claude/skills/` và `.github/skills/`"
*   **Vấn đề:** Brief nói Copilot "hỗ trợ đọc `.claude/skills/`". Có cả hai thư mục thì Copilot có thể nạp trùng, gây va chạm trigger, đúng chỉ số đang tối ưu. Hai bản copy dễ lệch nhau.
*   **Đề xuất:** Xác minh quy tắc nạp skill của Copilot. Chỉ xuất bản thứ hai khi frontmatter thật sự phải khác. Đưa phương án "một bản" vào Alternatives.

### Cấu trúc tài liệu, phạm vi, phương án

**K7-21. Alternatives thiếu lựa chọn lớn; lý do loại một chiều; gán cho người mà không có link** — Nguồn: TK-M19, CT-M2, TK-N2, CT-N5, CT-N6, VP-M14.
*   **Mục:** "## Alternatives Considered" (A–F); "## Open Questions".
*   **Trích:** "Rejected by author:"; "Đã giải quyết OQ1 & OQ2 cùng tác giả"; "ép mọi máy dev Windows/macOS và CI runner phải quản lý song song hai môi trường Node.js + Python"; "để đạt cùng độ tách biệt kiến trúc với chi phí vận hành thấp hơn ở V1"
*   **Vấn đề:**
    *   Chuẩn ghi "must not attribute a rejection to a maintainer without linking their issue, discussion, or PR". Cả 6 lý do loại đều ghi "Rejected by author:".
    *   Chưa xét: chạy chính các CLI trên CI bằng key (giải K7-2); phân phối qua Claude Code plugin marketplace (README `anthropics/skills` có `/plugin marketplace add`); công nghệ sandbox khác ngoài Docker; một bản skill cho cả hai target; validator `skills-ref`/`skills-ref-ts` và `vercel-labs/skills` mà brief có nêu.
    *   A/B bị loại vì "không ép cài Python", nhưng Docker vốn đã bắt buộc cho `scripted`; chạy `skill-creator` trong container là phương án trung gian chưa được cân. F chỉ nêu lợi. Alt E dựa trên so sánh chưa đúng: luật ESLint tắt được bằng `eslint-disable`, nên không "cùng độ tách biệt" với ranh giới package.
    *   Alternative D gộp hai phương án độc lập (vận chuyển Git và eval).
*   **Đề xuất:** Bỏ phần gán cho người, hoặc link tới mục "Key Decisions" trong `concepts_brief.md`. Bổ sung các phương án trên kèm lý do kỹ thuật. Tách D thành hai mục. Cân phương án lai cho F: `doctor` đọc cấu hình host một lần, người dùng duyệt, rồi ghi ra file riêng. Ghi Alt E là đánh đổi: chấp nhận ranh giới yếu hơn để cấu hình đơn giản hơn.

**K7-22. Mục "Hợp đồng dữ liệu giữa 8 giai đoạn" không phủ đủ 8 giai đoạn** — Nguồn: CT-M3. Trùng với Stage 6 (C-1, C-N4).
*   **Mục:** "### 2. Hợp đồng dữ liệu giữa 8 giai đoạn (Versioned Artifact Contracts)".
*   **Trích:** cây thư mục đi từ "04-eval.suite.yaml" nhảy thẳng sang "07-package.manifest.json".
*   **Vấn đề:** Không có artifact `05-`, `06-`, `08-`. Không ghi giai đoạn nào đọc và ghi file nào (brief có bảng Input/Output, đặc tả bỏ mất). Không thấy chỗ chứa thư mục skill đang được tạo. Thiếu `metrics.json` (NFR có nhắc) và file lịch sử tối ưu.
*   **Đề xuất:** Thêm bảng giai đoạn → input → output → tên schema, và sửa cây thư mục cho khớp.

**K7-23. Lệnh `skillbuilder import` chỉ xuất hiện trong NFR** — Nguồn: CT-M5, VP-M23, TK-N4. Trùng với Stage 6 (C-14).
*   **Mục:** "## Non-Functional Requirements" → "Rollout, Backward Compatibility & Rollback".
*   **Trích:** "Hỗ trợ lệnh `skillbuilder import <path>` để tiếp nhận các skill viết tay sẵn có trong repo doanh nghiệp"
*   **Vấn đề:** Không có trong Goals, danh sách lệnh ở sơ đồ, hay CUJ nào. Chưa rõ skill import vào lấy bộ test ở đâu. Người đọc không biết V1 có làm tính năng này không.
*   **Đề xuất:** Đưa vào Goals, danh sách lệnh và một CUJ, hoặc chuyển sang Future Improvements. (Stage 5 A-M1 đề xuất ngược lại: đưa việc đo skill viết tay lên làm bậc đầu tiên của V1.)

**K7-27. NG4 lẫn yêu cầu vào non-goal** — Nguồn: VP-M7.
*   **Mục:** "## Non-Goals" (NG4).
*   **Trích:** "chạy mã không sandbox trên CI theo mặc định"; "Cấm bỏ qua cơ chế cách ly khi thực thi mã do AI sinh trên GitHub Actions"
*   **Vấn đề:** Tiêu đề có "theo mặc định" (tức vẫn bật được), thân bài lại "Cấm". "chạy không giới hạn" không rõ là vòng lặp hay sandbox.
*   **Đề xuất:** Chuyển quy định cấm sang NFR Security. NG4 chỉ giữ: không hỗ trợ chạy mã AI sinh ngoài sandbox trên CI; vòng lặp không giới hạn chỉ bật bằng `--unlimited` hoặc config.

**K7-28. Adapter OCR có trong V1 hay là việc sau?** — Nguồn: VP-M8, CT-N9 (một phần).
*   **Mục:** "## Non-Goals" (NG5); "### 3. …"; "### Alternative B"; "### Future Improvements".
*   **Trích:** "được để mở qua adapter tùy chọn (`markitdown`/`docling`) ngoài lõi"; "Bổ sung adapter ngoài cho `docling` hoặc dịch vụ OCR"
*   **Vấn đề:** Ba chỗ viết như thể adapter đã có; Future Improvements viết như việc sẽ làm. Alt B tự nói `markitdown` không có OCR nhưng lại giữ nó "cho các PDF scan".
*   **Đề xuất:** Một câu duy nhất: "V1 không có adapter OCR; gặp PDF không có lớp text thì [cảnh báo và bỏ file / thoát mã `2`]".

### Tên gọi và khẳng định quá mức

**K7-24. Cùng một thứ có nhiều tên** — Nguồn: VP-M2, VP-M13, CT-N2, CT-N3, TK-N3. Trùng với Stage 6 (C-1, C-N2, C-N3).
*   **Mục:** "## Overview"; "## Goals"; "### 1." (sơ đồ); "### 2."; "### 5."; "### CUJ 2".
*   **Trích:** "HeadlessApiRunner" (sơ đồ) và "`HeadlessApiAdapter`" (mục 5, CUJ 3); "hỗ trợ khôi phục (`--resume <run-id>`)" và "`skillbuilder resume <run-id> --from eval`"
*   **Chỗ lệch:** giai đoạn 8 có ba tên ("`registry & dashboard`", "`package`/`publish`", "[8.registry/query]"); resume vừa là cờ vừa là lệnh con; "DockerSandbox"/`ExecutionRuntime`; "GitHubRegistry"/`GitHubRegistryAdapter`; "Local TS Parsers"/`LocalFileIngestor`; "McpClientAdapter"/"LocalCliAdapter" và `SourceConnector` (chỉ có ở Alt C); `PromptfooAdapter`, `Scorer` chỉ có trong sơ đồ; `OptimizeController`, `Packager`, `AgentRunnerAdapter` chỉ có trong văn bản; tên chỉ số ở OQ3 khác ở mục 5; `eval.suite.yaml` và `04-eval.suite.yaml`; "`v1.4.0`" và "@1.3.0".
*   **Đề xuất:** Lập một bảng tên định danh và sửa mọi chỗ theo bảng đó.

**K7-25. Khẳng định mạnh hơn bằng chứng** — Nguồn: VP-M1, VP-M3, VP-M14, VP-M15, VP-M16.
*   **Mục:** "## Overview"; "## The Problem" (mục 2); "### 1."; "### 4."; "### 5.".
*   **Trích và vấn đề:**
    *   "(100% Node.js runtime ở V1)": V1 còn cần Docker, `gh`, `claude`/`copilot`. Câu đúng đã có ở G1: "không yêu cầu Python runtime".
    *   "Hầu hết skill được đưa vào sử dụng dựa trên kiểm tra cảm tính vài prompt mẫu.": không có số liệu, dù đây là lý do chính để xây phần eval. "hai chỉ số cốt lõi" nhưng mục 5 dùng ba thành phần.
    *   "Ranh giới phụ thuộc được ép cứng bằng ESLint … `src/core` tuyệt đối không import": luật ESLint tắt được, chỉ có hiệu lực khi CI chặn merge; `src/core` vẫn dùng Zod.
    *   "Bước `analyze` gán nhãn minh bạch dựa trên tiêu chí xác định (ví dụ:": chỉ có ví dụ, không có bộ luật đầy đủ, trong khi nhãn này quyết định có dùng Docker hay không.
    *   "nhằm đảm bảo chỉ số trigger precision tái lập được giữa các máy": cô lập cấu hình không loại được nhiễu của model và khác biệt phiên bản CLI.
*   **Đề xuất:** Viết lại cho khớp bằng chứng: "lõi chạy trên Node.js ≥ 20, không cần Python; phụ thuộc ngoài: Docker, `gh`, `claude`/`copilot`"; thêm số liệu hoặc thu hẹp thành "ở team hiện tại"; "được kiểm tra bằng ESLint, CI chặn merge khi vi phạm" kèm danh sách package được phép; liệt kê đủ luật gán nhãn hoặc ghi rõ nhãn do LLM gán, kèm nhãn mặc định khi không chắc; "giảm khác biệt do cấu hình cá nhân" kèm số lần chạy lặp.

--------------------------------------------------------------------------------

## 🟢 Lỗi nhỏ

### Từ reviewer cấu trúc và thiết kế

*   **K7-N1.** "### Additional Resources" và "### Future Improvements" đứng dưới "## Alternatives Considered", nên trong mục lục "Future Improvements" trông như một phương án bị loại. Nâng lên H2. (CT-N1)
*   **K7-N2.** "*(Đã giải quyết OQ1 & OQ2 cùng tác giả: …)*": người đọc không biết OQ1/OQ2 hỏi gì. Lựa chọn TUI "`ink` hoặc `blessed`" chưa chốt nên chuyển vào Open Questions. (CT-N4, TK-N1, VP-N12, VP-N26)
*   **K7-N3.** Thiếu link: "GitHub CLI ≥ v2.90 documentation"; `openskills`/`agent-skills-eval` không ghi tên repo (brief có `numman-ali/openskills`, `darkrishabh/agent-skills-eval`); nhãn "Anthropic Engineering" nhưng URL dùng `/research/`. (CT-N7)
*   **K7-N4.** "**Giải pháp đề xuất:**" nằm trong mục Problem, lặp lại Overview và Goals; câu dài khoảng 90 từ. (CT-N8, VP-N9)
*   **K7-N5.** Goal hoặc CUJ hứa điều Technical Plan không mô tả: G5 nhắc "Agent SDK" nhưng mục 5 không có; mục 3 "hướng dẫn dùng adapter ngoài tùy chọn" nhưng adapter nằm ở Future Improvements. (CT-N9)
*   **K7-N6.** `.skillbuilder/` chứa SOP thô và transcript nhưng không có chính sách lưu giữ, xóa hay mã hóa trên máy dev. (TK-N5)
*   **K7-N7.** "ẩn token, PAT, khóa bí mật theo regex + entropy": entropy dễ bắt nhầm hash, UUID, base64; không xử lý dữ liệu cá nhân hay dữ liệu khách hàng; fixture agent đọc lúc eval đã gửi lên LLM trước khi redact. (TK-N6)
*   **K7-N8.** "`description` hợp lệ" chưa định nghĩa (độ dài tối đa, tên trùng thư mục…); có thể dùng làm chốt chặn chống nhồi từ khóa. (TK-N7, VP-N20)
*   **K7-N9.** "Tái sử dụng nguyên lõi Headless TypeScript Core của V1": lõi lưu trạng thái trên filesystem local và dựa vào MCP/CLI trên máy người dùng, nên web app V2 chạy trên server không có những thứ này. Cần thêm port lưu trữ và credential, hoặc hạ lời hứa. (TK-N8)
*   **K7-N10.** "tránh chạm giới hạn 5.000 req/giờ của GitHub API": ghi đúng số cho từng môi trường (github.com, GHES, `GITHUB_TOKEN` trong Actions — cần xác minh). (TK-N9)

### Từ reviewer văn phong

*   **K7-N11.** "lớp điều phối (orchestrator) mỏng": "mỏng" chưa định nghĩa nhưng Alt C dùng làm lý do. Thay bằng ràng buộc cụ thể. (VP-N1)
*   **K7-N12.** "tự động hóa toàn bộ vòng đời": duyệt test, review PR và merge vẫn làm tay; viết "tự động hóa 8 giai đoạn". (VP-N2)
*   **K7-N13.** "Headless" mang 3 nghĩa; "lõi" và "Core" trùng nghĩa; "Agent" vừa là tên sản phẩm vừa chỉ agent đang được kiểm thử. (VP-N3)
*   **K7-N14.** Mục The Problem: "5 nút thắt thực tế" ngụ ý có bằng chứng; "giảm chất lượng phản hồi của model" không có nguồn; "theo cảm tính" lặp 3 lần; tiêu đề mục 3 nói sửa tay, thân bài nói vòng lặp AI; "sẽ dẫn đến" nên là "có thể dẫn đến"; "đốt chi phí token" là văn nói; mục 5 mô tả vấn đề bằng chính giải pháp còn thiếu. (VP-N4 → VP-N8)
*   **K7-N15.** "local-first" là từ thời thượng; "minh bạch", "trực quan" chủ quan; "file config" nên ghi `skillbuilder.config.json`. (VP-N10)
*   **K7-N16.** "Đóng gói đa nền tảng" dễ hiểu là đa hệ điều hành; dùng "đa target (Claude Code, GitHub Copilot)". (VP-N11)
*   **K7-N17.** CUJ 2: "kiểm soát chống overfit", "cho bài toán phức tạp", "tránh AI tự sinh test quá dễ", "dừng sạch" mơ hồ. (VP-N13)
*   **K7-N18.** "trả mã thoát chuẩn": mã do dự án tự đặt; "Deterministic CI Exit Codes" dễ hiểu là kết quả eval tất định, dùng "mã thoát cố định". (VP-N14)
*   **K7-N19.** "khôi phục chính xác" nên là "khớp checksum trong `07-package.manifest.json`"; NFR ghi "của tag trước đó" mâu thuẫn với `rollback <skill>@<version>`; rollback được mô tả 4 lần. (VP-N15)
*   **K7-N20.** Mục 2: "lưu trạng thái máy trạng thái" lặp từ; `schema_version` không áp dụng được cho `*.md`, `skill.diff`, `*.jsonl`; "không mất các bước trước" nên là "không chạy lại bước 1–4". (VP-N17)
*   **K7-N21.** Mục 3: "quét bằng `fast-glob`, tôn trọng `.gitignore`": `fast-glob` không tự đọc `.gitignore` (cần xác minh; `globby` có tùy chọn này); "Markdown sạch" mơ hồ; "phát cảnh báo rõ ràng" không nói chạy tiếp hay dừng mã `2`; mục 4 của thứ tự quét (biến môi trường) không "rộng" hơn các mục trước. (VP-N18, VP-N19)
*   **K7-N22.** Giới hạn có nhưng không có số: "giới hạn chặt số token", "≤ 500 dòng" (không có nguồn), "giới hạn CPU/RAM/timeout". (VP-N20)
*   **K7-N23.** "Agent chỉ đọc từng file cụ thể" là lựa chọn của model, không được bảo đảm; viết "Agent có thể đọc…". (VP-N21)
*   **K7-N24.** "`maxIterations: Infinity`": `Infinity` không phải giá trị JSON hợp lệ. (VP-N22)
*   **K7-N25.** "`--allow-tool` thu hẹp khi cần", "`--unlimited` khi cần": không nói ai quyết định, khi nào. (VP-N23)
*   **K7-N26.** Mục 5: "chỉ tính 1 lần duy nhất" lặp nghĩa; một bộ phận có 3 tên ("bộ sửa", "Bộ tối ưu", `OptimizeController`); "rollback về vòng tốt nhất" trùng từ với rollback phát hành; "bị khóa **chỉ đọc**" không nói khóa bằng cách nào. (VP-N24)
*   **K7-N27.** Từ nhấn mạnh không thêm thông tin: "rõ ràng", "cấm tuyệt đối", "loại bỏ hoàn toàn", "lưu đầy đủ"; "nhẹ" xuất hiện nhiều lần. (VP-N25, VP-N26)
*   **K7-N28.** "để nâng cấp an toàn từ V1 lên V2": chỉ có trường version thì chưa đủ; cần quy tắc migrate. (VP-N27)
*   **K7-N29.** Alternative A: "`run_eval.py`, `run_loop.py`, `improve_description.py`" không có link; "ép mọi máy dev Windows/macOS" bỏ sót Linux; "khó đóng gói gọn" mơ hồ. Alternative B: "qua `pdfminer` vẫn hạn chế" chủ quan, và `unpdf` được chọn cũng không xử lý bảng phức tạp. Alternative C: "Chiếm phần lớn công sức" không có số; tiêu đề "Chat" khác NG3 "Slack/Teams". Alternative D: "gọi lệnh `git` thô", "không thêm giá trị mới" chủ quan. Alternative F: "tường minh 100%" nói quá; "khai báo lặp lại cấu hình một lần nữa" lặp nghĩa. (VP-N28 → VP-N32)
*   **K7-N30.** Toàn phạm vi: nhiều cách gọi cho một thứ ("máy local", "máy dev", "máy host", "cục bộ"; "Holdout"/"holdout"; "load"/"nạp"); viết hoa tiêu đề kiểu tiếng Anh không đều ("Ranh giới Module"); dùng "&" và "+" thay cho "và" trong câu. (VP-N33)

--------------------------------------------------------------------------------

## Bảng truy vết nguồn → mục đã gộp

| Mục gộp | Thiết kế (TK) | Cấu trúc (CT) | Văn phong (VP) |
| :--- | :--- | :--- | :--- |
| K7-1 | B1 | M1 (ví dụ) | M17, M18 |
| K7-2 | B2 | — | M6 |
| K7-3 | B3 | — | — |
| K7-4 | M17 | M1 | — |
| K7-5 | M7 | M4 | M9, M16, M20 |
| K7-6 | M6 | — | M19 |
| K7-7 | M13 | N10 | M10 |
| K7-8 | M5 | — | M23 (một phần) |
| K7-9 | M3 | — | M5, N19 |
| K7-10 | M4 | — | — |
| K7-11 | M11 | N7 | M11, M12, N16 |
| K7-12 | M1 | — | — |
| K7-13 | M12 | — | — |
| K7-14 | M14 | — | — |
| K7-15 | M15 | — | — |
| K7-16 | M8 | — | M22 |
| K7-17 | M9 | — | — |
| K7-18 | M10 | — | M21 |
| K7-19 | M16 | — | — |
| K7-20 | M18 | — | M4 |
| K7-21 | M19, N2 | M2, N5, N6 | M14 |
| K7-22 | — | M3 | M13 (một phần) |
| K7-23 | N4 | M5 | M23 |
| K7-24 | N3 | N2, N3 | M2, M13 |
| K7-25 | — | — | M1, M3, M14, M15, M16 |
| K7-26 | M2 | — | — |
| K7-27 | — | — | M7 |
| K7-28 | — | N9 (một phần) | M8 |
| K7-N1 … K7-N10 | N1, N5–N9 | N1, N4, N7, N8, N9 | N9, N12, N20, N26 |
| K7-N11 … K7-N30 | — | — | N1–N33 (còn lại) |
