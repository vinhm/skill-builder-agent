# Báo cáo review tổng hợp — `SkillBuilderAgent`

*   **Tài liệu được review:** `SkillBuilderAgent/docs/designs/skill-builder-agent.md` (462 dòng, Status: Proposed). File `SkillBuilderAgent/design_draft.md` có cùng nội dung, chỉ khác dòng Status và link tới `concepts_brief.md`.
    *   Phần đặc tả tính năng: dòng 1–295
    *   Phần kế hoạch hiện thực: dòng 296–462 (từ "## Detailed Implementation Plan")
*   **Cách chạy:** Chạy liền 5 stage, không dừng giữa chừng. Mỗi reviewer chạy trong một phiên riêng, không thấy hội thoại hay kết luận của reviewer khác. Riêng Stage 8 được đọc báo cáo của Stage 5, 6 và 7.
*   **Tài liệu không bị sửa** trong lần review này. Mọi đề xuất dưới đây chưa được áp dụng.
*   **Ngữ cảnh nền đưa cho reviewer:** `concepts_brief.md`; `goldfish_context/anthropic-equipping-agents-with-agent-skills.md` (trích chữ từ bản MHTML người dùng lưu); `goldfish_context/` README của `agentskills`, `anthropics/skills`, `promptfoo`. Ba README chỉ là trang giới thiệu repo, không có mã nguồn.
*   **Reviewer không chạy được:** không có.
*   **Ngày:** 2026-12-11

## Cập nhật sau vòng xử lý thứ nhất (2026-12-11)

Tác giả quyết định:

1.  Agent chạy ngay trên máy local, dùng CLI thật. Trước mỗi lần chạy, người dùng xác nhận một bảng tác động gồm: tool được dùng, file `scripts/`, thư mục làm việc, số lượt gọi agent, chi phí ước tính. Eval giữ nguyên `HOME` để CLI dùng phiên đăng nhập sẵn có.
2.  V1 không có CI. Thiết kế CI để sau.

Tài liệu đã được sửa theo các quyết định này. Chi tiết từng sửa đổi nằm trong `goldfish_review_report.md`; bản gốc trước khi sửa là `docs/designs/skill-builder-agent.before-resolve.md`.

| Việc | Trạng thái |
| :--- | :--- |
| T1 Ranh giới cách ly | **Đã xử lý.** Bỏ Docker; thêm `HostExecGuard`, `ImpactConfirmer`, NG6, Alternative G, OQ4. |
| T2 Harness trên CI | **Đã xử lý.** CI ra khỏi V1 (NG7); bỏ `HeadlessApiAdapter`. Điều kiện cho CI sau này đã ghi ở Future Improvements. |
| T3 Bộ test cho CI | **Hoãn cùng CI**, đã ghi ở Future Improvements. Rủi ro còn lại: test do QC viết chỉ nằm trong thư mục bị gitignore. |
| T22 PR hạ chuẩn cổng | **Tự hết** (không có cổng CI). Đã ghi ở Future Improvements. |
| T25 Đặc tả Docker | **Tự hết** (không dùng Docker). |
| T17 Prompt injection | **Một phần.** Đã đổi "Chặn" thành "Giảm thiểu" và nêu các lớp kiểm soát còn lại. Chưa thêm CODEOWNERS. |
| T36 Non-Goals, OCR | **Một phần.** Đã tách NG4. Phần OCR chưa xử lý. |
| T15, T29, T31, T10 | **Nhỏ đi.** Nhãn mode không còn chọn sandbox; không cần quy tắc nhận biết CI; đã bỏ workflow CI và phần token CI. |

**Còn chặn:** T4–T11. Việc nên làm tiếp là **T12 (chốt phạm vi V1)**, vì nó làm T7–T10 nhỏ đi đáng kể.

## Cập nhật sau vòng xử lý thứ hai (2026-12-11)

Tác giả quyết định:

1.  V1 chỉ hỗ trợ Claude Code; GitHub Copilot để sau.
2.  Nguồn GitHub, Backlog, Notion, Confluence được đọc bằng cách nhờ Claude Code dùng các MCP server người dùng đã cấu hình.
3.  Registry, dashboard, rollback và `inspect` làm ngay ở V1.
4.  Đóng gói vào `.claude/skills/`.
5.  Dùng `skill-creator` của Anthropic cho bước soạn và bước sửa skill.

Chi tiết: `goldfish_review_report.md` (vòng 2) và `goldfish_review_round2.diff`. Bản trước vòng 2: `docs/designs/skill-builder-agent.before-round2.md`.

| Việc | Trạng thái |
| :--- | :--- |
| T4 Đường gọi LLM | **Đã xử lý.** Gọi qua `claude -p`, có prompt và schema Zod cho từng bước. |
| T5 Điểm số | **Đã xử lý.** Một công thức (`TriggerF1` + `QualityWinRate` chấm theo cặp); ngưỡng tạm `0.70`. |
| T6 Sự kiện kích hoạt | **Đã xử lý.** Có quy tắc nhận biết kích hoạt và Phase 0 với tiêu chí đạt. |
| T7 Nguồn MCP | **Đã xử lý.** Dùng `AgentMcpSource` (cú pháp `mcp:<server>:<tham chiếu>`, lấy nội dung từ kết quả gọi tool). |
| T8 Bước pipeline, danh sách file | **Đã xử lý.** 7 bước; thêm `ingest.ts`, `eval.ts`, `package.ts`; liệt kê rõ lệnh và file test. |
| T9 Schema, kiểu port | **Đã xử lý.** Có kiểu cụ thể; còn thiếu file YAML mẫu cho bộ test. |
| T10 Phát hành, registry, rollback | **Đã xử lý.** Mỗi skill một manifest có lịch sử; cache theo SHA; rollback qua lịch sử commit; không dùng tag. |
| T11 Sinh bộ test | **Đã xử lý.** Có số lượng và tỉ lệ chia tập; `grader`/`comparator` dùng cho bộ chấm. |
| T12 Phạm vi V1 | **Một phần.** Thu hẹp còn Claude Code và bỏ `import`. Registry, dashboard, rollback được giữ theo quyết định tác giả, trái với đề xuất của Stage 5 (A-M3). |
| T16 Test va chạm | **Đã xử lý** theo T11: bỏ ở V1; precision đo được là cận trên. |
| T24 Đóng gói hai target | **Đã xử lý:** chỉ Claude Code. |
| T15 | **Một phần.** Đã bỏ `UnitTestPassRate`; nhãn `procedural`/`scripted` vẫn còn. |
| T14 | **Một phần.** Bộ sửa không còn đọc được holdout. Holdout vẫn được chấm mỗi vòng để dừng hoặc chọn vòng. |
| T28 | **Một phần.** `tsconfig` đã có `module: "NodeNext"` và `jsx`. |

**Không còn việc chặn nào trong danh sách T1–T11.** Còn mở:

*   T13: trạng thái dừng và mã thoát.
*   Phần còn lại của T14.
*   T17–T21: CODEOWNERS, Risks, chỉ số cho Goals, Alternatives, chi phí.
*   T23, T26, T27 (mới có Phase 0), phần còn lại của T28, T29–T33, T35–T37, T39, T40.

Nhiều giả định đang ghi "(cần xác minh)" sẽ được trả lời ở Phase 0.

## Cập nhật sau vòng xử lý thứ ba (2026-12-11)

Tác giả chấp nhận toàn bộ đề xuất cho T13–T20 ("auto accept"). Chi tiết: `goldfish_review_report.md` (vòng 3) và `goldfish_review_round3.diff`. Bản trước vòng 3: `docs/designs/skill-builder-agent.before-round3.md`.

| Việc | Trạng thái |
| :--- | :--- |
| T13 Trạng thái và mã thoát | **Đã xử lý.** Một bảng duy nhất ở mục 2; thêm trạng thái `ABORTED`; đi ngang không còn trả mã `4`; `resume` luôn chạy lại từ `eval`; core trả `RunResult`. |
| T14 Holdout và bộ sửa | **Đã xử lý.** Holdout chỉ chấm một lần ở cuối; chọn vòng theo tập `optimization`; bộ sửa chỉ sửa `SKILL.md` và `references/`; thêm `optimize-report.md` và OQ5. |
| T15 Nhãn `procedural`/`scripted` | **Đã xử lý.** Bỏ nhãn; `skill-creator` tự quyết `scripts/`; thêm `--no-scripts`. |
| T17 Prompt injection | **Đã xử lý.** Thêm `CODEOWNERS` cho `scripts/`; PR liệt kê `scripts/` và nguồn đã dùng. |
| T18 Risks & Mitigations | **Đã xử lý.** Mục mới, bảng 12 rủi ro; thêm `runner.judgeModel`. |
| T19 Chỉ số cho Goals | **Đã xử lý.** S1–S3, giá trị tạm. |
| T20 Alternatives | **Đã xử lý.** Bỏ "Rejected by author:"; tách D/D2; sửa lý do của E; thêm I (plugin marketplace) và J (`skills-ref-ts`). |
| T30 State store | **Một phần.** Cây thư mục run có thêm `skill/`, `optimize.history.json`, `metrics.json`. |

**Còn mở:**

*   T21: chi phí, chưa có `maxCostUsd` mặc định.
*   T23: dùng lại `promptfoo`.
*   T26: redactor, `fast-glob` / `.gitignore`.
*   T27: chia phase sau Phase 0.
*   Phần còn lại của T28.
*   T29: `Infinity` trong JSON, thứ tự ưu tiên cấu hình.
*   Phần còn lại của T30.
*   T31–T33, T35–T37, T39, T40.

## Cập nhật sau vòng xử lý thứ tư (2026-12-11)

Tác giả chấp nhận toàn bộ đề xuất cho T21–T29 ("auto accept"). Chi tiết: `goldfish_review_report.md` (vòng 4) và `goldfish_review_round4.diff`. Bản trước vòng 4: `docs/designs/skill-builder-agent.before-round4.md`.

| Việc | Trạng thái |
| :--- | :--- |
| T21 Chi phí | **Đã xử lý.** Bỏ "~40–50%"; ước tính khoảng 170 lượt gọi cho một lần `build`; nhóm `budget` (`maxAgentCalls` luôn có hiệu lực); retry và giới hạn chạy song song. |
| T22, T25 | **Tự hết** từ vòng 1. |
| T23 Dùng lại `promptfoo` | **Đã xử lý.** Ghi rõ phần do `promptfoo` làm và phần SkillBuilder tự làm; tắt telemetry, giữ kết quả trong `.skillbuilder/`. |
| T26 Xử lý nguồn | **Đã xử lý.** Dùng `globby` + `isbinaryfile`; bỏ PDF scan; trần token theo nguồn và tổng; redactor bọc `secretlint`; lệnh `clean`. |
| T27 Chia phase | **Đã xử lý.** Phase 0–6, mỗi phase có điểm kiểm tra. |
| T28 Công cụ build | **Đã xử lý.** Node ≥ 22; `package.json`, `tsconfig`, `vitest`, ESLint đầy đủ; tách `bin.ts`; test ranh giới import. |
| T29 Cấu hình | **Đã xử lý.** Bảng đủ mọi khóa; thứ tự ưu tiên; quy tắc secret; bỏ chế độ không giới hạn. |
| T36 Non-Goals, OCR | **Đã xử lý** (NG4 ở vòng 1 và vòng 4; NG5 ở vòng 4). |
| T31, T33, T35 | **Một phần.** Tách `bin.ts`, thêm `clean`, danh sách cờ; dùng `execa`; viết lại câu về ESLint. |

**Còn mở:**

*   T30: định dạng `run-id`, ghi file atomic.
*   Phần còn lại của T31: bảng lệnh × cờ đầy đủ.
*   T32: test case cụ thể cho từng file test.
*   Phần còn lại của T33: timeout, kill cả cây tiến trình.
*   Phần còn lại của T35: "100% Node.js", "Hầu hết skill…".
*   T37: đường dẫn `e:\...`.
*   T39: `SKILL_DESIGN.md`.
*   T40: văn phong.

## Cập nhật sau vòng xử lý thứ năm (2026-12-11)

Tác giả chấp nhận toàn bộ đề xuất cho T35–T40 ("auto accept"). Chi tiết: `goldfish_review_report.md` (vòng 5) và `goldfish_review_round5.diff`. Bản trước vòng 5: `docs/designs/skill-builder-agent.before-round5.md`.

| Việc | Trạng thái |
| :--- | :--- |
| T35 Khẳng định quá mức | **Đã xử lý.** "100% Node.js", "Hầu hết skill…", "sẽ dẫn đến", "tường minh 100%" đều đã được viết lại. |
| T37 Đường dẫn gốc | **Đã xử lý.** Repo git riêng, gốc ở `SkillBuilderAgent/` (giả định đã được tác giả chấp nhận). |
| T38 Cấu trúc tài liệu | **Đã xử lý,** trừ A-N3 (chi tiết lặp lại ở nhiều chỗ). |
| T39 `SKILL_DESIGN.md` | **Đã xử lý theo cách khác Stage 8:** sinh bằng code ở bước `package`, chèn vào PR, không nằm trong thư mục skill. |
| T40 Văn phong | **Một phần.** Đã sửa các lỗi cụ thể. Lỗi lặp khắp tài liệu (dùng "&", "Headless" mang 3 nghĩa, nhiều tên cho một thứ) được hoãn tới sau lần chạy lại review. |

## Tổng kết sau 5 vòng xử lý

*   Tài liệu: `docs/designs/skill-builder-agent.md`, 650 dòng (bản gốc 462 dòng).
*   Các bản lưu theo từng vòng: `skill-builder-agent.before-resolve.md`, `before-round2.md` … `before-round5.md`.
*   **Đã xử lý hoặc tự hết:** T1–T29, T34–T39; một phần T30, T31, T33, T40.
*   **Còn mở:**
    *   T30: định dạng `run-id`, ghi file atomic.
    *   T31: bảng lệnh × cờ đầy đủ.
    *   T32: test case cụ thể cho từng file test.
    *   T33: timeout, kill cả cây tiến trình.
    *   Phần văn phong còn lại của T40.
*   **Quyết định của tác giả trái với đề xuất của reviewer** (đã ghi trong tài liệu):
    *   Giữ registry, dashboard, rollback ở V1 (Stage 5 A-M3 đề xuất hoãn).
    *   Giữ `SKILL_DESIGN.md` (Stage 8 Z8-31 đề xuất bỏ).
*   **Chưa có reviewer độc lập nào đọc các phần thêm mới qua 5 vòng.** Nên chạy lại review một lần trên bản hiện tại.

## Cập nhật sau vòng xử lý thứ sáu (2026-12-11)

Tác giả chấp nhận toàn bộ đề xuất cho T30–T33 và phần văn phong còn lại của T40 ("auto accept"). Chi tiết: `goldfish_review_report.md` (vòng 6) và `goldfish_review_round6.diff`. Bản trước vòng 6: `docs/designs/skill-builder-agent.before-round6.md`.

| Việc | Trạng thái |
| :--- | :--- |
| T30 State store, resume | **Đã xử lý.** Định dạng `run-id`; ghi file tạm rồi `rename`; khóa `.lock`; kiểm tra `schema_version` và artifact khi `resume`. |
| T31 CLI | **Đã xử lý.** Bảng 12 lệnh × tham số × cờ × mã thoát ở mục 6; `publish <run-id>` chỉ khi đã `PASSED`. |
| T32 Test case | **Đã xử lý.** Bảng 61 test case; thêm `state-store`, `process-runner`, `cli` test. |
| T33 Gọi tiến trình | **Đã xử lý.** `process-runner.ts` dùng `execa`: stdin, giới hạn output, timeout dừng cả cây tiến trình (Windows cần xác minh). |
| T40 Văn phong | **Đã xử lý**, trừ A-N3 (chi tiết lặp lại ở nhiều chỗ; DECLINE). |

**Trạng thái chung:** T1–T40 đã được xử lý, tự hết, hoặc decline có ghi lý do. Tài liệu hiện dài 743 dòng (bản gốc 462). Có 6 bản lưu theo từng vòng trong `docs/designs/`.

**Việc nên làm tiếp:** chạy lại review trên bản hiện tại, ít nhất Stage 8 (phạm vi) và Stage 9 (sẵn sàng hiện thực). Lý do:

*   Toàn bộ phần thêm mới qua 6 vòng chưa được reviewer độc lập nào đọc.
*   Nhiều giả định đang ghi "(cần xác minh)" và phải được trả lời ở Phase 0.

## Kết luận

**Chưa sẵn sàng để hiện thực.** Sau khi gộp 5 báo cáo còn **11 việc chặn**, **26 việc lớn** và **3 nhóm việc nhỏ**.

Vấn đề không nằm ở cách viết, mà ở 3 quyết định kiến trúc còn bỏ ngỏ. Cả 3 đều được nhiều reviewer tìm ra độc lập:

1.  **Khi eval, agent CLI chạy ở đâu** (T1). Sandbox hiện chỉ bao `scripts/`, còn agent chạy trên máy host với cờ quyền rộng.
2.  **CI đo bằng cái gì** (T2). CI gọi API thẳng, không qua Claude Code hay Copilot thật, nên không đo được việc kích hoạt skill.
3.  **Bộ test nằm ở đâu** (T3). Bộ test chỉ nằm trong `.skillbuilder/`, mà thư mục này bị gitignore, nên CI không có gì để chạy.

Ngoài ra, phạm vi V1 quá rộng so với vấn đề gốc là "chưa đo được chất lượng skill" (T12). Stage 8 chỉ ra rằng khoảng 1/3 lỗi lớn của Stage 7 tự hết nếu hoãn phần MCP, registry, dashboard và hai target.

| Stage | Báo cáo | Chặn | Lớn | Nhỏ |
| :--- | :--- | ---: | ---: | ---: |
| 5 — Xem lại phạm vi | `zoom_out_report.md` | 2 | 16 | 8 |
| 6 — Kiểm tra mức dễ hiểu | `comprehension_report.md` | 0 | 15 | 11 |
| 7 — Phản biện đặc tả (đã gộp) | `critic_report.md` | 3 | 25 | 30 |
| 8 — Xem lại phạm vi lần hai | `intermediate_zoom_out_report.md` | 3 | 17 | 12 |
| 9 — Sẵn sàng hiện thực (đã gộp) | `implementation_readiness_report.md` | 12 | 21 | 8 |
| **Tổng hợp (bảng này)** | `consolidated_review_report.md` | **11** | **26** | **3 nhóm** |

**So với lần review Stage 9 trước** (`implementation_readiness_report.prev.md`): cả 6 lỗi chặn của lần đó vẫn còn trong tài liệu.

Mức độ: 🔴 Chặn (phải sửa trước khi làm) · 🟡 Lớn · 🟢 Nhỏ. Mỗi việc chặn và việc lớn có một trích dẫn kiểm tra được: tên mục trong `skill-builder-agent.md` cộng một câu trích nguyên văn. Mã T1–T40 chỉ dùng để tra cứu, và luôn có tên việc đi kèm.

--------------------------------------------------------------------------------

## Thứ tự sửa đề xuất

Theo Stage 8, nên **cắt phạm vi trước, vá sau**. Nếu vá trước, phần lớn công sức sẽ đổ vào những phần sẽ bị hoãn.

1.  **Chốt phạm vi V1** (T12): hoãn tự quét MCP, registry, dashboard và rollback riêng, bản Copilot riêng. Bỏ `UnitTestPassRate` và nhãn `procedural`/`scripted` (T15). Bỏ lệnh `import` và cho `eval` nhận bất kỳ thư mục skill nào.
2.  **Làm thử nghiệm nhỏ trước khi dựng kiến trúc** (T6): 1 skill viết tay, `promptfoo`, 2 CLI thật, khoảng 20 prompt (có prompt âm). Thử nghiệm này trả lời 3 câu: đọc được sự kiện kích hoạt skill không; nhiễu giữa các lần chạy lớn cỡ nào (cho T5); chi phí thật là bao nhiêu (cho T21).
3.  **Vá các việc chặn ở dạng nhỏ nhất:**
    *   một container cho cả agent (T1);
    *   cùng một harness ở local và CI (T2);
    *   commit bộ test ở định dạng `promptfoo` (T3);
    *   một đường gọi LLM, dùng lại thứ có sẵn (T4);
    *   định nghĩa điểm số (T5);
    *   ai tạo tag (T10);
    *   cách sinh test (T11).

    Sau khi cắt phạm vi, T7, T8, T9 nhỏ đi nhiều.
4.  **Viết lại phần kế hoạch hiện thực theo phase** (T27), kèm `package.json` và `tsconfig.json` đầy đủ (T28), bảng cấu hình (T29) và bảng test case (T32).
5.  **Viết các mục còn thiếu theo chuẩn** cho phần còn lại: Risks (T18), chỉ số cho Goals (T19), Alternatives (T20).
6.  **Sửa tên gọi và văn phong sau cùng** (T34, T35, T40). Nhiều tên đang lệch sẽ tự biến mất khi cắt phạm vi.

## Đề xuất mâu thuẫn nhau giữa các reviewer

| Mâu thuẫn | Bên A | Bên B | Đề xuất của Stage 8 |
| :--- | :--- | :--- | :--- |
| Đóng gói hai target | Đóng gói riêng từng target rồi eval riêng (Stage 7, K7-12; Stage 5, B-8) | Chỉ xuất một thư mục chuẩn (Stage 7, K7-13; Stage 5, A-M9) | Một thư mục. Khi đó bản được eval chính là bản phát hành (Z8-13). |
| Lệnh `import` | Chuyển sang Future Improvements (Stage 7, K7-23) | Đo skill viết tay là bậc đầu của V1 (Stage 5, A-M1) | Bỏ lệnh `import`. Cho `eval <skill-dir>` nhận mọi thư mục skill (Z8-15). |
| Phần A và B của Stage 5 | Hoãn registry, MCP, hai target (A-M3, A-M4, A-M9) | Làm cứng thêm chính các phần đó (B-2, B-3, B-4, B-7, B-8) | Cắt theo phần A trước. Đề xuất nào của phần B gắn với phần bị hoãn thì hoãn theo (Z8-26). |
| Holdout | Chia ba tập: tối ưu, kiểm định, test cuối (K7-6, B-5) | — | Vòng lặp không đọc holdout. Chọn vòng theo tập tối ưu. Holdout chỉ chạy một lần ở cổng cuối (Z8-8). |
| Giấu holdout khỏi bộ sửa | Để ở nhánh/repo được bảo vệ hoặc secret của CI (K7-3) | — | Định nghĩa bộ sửa là một lời gọi LLM chỉ nhận `SKILL.md` và trace lỗi. Khi đó không cần chỗ giấu (Z8-29). |

--------------------------------------------------------------------------------

## 🔴 Việc chặn

### T1. Chốt ranh giới cách ly khi eval: agent chạy ở đâu, đăng nhập bằng gì

*   **Trích dẫn:** `skill-builder-agent.md` → "### 5. Động cơ Eval (`promptfoo`), Tối ưu chống Overfit & Cách ly thực thi" — "Mặc định chạy trong Docker container (`--network=none`, `--read-only`, `--cap-drop=ALL`, giới hạn CPU/RAM/timeout)"; cùng mục — "không kế thừa `~/.claude`, `~/.copilot`"
*   **Vấn đề:**
    *   Khi eval, chính `claude`/`copilot` tự chạy `scripts/` bằng tool shell của nó, trên máy host, với `--allow-all-tools` hoặc `dontAsk`. Docker chỉ bọc lệnh do SkillBuilder tự chạy. Nếu đưa cả agent vào container thì `--network=none` chặn luôn lời gọi model.
    *   Tầng `procedural` chỉ là một thư mục tạm, không phải sandbox. Agent vẫn đọc được `~/.ssh` bằng đường dẫn tuyệt đối.
    *   Đổi `HOME` làm CLI mất đăng nhập. Trên Windows, đổi `HOME` cũng không có tác dụng, vì Node đọc `USERPROFILE`.
*   **Cách sửa nhỏ nhất (Stage 8):** Dùng một ranh giới duy nhất: agent CLI, workspace và skill cùng chạy trong container. Credential duy nhất đưa vào là key gọi model, qua biến môi trường. Bỏ `clean-room.ts`, hai tầng `procedural`/`scripted`, port `ExecutionRuntime` và `--allow-host-exec`. Chọn rõ một trong hai: dựng proxy chỉ cho đi tới endpoint model, hoặc ghi vào rủi ro còn lại rằng container có mạng ra ngoài.
*   **Nguồn:** A-B1, B-1, C-5, C-7, K7-1, K7-26, Z8-1, H9-6, H9-7, H9-N7

### T2. Chạy cùng một harness ở local và CI

*   **Trích dẫn:** `skill-builder-agent.md` → "### 5. …" — "`HeadlessApiAdapter` (mặc định trên GitHub Actions/CI): gọi trực tiếp qua API key"; "## Goals" (G5)
*   **Vấn đề:** Gọi API thẳng thì không có bước nạp skill, không có tool đọc `SKILL.md`, nên không có `TriggerTrace`. Với `OPENAI_API_KEY` và GitHub Models thì không có harness skill nào. Cổng chặn merge ở CUJ 3 vì vậy đo một hệ khác với hệ người dùng thật sự chạy, và chữ "nhất quán" ở G5 không có cơ sở.
*   **Cách sửa nhỏ nhất:** Bỏ `HeadlessApiAdapter`, `OPENAI_API_KEY` và GitHub Models. Trên CI chạy đúng CLI bằng key, hoặc dùng Claude Agent SDK (bài Anthropic xác nhận SDK này hỗ trợ Skills), trong cùng container như T1. Nếu Copilot không chạy được trên CI thì ghi "V1 không chặn cổng Copilot trên CI". Ghi harness vào `eval.report.json`.
*   **Nguồn:** A-B2, B-4, C-4, K7-2, Z8-2, H9-5

### T3. Commit bộ test để CI có cái để chạy

*   **Trích dẫn:** `skill-builder-agent.md` → "### 2. Hợp đồng dữ liệu giữa 8 giai đoạn (Versioned Artifact Contracts)" — "thư mục `.skillbuilder/` mặc định nằm trong `.gitignore`"
*   **Vấn đề:** `04-eval.suite.yaml`, kể cả test thật do QC nộp ở CUJ 2, chỉ nằm trong `.skillbuilder/runs/<run-id>/`. Checkout mới trên CI không có run nào. Skill viết tay hoặc skill được `import` không có bộ test. Stage 5 bỏ sót điểm này.
*   **Cách sửa nhỏ nhất:** Commit bộ test cạnh skill, ngoài thư mục được phát hành. Viết thẳng ở định dạng cấu hình gốc của `promptfoo`, nhờ đó bỏ được `EvalSuiteSchema` riêng. Chốt cú pháp, ví dụ `skillbuilder eval <skill-path> --ci`. Không có bộ test thì trả mã `2`.
*   **Nguồn:** C-10, K7-3, Z8-3, H9-9

### T4. Chốt đường gọi LLM cho các bước sinh nội dung và chấm điểm

*   **Trích dẫn:** `skill-builder-agent.md` → "#### 4. `src/core/ports/interfaces.ts` (Create)" — "`LlmProvider`: `generateStructured<T>(prompt, schema): Promise<T>`."
*   **Vấn đề:** Các bước `analyze`, `design`, `test-gen`, bộ sửa trong `optimize` và bộ chấm điểm đều cần LLM. Nhưng:
    *   Không file nào hiện thực port `LlmProvider`, và không có SDK LLM nào trong dependency.
    *   Không có model mặc định, nguồn key cho local, file prompt hay schema đầu ra.
    *   CUJ 1 chỉ giả định CLI đã đăng nhập.
    *   "custom LLM base URL" chỉ xuất hiện ở NFR.
*   **Cách sửa nhỏ nhất:** Dùng lại lớp provider của `promptfoo` (đã là dependency, có Azure và Bedrock), hoặc `claude -p` trong container. Như vậy bước sinh và bước eval dùng cùng một đường xác thực. Model chấm khác model sinh chỉ là một khóa cấu hình. Liệt kê file prompt và schema đầu ra cho từng bước.
*   **Nguồn:** A-M8, C-9, K7-8, Z8-6, H9-1

### T5. Định nghĩa điểm số và ngưỡng đạt

*   **Trích dẫn:** `skill-builder-agent.md` → "### 5. …" — "`Score = 0.50 * TriggerF1 + 0.50 * QualityDeltaVsBaseline`"; "#### 2. …" — "`scoring` (trọng số `triggerF1`, `qualityDelta`, `testPassRate` và `passThreshold`)"
*   **Vấn đề:**
    *   `QualityDeltaVsBaseline` chưa được định nghĩa: chấm bằng gì, thang đo nào, có âm được không, chuẩn hóa ra sao.
    *   Không nói điểm của tập nào được so với ngưỡng.
    *   `passThreshold` không có giá trị mặc định, nên mã `0`/`1` không quyết định được.
    *   Có hai công thức, nhưng config chỉ có một bộ trọng số.
    *   Một đại lượng mang nhiều tên khác nhau.
    *   Tổng có trọng số cho phép đổi chỉ số này lấy chỉ số kia.
*   **Cách sửa nhỏ nhất:** Định nghĩa thang đo và cách chấm. Dùng một công thức (xem T15). Đặt ngưỡng tạm, ghi rõ là tạm theo OQ3. Số lần chạy lặp là một tham số cố định. Chưa cần thiết kế thống kê: độ dao động thật lấy từ thử nghiệm ở T6.
*   **Nguồn:** A-N2, B-9, C-3, K7-5, Z8-5, H9-11

### T6. Chứng minh đọc được sự kiện "skill được kích hoạt", trước khi dựng kiến trúc

*   **Trích dẫn:** `skill-builder-agent.md` → "#### 12. …" — "parse stream JSONL trích xuất `TriggerTrace` và token usage."; "### Verification Plan" — "chạy thử 1 bài kiểm chứng thực tế trên 1 skill mẫu"
*   **Vấn đề:**
    *   Toàn bộ giá trị sản phẩm dựa vào việc đọc được từ output của `claude`/`copilot` hai điều: skill nào được kích hoạt, và file `references/` nào được đọc.
    *   Không có quy tắc ánh xạ sự kiện, không có ví dụ, và chưa xác nhận `copilot --output-format=json` có xuất sự kiện gọi tool (cần xác minh).
    *   Bài Anthropic tả việc kích hoạt bằng cách gọi Bash để đọc `SKILL.md`, nên cần cả hai luật.
    *   Kế hoạch dựng 18 nhóm file, test bằng mock, đến cuối mới chạy thật một lần.
*   **Cách sửa:** Làm thử nghiệm nhỏ trước (bước 2 của thứ tự sửa). Ghi bảng ánh xạ sự kiện → `TriggerTrace` cho từng runner, kèm fixture JSONL mẫu. Ghi phiên bản CLI tối thiểu mà `doctor` kiểm tra.
*   **Nguồn:** A-M2, H9-4

### T7. Nguồn MCP: hoãn tự quét, hoặc chỉ dùng file cấu hình tường minh

*   **Trích dẫn:** `skill-builder-agent.md` → "### 3. Tầng Ingest thuần TypeScript & Tự động nạp MCP/CLI trên máy local" — "Project-level: `./.mcp.json`"; "### CUJ 1" — "--source mcp://notion/page-123"
*   **Vấn đề:**
    *   Cú pháp `mcp://…` chưa được định nghĩa, cũng chưa có cách chọn tool cho từng server. Mỗi server lại cần mã riêng, tức đúng loại connector mà Alternative C đã loại.
    *   Server từ xa dùng OAuth lưu token trong host, nên muốn dùng phải tự làm OAuth, trái NG3.
    *   Định dạng file cấu hình khác nhau giữa các host, và có đường dẫn sai (cần xác minh).
    *   `./.mcp.json` của một repo lạ có ưu tiên cao nhất, nghĩa là chạy lệnh tùy ý mà không ai duyệt.
*   **Cách sửa nhỏ nhất:** V1 chỉ nhận file và thư mục local. Nếu vẫn cần MCP thì chỉ làm Alternative F: một file cấu hình viết tường minh, vốn CI cũng cần qua `SKILLBUILDER_MCP_CONFIG`. Như vậy không cần allowlist hay file khóa.
*   **Nguồn:** A-M4, B-2, C-8, K7-9, K7-10, Z8-11, H9-8, H9-21

### T8. Nói rõ pipeline có những bước nào và dừng ở đâu; liệt kê đủ file

*   **Trích dẫn:** `skill-builder-agent.md` → "## Detailed Implementation Plan" — "Toàn bộ các file cần tạo được liệt kê dưới đây theo đúng thứ tự phụ thuộc"; "#### 6. …" — "`orchestrator.ts`: Điều phối tuần tự 8 bước"
*   **Vấn đề:**
    *   Giai đoạn 8 có nhiều tên và không rõ làm gì.
    *   Chỉ có file cho 4/8 bước: không có `ingest`, `eval`, `package`, `registry`.
    *   Test e2e chỉ chạy 7 bước.
    *   Danh sách file dùng glob và thiếu: `dashboard.ts`, `vitest.config.ts`, fixtures, file prompt, Dockerfile, CI của chính công cụ.
*   **Cách sửa nhỏ nhất:** Pipeline dừng ở `package` (hoặc ở `optimize` nếu chỉ còn một thư mục, xem T24). `publish` và `list` là lệnh riêng. Thêm bảng giai đoạn → đầu vào → đầu ra. Liệt kê từng đường dẫn file đầy đủ.
*   **Nguồn:** C-1, C-N10, Z8-10, H9-2, H9-14

### T9. Viết đủ schema artifact và kiểu của port

*   **Trích dẫn:** `skill-builder-agent.md` → "#### 3. `src/core/schemas/artifacts.ts` (Create)" — "`RegistryIndexSchema` (`skills-registry.json`)"
*   **Vấn đề:**
    *   Các schema chỉ có tên trường, không có kiểu, không nói trường nào bắt buộc.
    *   `RegistryIndexSchema` và `TriggerTraceSchema` không có trường nào.
    *   `EvalSuite` là file người dùng sửa tay nhưng không có định dạng cho một test case.
    *   Chưa có các kiểu `RunnerInput`, `RunnerOutput`, `SandboxPolicy`, `ExecResult`…
    *   Chữ ký `runSuite` không chọn được tập test hay nhánh có/không skill.
    *   Cây artifact thiếu `metrics.json` và file lịch sử optimize.
    *   Mục 3 có 10 schema, nhưng mục 18 nói "8 artifact".
*   **Cách sửa nhỏ nhất:** Viết đủ schema hoặc bảng trường, kiểu, ràng buộc, kèm YAML và JSON mẫu. Theo Stage 8 (Z8-10), chỉ đánh version cho thứ được phát hành, không thêm artifact có version chỉ để cho đủ 8.
*   **Nguồn:** C-N4, K7-22, H9-3, H9-N8

### T10. Chốt luồng phát hành: ai tạo tag, tag tên gì, quay lại bản cũ thế nào

*   **Trích dẫn:** `skill-builder-agent.md` → "### CUJ 3: Kiểm chứng tự động trên GitHub Actions và phát hành qua PR lên GitHub Enterprise" — "Khi PR được duyệt và merge, hệ thống tạo SemVer tag"; "#### 15. …" — "hỗ trợ gắn SemVer tag và tuân thủ cấu trúc tương thích `gh skill`."
*   **Vấn đề:**
    *   Sau khi merge thì CLI đã thoát, và không có workflow nào chạy khi merge.
    *   Mọi PR publish song song sửa cùng `skills-registry.json`, nên sẽ conflict.
    *   Chưa có quy ước tag khi một repo chứa nhiều skill, chưa có quy tắc tăng version.
    *   Bố cục repo "tương thích `gh skill`" chưa được mô tả, và không có link nguồn.
    *   `GITHUB_TOKEN` không mở được PR ở repo khác, và PR do nó tạo không kích hoạt workflow (cần xác minh – tin cậy cao).
    *   `O(1)` không phải số lời gọi API, và file chỉ mục không lưu lịch sử.
*   **Cách sửa nhỏ nhất (Stage 8):** V1 chỉ có `publish` mở PR. Quay lại bản cũ bằng revert PR. `list` đọc cây thư mục. Hoãn `skills-registry.json`, cache ETag, dashboard và lệnh `rollback`. Còn một câu phải trả lời: không tạo tag (dùng SHA của merge), hay người merge tự tạo tag. Chốt dùng PAT hay GitHub App token.
*   **Nguồn:** A-M3, B-7, C-11, C-N1, K7-11, K7-N10, Z8-12, Z8-30, H9-10, H9-25

### T11. Chốt cách sinh bộ test; đặt `grader`/`comparator`/`analyzer` đúng bước

*   **Trích dẫn:** `skill-builder-agent.md` → "#### 7. `src/core/stages/analyze.ts`, `src/core/stages/design.ts`, `src/core/stages/test-gen.ts` (Create)" — "Port mẫu `grader`/`comparator`/`analyzer` của `anthropics/skills` sang TypeScript để sinh `04-eval.suite.yaml`"
*   **Vấn đề:**
    *   Ba vai trò này là chấm điểm, so sánh và phân tích lỗi, không phải sinh test.
    *   Mã nguồn của chúng không có trong ngữ cảnh, nên không "port" được (cần xác minh).
    *   Không nói số case mỗi loại, tỉ lệ chia tập, cách sinh prompt âm gần giống.
*   **Cách sửa:** `grader` và `comparator` thuộc `eval` (dùng assertion của promptfoo cộng prompt gốc). `analyzer` thuộc `optimize`. Đổi "port sang TypeScript" thành "dùng lại prompt, viết một vòng lặp mỏng". Ghi thuật toán sinh test: số lượng, tỉ lệ, seed.
*   **Nguồn:** A-M6, C-15, H9-12

--------------------------------------------------------------------------------

## 🟡 Việc lớn

### Phạm vi và cấu trúc thiết kế

**T12. Chốt phạm vi V1 và bỏ phần làm trước cho tương lai**
*   **Trích dẫn:** `skill-builder-agent.md` → "## Non-Functional Requirements" — "Hỗ trợ lệnh `skillbuilder import <path>` để tiếp nhận các skill viết tay sẵn có"; "### 2. …" — "Mỗi artifact đều mang trường `schema_version: "1.0"`"
*   **Vấn đề:**
    *   V1 cố giải cả 5 nút thắt, trong khi chỗ chưa ai giải là đo chất lượng skill.
    *   Đo skill viết tay là đường ngắn nhất ra giá trị, nhưng chỉ xuất hiện ở một dòng NFR, không có CUJ nào.
    *   Nhiều port chỉ có một bản cài đặt.
    *   Dữ liệu tạm cũng mang `schema_version`.
    *   Cho phép resume từ bất kỳ bước nào trong 8 bước.
    *   Lời hứa dùng lại nguyên lõi cho V2 kéo theo việc làm trước.
*   **Cách sửa:** Đi theo các bậc của Stage 5:
    1.  `eval` và cổng CI cho mọi thư mục skill.
    2.  `optimize` có người duyệt.
    3.  Sinh skill từ file local.
    4.  Publish bằng PR.

    Bỏ lệnh `import`. Bỏ port chỉ có một bản cài đặt (chỉ `AgentRunnerAdapter` còn hai bản). Chỉ đánh version cho thứ được phát hành. Hạ lời hứa cho V2.
*   **Nguồn:** A-M1, A-M7, C-14, K7-23, K7-N9, K7-N28, Z8-15, Z8-23, Z8-26, Z8-32

**T15. Bỏ `UnitTestPassRate` và nhãn `procedural`/`scripted`**
*   **Trích dẫn:** `skill-builder-agent.md` → "### 5. …" — "`Score = 0.35 * TriggerF1 + 0.35 * QualityDeltaVsBaseline + 0.30 * UnitTestPassRate`"; "### 4. Thiết kế Skill trực quan & Cơ chế Progressive Disclosure" — "cho phép người dùng ghi đè bằng `--mode auto|procedural|scripted`"
*   **Vấn đề:**
    *   Riêng `UnitTestPassRate` kéo theo: công thức thứ hai; bộ sửa phải được sửa `scripts/`; image Docker cho toolchain của từng dự án; khung sinh unit test.
    *   Nhãn `procedural`/`scripted` do LLM gán từ dữ liệu bán tin cậy, nhưng lại quyết định có dùng sandbox hay không. Các quy tắc gán nhãn chỉ là ví dụ.
*   **Cách sửa:** Bỏ `UnitTestPassRate` khỏi điểm tổng. Nếu người dùng tự đưa lệnh test thì chạy nó như một assertion đạt/không đạt (cần xác minh promptfoo có loại assertion này). Thay nhãn bằng một trường true/false "có sinh `scripts/` không". Bỏ cờ `--mode` và `modeRationale`.
*   **Nguồn:** Z8-27, Z8-28, H9-29

**T24. Chỉ xuất một thư mục skill theo chuẩn; viết bảng chuyển frontmatter nếu vẫn cần hai bản**
*   **Trích dẫn:** `skill-builder-agent.md` → "### 6. Đóng gói đa nền tảng, Quản trị GitHub Enterprise & CLI Dashboard" — "`CopilotTarget`: xuất vào `.github/skills/<name>/`"; "#### 14. …" — "chuyển đổi cú pháp `allowed-tools` / `user-invocable`"
*   **Vấn đề:**
    *   Eval chạy trước khi đóng gói, nên bản đã biến đổi cho Copilot không bao giờ được chấm.
    *   Theo brief, Copilot cũng đọc `.claude/skills/`. Nếu xuất ra cả hai thư mục, Copilot có thể nạp trùng skill (cần xác minh).
    *   Chưa có quy tắc chuyển từng trường frontmatter.
    *   Validator thiếu luật của chuẩn: `name` trùng tên thư mục, `description` ≤ 1024 ký tự (cần xác minh).
    *   `description` "hợp lệ" chưa được định nghĩa.
*   **Cách sửa:** Một thư mục chuẩn, cộng một bước kiểm tra tĩnh để cảnh báo trường riêng của từng host. Dùng lại `skills-ref`/`skills-ref-ts`.
*   **Nguồn:** A-M9, B-8, K7-12, K7-13, K7-N8, Z8-13, H9-24

**T36. Tách quy định khỏi Non-Goals; nói rõ V1 có adapter OCR hay không**
*   **Trích dẫn:** `skill-builder-agent.md` → "## Non-Goals" — "Cấm bỏ qua cơ chế cách ly khi thực thi mã do AI sinh trên GitHub Actions"; "được để mở qua adapter tùy chọn (`markitdown`/`docling`) ngoài lõi"
*   **Vấn đề:** NG4 vừa nói "theo mặc định" vừa nói "Cấm". Adapter OCR được viết như đã có ở 3 chỗ, nhưng lại là việc sẽ làm ở Future Improvements.
*   **Cách sửa:** Chuyển quy định cấm sang NFR Security. Thêm một câu: "V1 không có adapter OCR; gặp PDF không có lớp text thì [cảnh báo và bỏ file / thoát mã `2`]".
*   **Nguồn:** K7-27, K7-28

### Vòng lặp tối ưu và chống overfit

**T13. Gộp trạng thái dừng và mã thoát về một bảng**
*   **Trích dẫn:** `skill-builder-agent.md` → "### 2. …" — "Khi dừng ở bước `test-gen` (do cờ `--hitl-review` hoặc vòng `optimize` gặp điểm đi ngang)"
*   **Vấn đề:**
    *   `optimize` chạy sau `test-gen`, vậy mà khi optimize đi ngang lại "dừng ở test-gen".
    *   Đi ngang trả mã `4`, còn chạm trần trả mã `3`.
    *   Holdout giảm và hết vòng vẫn dưới ngưỡng: cả hai không có mã thoát.
    *   "Không hội tụ" chưa được định nghĩa.
    *   Core và CLI cùng nhận việc đổi lỗi sang mã thoát.
*   **Cách sửa nhỏ nhất:** Chỉ một điểm dừng chờ người duyệt: có `--hitl-review` thì dừng sau `test-gen` với mã `4`. Đi ngang, hết vòng và chạm trần đều trả mã `3` kèm báo cáo. `resume --from eval` luôn chạy lại eval. Thêm bảng lý do dừng → trạng thái → mã thoát.
*   **Nguồn:** B-10, C-2, K7-7, Z8-4, H9-20

**T14. Holdout chỉ chạy ở cổng cuối; định nghĩa bộ sửa và phạm vi file nó được sửa**
*   **Trích dẫn:** `skill-builder-agent.md` → "### 5. …" — "dừng ngay và rollback về vòng tốt nhất nếu điểm `holdout` giảm"; "#### 8. …" — "cho bộ đề xuất sửa `SKILL.md`/`references/`/`scripts/`"
*   **Vấn đề:**
    *   Điểm holdout được đọc mỗi vòng để dừng và chọn vòng. Sau vài vòng, nó không còn là thước đo khách quan.
    *   Ở đường mặc định, mọi test đều do AI sinh.
    *   Phần đặc tả nói chỉ sửa `SKILL.md`; kế hoạch nói sửa cả `references/` và `scripts/`.
    *   Không nói bộ sửa là agent (có quyền đọc file) hay chỉ là một lời gọi model.
    *   `lockedByHuman` chưa được định nghĩa.
*   **Cách sửa nhỏ nhất:**
    *   Vòng lặp không đọc holdout. Chọn vòng tốt nhất theo tập tối ưu. Holdout chạy một lần ở cổng cuối.
    *   Bộ sửa là một lời gọi `LlmProvider.generateStructured`, đầu vào chỉ gồm `SKILL.md` và trace lỗi của tập tối ưu. Nó chỉ được sửa `SKILL.md`.
    *   Gắn nhãn "chỉ có test AI sinh" lên kết quả.
    *   Bỏ `lockedByHuman`.
*   **Nguồn:** B-5, C-13, C-N5, K7-6, K7-14, Z8-7, Z8-8, Z8-29

**T16. Test va chạm giữa các skill: bỏ khỏi V1, hoặc dùng các skill có sẵn trong repo**
*   **Trích dẫn:** `skill-builder-agent.md` → "### 5. …" — "chỉ mount đúng skill đang kiểm thử"; "cross-skill collision tests"
*   **Vấn đề:** Khi chỉ có một skill, test va chạm luôn đạt giả, và precision đo được cao hơn thực tế. Thuật ngữ "cross-skill collision tests" cũng chưa được định nghĩa.
*   **Cách sửa nhỏ nhất:** Chọn một trong hai: (a) bỏ test va chạm khỏi V1 và ghi rõ precision đo được là cận trên; (b) mount các skill đang có trong repo đích, không chụp, không hash.
*   **Nguồn:** B-3, C-6, Z8-14

### An toàn, chi phí, cổng CI

**T17. Đổi "chặn prompt injection" thành "giảm thiểu"; nêu lớp kiểm soát thật**
*   **Trích dẫn:** `skill-builder-agent.md` → "## Non-Functional Requirements" — "Chặn prompt injection gián tiếp bằng cách tách tầng dữ liệu nguồn khỏi lệnh hệ thống"
*   **Vấn đề:** Nội dung từ nguồn chỉ tin được một phần sẽ thành chỉ dẫn trong `SKILL.md`, rồi được cả team cài và chạy. "Tách tầng" không chặn được việc này, và cơ chế cũng không được mô tả.
*   **Cách sửa nhỏ nhất:** Ghi người duyệt PR là lớp kiểm soát chính. Đặt CODEOWNERS cho `scripts/`. Hoãn bộ quét heuristic trước khi publish.
*   **Nguồn:** C-12, K7-18, Z8-9

**T21. Chi phí: bỏ con số chưa đo, đặt trần mặc định**
*   **Trích dẫn:** `skill-builder-agent.md` → "## Non-Functional Requirements" — "giúp giảm ~40–50% chi phí token ở các vòng lặp tối ưu từ vòng 2 trở đi"
*   **Vấn đề:**
    *   Con số ~40–50% không có cách tính.
    *   Không có ước tính chi phí cho một lần build.
    *   Trần chi phí chỉ được "hỗ trợ", không có giá trị mặc định.
    *   Thiếu hạn mức của Copilot và GitHub Models.
    *   Yêu cầu "in ước tính trước khi chạy" không được gán cho file nào.
*   **Cách sửa nhỏ nhất:** Bỏ con số. Đặt `maxCostUsd` mặc định. Lấy chi phí thật từ thử nghiệm ở T6. Để `promptfoo` lo retry và 429 (cần xác minh).
*   **Nguồn:** B-6, K7-16, Z8-17, H9-N1

**T22. Không để chính PR hạ chuẩn cổng CI**
*   **Trích dẫn:** `skill-builder-agent.md` → "## Open Questions" — "được thiết kế cấu hình linh hoạt trong `skillbuilder.config.json`"
*   **Vấn đề:** Nếu CI đọc config và bộ test từ nhánh PR, người mở PR có thể hạ ngưỡng, xóa test khó, hoặc bật chế độ không giới hạn vòng lặp.
*   **Cách sửa nhỏ nhất:** Đặt CODEOWNERS cho file cấu hình và bộ test. Bỏ `--unlimited` (xem T29).
*   **Nguồn:** K7-17, Z8-18

**T25. Đặc tả Docker đủ để chạy được, ở mức nhỏ nhất**
*   **Trích dẫn:** `skill-builder-agent.md` → "#### 13. …" — "Chặn an toàn (fail closed) nếu thiếu Docker trừ khi ở local có `--allow-host-exec` + xác nhận danh sách lệnh; cấm tắt sandbox khi `--ci`."
*   **Vấn đề:**
    *   Chưa có image mặc định.
    *   Với `--read-only` mà không có `--tmpfs /tmp` thì test không ghi được file.
    *   Chưa có giá trị CPU/RAM/timeout, chưa chạy bằng user không phải root.
    *   "Danh sách lệnh" để xác nhận không lấy được trước.
    *   Runner macOS không có Docker; runner Windows chỉ chạy Windows container (cần xác minh – tin cậy cao).
    *   Docker Desktop cần giấy phép cho doanh nghiệp.
*   **Cách sửa nhỏ nhất:** Sau T15, image chỉ cần Node và CLI agent. Viết một lệnh `docker run` mẫu có `--tmpfs`. Ghim workflow vào `ubuntu-latest`. Đưa chuyện Docker Desktop, WSL2 và runner GHES vào mục Risks.
*   **Nguồn:** K7-15, Z8-16, H9-22

### Dùng lại thứ có sẵn, xử lý nguồn

**T23. Dùng lại `promptfoo` cho những gì nó đã làm được**
*   **Trích dẫn:** `skill-builder-agent.md` → "#### 13. …" — "gắn các `AgentRunnerAdapter` làm custom provider, thực thi ma trận `with_skill` vs. `no_skill` (đọc/ghi baseline cache)"
*   **Vấn đề:**
    *   Brief nói `promptfoo` đã có sẵn ma trận có/không skill, custom provider cho `claude`/`copilot`, cache và CI.
    *   Thiết kế vẫn tự viết các phần này mà không nói `promptfoo` thiếu gì.
    *   Không có ánh xạ suite → test/assert của promptfoo, không có `repeat`, không chỉ định model chấm.
    *   promptfoo mặc định lưu kết quả vào `~/.promptfoo/` và gửi telemetry (cần xác minh).
*   **Cách sửa:** Liệt kê những gì promptfoo đã làm được, chỉ viết adapter cho phần còn thiếu. Ghi cấu hình tắt telemetry và nơi lưu kết quả.
*   **Nguồn:** A-M5, H9-23

**T26. Xử lý nguồn: trần token, file bị bỏ, `.gitignore`, ẩn secret**
*   **Trích dẫn:** `skill-builder-agent.md` → "### 3. …" — "bộ cắt chunk có giới hạn token theo nguồn để tránh tràn context window"; "#### 10. …" — "đọc Markdown/codebase qua `fast-glob` (tôn trọng `.gitignore`)"; "#### 5. …" — "quét và thay thế GitHub PAT, AWS key, Bearer token, private key block, chuỗi entropy cao"
*   **Vấn đề:**
    *   Không nói khi nguồn vượt trần thì giữ phần nào.
    *   `fast-glob` không tự đọc `.gitignore` (cần xác minh – tin cậy cao).
    *   Redactor thiếu regex, ngưỡng entropy, điểm gọi, và định dạng token của Notion, Atlassian, Backlog, `sk-ant-…`.
    *   Không có chính sách xóa các lần chạy cũ trong `.skillbuilder/`.
*   **Cách sửa nhỏ nhất:** Đặt trần cứng. Vượt trần thì liệt kê file bị bỏ, hoặc thoát mã `2`. Dùng `globby` (`gitignore: true`) và `isbinaryfile`. Dùng `secretlint` thay cho redactor tự viết. Ghi việc phát hiện dữ liệu cá nhân là rủi ro còn lại.
*   **Nguồn:** A-N5, K7-19, K7-N6, K7-N7, K7-N21, Z8-19, Z8-24, H9-18, H9-30

### Tài liệu thiết kế thiếu mục bắt buộc

**T18. Thêm mục "Risks & Mitigations"**
*   **Trích dẫn:** `skill-builder-agent.md` không có heading nào cho rủi ro. Nội dung gần nhất nằm ở "## Non-Functional Requirements" — "`SecretRedactor` chạy bắt buộc trước khi gửi nội dung ingest lên LLM"
*   **Vấn đề:** Chuẩn đặc tả bắt buộc phải có mục này. Viết sau khi cắt phạm vi, vì khoảng một nửa số rủi ro gắn với phần sẽ hoãn.
*   **Cách sửa:** Bảng rủi ro → ảnh hưởng → biện pháp → rủi ro còn lại. Giữ các rủi ro:
    *   CLI đổi định dạng JSON;
    *   điểm do LLM chấm dao động;
    *   `promptfoo` thuộc OpenAI (pin phiên bản, kiểm tra telemetry);
    *   redactor bỏ sót;
    *   Docker trên Windows và GHES.
*   **Nguồn:** K7-4, Z8-21

**T19. Thêm chỉ số thành công cho Goals**
*   **Trích dẫn:** `skill-builder-agent.md` → "## Goals" — "G4 — Kiểm thử thống nhất & vòng lặp tối ưu an toàn"
*   **Vấn đề:** G1–G6 chỉ liệt kê tính năng, không có mục tiêu đo được.
*   **Cách sửa:** Thêm 1–3 chỉ số đo được bằng `eval.report.json`, gắn với nút thắt số 2. Tránh các chỉ số cần tính năng đã bị hoãn.
*   **Nguồn:** K7-20, Z8-20

**T20. Sửa mục Alternatives**
*   **Trích dẫn:** `skill-builder-agent.md` → "## Alternatives Considered" — "Rejected by author:"
*   **Vấn đề:**
    *   Chuẩn cấm gán việc loại phương án cho một người mà không có link.
    *   Thiếu các phương án làm V1 nhỏ đi.
    *   Alternative D gộp hai phương án độc lập.
    *   Lý do loại Alternative E so sánh chưa đúng: luật ESLint tắt được, nên không bằng ranh giới package.
*   **Cách sửa:** Bỏ phần gán cho người, hoặc link tới mục quyết định trong brief. Thêm các phương án:
    *   "SkillBuilder chỉ đo và chặn; việc soạn skill để agent và `skill-creator` làm";
    *   "một thư mục cho cả hai target";
    *   "`skills-ref-ts` thay cho validator tự viết";
    *   Claude Code plugin marketplace.

    Tách Alternative D thành hai mục.
*   **Nguồn:** K7-21, Z8-22

### Kế hoạch hiện thực

**T27. Chia kế hoạch thành phase có điểm kiểm tra**
*   **Trích dẫn:** `skill-builder-agent.md` → "#### 1. …" — "`tsup.config.ts`: Build 3 entry points (`src/core/index.ts`, `src/adapters/index.ts`, `src/cli/index.ts`)"
*   **Vấn đề:** Chuẩn bắt buộc chia phase. Hiện chỉ có thứ tự 1–18, và build sẽ lỗi cho tới mục 16.
*   **Cách sửa:** Chia phase, mỗi phase có lệnh kiểm tra và test bắt buộc pass. Thử nghiệm ở T6 là phase đầu.
*   **Nguồn:** H9-13

**T28. Viết nguyên khối `package.json`, `tsconfig.json` và luật ranh giới import**
*   **Trích dẫn:** `skill-builder-agent.md` → "#### 1. …" — "`tsconfig.json`: Bật `strict: true`, `moduleResolution: "NodeNext"`, `noUncheckedIndexedAccess: true`."
*   **Vấn đề:**
    *   Thiếu `module: "NodeNext"` (lỗi TS5110) và `jsx` (cần xác minh – tin cậy cao).
    *   Thiếu `scripts`, phiên bản dependency, `@types/*`, `@vitest/coverage-v8`.
    *   Node 20 đã hết hỗ trợ (cần xác minh – tin cậy cao).
    *   Luật ESLint không cấm `src/core` import `src/adapters`, mâu thuẫn với phần Verification. Ranh giới import được nói theo ba kiểu khác nhau.
*   **Cách sửa:** Ghi nguyên văn hai file và cấu hình ESLint. Chốt Node ≥ 22. Thêm một test cố ý vi phạm luật import để chứng minh luật hoạt động.
*   **Nguồn:** C-N9, H9-15, H9-16

**T29. Bảng cấu hình: mặc định, thứ tự ưu tiên, che secret; bỏ chế độ không giới hạn**
*   **Trích dẫn:** `skill-builder-agent.md` → "#### 2. …" — "`maxCostUsd`, `maxTokens`, `allowUnlimited`"; "### 5. …" — "có thể đặt `maxIterations: Infinity` hoặc `--unlimited` khi cần"
*   **Vấn đề:**
    *   JSON không biểu diễn được `Infinity`.
    *   Mục "The Problem" gọi vòng lặp vô hạn là rủi ro, nhưng thiết kế lại mở đường bật nó.
    *   Thiếu giá trị mặc định, thứ tự ưu tiên giữa file, env và cờ CLI.
    *   Có nguy cơ ghi API key ra đĩa qua "Config snapshot".
    *   Chưa có quy tắc nhận biết đang chạy CI.
*   **Cách sửa:** Bỏ `--unlimited`, `allowUnlimited` và `Infinity`. Thêm bảng trường gồm kiểu, mặc định, biến env, cờ CLI. Ghi quy tắc che secret khi chụp config.
*   **Nguồn:** A-N1, K7-N24, K7-N25, H9-17

**T30. State store và resume**
*   **Trích dẫn:** `skill-builder-agent.md` → "#### 6. …" — "`state-store.ts`: Quản lý cấu trúc `.skillbuilder/runs/<run-id>/`"
*   **Vấn đề:** Chưa có định dạng `run-id`. Chưa rõ thư mục skill đang tạo nằm ở đâu, resume thì làm lại bước nào, ghi file có atomic không.
*   **Cách sửa:** Cây thư mục run đầy đủ. Sau T13, resume chỉ cần một quy tắc: luôn chạy lại eval.
*   **Nguồn:** H9-19

**T31. Bề mặt CLI và workflow CI**
*   **Trích dẫn:** `skill-builder-agent.md` → "#### 16. …" — "hỗ trợ `--mode`, `--hitl-review`, `--ci`, `--allow-host-exec`, `--unlimited`, `--json`."; "#### 17. …" — "`skill-eval-ci.yml`: Workflow mẫu chạy `skillbuilder doctor --ci` và `skillbuilder eval --ci` trên Pull Request"
*   **Vấn đề:**
    *   Một danh sách cờ dùng chung cho 7 lệnh.
    *   Thiếu các cờ `--source`, `--target`, `--from`, `--repo`; `doctor --ci` chưa được định nghĩa.
    *   `src/cli/index.ts` vừa là file chạy vừa là export, nên import nó sẽ chạy luôn CLI.
    *   Workflow "mẫu" đặt trong `.github/workflows/` sẽ chạy trên PR của chính repo công cụ.
    *   Không có CI cho chính công cụ.
    *   Không có lệnh `init`, và `status` mơ hồ (trạng thái lần chạy hay kho skill).
*   **Cách sửa:** Bảng lệnh × tham số × cờ × mặc định × mã thoát. Tách file entry riêng cho `bin`. Hai workflow: CI của repo công cụ (ma trận OS), và template cho repo skill. Import động `promptfoo` và `ink`.
*   **Nguồn:** C-N6, C-N7, H9-26, H9-27, H9-N2, H9-N3

**T32. Kế hoạch test có case cụ thể và hạ tầng test**
*   **Trích dẫn:** `skill-builder-agent.md` → "### Verification Plan" — "Tối thiểu **85% branch coverage** cho toàn bộ `src/core/**`"
*   **Vấn đề:**
    *   Chỉ nêu chủ đề, không có đầu vào và kết quả mong đợi.
    *   Thiếu test cho `scorer`, `state-store`, `orchestrator`, parser JSONL, các quy tắc sandbox, registry.
    *   Thiếu `vitest.config.ts` và fixtures.
    *   Test e2e không nói có mock `LlmProvider` không.
*   **Cách sửa:** Với mỗi file test, liệt kê case gồm tên, fixture, kết quả mong đợi. Liệt kê mọi port được mock.
*   **Nguồn:** H9-28

**T33. Gọi CLI trên Windows**
*   **Trích dẫn:** `skill-builder-agent.md` → "#### 12. …" — "Gọi `copilot -p ... --output-format=json --allow-all-tools`"
*   **Vấn đề:** `spawn` một file `.cmd` mà không có `shell: true` ném `EINVAL` (cần xác minh – tin cậy cao). Chưa có timeout, chưa có cách kill cả cây tiến trình.
*   **Cách sửa:** Dùng `execa` hoặc `cross-spawn`. Ghi timeout và giới hạn kích thước output.
*   **Nguồn:** H9-31

**T37. Đường dẫn gốc và vị trí package**
*   **Trích dẫn:** `skill-builder-agent.md` → "## Detailed Implementation Plan" — "`e:\Workspaces\Workspaces\SkillBuilderAgent`"
*   **Vấn đề:**
    *   Đây là đường dẫn trên máy cá nhân, không khớp workspace thật (`/home/vm/WP/SkillBuilderAgent/`).
    *   Không nói package được tạo cạnh `docs/` hay ở chỗ khác.
    *   Thư mục này đang nằm trong một repo git cha mà chưa được track.
*   **Cách sửa:** Ghi "gốc repo", và nói rõ vị trí package so với `docs/`.
*   **Nguồn:** A-N4, C-N8, H9-33

### Tên gọi và khẳng định

**T34. Một tên cho mỗi thứ**
*   **Trích dẫn:** `skill-builder-agent.md` → "### 1. Kiến trúc tổng thể & Ranh giới Module" — "HeadlessApiRunner" (sơ đồ), trong khi chỗ khác viết `HeadlessApiAdapter`
*   **Vấn đề:**
    *   Giai đoạn 8 có ba tên.
    *   Resume vừa là cờ vừa là lệnh con.
    *   Tên thành phần trong sơ đồ, phần chữ và tên file không khớp nhau.
    *   Tên chỉ số và tên tham số lệch nhau (`epsilon`/`minDelta`).
*   **Cách sửa:** Sửa sau khi cắt phạm vi, vì nhiều tên sẽ tự biến mất. Ghi tên export cho từng file.
*   **Nguồn:** C-N2, C-N3, K7-24, Z8-25, H9-32

**T35. Hạ các khẳng định mạnh hơn bằng chứng**
*   **Trích dẫn:** `skill-builder-agent.md` → "## Overview" — "(100% Node.js runtime ở V1)"
*   **Vấn đề:** Các khẳng định sau mạnh hơn bằng chứng đang có:
    *   "100% Node.js", trong khi V1 còn cần Docker, `gh`, `claude`/`copilot`.
    *   "Hầu hết skill…", không có số liệu.
    *   "ép cứng", "tuyệt đối" cho luật ESLint.
    *   "tiêu chí xác định", trong khi chỉ có ví dụ.
    *   "đảm bảo … tái lập được giữa các máy".
*   **Cách sửa:** Viết lại cho khớp bằng chứng. Ví dụ: "lõi chạy trên Node.js, không cần Python; phụ thuộc ngoài: Docker, `gh`, `claude`/`copilot`".
*   **Nguồn:** K7-25

--------------------------------------------------------------------------------

## 🟢 Việc nhỏ

**T38. Cấu trúc tài liệu**
*   "### Additional Resources" và "### Future Improvements" đang nằm dưới Alternatives; nâng lên H2.
*   Ghi chú "Đã giải quyết OQ1 & OQ2" không cho biết OQ1, OQ2 hỏi gì.
*   Thiếu link cho `gh skill`, `openskills`, `agent-skills-eval`.
*   Mục The Problem chứa luôn phần giải pháp.
*   Goal hoặc CUJ hứa điều mà Technical Plan không mô tả.
*   Chi tiết lặp lại ở 3–5 chỗ.
*   "HITL", "Backlog", "EGM" chưa được giải thích.
*   **Nguồn:** A-N3, C-N11, K7-N1, K7-N2, K7-N3, K7-N4, K7-N5

**T39. Bỏ `SKILL_DESIGN.md` ở V1.** File này mô tả lại những gì thư mục skill và `trigger-trace.json` đã thể hiện, và sẽ lệch đi khi `optimize` sửa skill. Thay bằng cách in cây thư mục vào mô tả PR. **Nguồn:** Z8-31

**T40. Văn phong**
*   Từ thời thượng và tính từ chủ quan: "mỏng", "minh bạch", "trực quan", "local-first", "nhẹ".
*   "Headless" mang 3 nghĩa khác nhau.
*   "Đóng gói đa nền tảng" dễ hiểu nhầm là đa hệ điều hành.
*   "mã thoát chuẩn" và "Deterministic CI Exit Codes".
*   "khôi phục chính xác".
*   Có giới hạn nhưng không có số.
*   "Agent chỉ đọc…" là hành vi không được bảo đảm.
*   Từ nhấn mạnh thừa.
*   Câu dịch sát, thiếu từ.
*   Viết hoa tiêu đề không đều, và dùng "&", "+" thay cho "và".
*   **Nguồn:** K7-N11 – K7-N20, K7-N22, K7-N23, K7-N26, K7-N27, K7-N29, K7-N30, H9-N4, H9-N5, H9-N6

--------------------------------------------------------------------------------

## Bảng truy vết: phát hiện gốc → việc tổng hợp

Mã gốc của từng stage:

*   **Stage 5:** `A-*` là reviewer phạm vi, `B-*` là reviewer thỏa hiệp sai.
*   **Stage 6:** `C-*`.
*   **Stage 7:** `K7-*`. Đây là mục đã gộp; mã gốc TK/CT/VP nằm trong bảng truy vết của `critic_report.md`.
*   **Stage 8:** `Z8-*`.
*   **Stage 9:** `H9-*`. Đây là mục đã gộp; mã gốc SS/KT/VP nằm trong bảng truy vết của `implementation_readiness_report.md`.

| Việc | Mức | Stage 5 | Stage 6 | Stage 7 | Stage 8 | Stage 9 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| T1 Ranh giới cách ly khi eval | 🔴 | A-B1, B-1 | C-5, C-7 | K7-1, K7-26 | Z8-1 | H9-6, H9-7, H9-N7 |
| T2 Cùng harness ở local và CI | 🔴 | A-B2, B-4 | C-4 | K7-2 | Z8-2 | H9-5 |
| T3 Commit bộ test | 🔴 | — | C-10 | K7-3 | Z8-3 | H9-9 |
| T4 Đường gọi LLM | 🔴 | A-M8 | C-9 | K7-8 | Z8-6 | H9-1 |
| T5 Điểm số và ngưỡng | 🔴 | A-N2, B-9 | C-3 | K7-5 | Z8-5 | H9-11 |
| T6 Sự kiện kích hoạt + thử nghiệm nhỏ | 🔴 | A-M2 | — | — | — | H9-4 |
| T7 Nguồn MCP | 🔴 | A-M4, B-2 | C-8 | K7-9, K7-10 | Z8-11 | H9-8, H9-21 |
| T8 Bước pipeline và danh sách file | 🔴 | — | C-1, C-N10 | — | Z8-10 | H9-2, H9-14 |
| T9 Schema và kiểu port | 🔴 | — | C-N4 | K7-22 | — | H9-3, H9-N8 |
| T10 Luồng phát hành, tag, registry | 🔴 | A-M3, B-7 | C-11, C-N1 | K7-11, K7-N10 | Z8-12, Z8-30 | H9-10, H9-25 |
| T11 Sinh bộ test, vai trò grader | 🔴 | A-M6 | C-15 | — | — | H9-12 |
| T12 Phạm vi V1 | 🟡 | A-M1, A-M7 | C-14 | K7-23, K7-N9, K7-N28 | Z8-15, Z8-23, Z8-26, Z8-32 | — |
| T13 Trạng thái dừng và mã thoát | 🟡 | B-10 | C-2 | K7-7 | Z8-4 | H9-20 |
| T14 Holdout, bộ sửa | 🟡 | B-5 | C-13, C-N5 | K7-6, K7-14 | Z8-7, Z8-8, Z8-29 | — |
| T15 Bỏ `UnitTestPassRate` và nhãn mode | 🟡 | — | — | — | Z8-27, Z8-28 | H9-29 |
| T16 Test va chạm | 🟡 | B-3 | C-6 | — | Z8-14 | — |
| T17 Prompt injection | 🟡 | — | C-12 | K7-18 | Z8-9 | — |
| T18 Mục Risks | 🟡 | — | — | K7-4 | Z8-21 | — |
| T19 Chỉ số cho Goals | 🟡 | — | — | K7-20 | Z8-20 | — |
| T20 Alternatives | 🟡 | — | — | K7-21 | Z8-22 | — |
| T21 Chi phí | 🟡 | B-6 | — | K7-16 | Z8-17 | H9-N1 |
| T22 PR hạ chuẩn cổng | 🟡 | — | — | K7-17 | Z8-18 | — |
| T23 Dùng lại `promptfoo` | 🟡 | A-M5 | — | — | — | H9-23 |
| T24 Một thư mục skill, frontmatter | 🟡 | A-M9, B-8 | — | K7-12, K7-13, K7-N8 | Z8-13 | H9-24 |
| T25 Đặc tả Docker | 🟡 | — | — | K7-15 | Z8-16 | H9-22 |
| T26 Xử lý nguồn | 🟡 | A-N5 | — | K7-19, K7-N6, K7-N7, K7-N21 | Z8-19, Z8-24 | H9-18, H9-30 |
| T27 Chia phase | 🟡 | — | — | — | — | H9-13 |
| T28 `package.json`, `tsconfig`, ESLint | 🟡 | — | C-N9 | — | — | H9-15, H9-16 |
| T29 Bảng cấu hình | 🟡 | A-N1 | — | K7-N24, K7-N25 | — | H9-17 |
| T30 State store, resume | 🟡 | — | — | — | — | H9-19 |
| T31 CLI và workflow CI | 🟡 | — | C-N6, C-N7 | — | — | H9-26, H9-27, H9-N2, H9-N3 |
| T32 Kế hoạch test | 🟡 | — | — | — | — | H9-28 |
| T33 Gọi CLI trên Windows | 🟡 | — | — | — | — | H9-31 |
| T34 Tên gọi | 🟡 | — | C-N2, C-N3 | K7-24 | Z8-25 | H9-32 |
| T35 Khẳng định quá mức | 🟡 | — | — | K7-25 | — | — |
| T36 Non-Goals, OCR | 🟡 | — | — | K7-27, K7-28 | — | — |
| T37 Đường dẫn gốc | 🟡 | A-N4 | C-N8 | — | — | H9-33 |
| T38 Cấu trúc tài liệu | 🟢 | A-N3 | C-N11 | K7-N1 – K7-N5 | — | — |
| T39 `SKILL_DESIGN.md` | 🟢 | — | — | — | Z8-31 | — |
| T40 Văn phong | 🟢 | — | — | K7-N11 – K7-N20, K7-N22, K7-N23, K7-N26, K7-N27, K7-N29, K7-N30 | — | H9-N4, H9-N5, H9-N6 |

--------------------------------------------------------------------------------

## Danh sách báo cáo

| File | Nội dung |
| :--- | :--- |
| `SkillBuilderAgent/zoom_out_report.md` | Stage 5: phạm vi, độ đơn giản, thỏa hiệp sai |
| `SkillBuilderAgent/comprehension_report.md` | Stage 6: tóm tắt nguyên văn của người đọc mới và các chỗ khó hiểu |
| `SkillBuilderAgent/critic_report.md` | Stage 7: phản biện thiết kế, cấu trúc, văn phong cho phần đặc tả |
| `SkillBuilderAgent/intermediate_zoom_out_report.md` | Stage 8: phân loại các yêu cầu của Stage 6/7 thành cần, thừa, tự hết khi cắt |
| `SkillBuilderAgent/implementation_readiness_report.md` | Stage 9: mức sẵn sàng hiện thực, kèm bảng thư viện dùng lại được |
| `SkillBuilderAgent/implementation_readiness_report.prev.md` | Báo cáo Stage 9 lần trước (đổi tên để không bị ghi đè) |
| `SkillBuilderAgent/goldfish_context/` | Ngữ cảnh nền đã đưa cho reviewer |

--------------------------------------------------------------------------------

## Bảng thuật ngữ

### Quy trình review

| Thuật ngữ | Nghĩa |
| :--- | :--- |
| Reviewer độc lập (Goldfish) | Reviewer chạy trong một phiên riêng, không thấy hội thoại hay kết luận của reviewer khác. Nhờ vậy, cùng một lỗi được nhiều reviewer tìm ra là tín hiệu mạnh. |
| Phần đặc tả (FeatureRange) | Dòng 1–295: vấn đề, mục tiêu, hành trình người dùng, kiến trúc, yêu cầu phi chức năng, phương án. |
| Phần kế hoạch hiện thực (DetailedRange) | Dòng 296–462: danh sách file, cách kiểm chứng. |
| Chặn / Lớn / Nhỏ | Mức độ: phải sửa trước khi làm / nên sửa / sửa khi tiện. |
| (cần xác minh) | Reviewer không xác nhận được ý đó từ các file được cung cấp. |

### Sản phẩm và chuẩn Agent Skills

| Thuật ngữ | Nghĩa |
| :--- | :--- |
| Agent Skill, skill | Một thư mục gồm `SKILL.md`, `scripts/`, `references/`, `assets/`, giúp agent làm một việc theo cách lặp lại được. Chuẩn mở tại `agentskills.io`. |
| `SKILL.md`, frontmatter | File chính của skill. Phần đầu file (frontmatter) có `name`, `description` và các trường tùy chọn như `allowed-tools`. |
| Nạp dần (progressive disclosure) | Agent chỉ đọc `name`/`description` lúc khởi động; đọc toàn bộ `SKILL.md` khi thấy cần; đọc `references/` khi cần nữa. |
| Kích hoạt (trigger) | Agent quyết định dùng một skill cho một prompt. |
| Precision / recall / F1 | Tỉ lệ kích hoạt đúng trong số lần kích hoạt / tỉ lệ kích hoạt được trong số lần lẽ ra phải kích hoạt / trung bình điều hòa của hai số đó. |
| Prompt âm gần giống (near-miss negative) | Prompt trông giống việc của skill nhưng skill không nên kích hoạt. |
| Test va chạm (cross-skill collision) | Kiểm tra skill mới có giành prompt của skill khác không. |
| Harness | Chương trình chạy agent và nạp skill: Claude Code, Copilot CLI, Claude Agent SDK. |
| Claude Agent SDK | Thư viện của Anthropic để chạy agent trong code; có hỗ trợ Skills. |
| `procedural` / `scripted` | Hai nhãn loại skill trong thiết kế: chỉ có chỉ dẫn / có `scripts/` chạy được. |

### Đo lường và tối ưu

| Thuật ngữ | Nghĩa |
| :--- | :--- |
| Eval | Chạy bộ test và chấm điểm skill. |
| Baseline, có/không skill | Kết quả chạy cùng prompt khi không có skill, để so với khi có skill. |
| LLM chấm điểm (LLM-as-a-judge) | Dùng một model để chấm câu trả lời. |
| Tập tối ưu / holdout | Phần test bộ sửa được xem / phần test giữ riêng để chấm cổng cuối. |
| Overfit ("học tủ") | Skill đạt điểm cao trên bộ test đã thấy nhưng kém ở trường hợp thật. |
| Đi ngang (plateau) | Điểm không tăng đáng kể qua nhiều vòng. |
| Circuit breaker | Điều kiện tự dừng vòng lặp: hết vòng, hết ngân sách, đi ngang. |
| Duyệt bởi người (HITL) | Pipeline dừng để người thật xem và sửa bộ test. |
| `promptfoo` | Công cụ mã nguồn mở chạy eval và red-teaming cho LLM; README ghi đã thuộc OpenAI. |

### Hạ tầng, bảo mật, phát hành

| Thuật ngữ | Nghĩa |
| :--- | :--- |
| Sandbox, container, Docker | Môi trường cô lập để chạy mã không tin cậy. |
| Clean room | Thư mục tạm, không kế thừa cấu hình cá nhân, dùng khi eval. |
| `--network=none`, `--read-only`, `--tmpfs` | Cờ Docker: không có mạng / hệ thống file chỉ đọc / vùng ghi tạm trong RAM. |
| Fail closed | Thiếu điều kiện an toàn thì dừng, không chạy tiếp. |
| Prompt injection gián tiếp | Chỉ dẫn độc hại nằm trong dữ liệu nguồn, rồi được agent làm theo. |
| MCP, MCP server | Giao thức để agent gọi công cụ và dữ liệu ngoài; mỗi server là một chương trình cung cấp tool. |
| stdio / Streamable HTTP / SSE | Các cách kết nối với MCP server. |
| OAuth | Cách đăng nhập ủy quyền; token thường lưu trong ứng dụng host, không nằm trong file cấu hình. |
| CI, GitHub Actions | Hệ thống chạy kiểm tra tự động trên mỗi PR. |
| GHES | GitHub Enterprise Server: GitHub tự cài trong doanh nghiệp. |
| Cổng chặn merge (gate) | Kiểm tra trên CI mà PR phải qua mới được merge. |
| CODEOWNERS | File của GitHub quy định ai phải duyệt khi một đường dẫn thay đổi. |
| SemVer, tag | Đánh số phiên bản dạng `major.minor.patch`; tag là nhãn gắn vào một commit. |
| Registry (`skills-registry.json`) | File chỉ mục danh sách skill trong thiết kế. |
| ETag, 304 | Cơ chế hỏi "có thay đổi không"; 304 nghĩa là không đổi. |
| `gh skill` | Lệnh của GitHub CLI để cài skill (tài liệu chưa có link nguồn). |
| PAT, GitHub App token, `GITHUB_TOKEN` | Các loại token xác thực với GitHub; `GITHUB_TOKEN` là token tạm của mỗi lần chạy Actions. |
| Mã thoát (exit code) | Số chương trình trả về khi kết thúc; CI dùng để biết đạt hay không. |

### Mã nguồn

| Thuật ngữ | Nghĩa |
| :--- | :--- |
| Port / adapter | Interface do lõi định nghĩa / bản cài đặt cụ thể của interface đó. |
| Schema, Zod | Mô tả cấu trúc dữ liệu; Zod là thư viện kiểm tra schema trong TypeScript. |
| `tsup`, `vitest`, ESLint | Công cụ build / chạy test / kiểm tra mã nguồn. |
| `NodeNext`, `jsx` | Tùy chọn trong `tsconfig.json`: cách phân giải module / cách biên dịch JSX. |
| Fixture | Dữ liệu mẫu cố định dùng trong test. |
| Phase, điểm kiểm tra | Chia việc thành các đợt, mỗi đợt build và test được rồi mới làm đợt sau. |
