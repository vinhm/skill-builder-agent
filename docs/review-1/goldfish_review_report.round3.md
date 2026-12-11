Status: resolved

> **Kết quả (2026-12-11):** Tác giả chọn "auto accept". Cả 7 mục (E1–E7) đã được áp dụng vào `docs/designs/skill-builder-agent.md`; không có mục nào bị contest, escalate hay decline. Bản trước khi áp dụng: `docs/designs/skill-builder-agent.before-round3.md`. Thay đổi đầy đủ: `goldfish_review_round3.diff`.

# Goldfish Annotated Review Report — vòng 3

**Target:** `docs/designs/skill-builder-agent.md` (`full file`)

**Phạm vi vòng này:** T13–T20 trong `consolidated_review_report.md`. T16 đã xử lý ở vòng 2, nên vòng này gồm 7 việc. Báo cáo các vòng trước: `goldfish_review_report.round1.md`, `goldfish_review_report.round2.md`.

**Văn bản đề xuất đầy đủ:** `docs/designs/skill-builder-agent.round3-proposed.md`. Thay đổi so với tài liệu chính: `goldfish_review_round3.diff` (114 dòng). Tài liệu chính **chưa** bị sửa.

## Các quyết định tôi đã chọn — cần bạn xác nhận

| # | Việc | Phương án trong bản đề xuất |
| :--- | :--- | :--- |
| E1 | Trạng thái và mã thoát (T13) | Thêm **một bảng duy nhất** ở mục 2: điều kiện → trạng thái → mã thoát → có đóng gói không. Dùng chung cho CUJ, NFR và CLI. <br>• Chỉ dừng chờ người duyệt khi có cờ `--hitl-review` (mã `4`). <br>• **Đi ngang không còn trả `4`:** vòng lặp kết thúc bình thường, rồi `holdout` quyết định `0` hoặc `1`. <br>• Thêm trạng thái `ABORTED` cho mã `2`. <br>• `resume <run-id>` luôn chạy lại từ `eval`; bộ đếm và ngân sách tính lại, và phải qua lại bảng tác động. <br>• Core trả về `RunResult`; chỉ CLI đổi kết quả sang mã thoát. |
| E2 | Holdout và bộ sửa (T14) | **Vòng lặp không đọc holdout.** Chọn vòng tốt nhất theo điểm tập `optimization`, rồi chấm holdout **một lần** ở cuối. <br>• Bộ sửa chỉ được sửa `SKILL.md` và `references/`; thay đổi trong `scripts/` bị loại bỏ. <br>• Khi `FAILED`, ghi `optimize-report.md` nhóm các case lỗi theo loại. <br>• Cây thư mục run thêm `skill/`, `optimize.history.json`, `metrics.json`. <br>• Thêm OQ5: có bắt buộc test do người viết trước khi `publish` không. |
| E3 | Nhãn `procedural`/`scripted` (T15) | **Bỏ hẳn nhãn này.** `skill-creator` tự quyết định skill có cần `scripts/` hay không. Người dùng tắt bằng `--no-scripts` (`design.allowScriptGeneration`). Bỏ cờ `--mode`, `modeRationale`, và bộ phân loại trong `analyze`. |
| E4 | Prompt injection (T17) | Repo kho dùng `CODEOWNERS` cho `skills/*/scripts/**`; `doctor` cảnh báo nếu chưa có. Mô tả PR của `publish` liệt kê các file `scripts/` và nguồn đã dùng. |
| E5 | Mục Risks & Mitigations (T18) | Thêm mục mới, gồm bảng 12 rủi ro: rủi ro → ảnh hưởng → biện pháp → rủi ro còn lại. Thêm cấu hình `runner.judgeModel` để đặt model chấm khác model của skill. |
| E6 | Chỉ số cho Goals (T19) | Ba chỉ số, giá trị tạm, chốt lại theo OQ3: <br>• **S1:** 100% skill trong kho có `evalSummary`. <br>• **S2:** trung vị `triggerF1` của tập holdout ≥ `0.8`. <br>• **S3:** trung vị `qualityWinRate` của tập holdout ≥ `0.6`. |
| E7 | Alternatives (T20) | • Bỏ 4 chỗ "Rejected by author:". <br>• Tách Alternative D thành D (`openskills`) và D2 (`agent-skills-eval`). <br>• Viết lại Alternative E thành một đánh đổi rõ ràng. <br>• Thêm **Alternative I** (Claude Code plugin marketplace) và **Alternative J** (`skills-ref-ts`), cộng một bài kiểm tra `skills-ref-ts` ở Phase 0. |

## Phản biện — cần biết trước khi duyệt

*   **Alternative I: kho skill riêng trùng một phần với Claude Code plugin marketplace.**
    *   V1 nay chỉ hỗ trợ Claude Code, mà Claude Code đã có sẵn cách phân phối skill: thêm marketplace bằng `/plugin marketplace add`, cài bằng `/plugin install`.
    *   Kho riêng chỉ hơn ở điểm eval, lịch sử điểm và rollback theo phiên bản.
    *   Bản đề xuất giữ kho riêng như bạn đã quyết, và đề nghị dựng repo kho theo bố cục cũng dùng được như một marketplace (cần xác minh định dạng), để người dùng có hai cách cài.
*   **Bộ sửa không được đụng `scripts/`.** Nếu lỗi nằm ở script, `optimize` không sửa được; người dùng phải sửa tay rồi chạy lại.
    *   Đây là đánh đổi có chủ ý: tránh mỗi vòng sinh ra mã mới chưa ai duyệt.
    *   `optimize-report.md` sẽ chỉ ra các case lỗi để người dùng biết chỗ cần sửa.
*   **Holdout chỉ chấm một lần nên kết quả khách quan hơn, nhưng vẫn nhiễu.** Với bộ test mặc định, holdout chỉ có khoảng 6–8 case. Việc này đã có trong mục Risks.
*   **Đi ngang không còn tự chuyển sang chờ người duyệt (mã `4`).** Người dùng nhận mã `1` kèm `optimize-report.md`, rồi tự quyết: sửa bộ test hoặc sửa skill, sau đó `resume`. Cách này đơn giản hơn, nhưng không còn cơ chế tự chuyển việc cho người.
*   **Các ngưỡng S2, S3 và `passThreshold` là số đặt tạm, chưa có cơ sở.** Phải chốt lại sau Phase 0 và 5–10 skill thử nghiệm.

## Prioritized Findings & AI Suggestions

### [Issue 1] [`egm-inventive-catalyst`, `egm-comprehension`, `egm-design`, `egm-structural`, `egm-style`, `egm-implementation-readiness`, `egm-codebase-details`] - Severity: Major

*   **Affected Scope:** [Lines 34-34](docs/designs/skill-builder-agent.md#L34-L34) (G1), [73-77](docs/designs/skill-builder-agent.md#L73-L77) (CUJ 2), [168-168](docs/designs/skill-builder-agent.md#L168-L168) (mục 2), [256-256](docs/designs/skill-builder-agent.md#L256-L256) (NFR), [405-405](docs/designs/skill-builder-agent.md#L405-L405) (#6), [475-475](docs/designs/skill-builder-agent.md#L475-L475) (#16), [503-503](docs/designs/skill-builder-agent.md#L503-L503) (#18) — T13, trạng thái và mã thoát
*   **Discrepancy Description:** `optimize` chạy sau `test-gen`, vậy mà khi optimize đi ngang lại "dừng ở `test-gen`". Đi ngang trả `4`, còn chạm trần trả `3`. Holdout giảm, hoặc hết vòng mà vẫn dưới ngưỡng, thì không có mã thoát. Core và CLI cùng nhận việc đổi lỗi sang mã thoát.
*   **Rationale:** (B-10, C-2, K7-7, Z8-4, H9-20)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng E1, theo dạng nhỏ nhất mà Stage 8 đề xuất (Z8-4): bớt trạng thái, chỉ một điểm dừng chờ người duyệt, resume luôn chạy lại từ `eval`.
*   ***Proposed Edit:***
    *   **Mục 2:** thay khối "Hỗ trợ Resume & HITL" bằng bảng trạng thái và đoạn "Chạy tiếp (`resume`)".
    *   **G1:** "`--resume <run-id>`" → "`skillbuilder resume <run-id>`".
    *   **CUJ 2:** bỏ "đi ngang trả mã `4`".
    *   **NFR:** mã thoát tham chiếu bảng ở mục 2.
    *   **#6:** `RunResult`.
    *   **#16:** CLI đổi `state` sang mã thoát.
    *   **#18:** e2e kiểm tra mọi dòng của bảng.

### [Issue 2] [`egm-inventive-catalyst`, `egm-comprehension`, `egm-design`, `egm-style`, `egm-zoom-out`] - Severity: Major

*   **Affected Scope:** [Lines 67-67](docs/designs/skill-builder-agent.md#L67-L67) (CUJ 1), [212-222](docs/designs/skill-builder-agent.md#L212-L222) (mục 5), [164-165](docs/designs/skill-builder-agent.md#L164-L165) (cây thư mục run), [424-424](docs/designs/skill-builder-agent.md#L424-L424) (#8), [494-495](docs/designs/skill-builder-agent.md#L494-L495) (#18) — T14, holdout và bộ sửa
*   **Discrepancy Description:** Holdout được chấm mỗi vòng để dừng và chọn vòng, nên không còn khách quan. Phần đặc tả nói chỉ sửa `SKILL.md`, phần kế hoạch nói sửa cả `scripts/`.
*   **Rationale:** (B-5, C-13, C-N5, K7-6, K7-14, Z8-7, Z8-8, Z8-29)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng E2. Phần "bộ sửa không đọc được bộ test" đã xong ở vòng 2. Vòng này bỏ việc chấm holdout mỗi vòng, và chốt bộ sửa được sửa những file nào. Không chia ba tập, theo Stage 8 (Z8-8).
*   ***Proposed Edit:***
    *   **Mục 5:** viết lại "Vòng lặp và điều kiện dừng"; thêm câu về phạm vi bộ sửa; sửa câu về `scripts/` trong bảng tác động.
    *   **CUJ 1, ý 3.**
    *   **#8 `optimize.ts`.**
    *   **Cây thư mục run.**
    *   **OQ5 (mới).**
    *   **#18:** `optimize.test.ts`, `host-exec-guard.test.ts`.

### [Issue 3] [`egm-design`, `egm-style`, `egm-zoom-out`, `egm-implementation-readiness`] - Severity: Major

*   **Affected Scope:** [Lines 36-36](docs/designs/skill-builder-agent.md#L36-L36) (G3), [72-72](docs/designs/skill-builder-agent.md#L72-L72) (CUJ 2), [156-156](docs/designs/skill-builder-agent.md#L156-L156), [193-193](docs/designs/skill-builder-agent.md#L193-L193) (mục 4), [360-369](docs/designs/skill-builder-agent.md#L360-L369) (#2, #3), [412-413](docs/designs/skill-builder-agent.md#L412-L413) (#7), [477-477](docs/designs/skill-builder-agent.md#L477-L477) (#16) — T15, nhãn `procedural`/`scripted`
*   **Discrepancy Description:** Nhãn do LLM gán từ dữ liệu bán tin cậy, với tiêu chí chỉ là ví dụ. Sau vòng 1 và 2, nhãn này không còn quyết định sandbox hay công thức điểm.
*   **Rationale:** (Z8-27, Z8-28, H9-29)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng E3. Việc còn lại duy nhất của nhãn là "có sinh `scripts/` không", và việc này nay do `skill-creator` quyết định khi soạn.
*   ***Proposed Edit:***
    *   **G3; mục 4:** thay bullet "Phân loại" bằng bullet "Skill có `scripts/` hay không".
    *   **CUJ 2 (Given).**
    *   **Cây thư mục `02-analysis.ir.json`.**
    *   **#2:** `mode` → `design.allowScriptGeneration`.
    *   **#3:** `AnalysisIRSchema` bỏ `recommendedMode` và `modeRationale`.
    *   **#7:** `analyze.ts` và `design.ts`.
    *   **#16:** `--mode` → `--no-scripts`.

### [Issue 4] [`egm-design`, `egm-style`, `egm-comprehension`] - Severity: Major

*   **Affected Scope:** [Lines 247-249](docs/designs/skill-builder-agent.md#L247-L249) (NFR Security), [233-233](docs/designs/skill-builder-agent.md#L233-L233) (mục 6) — T17, phần còn lại về prompt injection
*   **Discrepancy Description:** Vòng 1 đã đổi "chặn" thành "giảm thiểu". Còn thiếu lớp kiểm soát ở khâu phát hành: CODEOWNERS cho `scripts/`, và cho người duyệt biết nguồn gốc nội dung.
*   **Rationale:** (C-12, K7-18, Z8-9)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng E4. Dùng tính năng có sẵn của GitHub, không viết bộ quét mới; Stage 8 (Z8-9) khuyên hoãn bộ quét.
*   ***Proposed Edit:***
    *   **NFR Security:** thêm `CODEOWNERS`.
    *   **Mục 6:** thêm bullet về `CODEOWNERS` và nội dung PR.

### [Issue 5] [`egm-design`, `egm-structural`] - Severity: Major

*   **Affected Scope:** cả tài liệu — chưa có heading cho rủi ro (T18)
*   **Discrepancy Description:** Chuẩn đặc tả bắt buộc có mục "Risks & Mitigations".
*   **Rationale:** (K7-4, Z8-21)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng E5. Viết sau khi cắt phạm vi, nên chỉ còn các rủi ro áp dụng cho V1 hiện tại; chưa có tên công cụ quét secret cụ thể (T26 chưa xử lý).
*   ***Proposed Edit:***
    *   **Mục mới "## Risks & Mitigations"** đặt giữa NFR và Alternatives.
    *   **#2:** thêm `runner.judgeModel`.

### [Issue 6] [`egm-design`, `egm-style`] - Severity: Major

*   **Affected Scope:** [Lines 32-40](docs/designs/skill-builder-agent.md#L32-L40) (Goals) — T19
*   **Discrepancy Description:** G1–G6 chỉ liệt kê tính năng, không có mục tiêu đo được.
*   **Rationale:** (K7-20, Z8-20)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng E6. Cả ba chỉ số đều đo được từ `eval.report.json` hoặc `skill.manifest.json` mà V1 đã có. Tránh các chỉ số phải đo bằng tay, theo Stage 8 (Z8-20).
*   ***Proposed Edit:***
    *   **Goals:** thêm "**Chỉ số thành công của V1**" (S1–S3) ngay sau G6.

### [Issue 7] [`egm-design`, `egm-structural`, `egm-style`] - Severity: Major

*   **Affected Scope:** [Lines 263-310](docs/designs/skill-builder-agent.md#L263-L310) (Alternatives) — T20
*   **Discrepancy Description:** Các vấn đề review đã nêu:
    *   gán việc loại phương án cho tác giả mà không có link;
    *   thiếu các phương án lớn;
    *   Alternative D gộp hai phương án độc lập;
    *   lý do loại Alternative E so sánh chưa đúng.
*   **Rationale:** (K7-21, Z8-22)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng E7.
    *   Không thêm phương án sandbox khác, vì NG6 đã chốt V1 không dùng sandbox.
    *   Phương án "SkillBuilder chỉ đo, để `skill-creator` soạn" nay đã nằm trong thiết kế (Alternative A viết lại ở vòng 2).
*   ***Proposed Edit:***
    *   **Alternative B, C, D, E:** bỏ chữ "Rejected by author:".
    *   **Alternative D:** tách thành D và D2.
    *   **Alternative E:** lý do mới.
    *   **Alternative I, J (mới).**
    *   **Phase 0:** thêm bài kiểm tra `skills-ref-ts`.

## Ảnh hưởng tới các việc khác

*   **Được giải theo:**
    *   T30: có thêm thư mục `skill/`, `optimize.history.json`, `metrics.json` trong cây thư mục run.
    *   Một phần T34: thống nhất cách gọi `resume`.
    *   T15 xong hẳn.
*   **Còn mở sau vòng này:**
    *   T21 (chi phí: đặt `maxCostUsd` mặc định), T23, T26 (redactor, `.gitignore`, `fast-glob`), T27 (chia phase sau Phase 0).
    *   Phần còn lại của T28; T29 (`Infinity` trong JSON, thứ tự ưu tiên cấu hình).
    *   T31–T33, T35–T37, T39, T40.
