Status: resolved

> **Kết quả (2026-12-11):** Tác giả chọn "auto accept". Cả 6 mục (F1–F6) đã được áp dụng vào `docs/designs/skill-builder-agent.md`; không có mục nào bị contest, escalate hay decline. Bản trước khi áp dụng: `docs/designs/skill-builder-agent.before-round4.md`. Thay đổi đầy đủ: `goldfish_review_round4.diff`.

# Goldfish Annotated Review Report — vòng 4

**Target:** `docs/designs/skill-builder-agent.md` (`full file`)

**Phạm vi vòng này:** T21–T29 trong `consolidated_review_report.md`. T22 và T25 đã tự hết từ các vòng trước, và T24 đã xử lý ở vòng 2, nên vòng này gồm 6 việc. Báo cáo các vòng trước: `goldfish_review_report.round1.md` → `round3.md`.

**Văn bản đề xuất đầy đủ:** `docs/designs/skill-builder-agent.round4-proposed.md`. Thay đổi so với tài liệu chính: `goldfish_review_round4.diff` (131 dòng). Tài liệu chính **chưa** bị sửa.

## Các quyết định tôi đã chọn — cần bạn xác nhận

| # | Việc | Phương án trong bản đề xuất |
| :--- | :--- | :--- |
| F1 | Chi phí và ngân sách (T21) | **Bỏ con số "giảm ~40–50%"** và thay bằng ước tính số lượt gọi có cách tính: khoảng **170 lượt** cho một lần `build` theo cấu hình mặc định. <br>• Nhóm cấu hình mới `budget`, giá trị tạm: `maxAgentCalls` = `400` (luôn có hiệu lực), `maxCostUsd` = `10`, `maxMinutes` = `120`. <br>• Ngân sách tính cho từng lần `build` hoặc `resume`. <br>• Lỗi tạm thời: thử lại tối đa 2 lần; quá 10% số case lỗi hạ tầng thì `ABORTED`. <br>• `eval.concurrency` mặc định `2`. <br>• Chi phí trong bảng tác động = số lượt × chi phí trung bình từ các lần chạy trước. |
| F2 | Dùng lại `promptfoo` (T23) | Ghi rõ phần nào do `promptfoo` làm: ma trận case × provider (hai provider có/không skill), lặp lại, chạy song song, assertion, lưu kết quả. <br>• Phần SkillBuilder tự làm: chuyển bộ test sang cấu hình `promptfoo`, baseline cache, tính điểm. <br>• Tắt telemetry và lưu kết quả của `promptfoo` vào `.skillbuilder/promptfoo/` (cần xác minh tùy chọn). <br>• Định nghĩa `testCaseHash` và `harnessVersion`. |
| F3 | Xử lý nguồn (T26) | • `fast-glob` → `globby` (`gitignore: true`) và `isbinaryfile`. <br>• PDF scan bị bỏ kèm lý do (V1 không có OCR; sửa NG5). <br>• Ngân sách ngữ cảnh: `maxTokensPerSource` = `50000`, `maxTotalTokens` = `150000`, cắt ở ranh giới tiêu đề, ghi phần bị bỏ. <br>• `SecretRedactor` bọc `secretlint`, cộng luật riêng cho token Notion, Atlassian, Backlog, Anthropic; bỏ luật entropy; chạy ở 4 chỗ, gồm trước `publish`. <br>• Thêm lệnh `clean`; SkillBuilder không tự xóa `.skillbuilder/runs/`. |
| F4 | Chia phase (T27) | Thêm bảng **Phase 0–6**, mỗi phase ghi rõ mục nào được làm và điểm kiểm tra cụ thể. |
| F5 | Công cụ build (T28) | • Node ≥ 22. <br>• `package.json` có đủ `name`, `engines`, `exports`, `scripts`, danh sách dependency cụ thể (thêm `@types/*`, `@vitest/coverage-v8`, `turndown-plugin-gfm`, `execa`, `typescript-eslint`, `zod` v4). Phiên bản ghim bằng lockfile. <br>• Tách `src/cli/bin.ts` (file chạy) khỏi `src/cli/index.ts` (chỉ export). <br>• `tsconfig` đầy đủ. <br>• ESLint cấm `src/core` import `**/adapters/**` và `**/cli/**` (bắt cả import tương đối), cộng danh sách thư viện hạ tầng đầy đủ. <br>• Thêm một test cố ý vi phạm luật để chứng minh luật hoạt động. |
| F6 | Cấu hình (T29) | Bảng **đủ mọi khóa cấu hình**: kiểu, mặc định, cờ CLI. <br>• Thứ tự ưu tiên: cờ CLI > biến môi trường > file > mặc định. <br>• Token không bao giờ nằm trong file cấu hình hay `manifest.json`. <br>• **Bỏ hẳn chế độ không giới hạn** (`Infinity`, `--unlimited`, `allowUnlimited`); sửa NG4. |

## Phản biện — cần biết trước khi duyệt

*   **Với gói thuê bao Claude, trần `maxCostUsd` có thể không đo đúng tiền thật.** Nếu `claude` CLI dùng gói thuê bao thay vì API key, chi phí USD mà nó báo có thể chỉ là số danh nghĩa, còn giới hạn thật là hạn mức sử dụng của gói (cần xác minh). Vì vậy bản đề xuất thêm `budget.maxAgentCalls` làm trần luôn có hiệu lực. Phase 0 cần đo xem CLI báo gì.
*   **Ước tính 170 lượt là phép tính trên giấy.** Bước soạn skill bằng `skill-creator` là một phiên agent nhiều lượt, nên có thể tốn hơn nhiều so với một lượt gọi thường. Trần `400` có thể vẫn chật nếu bật `repeats` = 3.
*   **Đếm token bằng số ký tự / 4 chỉ là ước lượng**, nhất là với tiếng Việt và tiếng Nhật, vốn lệch nhiều. Trần ngữ cảnh vì vậy có thể sai đáng kể; nên đo lại ở Phase 0 hoặc dùng tokenizer thật nếu có.
*   **`secretlint` là linter cho file, không chắc có API gọi trên chuỗi.** Phải xác minh ở Phase 1. Nếu không dùng được, cần chọn thư viện khác hoặc tự viết luật.
*   **Bỏ chế độ không giới hạn là đổi phạm vi so với bản gốc**, dù nó theo đề xuất của Stage 5 (A-N1). NG4 đã được viết lại cho khớp.
*   **Bảng phase không có ước lượng thời gian hay người làm.** Tài liệu thiết kế không thay cho kế hoạch dự án.

## Prioritized Findings & AI Suggestions

### [Issue 1] [`egm-design`, `egm-style`, `egm-zoom-out`, `egm-inventive-catalyst`] - Severity: Major

*   **Affected Scope:** [Lines 186-186](docs/designs/skill-builder-agent.md#L186-L186) (bảng trạng thái), [231-231](docs/designs/skill-builder-agent.md#L231-L231) và [243-243](docs/designs/skill-builder-agent.md#L243-L243) (mục 5), [273-274](docs/designs/skill-builder-agent.md#L273-L274) (NFR Performance), [297-297](docs/designs/skill-builder-agent.md#L297-L297) (Risks) — T21, chi phí
*   **Discrepancy Description:**
    *   Không có ước tính chi phí cho một lần chạy.
    *   Con số "~40–50%" không có cách tính.
    *   Không có trần chi phí mặc định.
    *   Chưa có chính sách retry và chạy song song.
*   **Rationale:** (B-6, K7-16, Z8-17, H9-N1)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng F1. Thêm trần `maxAgentCalls` vì có thể chi phí USD không phản ánh hạn mức thật khi dùng gói thuê bao. Không làm bảng ước tính chi tiết hay ngân sách cộng dồn, theo Stage 8 (Z8-17).
*   ***Proposed Edit:***
    *   **Bảng trạng thái:** dòng `BUDGET_EXCEEDED`.
    *   **Mục 5:** điều kiện dừng; dòng chi phí trong bảng tác động.
    *   **NFR Performance:** thay dòng "~40–50%" bằng ước tính 170 lượt, cộng trần mặc định và chính sách retry.
    *   **Risks:** dòng chi phí.
    *   **#2:** nhóm `budget` trong bảng cấu hình.

### [Issue 2] [`egm-zoom-out`, `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`] - Severity: Major

*   **Affected Scope:** [Lines 244-244](docs/designs/skill-builder-agent.md#L244-L244) (mục 5), [515-515](docs/designs/skill-builder-agent.md#L515-L515) (#13) — T23, dùng lại `promptfoo`
*   **Discrepancy Description:** Brief nói `promptfoo` đã có sẵn ma trận có/không skill, custom provider, cache và CI. Thiết kế vẫn tự viết các phần này mà không nói `promptfoo` thiếu gì. Chưa có cách chuyển bộ test sang `promptfoo`, chưa có `repeat`, chưa có cấu hình telemetry.
*   **Rationale:** (A-M5, H9-23)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng F2. Phần tự làm chỉ còn những gì chưa chắc `promptfoo` có sẵn, và mỗi chỗ đều ghi "cần xác minh".
*   ***Proposed Edit:***
    *   **Mục 5:** thêm khối "Dùng `promptfoo` cho phần nào"; định nghĩa `testCaseHash` và `harnessVersion`.
    *   **#13:** `promptfoo-adapter.ts` theo mục 5.

### [Issue 3] [`egm-design`, `egm-zoom-out`, `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`] - Severity: Major

*   **Affected Scope:** [Lines 53-53](docs/designs/skill-builder-agent.md#L53-L53) (NG5), [194-204](docs/designs/skill-builder-agent.md#L194-L204) (mục 3), [270-270](docs/designs/skill-builder-agent.md#L270-L270) (NFR Security), [455-456](docs/designs/skill-builder-agent.md#L455-L456) (#5), [492-492](docs/designs/skill-builder-agent.md#L492-L492) (#10) — T26, xử lý nguồn
*   **Discrepancy Description:**
    *   Không nói khi nguồn vượt trần thì giữ phần nào.
    *   `fast-glob` không tự đọc `.gitignore`.
    *   Redactor thiếu luật cụ thể, điểm gọi và định dạng token của chính các nguồn V1 đọc; luật entropy dễ che nhầm.
    *   Không có chính sách lưu giữ `.skillbuilder/`.
    *   Chưa rõ V1 có OCR hay không.
*   **Rationale:** (A-N5, K7-19, K7-N6, K7-N7, K7-N21, K7-28, Z8-19, Z8-24, H9-18, H9-30)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng F3. Dùng thư viện có người bảo trì thay vì tự viết. Không phát hiện dữ liệu cá nhân và không mã hóa `.skillbuilder/`, theo Stage 8 (Z8-24); hai điểm này đã có trong mục Risks.
*   ***Proposed Edit:***
    *   **NG5:** viết lại; giải luôn phần OCR của T36.
    *   **Mục 3:** viết lại "Cổng làm sạch"; thêm "Ngân sách ngữ cảnh"; bullet Markdown/Codebase và PDF.
    *   **NFR Security:** thêm điểm gọi trước `publish`, và chính sách `clean`.
    *   **#5:** `secret-redactor.ts`, `chunker.ts`.
    *   **#10:** viết lại.
    *   **#16:** thêm lệnh `clean.ts`.
    *   **#18:** thêm các test cho redactor, connector và chunker.

### [Issue 4] [`egm-implementation-readiness`, `egm-codebase-details`] - Severity: Major

*   **Affected Scope:** [Lines 385-402](docs/designs/skill-builder-agent.md#L385-L402) (đầu Kế hoạch) — T27, chia phase
*   **Discrepancy Description:** Chuẩn bắt buộc chia phase có điểm kiểm tra. Kế hoạch chỉ có thứ tự file 1–17 (và Phase 0); build sẽ lỗi cho tới mục 16.
*   **Rationale:** (H9-13)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng F4. Phase 1 tạo sẵn các file entry tạm, nên `npm run build` chạy được ngay từ đầu.
*   ***Proposed Edit:***
    *   **Kế hoạch hiện thực:** thêm mục "### Thứ tự thực hiện theo phase" trước "### Target Files to Create/Modify".

### [Issue 5] [`egm-implementation-readiness`, `egm-codebase-details`, `egm-style`, `egm-comprehension`] - Severity: Major

*   **Affected Scope:** [Lines 116-116](docs/designs/skill-builder-agent.md#L116-L116) (mục 1), [387-411](docs/designs/skill-builder-agent.md#L387-L411) (#1), [565-567](docs/designs/skill-builder-agent.md#L565-L567) (Verification Plan) — T28, công cụ build
*   **Discrepancy Description:**
    *   `package.json` thiếu `scripts`, phiên bản dependency và nhiều gói.
    *   Node 20 đã hết hỗ trợ.
    *   Luật ESLint không cấm `src/core` import `src/adapters`, mâu thuẫn với phần Verification.
    *   Ranh giới import được nói theo ba kiểu khác nhau.
    *   `src/cli/index.ts` vừa là file chạy vừa là export.
*   **Rationale:** (C-N9, H9-15, H9-16)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng F5. Không ghim số phiên bản cụ thể trong tài liệu thiết kế, vì phiên bản sẽ cũ đi nhanh; lockfile mới là nơi ghim. Vòng 2 đã sửa `module` và `jsx` trong `tsconfig`. Tách `bin.ts` cũng giải một phần T31.
*   ***Proposed Edit:***
    *   **Mục 1:** Node ≥ 22; viết lại câu ranh giới import thành một cách nói duy nhất.
    *   **Đoạn mở đầu Kế hoạch:** Node ≥ 22.
    *   **#1:** `package.json` (dạng danh sách), `tsconfig.json`, `tsup` (4 entry), `vitest` (2 project), `eslint`.
    *   **Verification Plan:** ba dòng đầu.
    *   **#18:** `import-boundary.test.ts`.

### [Issue 6] [`egm-implementation-readiness`, `egm-codebase-details`, `egm-style`, `egm-zoom-out`] - Severity: Major

*   **Affected Scope:** [Lines 52-52](docs/designs/skill-builder-agent.md#L52-L52) (NG4), [243-243](docs/designs/skill-builder-agent.md#L243-L243) (mục 5), [418-419](docs/designs/skill-builder-agent.md#L418-L419) (#2), [535-535](docs/designs/skill-builder-agent.md#L535-L535) (#16) — T29, cấu hình
*   **Discrepancy Description:**
    *   JSON không biểu diễn được `Infinity`.
    *   Quan hệ giữa `allowUnlimited`, `--unlimited` và `maxIterations` chưa rõ.
    *   Thiếu giá trị mặc định và thứ tự ưu tiên.
    *   Có nguy cơ ghi key ra đĩa qua bản chụp cấu hình.
*   **Rationale:** (A-N1, K7-N24, K7-N25, H9-17)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng F6. Bỏ chế độ không giới hạn theo Stage 5 (A-N1). Phần nhận biết CI không cần nữa, vì V1 không có CI.
*   ***Proposed Edit:***
    *   **#2:** thay câu liệt kê dài bằng bảng cấu hình, cộng quy tắc ưu tiên và quy tắc về secret.
    *   **NG4:** viết lại.
    *   **Mục 5:** bỏ câu "`Infinity` / `--unlimited`".
    *   **#16:** danh sách cờ mới.
    *   **#18:** `config.test.ts`.

## Ảnh hưởng tới các việc khác

*   **Được giải theo:**
    *   Phần OCR của T36 (NG5).
    *   Một phần T31: tách `bin.ts`; thêm lệnh `clean`; danh sách cờ rõ hơn.
    *   Một phần T33: dùng `execa` để gọi CLI trên Windows. Chưa ghi timeout và cách kill cả cây tiến trình.
    *   Một phần T35: câu "ép cứng", "tuyệt đối" về ESLint đã được viết lại.
*   **Còn mở sau vòng này:**
    *   T30: định dạng `run-id`, ghi file atomic.
    *   Phần còn lại của T31–T33: bảng lệnh × cờ đầy đủ, test case cụ thể, timeout và kill cây tiến trình.
    *   Phần còn lại của T35 ("100% Node.js", "Hầu hết skill…"), T37 (đường dẫn `e:\...`), T39 (`SKILL_DESIGN.md`), T40 (văn phong).
