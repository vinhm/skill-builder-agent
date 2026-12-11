Status: resolved

> **Kết quả (2026-12-11):**
> *   Tác giả không phản đối cách hiểu "V1 chỉ hỗ trợ Claude Code", và yêu cầu **thêm `skill-creator`**.
> *   **D9 (mới):** `skill-creator` được dùng qua Claude Code cho bước `design` (soạn skill) và cho bộ sửa trong `optimize`. Port mới là `SkillAuthor`, adapter là `skill-creator-author.ts`.
> *   Bộ sửa chạy trong thư mục tạm không có file bộ test, nên không đọc được tập holdout.
> *   `promptfoo` vẫn là bộ chấm duy nhất. Python là tùy chọn, chỉ cần khi cho `skill-creator` chạy script của nó.
> *   Phase 0 có thêm bài kiểm tra `skill-creator`.
>
> Cả 9 mục cùng D9 đã được áp dụng vào `docs/designs/skill-builder-agent.md`. Bản trước khi áp dụng: `docs/designs/skill-builder-agent.before-round2.md`. Thay đổi đầy đủ: `goldfish_review_round2.diff` (277 dòng).

# Goldfish Annotated Review Report — vòng 2 (bản sửa theo phản hồi)

**Target:** `docs/designs/skill-builder-agent.md` (`full file`)

**Phạm vi vòng này:** T4–T12 trong `consolidated_review_report.md`. Báo cáo vòng 1 (T1–T3) được giữ ở `goldfish_review_report.round1.md`.

**Văn bản đề xuất đầy đủ:** `docs/designs/skill-builder-agent.round2-proposed.md`. Thay đổi so với tài liệu chính nằm trong `goldfish_review_round2.diff` (262 dòng). Tài liệu chính **chưa** bị sửa.

## Quyết định của tác giả (phản hồi ngày 2026-12-11) và cách tôi hiểu

1.  **MCP:** "agent có thể yêu cầu Claude Code load MCP tương ứng".
    *   SkillBuilder không tự viết MCP client, và không quét file cấu hình MCP. Nó chạy `claude -p` để Claude Code đọc nguồn qua các MCP server mà người dùng đã cấu hình và đăng nhập sẵn.
2.  **"V1 chỉ cần tập trung tương thích với Claude".**
    *   **Cách tôi hiểu:** V1 chỉ hỗ trợ Claude Code; GitHub Copilot để sau, cả runner eval lẫn đóng gói.
    *   **Nếu ý bạn chỉ là "MCP qua Claude Code" mà vẫn giữ Copilot cho eval,** báo tôi để thêm lại phần Copilot.
3.  **Registry, dashboard, rollback, `inspect`: làm ở V1.**
4.  **Đóng gói: `.claude/skills/`.**

## Bảng quyết định (đã cập nhật)

| # | Việc | Phương án trong bản đề xuất |
| :--- | :--- | :--- |
| D1 | Nguồn MCP (T7) | **`AgentMcpSource`.** Cú pháp nguồn: `--source mcp:<server>:<tham chiếu>`, ví dụ `mcp:notion:https://www.notion.so/<id>`. Chạy `claude -p` trong thư mục tạm rỗng, chỉ cho phép tool của server đó. Nội dung lấy từ **kết quả gọi tool** trong stream JSON, không lấy từ câu trả lời của agent. Chạy trong thư mục tạm nên không nạp `./.mcp.json` của repo. Lượt gọi này cũng đi qua bảng tác động. |
| D2 | Registry, dashboard, rollback, `inspect` (T10, T12) | **Làm ở V1**, nhưng **không có file chỉ mục chung.** Mỗi skill có `skills/<name>/skill.manifest.json` riêng, gồm phiên bản, checksum, tóm tắt eval và `history`, nên PR của các skill khác nhau không conflict. `list`, `inspect`, `dashboard` dựng chỉ mục ngay trên máy người dùng, cache theo SHA nhánh chính; kho không đổi thì chỉ tốn **1 lời gọi API**. `rollback <skill>@<version>` tìm commit mang phiên bản đó, lấy lại nội dung, và mở PR phát hành thành phiên bản patch mới. TUI dùng `ink`. |
| D3 | Đóng gói và target (T12) | **Chỉ Claude Code.** Xuất vào `.claude/skills/<name>/`, giữ các trường mở rộng của Claude. Bỏ `CopilotCliAdapter`, bỏ đóng gói `.github/skills/`; Copilot được ghi vào NG8 và Future Improvements. |
| D4 | Lệnh `import` (T12) | Giữ như đề xuất trước: bỏ `import`, cho `eval <skill-dir>` nhận bất kỳ thư mục skill nào, và thêm **CUJ 5: đo một skill viết tay sẵn có**. |
| D5 | Đường gọi LLM (T4) | Giữ như trước, nhưng chỉ dùng `claude -p`: chạy trong thư mục tạm rỗng, không cấp tool, đầu ra sai schema thì gửi lại tối đa 2 lần. |
| D6 | Điểm số (T5) | Giữ: `Score = 0.5·TriggerF1 + 0.5·QualityWinRate` (chấm theo cặp); bỏ `UnitTestPassRate`; đạt khi `Score ≥ 0.70` (giá trị tạm) **và** `QualityWinRate ≥ 0.5`, tính trên holdout ở lần chạy cuối. |
| D7 | Phiên bản và tag (T10) | Giữ: phiên bản và lịch sử nằm trong `skill.manifest.json`; `publish --bump`; không tự tạo Git tag. Rollback dựa vào lịch sử commit, không dựa vào tag. |
| D8 | Sinh bộ test (T11) | Giữ: 10 case nên kích hoạt, 10 case không nên, 5 bài chất lượng; chia 70/30 theo seed cố định; V1 không có test va chạm giữa các skill. |

Bạn chưa phản hồi D4–D8, nên tôi giữ nguyên các quyết định này.

## Phản biện — cần biết trước khi duyệt

*   **V1 chỉ hỗ trợ Claude làm yếu lý do đã loại Alternative A (dùng thẳng `skill-creator`).**
    *   Lý do loại cũ có ý "không hỗ trợ Copilot". Nay lý do chính chỉ còn: Python runtime, và `skill-creator` không có các phần MCP, HITL, xác nhận tác động, kho skill.
    *   Bản đề xuất viết lại lý do này một cách trung thực, và thêm vào Phase 0 một bước chạy `skill-creator` trên cùng skill mẫu để so sánh.
    *   Nếu phần đo và tối ưu của `skill-creator` cho kết quả tương đương, nên cân nhắc chỉ xây phần còn thiếu quanh nó.
*   **Đọc nguồn qua agent (D1) không chắc lấy đủ nội dung.**
    *   Agent có thể gọi sai tool, chỉ đọc trang đầu của nội dung nhiều trang, hoặc đi theo link sang trang khác.
    *   Lấy nội dung từ kết quả tool giúp agent không tóm tắt, nhưng không đảm bảo đã lấy đủ.
    *   Phase 0 có một bài kiểm tra riêng cho phần này.
*   **Điểm trong kho skill do máy người publish tự khai.**
    *   V1 không có CI, nên điểm eval trong `skill.manifest.json` và trên dashboard chỉ là số đo local, không ai chạy lại.
    *   PR rollback cũng không được eval lại.
    *   Người duyệt PR là lớp kiểm soát duy nhất.
*   **Hai PR song song cho cùng một skill vẫn conflict** ở `skill.manifest.json`. Đây là chấp nhận được, vì hai người cùng sửa một skill thì đằng nào cũng phải gộp.
*   **Các điểm yếu từ bản trước vẫn còn:**
    *   bộ test mặc định nhỏ nên kết quả nhiễu;
    *   `claude -p` chưa chắc trả JSON ổn định;
    *   bộ chấm và skill dùng cùng họ model.

## Prioritized Findings & AI Suggestions

### [Issue 1] [`egm-zoom-out`, `egm-inventive-catalyst`, `egm-comprehension`, `egm-design`, `egm-structural`] - Severity: Major

*   **Affected Scope:** [Lines 13-18](docs/designs/skill-builder-agent.md#L13-L18), [30-39](docs/designs/skill-builder-agent.md#L30-L39), [86-94](docs/designs/skill-builder-agent.md#L86-L94), [205-221](docs/designs/skill-builder-agent.md#L205-L221), [229-238](docs/designs/skill-builder-agent.md#L229-L238) — T12, phạm vi V1
*   **Discrepancy Description:** V1 cố giải cả 5 nút thắt: 8 giai đoạn, 2 target, tự quét MCP, registry, dashboard, rollback. Đo skill viết tay, đường ngắn nhất ra giá trị, chỉ có một dòng ở NFR.
*   **Rationale:** (A-M1, A-M3, A-M7, A-M9, C-14, K7-23, K7-N9, K7-N28, Z8-15, Z8-23, Z8-26, Z8-32)
*   ***AI Suggestion:*** PROPOSE FIX, với một phần ESCALATE đã được tác giả trả lời.
*   ***Justification:***
    *   **Thu hẹp:** chỉ hỗ trợ Claude Code (D3), bỏ `import` (D4), thêm CUJ 5, pipeline còn 7 bước.
    *   **Không thu hẹp:** registry, dashboard và rollback được giữ theo quyết định của tác giả. Stage 5 (A-M3) cho rằng phần này làm trước cho tương lai. Phần mâu thuẫn đó được ghi là quyết định của tác giả; thiết kế đã sửa để bỏ các lỗi cụ thể mà review tìm ra (xem Issue 8).
    *   Hạ lời hứa cho V2.
    *   **Contest một phần A-M7 / Z8-32:** giữ các port `LlmProvider` và `AgentRunnerAdapter`, vì test tích hợp thay chúng bằng bản giả (mục #18 cũ ghi "dùng mock `AgentRunnerAdapter`"). Bỏ `TargetPackager`.
    *   `schema_version` và resume thuộc T13, chưa xử lý ở vòng này.
*   ***Proposed Edit:*** xem diff. Các vị trí sửa:
    *   Overview: chỉ Claude Code, 7 giai đoạn, giới hạn lời hứa V2.
    *   Giải pháp đề xuất.
    *   G1, G2, G5, G6.
    *   NG8 (mới).
    *   Ghi chú OQ1/OQ2, OQ3, OQ4.
    *   CUJ 1, CUJ 3, CUJ 4 (viết lại theo cơ chế mới), CUJ 5 (mới).
    *   Sơ đồ mục 1.
    *   Mục 6.
    *   NFR.
    *   Alternative A, C, F.
    *   Future Improvements (thêm mục "Hỗ trợ GitHub Copilot").
    *   Kế hoạch hiện thực: #1 (bỏ `@modelcontextprotocol/sdk`, thêm `module`/`jsx` vào `tsconfig`), #2 (bỏ `targets`), #12 (bỏ `copilot-cli-adapter.ts`), #14 (validator chuyển vào core, bỏ `claude-target.ts`/`copilot-target.ts`), #16 (bỏ `import.ts`).

### [Issue 2] [`egm-zoom-out`, `egm-comprehension`, `egm-design`, `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`] - Severity: Blocker

*   **Affected Scope:** [Lines 131-131](docs/designs/skill-builder-agent.md#L131-L131), [349-349](docs/designs/skill-builder-agent.md#L349-L349), [375-375](docs/designs/skill-builder-agent.md#L375-L375), [396-402](docs/designs/skill-builder-agent.md#L396-L402) — T4, đường gọi LLM
*   **Discrepancy Description:** Không file nào hiện thực port `LlmProvider`. Không có SDK, model, nguồn key, prompt hay schema đầu ra.
*   **Rationale:** (A-M8, C-9, K7-8, Z8-6, H9-1)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng D5. Cả bước sinh, bước eval và bước đọc nguồn MCP dùng chung một đường xác thực: `claude` CLI đã đăng nhập.
*   ***Proposed Edit:***
    *   **Mục 1:** đoạn "Gọi LLM (`LlmProvider`)".
    *   **#3:** thêm `llm-outputs.ts`.
    *   **#4:** chữ ký mới.
    *   **#7:** sửa câu mô tả `analyze.ts`; thêm 6 file prompt.
    *   **#11:** thêm `cli-llm-provider.ts`.
    *   **NFR:** endpoint LLM cấu hình trong Claude Code.
    *   **#18:** thêm test.

### [Issue 3] [`egm-zoom-out`, `egm-inventive-catalyst`, `egm-comprehension`, `egm-design`, `egm-structural`, `egm-style`, `egm-implementation-readiness`] - Severity: Blocker

*   **Affected Scope:** [Lines 54-54](docs/designs/skill-builder-agent.md#L54-L54), [196-201](docs/designs/skill-builder-agent.md#L196-L201), [326-326](docs/designs/skill-builder-agent.md#L326-L326), [338-338](docs/designs/skill-builder-agent.md#L338-L338), [383-383](docs/designs/skill-builder-agent.md#L383-L383), [416-416](docs/designs/skill-builder-agent.md#L416-L416) — T5, điểm số
*   **Discrepancy Description:** `QualityDeltaVsBaseline` chưa được định nghĩa. Không có ngưỡng. Có hai công thức. Một đại lượng mang nhiều tên.
*   **Rationale:** (A-N2, B-9, C-3, K7-5, Z8-5, H9-11)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng D6, giống bản trước.
*   ***Proposed Edit:***
    *   **Mục 5:** khối công thức mới.
    *   **#2:** `scoring` và `eval` có giá trị mặc định.
    *   **#3:** `EvalReportSchema` mới.
    *   **#8:** `scorer.ts` theo công thức mới.
    *   **#13:** `promptfoo-adapter.ts` dùng bộ chấm so cặp.
    *   **OQ3:** dùng tên chỉ số mới.
    *   **#18:** thêm test.

### [Issue 4] [`egm-zoom-out`, `egm-implementation-readiness`, `egm-codebase-details`] - Severity: Blocker

*   **Affected Scope:** [Lines 185-187](docs/designs/skill-builder-agent.md#L185-L187), [306-310](docs/designs/skill-builder-agent.md#L306-L310), [407-407](docs/designs/skill-builder-agent.md#L407-L407) — T6, sự kiện kích hoạt và Phase 0
*   **Discrepancy Description:** Không có quy tắc nhận biết "skill đã được kích hoạt". Giả định rủi ro nhất được kiểm chứng sau cùng.
*   **Rationale:** (A-M2, H9-4)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Thêm quy tắc nhận biết kích hoạt. Thêm Phase 0 chỉ với `claude`, gồm 4 bài kiểm tra, mỗi bài có tiêu chí đạt:
    *   nhận biết kích hoạt;
    *   đọc nguồn qua MCP;
    *   tỉ lệ đầu ra JSON hợp lệ của `claude -p`;
    *   so sánh với `skill-creator`.
*   ***Proposed Edit:***
    *   **Mục 5:** thêm quy tắc nhận biết kích hoạt.
    *   **Kế hoạch hiện thực:** thêm mục "### Phase 0".
    *   **#12:** `claude-cli-adapter.ts` trả thêm `toolResults`.
    *   **#18:** thêm `trigger-trace.test.ts`.
    *   **Verification Plan:** Phase 0 phải đạt trước.

### [Issue 5] [`egm-zoom-out`, `egm-inventive-catalyst`, `egm-comprehension`, `egm-design`, `egm-style`, `egm-implementation-readiness`, `egm-codebase-details`] - Severity: Blocker

*   **Affected Scope:** [Lines 160-172](docs/designs/skill-builder-agent.md#L160-L172), [396-402](docs/designs/skill-builder-agent.md#L396-L402) — T7, nguồn MCP
*   **Discrepancy Description:** Các lỗi review đã tìm ra:
    *   cú pháp `mcp://…` chưa được định nghĩa;
    *   mỗi server cần cách gọi riêng;
    *   server dùng OAuth không gọi được;
    *   `./.mcp.json` của repo lạ có thể khiến công cụ chạy lệnh tùy ý;
    *   đường dẫn file cấu hình của các host sai.
*   **Rationale:** (A-M4, B-2, C-8, K7-9, K7-10, Z8-11, H9-8, H9-21)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng D1. Cách tác giả chọn giải từng lỗi review đã nêu:
    *   **Cú pháp:** `mcp:<server>:<tham chiếu>`.
    *   **Chọn tool cho từng server:** do Claude Code tự làm.
    *   **OAuth:** dùng phiên đăng nhập sẵn có của Claude Code.
    *   **`./.mcp.json`:** không bị nạp, vì lệnh chạy trong thư mục tạm.
    *   **Đường dẫn file cấu hình của host:** không cần nữa, vì không quét file nào.

    Còn **cần xác minh** ở Phase 0: cú pháp `--allowedTools "mcp__<server>"`, và stream JSON có chứa đủ kết quả tool hay không.
*   ***Proposed Edit:***
    *   **Mục 3:** tiêu đề mới; khối `HostMcpDiscovery` thay bằng `AgentMcpSource`.
    *   **#11:** thêm `agent-mcp-source.ts`.
    *   **#4:** `RunnerOutput.toolResults`; `NormalizedSourceItem.provenance`.
    *   **#16:** `doctor` gọi `claude mcp list`.
    *   **#18:** thêm `agent-mcp-source.test.ts`.
    *   **Alternative C, F:** lý do mới.

### [Issue 6] [`egm-comprehension`, `egm-zoom-out`, `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`] - Severity: Blocker

*   **Affected Scope:** [Lines 308-308](docs/designs/skill-builder-agent.md#L308-L308), [369-384](docs/designs/skill-builder-agent.md#L369-L384), [432-440](docs/designs/skill-builder-agent.md#L432-L440), [448-458](docs/designs/skill-builder-agent.md#L448-L458) — T8, các bước pipeline và danh sách file
*   **Discrepancy Description:** Giai đoạn 8 có nhiều tên và không rõ làm gì. Chỉ có file cho 4/8 bước. Danh sách file dùng glob và tự nhận là "Toàn bộ".
*   **Rationale:** (C-1, C-N10, Z8-10, H9-2, H9-14)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Pipeline có 7 bước, dừng ở `package`. `publish`, `list`, `inspect`, `dashboard`, `rollback` là các lệnh riêng. Thêm file cho các bước còn thiếu. Liệt kê rõ các lệnh và các file test.
*   ***Proposed Edit:***
    *   **#6:** 7 bước.
    *   **#7:** thêm `ingest.ts`.
    *   **#8:** thêm `eval.ts`, `package.ts`.
    *   **#16:** liệt kê rõ các lệnh, tách `publish.ts`/`rollback.ts`.
    *   **#1:** thêm `vitest.config.ts`.
    *   **#18:** liệt kê 7 file test mới.
    *   **Đoạn mở đầu Kế hoạch:** bỏ chữ "Toàn bộ".

### [Issue 7] [`egm-implementation-readiness`, `egm-codebase-details`, `egm-style`, `egm-structural`, `egm-comprehension`] - Severity: Blocker

*   **Affected Scope:** [Lines 329-341](docs/designs/skill-builder-agent.md#L329-L341), [343-356](docs/designs/skill-builder-agent.md#L343-L356), [386-389](docs/designs/skill-builder-agent.md#L386-L389) — T9, schema và kiểu port
*   **Discrepancy Description:** Các schema chỉ có tên trường. Chưa có kiểu của port. Chưa có danh sách sự kiện tiến trình.
*   **Rationale:** (C-N4, K7-22, H9-3, H9-N8)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Viết kiểu cụ thể cho các hợp đồng chính: test case, báo cáo eval, trace kích hoạt, manifest phát hành (có `history`), cache kho skill, kiểu của các port (có `toolResults` cho MCP), và sự kiện tiến trình. Chưa có file YAML mẫu đầy đủ cho `04-eval.suite.yaml`.
*   ***Proposed Edit:***
    *   **#3:** viết lại danh sách schema; thêm `RegistryCacheSchema`.
    *   **#4:** viết lại chữ ký port; `SkillRegistry` có `fetchIndex`, `publishViaPr`, `rollbackViaPr`; bỏ `TargetPackager`.
    *   **#9:** thêm `PipelineEvent`.
    *   **#18:** "cho các schema ở mục 3".

### [Issue 8] [`egm-zoom-out`, `egm-inventive-catalyst`, `egm-comprehension`, `egm-design`, `egm-structural`, `egm-style`, `egm-implementation-readiness`, `egm-codebase-details`] - Severity: Blocker

*   **Affected Scope:** [Lines 84-94](docs/designs/skill-builder-agent.md#L84-L94), [205-221](docs/designs/skill-builder-agent.md#L205-L221), [229-238](docs/designs/skill-builder-agent.md#L229-L238), [425-430](docs/designs/skill-builder-agent.md#L425-L430) — T10, luồng phát hành, registry, rollback
*   **Discrepancy Description:** Các lỗi review đã tìm ra:
    *   không rõ ai tạo tag sau khi merge;
    *   file chỉ mục chung làm các PR song song conflict;
    *   chưa có quy ước tag hay quy tắc tăng phiên bản;
    *   rollback chưa rõ cách làm;
    *   `O(1)` không phải số lời gọi API;
    *   file chỉ mục không lưu lịch sử.
*   **Rationale:** (A-M3, B-7, C-11, C-N1, K7-11, K7-N10, Z8-12, Z8-30, H9-10, H9-25)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng D2 và D7. Giữ đủ tính năng, nhưng thiết kế lại để bỏ từng lỗi:
    *   **Conflict:** không còn file chỉ mục chung.
    *   **Tag:** không cần, vì rollback đọc lịch sử commit.
    *   **Lịch sử:** nằm trong `history` của từng manifest.
    *   **Số lời gọi API:** thay `O(1)` bằng con số cụ thể — 1 lời gọi khi kho không đổi.
    *   **Phiên bản:** có quy tắc (`--bump`).

    Bố cục cho `gh skill install` vẫn **cần xác minh**.
*   ***Proposed Edit:***
    *   **Mục 6:** viết lại.
    *   **Cây thư mục ở mục 2:** sửa chú thích `registry-cache.json`.
    *   **CUJ 3, CUJ 4:** viết lại.
    *   **NFR Performance, Rollout:** viết lại.
    *   **#15:** `github-registry.ts` với `fetchIndex`, `publishViaPr`, `rollbackViaPr`.
    *   **#16:** `publish.ts`, `rollback.ts`, `list.ts`, `inspect.ts`.
    *   **#18:** `github-registry.test.ts`.

### [Issue 9] [`egm-zoom-out`, `egm-comprehension`, `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`] - Severity: Blocker

*   **Affected Scope:** [Lines 198-198](docs/designs/skill-builder-agent.md#L198-L198), [248-248](docs/designs/skill-builder-agent.md#L248-L248), [377-377](docs/designs/skill-builder-agent.md#L377-L377) — T11, sinh bộ test
*   **Discrepancy Description:** `grader`/`comparator`/`analyzer` là vai trò chấm điểm, không phải sinh test. Không có số case, tỉ lệ chia tập, hay nguồn cho test va chạm.
*   **Rationale:** (A-M6, C-15, H9-12)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Áp dụng D8, giống bản trước. Bỏ test va chạm theo phương án (a) của Stage 8 (Z8-14); việc này cũng giải T16. Alternative A được viết lại theo phần phản biện ở trên.
*   ***Proposed Edit:***
    *   **#7:** `test-gen.ts` viết lại theo D8, kèm danh sách prompt.
    *   **Mục 5:** định nghĩa holdout mới.
    *   **Alternative A:** lý do mới.
    *   **#2:** thêm nhóm `eval`.

## Ảnh hưởng tới các việc ngoài phạm vi vòng này

*   **Được giải theo:**
    *   T16: bỏ test va chạm.
    *   T24: chỉ còn đóng gói cho Claude Code.
    *   Nửa đầu T15: bỏ `UnitTestPassRate`.
    *   Một phần T28: `tsconfig` thêm `module: "NodeNext"` và `jsx`.
    *   Một nút trong K7-N2: TUI chốt dùng `ink`.
*   **Nhỏ đi:**
    *   T25: Docker đã bỏ.
    *   T23: dùng promptfoo cho bộ chấm và baseline cache.
    *   T34: nhiều tên lệch biến mất.
    *   T38: ghi chú OQ đã cập nhật.
*   **Chưa đụng tới:** T13, T14, T17–T21, T26, T27 (mới có Phase 0), phần còn lại của T28, T29–T33, T35–T37, T39, T40.
