Status: resolved

> **Kết quả (2026-12-11):** Tác giả chọn "auto accept". Cả 5 mục (G1–G5) đã được áp dụng vào `docs/designs/skill-builder-agent.md`. Phần T40 có lỗi lặp khắp tài liệu được ghi là DECLINE trong vòng này, để làm sau lần chạy lại review. Bản trước khi áp dụng: `docs/designs/skill-builder-agent.before-round5.md`. Thay đổi đầy đủ: `goldfish_review_round5.diff`.

# Goldfish Annotated Review Report — vòng 5

**Target:** `docs/designs/skill-builder-agent.md` (`full file`)

**Phạm vi vòng này:** T35–T40 trong `consolidated_review_report.md`. T36 đã xử lý ở vòng 4, nên vòng này gồm 5 việc. Báo cáo các vòng trước: `goldfish_review_report.round1.md` → `round4.md`.

**Văn bản đề xuất đầy đủ:** `docs/designs/skill-builder-agent.round5-proposed.md`. Thay đổi so với tài liệu chính: `goldfish_review_round5.diff` (84 dòng). Tài liệu chính **chưa** bị sửa.

## Các quyết định tôi đã chọn — cần bạn xác nhận

| # | Việc | Phương án trong bản đề xuất |
| :--- | :--- | :--- |
| G1 | Khẳng định quá mức (T35) | • "100% Node.js runtime" → "lõi chạy trên Node.js, không cần Python", kèm danh sách phụ thuộc ngoài (`claude`, `gh`, và Python nếu dùng script của `skill-creator`). <br>• "Hầu hết skill…" → "Ở nhiều nhóm, skill được đưa vào sử dụng sau khi chỉ thử vài prompt mẫu". <br>• "sẽ dẫn đến" → "có thể dẫn đến". <br>• Bỏ "100%" ở G1, Alternative B và F. <br>• Lấy con số "hơn 70% công sức" từ brief cho Alternative C. |
| G2 | Đường dẫn gốc (T37) | Thay `e:\Workspaces\...` bằng: **dự án là một repo git riêng có gốc ở `SkillBuilderAgent/`, cùng cấp với thư mục `docs/` đang chứa tài liệu này.** Đây là giả định của tôi; nếu code nằm ở repo khác, báo tôi. |
| G3 | Cấu trúc tài liệu (T38) | • Bỏ đoạn "Giải pháp đề xuất" trong mục Problem; nội dung đã có ở Overview và Goals. <br>• Nâng "Additional Resources" và "Future Improvements" lên mục cấp 2. <br>• Ghi chú OQ1/OQ2 nói rõ hai câu hỏi đó hỏi gì. <br>• Thêm link `openskills`, `agent-skills-eval`; ghi "cần bổ sung link" cho `gh skill`. <br>• Giải thích HITL, Backlog, EGM ngay chỗ xuất hiện. <br>• G4 đổi tên và nội dung theo vòng lặp mới. <br>• CUJ 1: file cấu hình là tùy chọn. |
| G4 | `SKILL_DESIGN.md` (T39) | **Giữ file này, nhưng sinh bằng code ở bước `package`** từ thư mục skill cuối cùng, không do LLM viết ở bước `design`. File nằm trong thư mục run và được chèn vào mô tả PR, không nằm trong thư mục skill phát hành, nên không bị lệch khi skill được sửa. Thêm `skill-design-doc.ts` và một file test. |
| G5 | Văn phong (T40) | Sửa các câu lỗi đã nêu, ví dụ "Quản lý … quản lý", "chỉ tính 1 lần duy nhất", "giới hạn chặt số token", "Agent chỉ đọc từng file", "nâng cấp an toàn từ V1 lên V2", "ứng dụng web nhẹ". `agentskills-validator` cảnh báo khi `SKILL.md` dài hơn 500 dòng. |

## Phản biện — cần biết trước khi duyệt

*   **G4 khác đề xuất của Stage 8.** Stage 8 (Z8-31) khuyên bỏ hẳn `SKILL_DESIGN.md` ở V1. Tôi giữ file này vì G3 và kế hoạch V2 (PM, Comtor xem sơ đồ) dựa vào nó. Lỗi chính mà review nêu là file bị lệch sau khi `optimize` sửa skill. Lỗi đó được giải bằng cách sinh file từ thư mục cuối cùng. Đổi lại, phần "vai trò" của từng file chỉ suy ra được từ link trong `SKILL.md`, nên sơ đồ có thể thiếu ý nghĩa nghiệp vụ.
*   **G2 là giả định.** Nếu tài liệu thiết kế nằm ở một repo, còn code ở repo khác, câu này phải sửa lại.
*   **T40 chưa sửa hết.** Các lỗi lặp lại khắp tài liệu chưa được sửa, gồm: dùng "&" thay cho "và" trong tiêu đề; "Headless" mang 3 nghĩa; nhiều cách gọi cho cùng một thứ ("máy local", "máy dev", "máy host"); chi tiết lặp lại ở nhiều chỗ. Sửa hết các lỗi này nên làm thành một lượt riêng sau khi chạy lại review, vì sửa văn phong trên một bản còn đổi nhiều thì dễ phải sửa lại.

## Prioritized Findings & AI Suggestions

### [Issue 1] [`egm-style`] - Severity: Major

*   **Affected Scope:** [Lines 11-13](docs/designs/skill-builder-agent.md#L11-L13) (Overview), [22-26](docs/designs/skill-builder-agent.md#L22-L26) (Problem), [34-34](docs/designs/skill-builder-agent.md#L34-L34) (G1), [320-356](docs/designs/skill-builder-agent.md#L320-L356) (Alternatives) — T35, khẳng định quá mức
*   **Discrepancy Description:** Các khẳng định mạnh hơn bằng chứng đang có: "100% Node.js", "Hầu hết skill…", "sẽ dẫn đến", "tường minh 100%", "Chiếm phần lớn công sức". Vòng 2 và 3 đã bỏ hoặc sửa "ép cứng", "tiêu chí xác định", "đảm bảo tái lập".
*   **Rationale:** (K7-25)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng G1. Không có số liệu khảo sát, nên thu hẹp câu khẳng định thay vì bịa số. Con số "hơn 70%" lấy từ brief và được ghi rõ là ước tính của brief.
*   ***Proposed Edit:*** Overview (đoạn 1, đoạn 2); Problem (đoạn mở đầu, mục 1, 2, 3); G1; Alternative A (Cons), B (Cons, Reason), C (tiêu đề, Cons), F (Pros, Cons).

### [Issue 2] [`egm-zoom-out`, `egm-comprehension`, `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`] - Severity: Major

*   **Affected Scope:** [Lines 400-400](docs/designs/skill-builder-agent.md#L400-L400) — T37, đường dẫn gốc
*   **Discrepancy Description:** `e:\Workspaces\Workspaces\SkillBuilderAgent` là đường dẫn trên máy cá nhân, không khớp workspace thật. Không nói package nằm ở đâu so với `docs/`.
*   **Rationale:** (A-N4, C-N8, H9-33)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng G2.
*   ***Proposed Edit:*** đoạn mở đầu "## Detailed Implementation Plan".

### [Issue 3] [`egm-structural`, `egm-design`, `egm-style`, `egm-comprehension`, `egm-zoom-out`] - Severity: Nit

*   **Affected Scope:** [Lines 30-30](docs/designs/skill-builder-agent.md#L30-L30), [37-37](docs/designs/skill-builder-agent.md#L37-L37), [60-60](docs/designs/skill-builder-agent.md#L60-L60), [69-69](docs/designs/skill-builder-agent.md#L69-L69), [379-388](docs/designs/skill-builder-agent.md#L379-L388), [649-649](docs/designs/skill-builder-agent.md#L649-L649) — T38, cấu trúc tài liệu
*   **Discrepancy Description:**
    *   Hai mục "Additional Resources" và "Future Improvements" đang nằm dưới Alternatives.
    *   Ghi chú OQ1/OQ2 không cho biết hai câu hỏi đó hỏi gì.
    *   Thiếu link cho vài nguồn.
    *   Mục Problem lẫn cả phần giải pháp.
    *   HITL, Backlog, EGM chưa được giải thích.
*   **Rationale:** (A-N3, C-N7, C-N11, K7-N1 – K7-N5)
*   ***AI Suggestion:*** PROPOSE FIX, cho một Nit có giá trị sửa.
*   ***Justification:*** Áp dụng G3. Chưa sửa A-N3 (chi tiết lặp lại ở nhiều chỗ), vì phải viết lại nhiều đoạn.
*   ***Proposed Edit:*** bỏ đoạn "Giải pháp đề xuất"; G4; ghi chú OQ; CUJ 1 (Given); tiêu đề và nội dung "Additional Resources", "Future Improvements"; dòng cuối tài liệu.

### [Issue 4] [`egm-zoom-out`, `egm-comprehension`] - Severity: Nit

*   **Affected Scope:** [Lines 36-36](docs/designs/skill-builder-agent.md#L36-L36) (G3), [72-75](docs/designs/skill-builder-agent.md#L72-L75) (CUJ 1), [213-218](docs/designs/skill-builder-agent.md#L213-L218) (mục 4), [540-549](docs/designs/skill-builder-agent.md#L540-L549) (#7, #8) — T39, `SKILL_DESIGN.md`
*   **Discrepancy Description:** File mô tả lại những gì thư mục skill đã thể hiện, và sẽ lệch khi `optimize` sửa skill.
*   **Rationale:** (Z8-31)
*   ***AI Suggestion:*** PROPOSE FIX, theo cách khác với Stage 8: sinh file bằng code thay vì bỏ hẳn (xem phần phản biện).
*   ***Justification:*** Áp dụng G4.
*   ***Proposed Edit:*** G3; CUJ 1 (ý 1 và ý 4); đoạn mở đầu mục 4 và 3 pha; mục 6 (nội dung PR); #7 `design.ts`; #8 `package.ts`; #14 (thêm `skill-design-doc.ts`); #18 (thêm test); Future (V2).

### [Issue 5] [`egm-style`, `egm-implementation-readiness`] - Severity: Nit

*   **Affected Scope:** [Lines 249-249](docs/designs/skill-builder-agent.md#L249-L249), [293-293](docs/designs/skill-builder-agent.md#L293-L293), [390-390](docs/designs/skill-builder-agent.md#L390-L390), [531-531](docs/designs/skill-builder-agent.md#L531-L531) — T40, văn phong
*   **Discrepancy Description:** Từ thừa, lặp từ, tính từ chủ quan, và giới hạn không có hành vi đi kèm.
*   **Rationale:** (K7-N11 – K7-N30, H9-N4 – H9-N6)
*   ***AI Suggestion:*** PROPOSE FIX cho các lỗi cụ thể, gọn; DECLINE cho phần còn lại (lỗi lặp lại khắp tài liệu, xem phần phản biện).
*   ***Justification:*** Nhiều lỗi văn phong khác đã tự hết cùng các đoạn được viết lại ở vòng 1–4.
*   ***Proposed Edit:*** baseline cache; NFR Rollout; Future (V2); #6 `state-store.ts`; Phase 1–3 ở mục 4.

## Sau vòng này

*   **T1–T40:** mọi việc đã được xử lý, tự hết, hoặc bị decline có ghi lý do. Ngoại lệ là các việc kỹ thuật còn mở từ vòng 4:
    *   T30: định dạng `run-id`, ghi file atomic.
    *   T31: bảng lệnh × cờ đầy đủ.
    *   T32: test case cụ thể cho từng file test.
    *   T33: timeout, kill cả cây tiến trình.
*   **Phần T40 bị decline** (lỗi văn phong lặp khắp tài liệu) nên làm sau lần chạy lại review.
