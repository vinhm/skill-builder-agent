# Stage 6: Kiểm tra mức dễ hiểu — `SkillBuilderAgent` (review lần 2)

## What this proposes

Tài liệu đề xuất `skillbuilder`, một CLI viết bằng TypeScript chạy trên Node.js. Nó tạo, đo chất lượng và phát hành Agent Skill cho Claude Code. Mọi lời gọi LLM đều đi qua `claude -p` trên máy người dùng, không cần API key.

Lệnh `build` chạy 7 bước:
1. Đọc nguồn: file local, hoặc nhờ `claude -p` đọc Notion/Backlog qua MCP server mà người dùng đã cài. Nội dung được che secret và cắt theo trần token.
2. Nhờ LLM phân tích nguồn.
3. Nhờ `skill-creator` soạn thư mục skill.
4. Sinh bộ test gồm 3 loại case: nên kích hoạt, gần giống nhưng không nên kích hoạt, và case chất lượng. Bộ test chia thành tập `optimization` và tập `holdout`.
5. Dùng `promptfoo` chạy `claude` CLI thật trong thư mục tạm, ở hai nhánh có và không có skill, để tính `Score = 0.5 * TriggerF1 + 0.5 * QualityWinRate`.
6. Nếu chưa đạt, `skill-creator` sửa `SKILL.md` và `references/` tối đa 5 vòng. Sau đó tập `holdout` được chấm đúng một lần trên vòng tốt nhất.
7. Nếu đạt, skill được chép vào `.claude/skills/<name>/`.

Trước khi chạy agent, CLI in một bảng tác động và chờ người dùng đồng ý. V1 không có Docker và không có CI.

Các lệnh khác: `eval` đo một skill viết tay có sẵn (ưu tiên số một của V1). `publish` mở PR lên một repo kho skill trên GitHub/GHES, kèm `skill.manifest.json`. `list`, `inspect`, `dashboard` và `rollback` dùng để tra cứu kho và quay về bản cũ bằng một PR mới.

## How the existing system works, per this document

Chưa có công cụ nào. Đây là thiết kế mới, và repo `SkillBuilderAgent` hiện chỉ có thư mục `docs/`.

Theo tài liệu, tri thức (SOP, quy chuẩn code, cách xử lý lỗi) đang nằm rải rác ở Confluence, Notion, Backlog, GitHub Issues, file PDF/Word và mã nguồn. Skill được viết tay theo thói quen riêng và chỉ thử bằng vài prompt. Không ai đo skill có kích hoạt đúng lúc không, hay có tốt hơn khi không dùng skill không.

Claude Code đọc skill ở `.claude/skills/` theo 3 pha: lúc khởi động chỉ nạp frontmatter; khi prompt khớp `description` thì đọc thân `SKILL.md`; sau đó mới đọc `references/` hoặc chạy `scripts/` khi cần. Copilot đọc ở `.github/skills/`. Máy dev đã có `claude` CLI đăng nhập sẵn cùng các MCP server cấp user. `skill-creator` (repo `anthropics/skills`) cài được vào Claude Code dưới dạng plugin.

--------------------------------------------------------------------------------

*   **Tài liệu được review:** `docs/designs/skill-builder-agent.md`
    *   Phần đặc tả (FeatureRange): dòng 1–421
    *   Phần kế hoạch hiện thực (DetailedRange): dòng 422–743
*   **Reviewer:** người đọc mới (`egm-comprehension`, chế độ REVIEW). Reviewer chỉ đọc tài liệu: không có ngữ cảnh nền, không có chuẩn tài liệu.
*   **Ngày:** 2026-12-11
*   **Kết luận:** Không có lỗi chặn, vì reviewer tóm tắt được mọi mục. Có **6 lỗi lớn**, đều là chỗ hai phần của tài liệu không khớp nhau, và **17 lỗi nhỏ**.

Hai đoạn tóm tắt ở đầu là nguyên văn của reviewer. Cần so với ý định thật của tác giả: tóm tắt sai chỗ nào thì chỗ đó cũng là một lỗi.

Mức độ: 🔴 Chặn · 🟡 Lớn · 🟢 Nhỏ.

## Lỗi lớn

### 🟡 C-1. Hai cách mô tả khác nhau cho bước `design` và bộ sửa

*   **Phạm vi:** cả hai phần.
*   **Mục:** "### 1. Kiến trúc tổng thể và ranh giới module"; "### 4. Thiết kế skill và cơ chế nạp dần (progressive disclosure)"; "#### 3."; "#### 4.".
*   **Trích:**
    *   "Các bước `analyze`, `design`, `test-gen`, bộ sửa trong `optimize` và bộ chấm điểm gọi LLM qua chính `claude` CLI … Lời gọi chạy trong thư mục tạm rỗng, không cấp tool nào."
    *   "Bước `design` chạy `claude -p` trong một thư mục tạm chỉ chứa `01-sources/*.md`, `02-analysis.ir.json` và thư mục đích của skill"
    *   "Schema Zod cho đầu ra LLM của từng bước (`analyze`, `design`, `test-gen`, `optimize`, `judge-pairwise`)."
*   **Vấn đề:**
    *   Mục 1 nói `design` và bộ sửa đi qua `LlmProvider`: thư mục rỗng, không tool, trả JSON.
    *   Mục 4 và mục #11 nói hai bước này đi qua `SkillAuthor`: có nguồn, có tool đọc/ghi, trả về một thư mục skill.
    *   `SkillAuthor.draft` không trả JSON, nên không rõ schema `design`/`optimize` trong `llm-outputs.ts` dùng vào việc gì.
    *   Không rõ ai ghi `03-design.spec.json`, và file này khác `SKILL_DESIGN.md` ở chỗ nào.

### 🟡 C-2. Một lần `build` hỏi xác nhận mấy lần, và cái gì thật sự chặn agent khi người dùng từ chối

*   **Phạm vi:** cả hai phần.
*   **Mục:** "### 3."; "### 4."; "### 5."; "#### 4."; "#### 6."; "#### 13.".
*   **Trích:**
    *   "Lượt gọi này cũng đi qua bảng tác động (G5)" (đọc nguồn qua MCP)
    *   "Lượt chạy này cũng đi qua bảng tác động (G5)." (bước `design`)
    *   "gọi `ImpactConfirmer` trước `eval`/`optimize`"
*   **Vấn đề:**
    *   Mục 3 và mục 4 nói phải xác nhận cả ở bước đọc MCP lẫn bước `design`. Orchestrator chỉ gọi `ImpactConfirmer` trước `eval`/`optimize`. CUJ 1 chỉ kể một lần xác nhận.
    *   `HostExecGuard` vừa "Tạo `ImpactSummary`" vừa hiện thực `ExecutionRuntime`, nhưng port này chỉ có `execute(...)`; core không có cách nào lấy `ImpactSummary` từ adapter.
    *   Lời gọi `claude` đi qua `process-runner`, không đi qua guard. Vậy khi người dùng từ chối, không rõ cái gì chặn lượt chạy agent.

### 🟡 C-3. CUJ 5 (ưu tiên số một) không khớp với máy trạng thái

*   **Phạm vi:** cả hai phần.
*   **Mục:** "### CUJ 5: …"; bảng trạng thái ở "### 2. …"; bảng lệnh ở "### 6. …"; "#### 3." `RunManifestSchema`; "#### 7." `analyze.ts`.
*   **Trích:** "hệ thống sinh bộ test từ chính nội dung skill (`analyze` → `test-gen`)"; "| `PASSED` | `0` | Có"; "không sửa và không đóng gói skill"
*   **Vấn đề:** Năm câu hỏi không trả lời được.
    *   (a) Thư mục skill có được ingest như một nguồn không?
    *   (b) Lần chạy `eval` chấm tập nào? Với `--suite`, test của người dùng "luôn vào `holdout`", nên tập `optimization` có thể rỗng.
    *   (c) Bảng trạng thái nói `PASSED` thì có đóng gói; bảng lệnh nói `eval` không đóng gói.
    *   (d) Sau `--hitl-review`, `resume` sẽ chạy `optimize` và có thể sửa skill viết tay, trái với "Skill không bị sửa". `RunManifestSchema` không có trường cho biết lần chạy là `build` hay `eval`.
    *   (e) `publish` lấy thư mục skill nào từ một run `eval`?

### 🟡 C-4. Fixture và `userTestCommand` chưa được định nghĩa

*   **Phạm vi:** cả hai phần.
*   **Mục:** "## The Problem" (nút thắt 2); "### CUJ 2"; "### 5."; "#### 3."; "#### 12."; "#### 13.".
*   **Trích:** "`fixtures?: string[]`"; "`userTestsPassed: boolean | null`"; thư mục tạm "chỉ chứa skill đang kiểm thử"
*   **Vấn đề:**
    *   Fixture là đường dẫn tới đâu, có được chép vào thư mục tạm không? `testCaseHash` băm chuỗi đường dẫn hay nội dung file?
    *   `userTestCommand` chạy ở đâu, lúc nào, mấy lần, có chạy ở nhánh không skill không? Mỗi case có thư mục tạm riêng và bị dọn sau khi chạy, nhưng `userTestsPassed` lại là một giá trị chung cho cả báo cáo.
    *   QC làm theo CUJ 2 không biết phải viết fixture thế nào.

### 🟡 C-5. Resume sau `FAILED` bắt đầu từ bản skill nào; `ABORTED` ở bước 5 trở đi thì khôi phục ra sao

*   **Phạm vi:** phần đặc tả.
*   **Mục:** "## Goals" (G1); "### 2. …"; "### 5."; NFR.
*   **Trích:** "Resume luôn chạy lại `eval` từ vòng 0"; "# Thư mục skill của vòng tốt nhất"; "Nếu lần chạy dừng ở `ABORTED` trong bước 1–4 thì chạy lại `build`."
*   **Vấn đề:**
    *   (a) "Vòng 0" là bản gốc do `design` soạn hay bản tốt nhất? Cây artifact không lưu bản gốc.
    *   (b) `ABORTED` ở bước 5 trở đi (từ chối bảng tác động, không có TTY, quá 10% lỗi hạ tầng) không có cách khôi phục: `resume` không nhận `ABORTED`.
    *   (c) G1 nói "mỗi giai đoạn … hỗ trợ chạy tiếp", trong khi resume chỉ bắt đầu từ `eval`.

### 🟡 C-6. Thứ tự phase mâu thuẫn với những gì mỗi phase phụ thuộc vào

*   **Phạm vi:** phần kế hoạch.
*   **Mục:** "### Phase 0: …"; "### Thứ tự thực hiện theo phase"; "#### 18." (`pipeline-e2e`).
*   **Trích:** "(làm trước mọi file bên dưới)"; "đọc 3 trang/issue thật qua `AgentMcpSource`"; "Đạt khi skill soạn ra qua được `agentskills-validator`"; "Mỗi phase phải build và test được trước khi sang phase sau."
*   **Vấn đề:**
    *   Phase 0 "làm trước mọi file" nhưng cần `AgentMcpSource`, prompt `analyze` và `agentskills-validator`. Không rõ Phase 0 làm bằng script tay hay bằng các thành phần thật.
    *   Phase 2 đòi `pipeline-e2e` đạt, nhưng test này cần parser DOCX/PDF (Phase 3) và `skill-design-doc.ts` (Phase 5), cùng bản giả của `SourceConnector`, `SkillAuthor`, `EvalEngine`, `ImpactConfirmer`. Các bản giả này không được liệt kê.
    *   Phase 1 build cả `src/core/index.ts`, nhưng file đó là mục #9, thuộc Phase 2.

## Lỗi nhỏ

*   🟢 **C-N1.** "Phase 0" được dùng trong phần đặc tả mà không giải thích; chỉ được định nghĩa ở phần kế hoạch. Chữ "Phase" còn mang hai nghĩa: 3 pha nạp skill và các Phase 0–6 của kế hoạch.
*   🟢 **C-N2.** "mà review đã chỉ ra", "các điểm review đã nêu": không nói review nào. "brief" không ghi rõ là Ideation Brief ngay chỗ nhắc tới.
*   🟢 **C-N3.** Alternative F được so với cách "tự động quét host local", nhưng cách đó không còn trong thiết kế.
*   🟢 **C-N4.** "Single TypeScript Package với subpath exports (Alternative E)": Alternative E thực ra là phương án Monorepo đã bị loại.
*   🟢 **C-N5.** Trong phần đặc tả, `agentskills-validator` trông như gói bên ngoài; `skills-ref`/`skills-ref-ts` không có link; `gh skill` vẫn thiếu link.
*   🟢 **C-N6.** NG8 nhắc lệnh `import`, nhưng lệnh này chưa từng được mô tả.
*   🟢 **C-N7.** Không rõ ai gọi bộ chấm (assertion của `promptfoo` hay `LlmProvider`), và assertion của `promptfoo` có cho ra kết quả "hòa" không.
*   🟢 **C-N8.** CUJ 4 hứa dashboard hiện điểm trigger và quality, nhưng manifest chỉ lưu `score`.
*   🟢 **C-N9.** CUJ 2 không nói file bộ test nằm ở đâu. Tên file viết hai kiểu (`eval.suite.yaml` và `04-eval.suite.yaml`). Không nói người dùng có phải tự ghi `origin: "user"` và `set: "holdout"` không.
*   🟢 **C-N10.** Cây thư mục thiếu `optimize-report.md`, `SKILL_DESIGN.md`, `.skillbuilder/promptfoo/`, `iterations.prev-<n>/`, `.lock`. Thư mục vòng đầu tên `iter-01`, trong khi phần chữ gọi là "vòng 0". `RunManifestSchema` thiếu config snapshot, `eval.seed`, phiên bản `skill-creator`.
*   🟢 **C-N11.** Không có quy tắc đặt tên biến môi trường cho từng khóa config, dù test thứ tự ưu tiên dựa vào nó.
*   🟢 **C-N12.** "khoảng 23 lượt bộ chấm" không suy ra được từ cấu hình mặc định (theo cách chia 18/7 phải là 25). Không giải thích vì sao case trigger cũng chạy ở nhánh không skill.
*   🟢 **C-N13.** `build` đã tự đóng gói khi đạt, vậy lệnh `package` chạy riêng để làm gì?
*   🟢 **C-N14.** "lint chạy trước khi merge": không nói chạy bằng gì trên chính repo `SkillBuilderAgent`, trong khi NG7 nói V1 không có Actions.
*   🟢 **C-N15.** Phiên bản chỉ được quyết lúc `publish`, vậy `07-package.manifest.json` ở bước `package` mang phiên bản nào, và `history`/`prNumber` được điền ra sao?
*   🟢 **C-N16.** Câu "hoặc chạm trần ngân sách (`budget`). Sau đó chọn vòng…" đọc như thể holdout vẫn được chấm sau khi hết ngân sách, trong khi `BUDGET_EXCEEDED` là trạng thái riêng.
*   🟢 **C-N17.** "mục N" trỏ vào hai hệ đánh số khác nhau: §1–§6 của Technical Plan và #1–#18 của Target Files. Nên ghi rõ, ví dụ "Technical Plan §3".
