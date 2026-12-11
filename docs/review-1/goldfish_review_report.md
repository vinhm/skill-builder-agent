Status: resolved

> **Kết quả (2026-12-11):** Tác giả chọn "auto accept". Cả 5 mục (H1–H5) đã được áp dụng vào `docs/designs/skill-builder-agent.md`; A-N3 vẫn ở trạng thái DECLINE. Bản trước khi áp dụng: `docs/designs/skill-builder-agent.before-round6.md`. Thay đổi đầy đủ: `goldfish_review_round6.diff`.

# Goldfish Annotated Review Report — vòng 6

**Target:** `docs/designs/skill-builder-agent.md` (`full file`)

**Phạm vi vòng này:** các việc còn mở sau vòng 5: T30, T31, T32, T33, và phần văn phong còn lại của T40. Báo cáo các vòng trước: `goldfish_review_report.round1.md` → `round5.md`.

**Văn bản đề xuất đầy đủ:** `docs/designs/skill-builder-agent.round6-proposed.md`. Thay đổi so với tài liệu chính: `goldfish_review_round6.diff` (146 dòng). Tài liệu chính **chưa** bị sửa.

## Các quyết định tôi đã chọn — cần bạn xác nhận

| # | Việc | Phương án trong bản đề xuất |
| :--- | :--- | :--- |
| H1 | Lần chạy và cách ghi file (T30) | • `run-id` có dạng `YYYYMMDD-HHMMSS-<6 hex>`; `eval` cũng tạo `run-id`. <br>• Mọi file ghi vào file tạm rồi `rename`, nên không có file ghi dở. <br>• File khóa `.lock` ngăn hai tiến trình cùng chạy một `run-id`; khóa của tiến trình đã chết thì được lấy lại. <br>• Baseline cache ghi cùng cách; bản ghi sau thắng. <br>• `resume` dừng `ABORTED` khi `schema_version` lệch, hoặc artifact bước 1–4 thiếu hay hỏng. |
| H2 | Bảng lệnh (T31) | Thêm **bảng lệnh × tham số × cờ riêng × mã thoát** cho 12 lệnh ở mục 6, cộng danh sách cờ chung. <br>• `publish` nhận `<run-id>` và chỉ chạy khi lần chạy đã `PASSED`. <br>• `status` bỏ trống `run-id` thì lấy lần chạy gần nhất. <br>• CUJ 3 sửa lệnh theo đó. |
| H3 | Test case cụ thể (T32) | Thêm bảng **61 test case** (file → case → đầu vào → kết quả mong đợi) ở mục #18. Thêm 3 file test: `state-store`, `process-runner`, `cli`. Bảng Phase cập nhật theo. |
| H4 | Gọi tiến trình (T33) | Thêm `process-runner.ts` dùng `execa`: <br>• prompt truyền qua stdin; <br>• giới hạn output 50 MB; <br>• quá `timeoutMs` thì dừng cả cây tiến trình (POSIX: process group; Windows: `taskkill /T /F` — cần xác minh). <br>• `ExecResult` thêm `timedOut`. <br>• Lượt gọi quá thời gian được tính là lỗi hạ tầng. |
| H5 | Văn phong còn lại (T40) | • Tiêu đề mục 1, 3, 4, 5, 6 và G4, G6 dùng "và" thay "&", viết thường cho đúng tiếng Việt. <br>• **Mục 5 đổi tên** thành "Eval bằng `promptfoo`, tối ưu chống overfit và xác nhận trước khi chạy", vì V1 không còn "cách ly thực thi". <br>• Thống nhất `optimization`/`holdout`, "máy local", "không tương tác". <br>• Giải thích "Headless" một lần ở Overview. |

## Phản biện — cần biết trước khi duyệt

*   **H2 chặn `publish` khi lần chạy chưa `PASSED`.** Skill viết tay chưa đạt ngưỡng thì không phát hành được, kể cả khi người dùng muốn phát hành để thử. Đây là cách chặt nhất; nếu muốn cho qua kèm nhãn cảnh báo, báo tôi.
*   **Bảng 61 test case làm tài liệu dài thêm khoảng 60 dòng.** Các con số trong bảng (0.842, 0.625, 1.4.1…) đã được tính theo công thức trong tài liệu, nhưng mới đúng trên giấy.
*   **Dừng cả cây tiến trình trên Windows là chỗ dễ sai nhất.** `execa` không tự dừng tiến trình con của tiến trình con. Cần xác minh ở Phase 4, trên máy Windows thật.
*   **`claude -p` đọc prompt từ stdin là giả định (cần xác minh).** Nếu không được, phải truyền prompt qua file tạm.
*   **Đổi tên tiêu đề mục làm các câu trích trong báo cáo review cũ không còn khớp.** Báo cáo cũ trích theo tên tiêu đề cũ; tài liệu chỉ tham chiếu mục theo số, nên bên trong tài liệu không bị ảnh hưởng.
*   **A-N3 (chi tiết lặp lại ở nhiều chỗ) vẫn chưa sửa.** Muốn sửa phải viết lại phần Technical Plan cho gọn. Việc này nên làm sau lần chạy lại review.

## Prioritized Findings & AI Suggestions

### [Issue 1] [`egm-implementation-readiness`] - Severity: Major

*   **Affected Scope:** mục 2 ("Chạy tiếp (`resume`)"); #6 `state-store.ts` — T30
*   **Discrepancy Description:** Chưa có định dạng `run-id`; chưa nói ghi file có atomic không; chưa xử lý hai lần chạy song song; chưa xử lý thư mục run hỏng hoặc `schema_version` lệch khi `resume`.
*   **Rationale:** (H9-19, SS-M7)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng H1. Vòng 3 đã thêm `skill/`, `optimize.history.json`, `metrics.json` vào cây thư mục run, và quy tắc resume luôn chạy lại từ `eval`.
*   ***Proposed Edit:***
    *   **Mục 2:** thêm khối "Lần chạy và cách ghi file".
    *   **#6:** `state-store.ts`.
    *   **#18:** `state-store.test.ts`.

### [Issue 2] [`egm-implementation-readiness`, `egm-codebase-details`, `egm-style`] - Severity: Major

*   **Affected Scope:** mục 6; CUJ 3; #16 — T31
*   **Discrepancy Description:** Không có bảng lệnh nào nhận cờ nào. `doctor --ci` chưa định nghĩa (đã bỏ ở vòng 1). `status` mơ hồ. Chưa rõ `publish` nhận gì.
*   **Rationale:** (H9-26, SS-M15, KT-M20, VP-M5, C-N6)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng H2. Vòng 4 đã tách `bin.ts` và thêm lệnh `clean`.
*   ***Proposed Edit:***
    *   **Mục 6:** thêm "Bảng lệnh".
    *   **CUJ 3:** `publish <run-id>`.
    *   **#16:** tham chiếu bảng lệnh; `status [<run-id>]`.
    *   **#18:** `cli.test.ts`.

### [Issue 3] [`egm-implementation-readiness`, `egm-codebase-details`, `egm-style`] - Severity: Major

*   **Affected Scope:** #18 — T32
*   **Discrepancy Description:** Kế hoạch test chỉ nêu chủ đề, không có đầu vào và kết quả mong đợi cho từng case.
*   **Rationale:** (H9-28, SS-M17, KT-M22, VP-M14, VP-M15)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng H3. Mỗi file test có ít nhất một case cho đường đúng và một case cho đường lỗi.
*   ***Proposed Edit:***
    *   **#18:** thêm "Test case chính" (bảng 61 dòng); thêm 3 file test.
    *   **Bảng Phase:** dòng 2, 4, 5.

### [Issue 4] [`egm-codebase-details`] - Severity: Major

*   **Affected Scope:** #4 (`ExecResult`), #12, #13; NFR Performance — T33
*   **Discrepancy Description:** Gọi `.cmd` trên Windows bằng `spawn` mà không có `shell: true` sẽ lỗi. Chưa có timeout, cách dừng cả cây tiến trình, hay giới hạn output.
*   **Rationale:** (H9-31, KT-M10)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng H4. Vòng 4 đã thêm `execa` vào dependency.
*   ***Proposed Edit:***
    *   **#13:** thêm `process-runner.ts`.
    *   **#12:** `claude-cli-adapter.ts` gọi qua `process-runner`.
    *   **#4:** `ExecResult.timedOut`.
    *   **NFR Performance:** timeout tính là lỗi hạ tầng.
    *   **#18:** `process-runner.test.ts`.

### [Issue 5] [`egm-style`] - Severity: Nit

*   **Affected Scope:** tiêu đề mục 1, 3, 4, 5, 6; G4, G6; Problem (mục 3, 4); CUJ 1, CUJ 2; mục 3; #10; Overview — T40, phần còn lại
*   **Discrepancy Description:**
    *   Dùng "&" thay cho "và"; viết hoa tiêu đề theo kiểu tiếng Anh.
    *   Mục 5 vẫn ghi "Cách ly thực thi", dù V1 không còn cách ly.
    *   Nhiều cách gọi cho cùng một thứ ("Holdout"/`holdout`, "máy host", "cục bộ").
    *   "Headless" mang nhiều nghĩa.
*   **Rationale:** (K7-N30, K7-N13, VP-N33)
*   ***AI Suggestion:*** PROPOSE FIX cho các mục trên; DECLINE cho A-N3 (chi tiết lặp lại ở nhiều chỗ).
*   ***Justification:*** Áp dụng H5. Giữ nguyên tên tiếng Anh theo chuẩn tài liệu: "Security & Privacy", "Risks & Mitigations", và các nhãn "Type / Scope".
*   ***Proposed Edit:*** xem diff.

## Sau vòng này

*   **T1–T40:** mọi việc đều đã được xử lý, tự hết, hoặc decline có ghi lý do. Phần decline duy nhất là A-N3, chi tiết lặp lại ở nhiều chỗ.
*   **Nên làm tiếp:** chạy lại review (ít nhất Stage 8 và Stage 9) trên bản sau vòng này.
