# Báo cáo review tổng hợp — `SkillBuilderAgent` (review lần 2)

*   **Tài liệu được review:** `SkillBuilderAgent/docs/designs/skill-builder-agent.md` (743 dòng), bản sau 6 vòng sửa của lần review 1.
    *   Phần đặc tả tính năng: dòng 1–421
    *   Phần kế hoạch hiện thực: dòng 422–743 (từ "## Detailed Implementation Plan")
*   **Cách chạy:** Chạy liền 5 stage, không dừng giữa chừng. Mỗi reviewer chạy trong một phiên riêng, không thấy hội thoại hay kết luận của reviewer khác. Riêng Stage 8 được đọc báo cáo của Stage 5, 6 và 7.
*   **Tài liệu không bị sửa** trong lần review này. Mọi đề xuất dưới đây chưa được áp dụng.
*   **Ngữ cảnh nền đưa cho reviewer:** `concepts_brief.md` (ghi rõ cho reviewer là brief viết trước bản thiết kế hiện tại); `goldfish_context/anthropic-equipping-agents-with-agent-skills.md`; `goldfish_context/` README của `agentskills`, `anthropics/skills`, `promptfoo`. Stage 6 không có ngữ cảnh nền.
*   **Reviewer không chạy được:** không có.
*   **Lần review trước:** toàn bộ báo cáo và các vòng sửa nằm trong `review-1/`. Để không lẫn với việc T1–T40 của lần trước, việc trong báo cáo này đánh số **tiếp từ T41**.
*   **Ngày:** 2026-12-11

## Kết luận

**Chưa sẵn sàng để code. Còn 4 việc chặn (T41–T44) và 29 việc lớn.**

So với lần review 1 (11 việc chặn trên bản 462 dòng), các việc chặn đã khác về bản chất:

*   Lần 1 thiếu kiến trúc: chưa có đường gọi LLM, chưa có điểm số, chưa có cách nhận biết skill được kích hoạt. Các phần này nay đã có.
*   Lần 2 còn một lỗ hổng quyền (T41) và ba chỗ tài liệu tự mâu thuẫn (T42–T44). Mỗi việc sửa được trong vài dòng, nhưng cần tác giả chọn hướng.

Phần lớn việc lớn nằm ở phần kế hoạch hiện thực: thiếu kiểu dữ liệu, thiếu file, thiếu quy tắc cho trường hợp biên. Đây là mức chi tiết mà lần 1 chưa tới được.

**Hướng sửa nên theo (ý chính của Stage 8):** cắt trước, thêm sau. Phần lớn yêu cầu của Stage 6, 7 và 9 nhỏ đi nhiều, hoặc tự hết, nếu làm trước bốn việc cắt:

1.  Bỏ `promptfoo`, dùng một vòng lặp nhỏ (T44).
2.  Tắt mặc định cả hai loại script (T45).
3.  Baseline cache chỉ dùng trong một lần chạy (T47).
4.  Hoãn `userTestCommand` (T49).

Ví dụ: sau bốn việc này, các việc về telemetry của `promptfoo`, khóa cache dùng chung, thư mục tạm cho `userTestCommand`, dò Python và lớp bọc script không còn cần làm nữa.

Mức độ: 🔴 Chặn · 🟡 Lớn · 🟢 Nhỏ.

## Quyết định cần tác giả

Mỗi dòng có một phương án đề xuất. Nếu tác giả không nói gì khác, vòng sửa sẽ theo phương án này.

| # | Câu hỏi | Đề xuất | Phương án khác | Việc liên quan |
| :--- | :--- | :--- | :--- | :--- |
| Q1 | Giữ hay bỏ `promptfoo`? | Bỏ. `EvalEngine` thành vòng lặp nhỏ dùng `ClaudeCliAdapter` và `LlmProvider`; sửa NG2 và Alternative D2. | Giữ, nhưng chỉ cho chạy ma trận case; bộ chấm nằm ngoài; tắt cache; kiểm ở Phase 0. | T44 |
| Q2 | Mặc định có cho sinh và chạy script không? | Không: `design.allowScriptGeneration` và `skillCreator.allowScripts` đều `false`. | Giữ `true`, và làm thêm lớp kiểm soát script (B-6, B-8). | T45 |
| Q3 | Baseline cache dùng chung giữa các lần chạy? | Không: chỉ trong `runs/<run-id>/`. | Giữ, và ghi đủ hợp đồng khóa (H-11). | T47 |
| Q4 | `userTestCommand` và `fixtures` có ở V1? | Hoãn cả hai sang Future. | Giữ, và thiết kế thư mục làm việc cho case `quality` (H-12). | T49 |
| Q5 | Hỏi xác nhận mấy lần trong một lần `build`? | Một lần ở đầu mỗi lệnh `build`/`eval`/`resume`; chỉ hỏi lại trước eval khi skill có `scripts/`. | Bốn điểm hỏi: trước ingest MCP, trước `design`, trước eval, khi `resume` (Stage 9). | T50 |
| Q6 | `resume` chạy tiếp từ bản skill nào? | Từ bản tốt nhất đến lúc đó (`runs/<run-id>/skill/`). | Lưu bản soạn ban đầu ở `03-skill-draft/` và chạy lại từ đó (Stage 9 R-10). | T58 |
| Q7 | Nguồn MCP có chắc ở V1? | Giữ, làm ở lát cuối của `build`; cắt khỏi V1 nếu Phase 0 cho thấy không giới hạn được từng tool. | Cắt ngay; người dùng xuất trang ra Markdown rồi dùng `--source` local. | T41, T63 |
| Q8 | Có gộp `analyze` vào `design` không? | Chỉ gộp nếu `test-gen` chuyển sang đọc thẳng nguồn (T55). | Giữ 7 giai đoạn và ghi lý do. | T55 |

## Những gì đã quyết, không mở lại

Các reviewer vẫn có ý kiến về các điểm dưới đây, nhưng tác giả đã quyết ở lần review 1. Báo cáo này không đưa chúng thành việc, và ghi lại ý kiến để tác giả biết.

*   **Registry, dashboard, `rollback`, `inspect` làm ở V1** (vòng 2). Stage 5 (A-M5) vẫn cho là vượt nhu cầu V1.
*   **Giữ `SKILL_DESIGN.md`** (vòng 5). Stage 5 (A-N4) đề xuất để sơ đồ Mermaid cho V2.
*   **V1 chỉ hỗ trợ Claude Code; không có CI; agent chạy trên máy local và hỏi xác nhận trước** (vòng 1–2). Không reviewer nào đề nghị đổi.

## Đề xuất không nhận

Stage 8 cho rằng các đề xuất này thêm cơ chế mà V1 chưa cần. Báo cáo này theo Stage 8.

| Đề xuất | Nguồn | Lý do không nhận |
| :--- | :--- | :--- |
| Cache nhánh có skill theo hash frontmatter | B-3 | Mâu thuẫn với K-9 (tắt cache nhánh có skill); thêm khóa cache phải giữ đúng. Hoãn. |
| Shim chạy script với `HOME` tạm và sandbox | B-6 | Không cần khi mặc định tắt script (T45). Hoãn. |
| Kho phê duyệt theo hash | B-8 | Không cần khi tắt script; thay bằng hai quy tắc ở T45. |
| Skill "rỗng" để đo va chạm | B-9 | Bắt `eval` phải đọc kho skill. Hoãn. |
| Tự hiệu chỉnh tỉ lệ token | B-10 | Thay bằng tỉ lệ an toàn cố định (T64). |
| Danh sách tool mặc định cho 4 MCP server | K-1 (một phần) | SkillBuilder phải theo dõi tên tool của server bên thứ ba, trái NG3. Người dùng tự khai báo (T41). |
| `clean` xóa transcript trong `~/.claude` | K-2 (một phần) | Xóa file của công cụ khác. Chỉ kiểm cờ không lưu phiên ở Phase 0 (T51). |
| Lệnh `install`/`sync` | K-15 | Thành một trình quản lý gói mới. Chỉ ghi giới hạn (T60). |
| Git worktree cho case `quality` | K-17 | Đưa `CLAUDE.md`, `.mcp.json`, skill cấp dự án vào eval. Bỏ cùng `userTestCommand` (T49). |
| Khoảng tin cậy; chấm `holdout` theo đợt | K-10, B-1 (một phần) | Đảo tỉ lệ hai tập là đủ cho V1 (T54). |
| Gộp `resume` vào `eval --suite` | A-M4 (một phần) | Sau bước duyệt bộ test ở CUJ 2, `resume` còn phải chạy `optimize`. |
| "Chỉ cần bọc script eval của `skill-creator`" | A-M2 (một phần) | Script đó tự gọi `claude`, nằm ngoài ngân sách và danh sách tool (Z-15). |

## Thứ tự sửa đề xuất

1.  **Tác giả trả lời Q1–Q8.**
2.  **Cắt:** T44, T45, T47, T48, T49. Sau bước này, nhiều việc bên dưới nhỏ đi.
3.  **Việc chặn còn lại:** T41, T42, T43.
4.  **An toàn và điểm số:** T50–T57.
5.  **Luồng chạy và nguồn:** T58–T64.
6.  **Chi tiết kế hoạch hiện thực:** T65–T69.
7.  **Tài liệu:** T70–T73, rồi các việc nhỏ.

## Đề xuất mâu thuẫn giữa các reviewer

| Mâu thuẫn | Chọn | Ghi ở |
| :--- | :--- | :--- |
| Phase 0 thêm khoảng 10 kiểm chứng (Stage 7 K-6, Stage 9 H-4) ↔ Phase 0 chỉ giữ 5 giả định đổi kiến trúc (Stage 8 Z-3) | Phase 0 giữ 5 giả định và mục "CLI có cờ nào"; điểm còn lại ghi trong file dùng nó, kèm phương án dự phòng | T65 |
| Bốn điểm hỏi xác nhận (Stage 9 H-16) ↔ một điểm hỏi mỗi lệnh (Stage 8 Z-6) | Một điểm (Q5) | T50 |
| `resume` từ bản tốt nhất (Stage 8 Z-10) ↔ từ bản soạn ban đầu (Stage 9 R-10) | Bản tốt nhất (Q6) | T58 |
| Thêm cơ chế để giữ `promptfoo` (Stage 7 K-9, Stage 9 H-3) ↔ bỏ `promptfoo` (Stage 5 A-M1, Stage 8 Z-4) | Bỏ (Q1) | T44 |
| Ghi đủ hợp đồng baseline cache (Stage 9 H-11) ↔ cache trong một run (Stage 8 Z-8) | Trong một run (Q3) | T47 |
| Thiết kế thư mục tạm cho `userTestCommand` (Stage 9 H-12, Stage 7 K-17) ↔ hoãn (Stage 8 Z-11) | Hoãn (Q4) | T49 |
| Kiểu đủ cho schema `design`/`optimize` (Stage 9 R-9) ↔ xóa các schema đó (Stage 8 Z-16) | Xóa | T48 |
| Quy tắc tên biến `SKILLBUILDER_*` (Stage 9 H-28) ↔ bỏ lớp biến môi trường này (Stage 8 Z-19) | Bỏ | T68 |
| Thêm file vào cây thư mục (Stage 6 C-N10, Stage 7 K-18) ↔ xóa chính các file đó (Stage 8) | Cắt trước, rồi mới cho cây thư mục khớp | T70 |

--------------------------------------------------------------------------------

## 🔴 Việc chặn

### T41. Nguồn MCP: chỉ cho dùng tool đọc do người dùng khai báo

*   **Trích dẫn:** `docs/designs/skill-builder-agent.md`, mục "### 3. Tầng ingest bằng TypeScript và nguồn qua MCP của Claude Code" — “chỉ cho phép tool của server đó (`--allowedTools "mcp__<server>"` — cần xác minh cú pháp)”
*   **Nguồn:** Stage 7 K-1; Stage 8 Z-1; liên quan Stage 9 H-8.
*   **Vấn đề:**
    *   Cho phép `mcp__<server>` là cho phép **mọi** tool của server, kể cả tool ghi: sửa trang Notion, tạo issue Backlog, mở PR, chạy bằng danh tính OAuth của người dùng.
    *   Nội dung đang đọc chỉ tin được một phần. Một trang bị cài chỉ dẫn độc có thể khiến agent ghi dữ liệu ra hệ thống ngoài. Đây là loại tác động khác hẳn rủi ro trên máy local mà NG6 chấp nhận.
    *   Bảng tác động chỉ hiện `mcp__notion`, nên người dùng không biết mình cho phép cả tool ghi. Cho phép "mô tả ngắn" làm tham chiếu thì agent tự đi tìm, và có thể đọc nhầm trang.
*   **Việc cần làm (bản nhỏ nhất):**
    *   Người dùng khai báo tên các tool **đọc** cho từng server trong config. Server chưa khai báo thì từ chối nguồn đó.
    *   Bảng tác động in tên từng tool. Chỉ nhận URL hoặc ID làm tham chiếu.
    *   Thêm rủi ro này vào bảng Risks.
    *   Phase 0 kiểm `--allowedTools` nhận được tên từng tool MCP. Nếu không: cắt nguồn MCP khỏi V1 (Q7).

### T42. Sửa mâu thuẫn: ESLint cấm `secretlint` trong `src/core/`, nhưng bộ che secret trong `src/core/` lại bọc `secretlint`

*   **Trích dẫn:** `docs/designs/skill-builder-agent.md`, mục "#### 5. `src/core/security/secret-redactor.ts` & `src/core/utils/chunker.ts` (Create)" — “bọc `secretlint` cùng bộ luật khuyến nghị”; mục "#### 1." — “`ink`, `react`, `secretlint` và `@secretlint/*`.”
*   **Nguồn:** Stage 9 H-1 (cả ba reviewer: R-2, D-1, S-1).
*   **Vấn đề:**
    *   Làm đúng file #5 thì `npm run lint` lỗi; Phase 2 không qua được điểm kiểm tra.
    *   Validator ở file #14 "quét secret" nhưng được đặt trong core "vì không dùng thư viện hạ tầng".
    *   `@secretlint/*` trong `paths` có thể không chặn được gì; API dùng từ code có thể ở gói khác và là bất đồng bộ (cần xác minh).
*   **Việc cần làm:** Thêm port `SecretScanner`; chuyển phần bọc `secretlint` sang `src/adapters/security/`; core giữ `redactSecrets(text, scanner)` và các luật regex riêng. Ghi tên gói API thật và kiểu trả về (`Promise` nếu cần). Chuyển `@secretlint/*` sang `patterns`.

### T43. Sắp lại thứ tự phase để mỗi điểm kiểm tra chỉ dùng file đã có

*   **Trích dẫn:** `docs/designs/skill-builder-agent.md`, mục "### Thứ tự thực hiện theo phase" — “Mỗi phase phải build và test được trước khi sang phase sau.”
*   **Nguồn:** Stage 9 H-2; Stage 6 C-6; Stage 5 A-M3; Stage 8 Z-3.
*   **Vấn đề:**
    *   Phase 0 "làm trước mọi file" nhưng dùng `AgentMcpSource`, prompt `analyze` và validator.
    *   Phase 1 build 4 entry nhưng không tạo `src/core/index.ts` tạm.
    *   Phase 2 cần validator và `SKILL_DESIGN.md` (Phase 5), fixture DOCX/PDF (Phase 3), lệnh `publish` (Phase 5).
    *   Phase 3 cần `ClaudeCliAdapter` và `process-runner` (Phase 4); bước "chạy tay `ingest`" không có lệnh nào.
    *   Phase 4 "chạy CUJ 5" cần lệnh `eval` (Phase 5).
    *   CUJ 5 là ưu tiên đầu tiên nhưng tới Phase 4 mới chạy với Claude thật.
*   **Việc cần làm:**
    *   Đổi sang lát dọc: Phase 0 (script tạm) → `eval <skill-dir>` chạy thật → `optimize` → `build` với nguồn local → nguồn MCP → `publish` → các lệnh tra cứu kho.
    *   Với từng phase, kiểm lại: mọi file mà điểm kiểm tra cần đều thuộc phase đó hoặc phase trước. Chuyển các case test về đúng file (danh sách ở H-2).
    *   Ghi rõ Phase 0 chạy `claude -p` bằng tay, không dùng thành phần thật.

### T44. Chỉ một đường chấm điểm; quyết định giữ hay bỏ `promptfoo`

*   **Trích dẫn:** `docs/designs/skill-builder-agent.md`, mục "### 5. Eval bằng `promptfoo`, tối ưu chống overfit và xác nhận trước khi chạy" — “(ví dụ `select-best` — cần xác minh), với prompt `judge-pairwise` và model `runner.judgeModel`”; mục "#### 13." — “chấm case `quality` bằng bộ chấm so cặp (prompt `judge-pairwise`, qua `LlmProvider`, thứ tự hai câu trả lời ngẫu nhiên)”
*   **Nguồn:** Stage 9 H-3; Stage 5 A-M1; Stage 7 K-9; Stage 8 Z-4; Stage 6 C-N7.
*   **Vấn đề:**
    *   Technical Plan §5 chấm bằng assertion của `promptfoo`; file #13 chấm qua `LlmProvider`. Hai cách không cùng tồn tại được.
    *   `select-best` không cho kết quả hòa; nếu không đặt grader, `promptfoo` có thể gửi nội dung tới nhà cung cấp khác (cần xác minh).
    *   `generateStructured` không nhận tham số model, nên không dùng được `runner.judgeModel`.
    *   Sau khi SkillBuilder tự viết provider, nhận biết kích hoạt, baseline cache, bộ chấm và scorer, `promptfoo` chỉ còn chạy vòng lặp "case × 2 nhánh". Đổi lại phải tắt telemetry, đổi nơi lưu, tắt cache, ghim phiên bản, và có thể cài module native trên Windows.
*   **Việc cần làm:** Theo Q1.
    *   **Bỏ (đề xuất):** `EvalEngine` thành một vòng lặp nhỏ. Bộ chấm so cặp qua `LlmProvider`, trả `{ winner: "A" | "B" | "tie"; reason }`. Thêm `opts?: { model?: string }` vào `generateStructured`. Sửa §5, NG2, Alternative D2 và ghi rõ đây là điểm đổi so với brief.
    *   **Giữ:** `promptfoo` chỉ chạy ma trận case; bộ chấm chạy sau qua `LlmProvider`; tắt cache; ghi bước đặt biến môi trường trước khi import; thêm mục `promptfoo` vào Phase 0 kèm phương án dự phòng.

--------------------------------------------------------------------------------

## 🟡 Việc lớn

### Cắt trước

**T45. Tắt mặc định cả hai loại script; thêm hai quy tắc về `allowed-tools` và `--yes`**
*   **Trích dẫn:** mục "#### 2. `skillbuilder.config.example.json` & `src/core/config/schema.ts` (Create)" — “`design.allowScriptGeneration` | boolean | `true`”; “`skillCreator.allowScripts` | boolean | `true` nếu máy có Python”
*   **Nguồn:** Stage 8 Z-5; Stage 7 K-5; Stage 5 B-6, B-8; Stage 9 H-27 (dò Python).
*   **Vấn đề:** Phần lớn yêu cầu an toàn (lách ngân sách qua script, xác nhận script AI sinh, `--yes` bỏ qua tất cả) đều do mặc định cho chạy script. Nút thắt 1 và 2 không cần skill có `scripts/`. Một skill có `allowed-tools: Bash` chạy lệnh mà không hỏi trên máy mọi người cài.
*   **Việc cần làm:** Đổi cả hai mặc định thành `false` (Q2). Thêm hai quy tắc: skill do `build` soạn không được có `allowed-tools` (validator báo lỗi; bộ sửa không được thêm); `--yes` không đủ khi lần chạy có `scripts/` do AI sinh. Skill viết tay có `allowed-tools` thì in trường này trong mô tả PR.

**T46. `skill-creator`: chỉ dùng một bản đã ghim, chép vào workspace; viết lại lý do loại Alternative A**
*   **Trích dẫn:** mục "### 4. Thiết kế skill và cơ chế nạp dần (progressive disclosure)" — “Nguồn `skill-creator`: mặc định là bản người dùng đã cài vào Claude Code”
*   **Nguồn:** Stage 7 K-4; Stage 8 Z-7, Z-15; Stage 5 A-M2; Stage 9 H-5.
*   **Vấn đề:**
    *   Bản cài cấp user có mặt trong mọi lượt eval vì eval giữ nguyên `HOME`, nên số đo trigger bị lệch và cảnh báo của `doctor` luôn bật.
    *   Các script của `skill-creator` tự gọi `claude`, nằm ngoài `maxAgentCalls`, ngoài danh sách tool và ngoài bảng tác động.
    *   Chưa kiểm `skill-creator` có chạy được ở chế độ `-p` không. README của `anthropics/skills` ghi bộ skill này chỉ để minh họa.
    *   Lý do loại Alternative A ("không hỗ trợ Copilot", "phải cài Python") đã lỗi thời.
*   **Việc cần làm:** Một nguồn duy nhất: bản ghim, chép vào `<workspaceDir>/.claude/skills/skill-creator/` chỉ cho `design` và bộ sửa. Tắt script của nó (T45). Ghi phương án dự phòng khi nó không chạy được với `-p`: dùng prompt thường trong `design.md`. Viết lại lý do loại Alternative A; giữ ở Phase 0 phép so với script eval của `skill-creator`, bỏ kết luận "chỉ cần bọc".

**T47. Baseline cache chỉ dùng trong một lần chạy**
*   **Trích dẫn:** mục "### 2. Hợp đồng dữ liệu giữa 7 giai đoạn (Versioned Artifact Contracts)" — “Baseline cache dùng chung giữa các lần chạy cũng ghi bằng file tạm rồi đổi tên.”
*   **Nguồn:** Stage 8 Z-8; Stage 7 K-16; Stage 9 H-11.
*   **Vấn đề:** Mỗi lần `build` sinh bộ test mới, nên cache dùng chung hầu như không trúng. Đổi lại phải lo model thật, danh sách tool, cấu hình cấp user, hạn dùng, hai tiến trình ghi cùng lúc, và công thức khóa.
*   **Việc cần làm:** Đặt cache trong `runs/<run-id>/`; bỏ `.skillbuilder/cache/baselines/`. Ghi model thật vào `manifest.json`; `resume` thấy model khác thì chạy lại baseline. Định nghĩa nội dung file cache (cần câu trả lời của nhánh không skill cho bộ chấm) và kiểu port.

**T48. Xóa phần thừa; ghi đủ kiểu cho phần còn lại**
*   **Trích dẫn:** mục "#### 3. `src/core/schemas/artifacts.ts` & `src/core/schemas/llm-outputs.ts` (Create)" — “`src/core/schemas/llm-outputs.ts`: Schema Zod cho đầu ra LLM của từng bước (`analyze`, `design`, `test-gen`, `optimize`, `judge-pairwise`).”
*   **Nguồn:** Stage 6 C-1, C-N13, C-N15; Stage 5 A-N1; Stage 7 K-N11; Stage 8 Z-16, Z-18; Stage 9 H-23.
*   **Vấn đề:**
    *   `design` và `optimize` chạy qua `SkillAuthor`, không qua `LlmProvider`, nên schema của hai bước này không có nơi dùng. Không bước nào ghi `03-design.spec.json`.
    *   Technical Plan §1 vẫn nói `design` và bộ sửa chạy "trong thư mục tạm rỗng, không cấp tool nào".
    *   `build` đã tự đóng gói khi đạt, nên lệnh `package` riêng thừa. `07-package.manifest.json` ghi `version` khi chưa biết phiên bản.
    *   `AnalysisIR` và các schema LLM còn lại chỉ có tên trường. `EvalReport` không có kết quả từng case.
*   **Việc cần làm:** Bỏ schema `design`/`optimize`, `03-design.spec.json`, `SkillDesignSpecSchema`, lệnh `package`, `07-package.manifest.json`; `publish` tự tính phiên bản và checksum. Sửa §1 chỉ kể `analyze`, `test-gen` và bộ chấm. Ghi đủ kiểu cho các schema còn lại trong một khối `ts`, thêm `cases[]` vào `EvalReport`.

**T49. Hoãn `userTestCommand` và `fixtures` khỏi V1**
*   **Trích dẫn:** mục "## The Problem" — “bao gồm cả việc chạy unit/integration test trên code do agent sinh ra”
*   **Nguồn:** Stage 6 C-4; Stage 7 K-17; Stage 8 Z-11; Stage 9 H-12.
*   **Vấn đề:** `userTestCommand` chưa có thiết kế: chạy ở đâu (thư mục tạm bị dọn ngay sau case), mấy lần, cho nhánh nào; danh sách tool không có tool ghi file nên agent không tạo được mã để kiểm. `fixtures` chưa có định nghĩa. Không CUJ nào bắt buộc cần chúng.
*   **Việc cần làm:** Theo Q4: chuyển ý "chạy unit/integration test" sang Future Improvements; bỏ `userTestCommand`, `userTestsPassed`, `fixtures` khỏi schema và config. Khi đó `ExecutionRuntime` chỉ còn phục vụ chính nó, nên bỏ được cả port lẫn adapter (T50).

### An toàn

**T50. Hỏi xác nhận ở một chỗ trong core; bỏ `HostExecGuard` và `ExecutionRuntime`**
*   **Trích dẫn:** mục "### 5. Eval bằng `promptfoo`, tối ưu chống overfit và xác nhận trước khi chạy" — “Xác nhận tác động trước khi chạy (`HostExecGuard`, hiện thực `ExecutionRuntime`)”; mục "#### 6." — “gọi `ImpactConfirmer` trước `eval`/`optimize`”
*   **Nguồn:** Stage 6 C-2; Stage 5 A-M10; Stage 8 Z-6; Stage 9 H-16.
*   **Vấn đề:** Technical Plan §3 và §4 nói lượt đọc MCP và lượt `design` cũng qua bảng tác động, nhưng orchestrator chỉ hỏi trước `eval`/`optimize`. `ImpactSummary` được dựng trong adapter. Lượt gọi `claude` đi qua `process-runner`, không qua guard, nên khi người dùng từ chối không có gì chặn.
*   **Việc cần làm:** Theo Q5: orchestrator dựng `ImpactSummary` và hỏi một lần ở đầu mỗi lệnh `build`/`eval`/`resume`, liệt kê mọi tool của cả lần chạy; chỉ hỏi lại trước eval khi skill có `scripts/`. Bỏ `HostExecGuard` và `ExecutionRuntime` (sau T49). Thêm test cho điểm hỏi.

**T51. Sửa các khẳng định về che secret; ghi chỗ gọi và mẫu cho từng luật**
*   **Trích dẫn:** mục "### 3. Tầng ingest bằng TypeScript và nguồn qua MCP của Claude Code" — “Toàn bộ nội dung đi qua `SecretRedactor` trước khi ghi `01-sources/*.md` và trước mọi lượt gửi lên LLM.”; mục "## Risks & Mitigations" — “Giảm thiểu prompt injection gián tiếp bằng cách tách tầng dữ liệu nguồn khỏi lệnh hệ thống.”
*   **Nguồn:** Stage 5 A-M8, B-11; Stage 7 K-2, K-27; Stage 8 Z-12 (một phần); Stage 9 H-9.
*   **Vấn đề:**
    *   Với nguồn MCP, nội dung thô đã tới model ngay trong lượt đọc, trước khi SkillBuilder che.
    *   Claude Code có thể lưu transcript của mọi phiên `-p` dưới `~/.claude/` (cần xác minh), chưa che secret.
    *   Chưa nói phải dùng loại tài khoản nào; điều khoản dữ liệu có thể khác nhau giữa các gói.
    *   "Được gọi ở 4 chỗ" không nói file nào gọi. Bốn luật riêng chưa có mẫu; API key Backlog có thể không có tiền tố (cần xác minh).
    *   Câu "tách tầng dữ liệu nguồn khỏi lệnh hệ thống" không có cơ chế cụ thể.
*   **Việc cần làm:** Viết lại ranh giới: với nguồn MCP, `SecretRedactor` chỉ bảo vệ các lượt sau, file trên đĩa và `publish`; thêm dòng vào Risks. Liệt kê 4 chỗ gọi kèm tên file; che `toolResults` và transcript trước khi ghi. Ghi regex cho từng luật, mỗi luật một test. Phase 0 kiểm cờ không lưu phiên. Ghi loại tài khoản vào NFR hoặc README. Bỏ nửa đầu câu về prompt injection.

**T52. Ghi danh sách tool và biến môi trường cụ thể**
*   **Trích dẫn:** mục "#### 2." — “đọc file, tìm kiếm, lệnh shell theo mẫu gọi `scripts/`”; mục "#### 13." — “Hàm `runProcess(cmd, args, { input, cwd, env, timeoutMs, maxBufferBytes })` dùng `execa`.”
*   **Nguồn:** Stage 9 H-6, H-7.
*   **Vấn đề:**
    *   `--allowedTools` cần tên tool chính xác, nhưng mặc định chỉ là câu mô tả. Danh sách không có `Skill`; nếu ở `dontAsk` tool này bị từ chối thì nhánh có skill không nạp được skill (cần xác minh).
    *   `execa` mặc định gộp `env` với toàn bộ `process.env` (cần xác minh), nên bước lọc vô tác dụng. Chưa có danh sách biến. `ANTHROPIC_API_KEY` lọt vào có thể đổi cách tính tiền.
*   **Việc cần làm:** Ghi nguyên văn danh sách tool cho từng loại lượt gọi (eval có skill, eval không skill, soạn skill, đọc MCP, `LlmProvider`). Luôn đặt `extendEnv: false` và ghi hằng `ENV_ALLOWLIST` có tên cụ thể. Phase 0 kiểm `Skill` ở `dontAsk`. Thêm test: biến ngoài danh sách không tới tiến trình con.

**T53. Câu "bộ sửa không đọc được tập `holdout`" chỉ là quy ước**
*   **Trích dẫn:** mục "### 5. Eval bằng `promptfoo`, tối ưu chống overfit và xác nhận trước khi chạy" — “File bộ test không nằm trong thư mục này, nên bộ sửa không đọc được tập `holdout`.”
*   **Nguồn:** Stage 7 K-3; Stage 8 Z-2.
*   **Vấn đề:** Tài liệu cũng nói agent đọc được mọi file người dùng đọc được bằng đường dẫn tuyệt đối. Bộ test nằm ở đường dẫn đoán được; `iterations.prev-<n>/` còn chứa transcript của lượt chấm `holdout`.
*   **Việc cần làm:** Nếu Phase 0 thấy CLI có luật chặn theo đường dẫn: chặn `.skillbuilder/**` cho bộ sửa. Nếu không: sửa câu thành "bộ test không được đưa cho bộ sửa" và thêm vào Risks.

### Điểm số

**T54. Cổng đạt/không đạt: nhận các quy tắc một dòng**
*   **Trích dẫn:** mục "## Non-Functional Requirements" — “7 lượt chấm `holdout`”; mục "#### 7." — “Chia mỗi loại theo `eval.holdoutRatio` bằng `eval.seed` cố định; test do người dùng nộp luôn vào `holdout`.”
*   **Nguồn:** Stage 5 B-1, B-4 (một phần); Stage 7 K-10, K-12 (một phần), K-13 (một phần); Stage 8 Z-13; Stage 9 H-13.
*   **Vấn đề:**
    *   `holdout` khoảng 7 case, nên `QualityWinRate` chỉ có thể là 0, 0.5 hoặc 1, và một case đổi kết quả có thể lật cổng.
    *   Cổng cho qua ở `QualityWinRate` 0.5, tức là cho qua cả skill không giúp gì; S3 lại đòi ≥ 0.6.
    *   Chưa có cách làm tròn khi chia tập, chưa xử lý 0/0, `repeats` chẵn có thể hòa, `Math.random` không nhận seed. Khóa `scoring.qualityWinRate` không rõ là trọng số hay ngưỡng.
*   **Việc cần làm:** Đảo tỉ lệ hai tập (khoảng 10 case `optimization`, 22 case `holdout`). Mỗi tập có ít nhất 1 case mỗi loại; `holdoutCount = max(1, floor(n × ratio))`. Không có kích hoạt thì precision = 0. `repeats` chỉ nhận số lẻ. PRNG có seed trong `src/core/utils/`. Chọn một sàn chất lượng và ghi lý do. Đổi tên khóa thành `scoring.weights.*`. Chừa ngân sách cho lần chấm `holdout`. Ngưỡng lỗi hạ tầng có số tuyệt đối tối thiểu. Lượt quá giờ ở nhánh có skill tính là thua.

**T55. Bộ test không sinh từ cùng bản phân tích với skill**
*   **Trích dẫn:** mục "### CUJ 5: Đo chất lượng một skill viết tay sẵn có (ưu tiên đầu tiên của V1)" — “hệ thống sinh bộ test từ chính nội dung skill (`analyze` → `test-gen`)”
*   **Nguồn:** Stage 5 B-2, A-M9 (một phần); Stage 8 Z-14.
*   **Vấn đề:** Nếu `analyze` bỏ sót một quy tắc, không test nào kiểm quy tắc đó, và skill thiếu nó vẫn đạt. Ở CUJ 5, eval đo độ tự nhất quán của skill nhiều hơn độ hữu ích.
*   **Việc cần làm:** `test-gen` đọc thẳng `01-sources/*.md`, không thấy `AnalysisIR` hay thư mục skill. Khi đó `analyze` chỉ còn một nơi dùng: gộp vào `design` hoặc ghi lý do giữ (Q8). Với CUJ 5, `rubric` của case `quality` do người duyệt.

**T56. Chỉ số thành công: không tự chấm chính mình; nói rõ V1 giải nút thắt nào**
*   **Trích dẫn:** mục "## Goals" — “S2 — Skill đạt mức kích hoạt chấp nhận được”; mục "### 5." — “V1 chưa có test va chạm giữa các skill, nên precision đo được là cận trên.”
*   **Nguồn:** Stage 5 A-M9; Stage 7 K-24, K-26; Stage 8 Z-23.
*   **Vấn đề:** S2 và S3 đo trên `holdout` mà phần lớn do chính hệ thống sinh. S1 gần như luôn đúng. Không có chỉ số cho nút thắt 1 ("tốn thời gian"). Cảnh báo "cận trên" không đứng cạnh S2. Mục Problem không nói V1 giải nút thắt nào.
*   **Việc cần làm:** Ghi "cận trên; xem OQ4" tại S2. Báo riêng điểm trên các case do người viết. Chỉ số thời gian cho nút thắt 1 đo bằng tay trên 2–3 skill. Thêm một dòng ở mục Problem nói V1 giải nút thắt nào và hoãn phần nào.

**T57. Giao cho một thành phần việc giữ ngân sách, ghi `metrics.json`, thử lại khi lỗi, đếm lỗi hạ tầng**
*   **Trích dẫn:** mục "#### 11." — “Ghi token và chi phí của mỗi lượt gọi vào `metrics.json`.”; mục "## Non-Functional Requirements" — “Nếu quá 10% số case lỗi hạ tầng thì lần chạy dừng với `ABORTED`.”
*   **Nguồn:** Stage 9 H-15; Stage 7 K-12; Stage 5 B-4; Stage 6 C-N16.
*   **Vấn đề:** Adapter tự ghi `metrics.json`, có thể mất số liệu khi chạy song song. `LlmProvider` không trả usage. Không nói lượt nào tính vào `maxAgentCalls`. Việc thử lại, phân loại lỗi tạm thời và ngưỡng 10% không giao cho file nào. Technical Plan §5 cho chấm `holdout` sau khi chạm trần ngân sách, còn bảng trạng thái ghi `BUDGET_EXCEEDED`. Hết hạn mức gói thuê bao bị coi là lỗi hạ tầng.
*   **Việc cần làm:** Thêm một `BudgetTracker` trong core (`reserve()` trước mỗi lượt, `record(usage)` sau). Port trả usage; chỉ core ghi `metrics.json` qua `StateStore`. Thử lại đặt trong `claude-cli-adapter.ts`, ngưỡng lỗi đặt trong `eval.ts`. Hết hạn mức gói thuê bao dùng `BUDGET_EXCEEDED`. Ghi công thức số lượt gọi và đối chiếu với con số khoảng 170 ở NFR.

### Luồng chạy và lệnh

**T58. `resume`: chạy tiếp từ đâu, nhận trạng thái nào; lưu đủ từng vòng**
*   **Trích dẫn:** mục "### 2. Hợp đồng dữ liệu giữa 7 giai đoạn (Versioned Artifact Contracts)" — “Resume luôn chạy lại `eval` từ vòng 0”; mục "#### 3." — “`RunManifestSchema` (`runId`, `state`, `currentStage`, `cliVersions`, `gitSha`)”
*   **Nguồn:** Stage 6 C-5; Stage 7 K-11, K-13, K-19; Stage 5 A-M4, B-7; Stage 8 Z-10; Stage 9 H-14, H-18.
*   **Vấn đề:**
    *   "Vòng 0" là bản soạn ban đầu hay bản tốt nhất: chưa rõ, và cây artifact không lưu bản soạn ban đầu.
    *   `ABORTED` ở bước 5 trở đi (từ chối xác nhận, không có TTY, lỗi hạ tầng) không chạy tiếp được. G1 hứa "mỗi giai đoạn hỗ trợ chạy tiếp".
    *   Người dùng có thể `resume` nhiều lần đến khi đạt nhờ may. `publish` không kiểm skill có bị sửa sau eval không.
    *   Mỗi vòng chỉ lưu `skill.diff`, nên không có bản đầy đủ của vòng tốt nhất để chấm `holdout`. Báo cáo `holdout` không có chỗ riêng. `RunManifestSchema` thiếu config, `seed`, phiên bản `skill-creator`, `reason`, loại lần chạy.
*   **Việc cần làm:** Theo Q6. `resume` nhận thêm `ABORTED` khi bước 1–4 hợp lệ. Sửa G1 thành "chạy tiếp từ `eval`". Ghi số lần chấm `holdout` và các điểm trước đó vào `optimize.history.json` và mô tả PR. Lưu `iterations/iter-NN/skill/` mỗi vòng (vòng 0 = `iter-00`); báo cáo `holdout` ở file riêng; `publish` lấy bản chép trong run và so với `checksums`. Thêm các trường còn thiếu vào `RunManifestSchema`. Bỏ `.lock` hoặc chỉ tạo file độc quyền.

**T59. CUJ 5 (lệnh `eval`): năm quy tắc**
*   **Trích dẫn:** mục "#### 16. `src/cli/index.ts`, các lệnh trong `src/cli/commands/` & `src/cli/dashboard/tui.tsx` (Create)" — “`eval.ts` nhận bất kỳ thư mục skill nào (kể cả skill viết tay, xem CUJ 5) và `--suite <file>` tùy chọn”
*   **Nguồn:** Stage 6 C-3; Stage 7 K-N13; Stage 8 Z-9; Stage 9 H-17.
*   **Vấn đề:** Không rõ thư mục skill có được ingest không, chấm tập nào, có đóng gói không (bảng trạng thái và bảng lệnh nói ngược nhau), `resume` sau `--hitl-review` có sửa skill viết tay không, `publish` lấy thư mục nào.
*   **Việc cần làm:**
    1.  `RunManifestSchema` thêm `kind: "build" | "eval"`.
    2.  `eval` chép thư mục skill vào `runs/<run-id>/skill/`; `test-gen` đọc bản chép.
    3.  `eval` không chia tập: chấm mọi case một lần.
    4.  `eval` không bao giờ chạy `optimize` hay đóng gói, kể cả khi `resume`.
    5.  `publish` từ run `eval` lấy `runs/<run-id>/skill/` và tự sinh phần còn thiếu.

**T60. Phát hành: phiên bản, PR, rollback, token GHES, bố cục kho**
*   **Trích dẫn:** mục "#### 15. `src/adapters/registry/github-registry.ts` & `src/adapters/index.ts` (Create)" — “ghi lại cây `skills/<name>/` tại commit đó lên nhánh mới với phiên bản patch mới, mở Pull Request”; mục "### CUJ 3: Phát hành skill qua PR lên GitHub Enterprise" — “thành viên khác cài skill bằng cách chép `skills/<name>/` vào `.claude/skills/<name>/` của dự án”
*   **Nguồn:** Stage 9 H-19; Stage 5 A-M6; Stage 7 K-15, K-N12; Stage 8 Z-17; Stage 6 C-N8.
*   **Vấn đề:**
    *   Không nói dùng API nào để ghi nhiều file trong một commit, xóa file không còn, đặt tên nhánh. `publishViaPr` không có tham số `bump`.
    *   Rollback chép lại cả manifest cũ, nên mất dòng `history` của bản mới hơn.
    *   `evalSummary` chỉ có `score`, trong khi dashboard và S2/S3 cần điểm trigger và quality.
    *   `gh auth token` không có `--hostname` lấy token github.com (cần xác minh).
    *   Bố cục kho tự đặt; nếu sau này thấy không tương thích với `gh skill` hay plugin marketplace thì đổi sẽ tốn công. `rollback` không tới được các dự án đã chép skill.
*   **Việc cần làm:** Ghi chuỗi lời gọi Git Data API (`base_tree`, `sha: null` cho file bị xóa) và mẫu tên nhánh. `publish` tự tính phiên bản. Rollback lấy file cũ trừ manifest. Thêm `triggerF1`, `qualityWinRate` vào `evalSummary`. Token: `GITHUB_TOKEN` trước, rồi `gh auth token --hostname <host>`. Phase 0 (hoặc lát `publish`) kiểm bố cục `gh skill` đọc được. Ghi vào NG và CUJ 4: "`rollback` chỉ đổi kho; dự án đã chép phải tự chép lại".

**T61. Chép skill vào `.claude/skills/`: đích đã tồn tại; bảo vệ `.skillbuilder/` trong repo người dùng**
*   **Trích dẫn:** mục "#### 8. `src/core/stages/eval.ts`, `optimize.ts`, `package.ts` & `src/core/scoring/scorer.ts` (Create)" — “chép thư mục skill ra `.claude/skills/<name>/` của dự án.”; mục "#### 1." — “`.gitignore`: Bỏ qua `node_modules/`, `dist/`, `.skillbuilder/`”
*   **Nguồn:** Stage 9 H-20; Stage 7 K-N14.
*   **Vấn đề:** "Dự án" là thư mục hiện tại hay gốc git. Đích đã có skill cùng tên thì ghi đè hay dừng. `.gitignore` ở file #1 là của repo công cụ; repo người dùng không được bảo vệ, nên SOP và transcript có thể bị commit.
*   **Việc cần làm:** Gốc = thư mục hiện tại. Đích đã tồn tại thì không ghi đè: in đường dẫn bản trong run, hoặc cần `--force`. Khi tạo `.skillbuilder/`, ghi kèm `.skillbuilder/.gitignore` chứa `*`.

**T62. Mô hình lỗi chung và mã thoát của CLI**
*   **Trích dẫn:** mục "#### 6. `src/core/pipeline/state-store.ts` & `src/core/pipeline/orchestrator.ts` (Create)" — “Core không tự chọn mã thoát.”; mục "#### 16." — “`src/cli/index.ts`: Định tuyến lệnh qua `commander`, đổi `RunResult.state` sang mã thoát theo bảng ở mục 2”
*   **Nguồn:** Stage 9 H-21, H-22.
*   **Vấn đề:** Nhiều hàm core được mô tả là "báo mã `2`" nhưng không có lớp lỗi nào; test đơn vị đòi mã thoát từ module không chọn mã thoát. `commander` mặc định gọi `process.exit` và trả mã `1` cho lỗi cú pháp (cần xác minh); mã `1` trùng nghĩa với `FAILED`.
*   **Việc cần làm:** Thêm `src/core/errors.ts` với `SkillBuilderError { kind }`; orchestrator đổi `kind` thành trạng thái, CLI đổi trạng thái thành mã thoát. Dùng `program.exitOverride()`: lỗi cú pháp trả `2`, `--help`/`--version` trả `0`. Test đơn vị chỉ kiểm `kind`.

### Nguồn

**T63. Nguồn MCP: làm ở lát cuối; phạm vi server; cách lấy nội dung**
*   **Trích dẫn:** mục "### 3. Tầng ingest bằng TypeScript và nguồn qua MCP của Claude Code" — “chỉ dùng MCP server cấp user mà người dùng đã cấu hình”; mục "#### 11." — “ghi provenance gồm server, tool và tham số.”
*   **Nguồn:** Stage 7 K-8; Stage 8 Z-12; Stage 9 H-8.
*   **Vấn đề:**
    *   `claude mcp add` mặc định dùng phạm vi `local`, nên server không có mặt trong thư mục tạm (cần xác minh). `doctor` kiểm ở thư mục hiện tại nên vẫn báo có. README lại ghi "hướng dẫn cấu hình MCP local".
    *   Chưa có quy tắc tách `mcp:<server>:<tham chiếu>` khi tham chiếu là URL có dấu `:`.
    *   Một nguồn thường cần nhiều lượt tool; không nói giữ kết quả nào. Schema `provenance` không có trường tham số.
    *   Output tool MCP có thể bị giới hạn khoảng 25.000 token (cần xác minh), thấp hơn `maxTokensPerSource`.
*   **Việc cần làm:** Theo Q7, làm ở lát cuối của `build`. README hướng dẫn phạm vi `user`; `doctor` chạy `claude mcp list` từ thư mục tạm. Quy tắc tách: bỏ `mcp:`, tách ở dấu `:` đầu tiên còn lại. Giữ mọi kết quả tool thành công, mỗi kết quả một dòng provenance (`calls: { tool; input }[]`). Phase 0 thử một trang lớn hơn 25.000 token.

**T64. Ingest file local và ước lượng token**
*   **Trích dẫn:** mục "### 3." — “Số token được ước lượng bằng số ký tự / 4.”; mục "#### 10. `src/adapters/ingest/local-file-connector.ts` (Create)" — “chuyển DOCX sang Markdown qua `mammoth` + `turndown` + `turndown-plugin-gfm` (giữ bảng)”
*   **Nguồn:** Stage 9 H-10; Stage 7 K-14; Stage 5 B-10; Stage 8 Z-22.
*   **Vấn đề:**
    *   "Số ký tự / 4" sai nhiều với tiếng Nhật và tiếng Việt, nên trần token có thể vượt context window thật. Technical Plan §5 truyền prompt bằng tham số dòng lệnh, có giới hạn độ dài.
    *   Nguồn là thư mục: mỗi file một item hay gộp. File không có tiêu đề thì cắt ở đâu. Tiêu chí bỏ PDF ở §3 (một trang không có chữ) khác file #10 (cả file không có chữ).
    *   Bảng DOCX không có dòng tiêu đề có thể không thành bảng Markdown; plugin không có kiểu TypeScript (cần xác minh).
*   **Việc cần làm:** Dùng tỉ lệ an toàn cho chữ không phải ASCII và chừa chỗ cho system prompt; ghi ở §5 rằng prompt đi qua stdin. Chốt quy tắc thư mục, cắt và tiêu chí PDF. Đổi dòng đầu bảng thành ô tiêu đề trước `turndown`; thêm file khai báo kiểu.

### Kế hoạch hiện thực

**T65. Phase 0: chỉ giữ giả định làm đổi kiến trúc; tiêu chí đo được; thêm Alternative "Agent SDK"**
*   **Trích dẫn:** mục "### Phase 0: Thử nghiệm với `claude` CLI thật (làm trước mọi file bên dưới)" — “Ghi kết quả vào tài liệu này và quyết định lại trước khi làm tiếp.”; mục "## Open Questions" — “chọn giữa: (a) cảnh báo và chấp nhận sai lệch; (b) đổi `HOME` và đưa token qua biến môi trường.”
*   **Nguồn:** Stage 5 A-M7; Stage 7 K-6, K-7; Stage 8 Z-2, Z-3; Stage 9 H-4, H-5.
*   **Vấn đề:**
    *   Khoảng 20 chỗ "cần xác minh" không có danh sách theo dõi và không có phương án dự phòng. Nhiều chỗ (stdin, `Skill` ở `dontAsk`, cờ tắt cấu hình cấp user) không có trong Phase 0.
    *   Tiêu chí mơ hồ ("đủ để dựng lại", "độ dao động"); không nói ai quyết khi không đạt.
    *   Không có Alternative cho lựa chọn chịu lực nhất: gọi qua `claude -p` thay vì Agent SDK.
*   **Việc cần làm:**
    *   Phase 0 chỉ giữ: quy tắc nhận biết kích hoạt; `dontAsk` cùng `--allowedTools` chặn được thật, kể cả từng tool MCP; cách tắt cấu hình cấp user (OQ4); `skill-creator` chạy được với `-p`; stream JSON có kết quả tool. Thêm một mục "CLI có những cờ nào" (chọn từng tool MCP, luật đường dẫn, không lưu phiên, tên model thật, prompt qua stdin).
    *   Mỗi mục có tiêu chí đo được và phương án dự phòng; ghi người quyết khi không đạt.
    *   Điểm "cần xác minh" còn lại ghi trong file dùng nó, kèm phương án dự phòng.
    *   Thêm Alternative "Agent SDK hoặc gọi API trực tiếp" kèm lý do loại. V1 vẫn chỉ có một runner.

**T66. Port, prompt và lệnh `claude -p`**
*   **Trích dẫn:** mục "#### 4. `src/core/ports/interfaces.ts` (Create)" — “`ingest(uri, options: { maxInputTokens: number }): Promise<NormalizedSourceItem[]>`”; “(đọc prompt từ `src/core/prompts/<promptName>.md`)”
*   **Nguồn:** Stage 9 H-24, H-25.
*   **Vấn đề:**
    *   `ingest` không trả được phần bị bỏ. `RunnerInput` thiếu `caseId` và `arm`. `draft` cần `skillName` nhưng `--name` là tùy chọn; thư mục đích chưa nêu.
    *   Gói chạy từ `dist/`, nhưng file prompt `.md` không được chép vào đó; CLI sau khi cài sẽ không tìm thấy prompt. Chưa có cú pháp biến trong prompt.
    *   Lệnh `claude -p` của `LlmProvider` chưa có cờ nào: `--allowedTools` không tắt tool (cần xác minh).
*   **Việc cần làm:** Sửa chữ ký các port như ở H-24. Đổi prompt thành hằng chuỗi TS và thêm `renderPrompt(name, vars)`. Ghi đủ lệnh `claude -p` (định dạng output, tắt tool, số lượt tối đa, có thể `--json-schema`) và xác minh ở Phase 0. Thêm `"files": ["dist"]`.

**T67. Luật của validator và mục kiểm của `doctor`**
*   **Trích dẫn:** mục "#### 14. `src/core/package/agentskills-validator.ts` & `src/core/package/skill-design-doc.ts` (Create)" — “(tên lowercase ≤ 64 ký tự, YAML frontmatter hợp lệ, cấu trúc thư mục, quét secret, cảnh báo khi thân `SKILL.md` dài hơn 500 dòng)”
*   **Nguồn:** Stage 9 H-26, H-27.
*   **Vấn đề:** Validator chưa có luật cho `description`, chưa nói `name` phải trùng tên thư mục, chưa chia lỗi và cảnh báo. `doctor` trả `2` khi "kiểm tra bắt buộc" không đạt nhưng không chia mục nào bắt buộc; thiếu kiểm `CODEOWNERS` mà Technical Plan §6 yêu cầu.
*   **Việc cần làm:** Ghi bảng luật validator, mỗi luật có mức và một test; chốt tự viết hay dùng `skills-ref-ts`. `doctor`: bắt buộc Node ≥ 22 và `claude` đã đăng nhập; phần còn lại là cảnh báo, gồm `CODEOWNERS`.

**T68. Config: bỏ lớp biến môi trường `SKILLBUILDER_*`; bớt khóa**
*   **Trích dẫn:** mục "#### 2." — “cờ CLI > biến môi trường (`GITHUB_API_URL`, `SKILLBUILDER_*`) > `skillbuilder.config.json` > mặc định”
*   **Nguồn:** Stage 8 Z-19; Stage 9 H-28; Stage 6 C-N11; Stage 5 A-N2.
*   **Vấn đề:** Không có quy tắc đổi tên khóa thành tên biến, nên test thứ tự ưu tiên không viết được. Khoảng 28 khóa; trọng số chỉnh được khi chưa có dữ liệu làm điểm giữa các dự án không so được.
*   **Việc cần làm:** Thứ tự ưu tiên còn: cờ CLI > file > mặc định. Biến môi trường chỉ dùng cho secret và `GITHUB_API_URL`. Cố định trọng số; để `plateauWindow`, `minDelta`, số case là hằng số. Khóa mới duy nhất: danh sách tool đọc MCP (T41).

**T69. Danh sách file, fixture và case test**
*   **Trích dẫn:** mục "#### 18. `tests/unit/**/*.test.ts` & `tests/integration/**/*.test.ts` (Create)" — “File mẫu trong `src/core/` import `../adapters/x.js`”; “Điểm các vòng 0.50, 0.51, 0.515, 0.52”
*   **Nguồn:** Stage 9 H-29, H-30, H-31.
*   **Vấn đề:**
    *   Glob cho file viết tay; thiếu nhiều file (adapter giả, fixture, `dashboard.ts`, các file mới từ T47, T54, T57, T62); chưa chọn cách giả lập HTTP.
    *   Thiếu case cho `resume`, thử lại, chia tập theo seed, `--bump`, `eval` không sửa skill, `clean`, `status`. Kết quả mong đợi của các case `optimize` không khớp luật dừng.
    *   File mẫu vi phạm ranh giới import làm `npm run lint` luôn lỗi.
*   **Việc cần làm:** Liệt kê từng đường dẫn và cách tạo fixture; giả lập HTTP bằng `fetch` giả cho Octokit. Thêm các case thiếu với kết quả cụ thể (ví dụ "dừng sau vòng 2; bộ sửa gọi 2 lần"). Test ranh giới dùng `ESLint#lintText`, không tạo file thật. Che secret và đường dẫn máy trước khi lưu fixture Phase 0.

### Tài liệu

**T70. Bảng trạng thái và hợp đồng dữ liệu: một nguồn, khớp phần còn lại**
*   **Trích dẫn:** mục "### 2. Hợp đồng dữ liệu giữa 7 giai đoạn (Versioned Artifact Contracts)" — “Bảng sau là nguồn duy nhất cho CUJ, NFR và CLI”
*   **Nguồn:** Stage 7 K-18, K-20; Stage 6 C-N10; Stage 8 Z-20.
*   **Vấn đề:** Bảng trạng thái thiếu các trường hợp dừng (`.lock`, bỏ toàn bộ nguồn, `schema_version` lệch, lỗi hạ tầng, sai schema, không TTY); NFR chép lại đã lệch. Mục 2 không có bảng giai đoạn → đọc → ghi; cây thư mục thiếu file.
*   **Việc cần làm:** Làm sau các việc cắt. Cho bảng trạng thái đủ dòng; NFR chỉ trỏ về bảng. Thêm bảng ngắn "giai đoạn | đọc | ghi". Cho cây thư mục khớp với mọi file còn lại.

**T71. Tham chiếu và tên gọi thống nhất**
*   **Trích dẫn:** mục "#### 18." — “`tests/unit/schemas.test.ts`: Kiểm tra Zod schema cho các schema ở mục 3 và phát hiện sai `schema_version`.”; mục "#### 18." — “Bảng ghi `a.md` ở pha 3”
*   **Nguồn:** Stage 9 H-32, H-34; Stage 7 K-23, K-N1, K-N5, K-N6; Stage 6 C-N1, C-N17.
*   **Vấn đề:** "mục N" lúc chỉ Technical Plan, lúc chỉ Target Files. "Phase" vừa là 3 pha nạp skill vừa là Phase 0–6; "Phase 0" dùng 9 lần trước khi định nghĩa. Tên class và tên trường lệch giữa các chỗ (`LocalFileIngestor` / `local-file-connector.ts`; `usage` / `tokenUsage`; `workspaceRoot` / `workspaceDir`).
*   **Việc cần làm:** "§N" cho Technical Plan, "file #N" cho Target Files. Gọi 3 pha nạp skill là Discovery / Activation / Execution. Định nghĩa Phase 0 ở lần dùng đầu. Mỗi file hiện thực port ghi tên class nó export; một cấu trúc `usage` chung.

**T72. Câu dài, câu bị động giấu chủ thể, từ mơ hồ ở phần kế hoạch**
*   **Trích dẫn:** mục "#### 6." — “`orchestrator.ts`: Điều phối tuần tự 7 bước”; mục "#### 7." — “gọi `SourceConnector` phù hợp, chạy `redactSecrets` rồi `budgetSources`”
*   **Nguồn:** Stage 9 H-33.
*   **Vấn đề:** Một câu chứa 6 việc; "phù hợp" không nói cách chọn connector; câu bị động không nói module nào làm ("thay đổi trong `scripts/` bị loại bỏ"); "báo lỗi rõ ràng", "dừng sạch".
*   **Việc cần làm:** Tách thành danh sách việc. Mỗi câu bị động thay bằng câu có tên file làm chủ ngữ. Thay từ mơ hồ bằng quy tắc.

**T73. Khẳng định vượt bằng chứng và câu chữ cũ từ brief**
*   **Trích dẫn:** mục "## Overview" — “lõi chạy trên Node.js, không cần Python”
*   **Nguồn:** Stage 7 K-21, K-22, K-25; Stage 5 A-N3.
*   **Vấn đề:** "Không cần Python" lặp 5 lần và nói chắc hơn bằng chứng. "V2 import `skillbuilder/core` mà không phải viết lại lõi" vượt quá bằng chứng. Còn câu chữ cũ mô tả việc V1 không làm (NG3 "hoặc CLI", "PAT vào URL lệnh `git`", Alternative A "không hỗ trợ Copilot", Alternative F "tự động quét host local"). Phần kiến trúc lặp chi tiết hiện thực.
*   **Việc cần làm:** Viết lại các câu theo đề xuất ở K-21, K-22; sửa hoặc bỏ từng câu cũ ở K-25. Chi tiết hiện thực chỉ ở một chỗ, các chỗ khác trỏ về.

--------------------------------------------------------------------------------

## 🟢 Việc nhỏ

*   **N1. Mục Alternatives:** nhãn nhảy từ D2 sang I; tiêu đề Alternative F lỗi thời; Alternative J chưa bị loại nên chuyển sang Open Questions; "Theo ước tính trong brief, … 70%" không có căn cứ; "(Alternative E)" trỏ tới phương án Monorepo đã bị loại; OQ1/OQ2 đã chốt vẫn nằm trong Open Questions. (K-N2, K-N3, C-N3, C-N4)
*   **N2. Danh sách lệnh** khác nhau giữa Overview, G6, sơ đồ và bảng lệnh; `dashboard` không có `--json`. (K-N4)
*   **N3. Nhắc tới thứ người đọc không thấy:** lệnh `import`, "review đã chỉ ra"; thiếu link cho `gh skill`, tài liệu Claude Code CLI, các thư viện, các script của `skill-creator`; `agentskills-validator` trông như gói bên ngoài. (K-N7, K-N8, C-N2, C-N5, C-N6)
*   **N4.** `rollback về <version>` nằm ngoài backtick nên GitHub ẩn phần `<version>`. (K-N9)
*   **N5. Overview và CUJ:** câu đầu dài và tự mâu thuẫn; CUJ 5 "ưu tiên đầu tiên" nhưng xếp cuối; mã thoát ghi không đồng nhất; CUJ 2 không nói file bộ test nằm đâu, tên file viết hai kiểu. (K-N10, C-N9)
*   **N6. Văn phong phần đặc tả:** khẳng định tuyệt đối ("luôn khớp"), câu về PDF hiểu hai nghĩa, chữ "Guard" nói nhiều hơn thực tế, dòng rủi ro "`promptfoo` thuộc OpenAI", câu "1 lời gọi" lặp 3 lần. (K-N15)
*   **N7. Số lượt gọi:** "khoảng 23 lượt bộ chấm" không suy ra được từ cấu hình (phải là 25); case trigger chạy ở nhánh không skill là thừa. (C-N12, Z-21, H-N9)
*   **N8. Repo công cụ** không có cơ chế buộc chạy lint; ghi rõ là kiểm tay hoặc thêm workflow lint/test cho chính repo này (không phải cổng eval mà NG7 hoãn). (C-N14, H-N11)
*   **N9. Chi tiết hiện thực nhỏ:** khóa không ghi `ABORTED` vào run của tiến trình khác; cache kho khóa theo repo; `requireConfirm` trong config lệch với §5; phương án khi giấy phép không cho chép prompt; chuẩn hóa checksum (đường dẫn POSIX, CRLF); chuẩn hóa đường dẫn trong `TriggerTrace`; ghi ngày hết hỗ trợ của Node. (H-N1, H-N5, H-N6, H-N7, H-N10, H-N12, H-N13)
*   **N10. Công cụ build:** ghi major của từng phụ thuộc (nhất là `ink`/`react`); đường dẫn `exports`; `typecheck` cho `tests/`; script coverage; chốt `tsup` hay công cụ khác trước Phase 1. (H-N2, H-N3)
*   **N11. Đầu ra CLI:** dạng JSON của `--json`; phím điều khiển TUI; dashboard kiểm TTY cả stdin. (H-N4)
*   **N12. `SKILL_DESIGN.md`:** luật tìm file được tham chiếu từ `SKILL.md`, kể cả tên file trần. (H-N8)
*   **N13. Văn phong phần kế hoạch:** viết tắt chưa giải thích (ESM, TTY, TUI, PAT, IR, E2E); lẫn Anh–Việt ("mock" / "adapter giả"); "prompt" hai nghĩa; tên loại case, định dạng số, cách ghi mã thoát không thống nhất; lỗi Markdown; nhãn "Type / Scope" lẫn ngôn ngữ; câu thừa và văn nói. (H-N14 … H-N18)

--------------------------------------------------------------------------------

## Bảng truy vết: phát hiện gốc → việc tổng hợp

Mã gốc của từng stage: Stage 5 **A** (phạm vi) và **B** (thỏa hiệp sai); Stage 6 **C**; Stage 7 **K**; Stage 8 **Z**; Stage 9 **H** (đã gộp từ R, D, S — xem bảng truy vết trong `implementation_readiness_report.md`).

| Stage | Phát hiện gốc → việc |
| :--- | :--- |
| 5 (A) | A-M1 → T44 · A-M2 → T46 · A-M3 → T43 · A-M4 → T58 · A-M5 → đã quyết (giữ) · A-M6 → T60 · A-M7 → T65 · A-M8 → T51 · A-M9 → T55, T56 · A-M10 → T50 · A-N1 → T48 · A-N2 → T68 · A-N3 → T73 · A-N4 → đã quyết (giữ) |
| 5 (B) | B-1 → T54 · B-2 → T55 · B-3 → không nhận (hoãn) · B-4 → T54, T57 · B-5 → T65 · B-6 → T45 (hoãn phần shim) · B-7 → T58 · B-8 → T45 (bỏ kho phê duyệt) · B-9 → không nhận (hoãn) · B-10 → T64 (bỏ phần tự hiệu chỉnh) · B-11 → T51 |
| 6 (C) | C-1 → T48 · C-2 → T50 · C-3 → T59 · C-4 → T49 · C-5 → T58 · C-6 → T43 · C-N1 → T71 · C-N2 → N3 · C-N3 → N1 · C-N4 → N1 · C-N5 → N3 · C-N6 → N3 · C-N7 → T44 · C-N8 → T60 · C-N9 → N5 · C-N10 → T70 · C-N11 → T68 · C-N12 → N7 · C-N13 → T48 · C-N14 → N8 · C-N15 → T48 · C-N16 → T57 · C-N17 → T71 |
| 7 (K) | K-1 → T41 · K-2 → T51 · K-3 → T53 · K-4 → T46 · K-5 → T45 · K-6 → T65 · K-7 → T65 · K-8 → T63 · K-9 → T44 · K-10 → T54 · K-11 → T58 · K-12 → T54, T57 · K-13 → T54, T58 · K-14 → T64 · K-15 → T60 (chỉ ghi giới hạn) · K-16 → T47 · K-17 → T49 · K-18 → T70 · K-19 → T58 · K-20 → T70 · K-21 → T73 · K-22 → T73 · K-23 → T71 · K-24 → T56 · K-25 → T73 · K-26 → T56 · K-27 → T51 |
| 7 (K, nhỏ) | K-N1 → T71 · K-N2 → N1 · K-N3 → N1 · K-N4 → N2 · K-N5 → T71 · K-N6 → T71 · K-N7 → N3 · K-N8 → N3 · K-N9 → N4 · K-N10 → N5 · K-N11 → T48 · K-N12 → T60 · K-N13 → T59 · K-N14 → T61 · K-N15 → N6 |
| 8 (Z) | Z-1 → T41 · Z-2 → T53, T65 · Z-3 → T43, T65 · Z-4 → T44 · Z-5 → T45 · Z-6 → T50 · Z-7 → T46 · Z-8 → T47 · Z-9 → T59 · Z-10 → T58 · Z-11 → T49 · Z-12 → T51, T63 · Z-13 → T54 · Z-14 → T55 · Z-15 → T46 · Z-16 → T48 · Z-17 → T60 · Z-18 → T48 · Z-19 → T68 · Z-20 → T70 · Z-21 → N7 · Z-22 → T64 · Z-23 → T56 |
| 9 (H) | H-1 → T42 · H-2 → T43 · H-3 → T44 · H-4 → T65 · H-5 → T46, T65 · H-6 → T52 · H-7 → T52 · H-8 → T63 · H-9 → T51 · H-10 → T64 · H-11 → T47 · H-12 → T49 · H-13 → T54 · H-14 → T58 · H-15 → T57 · H-16 → T50 · H-17 → T59 · H-18 → T58 · H-19 → T60 · H-20 → T61 · H-21 → T62 · H-22 → T62 · H-23 → T48 · H-24 → T66 · H-25 → T66 · H-26 → T67 · H-27 → T67 · H-28 → T68 · H-29 → T69 · H-30 → T69 · H-31 → T69 · H-32 → T71 · H-33 → T72 · H-34 → T71 |
| 9 (H, nhỏ) | H-N1 → N9 · H-N2 → N10 · H-N3 → N10 · H-N4 → N11 · H-N5 → N9 · H-N6 → N9 · H-N7 → N9 · H-N8 → N12 · H-N9 → N7 · H-N10 → N9 · H-N11 → N8 · H-N12 → N9 · H-N13 → N9 · H-N14 → N13 · H-N15 → N13 · H-N16 → N13 · H-N17 → N13 · H-N18 → N13 |

**Ngược lại, mỗi việc gom từ:**

| Việc | Phát hiện gốc |
| :--- | :--- |
| T41 | K-1, Z-1 |
| T42 | H-1 |
| T43 | H-2, C-6, A-M3, Z-3 |
| T44 | H-3, A-M1, K-9, Z-4, C-N7 |
| T45 | Z-5, K-5, B-6, B-8 |
| T46 | K-4, Z-7, Z-15, A-M2, H-5 |
| T47 | Z-8, K-16, H-11 |
| T48 | C-1, C-N13, C-N15, A-N1, K-N11, Z-16, Z-18, H-23 |
| T49 | C-4, K-17, Z-11, H-12 |
| T50 | C-2, A-M10, Z-6, H-16 |
| T51 | A-M8, B-11, K-2, K-27, Z-12, H-9 |
| T52 | H-6, H-7 |
| T53 | K-3, Z-2 |
| T54 | B-1, B-4, K-10, K-12, K-13, Z-13, H-13 |
| T55 | B-2, A-M9, Z-14 |
| T56 | A-M9, K-24, K-26, Z-23 |
| T57 | H-15, K-12, B-4, C-N16 |
| T58 | C-5, K-11, K-13, K-19, A-M4, B-7, Z-10, H-14, H-18 |
| T59 | C-3, K-N13, Z-9, H-17 |
| T60 | H-19, A-M6, K-15, K-N12, Z-17, C-N8 |
| T61 | H-20, K-N14 |
| T62 | H-21, H-22 |
| T63 | K-8, Z-12, H-8 |
| T64 | H-10, K-14, B-10, Z-22 |
| T65 | A-M7, B-5, K-6, K-7, Z-2, Z-3, H-4, H-5 |
| T66 | H-24, H-25 |
| T67 | H-26, H-27 |
| T68 | Z-19, H-28, C-N11, A-N2 |
| T69 | H-29, H-30, H-31 |
| T70 | K-18, K-20, C-N10, Z-20 |
| T71 | H-32, H-34, K-23, K-N1, K-N5, K-N6, C-N1, C-N17 |
| T72 | H-33 |
| T73 | K-21, K-22, K-25, A-N3 |

## Danh sách báo cáo

| File | Nội dung |
| :--- | :--- |
| `zoom_out_report.md` | Stage 5: phạm vi và độ đơn giản (A), thỏa hiệp sai (B) |
| `comprehension_report.md` | Stage 6: người đọc mới tóm tắt lại tài liệu, rồi nêu chỗ khó hiểu (C) |
| `critic_report.md` | Stage 7: phản biện phần đặc tả — thiết kế, cấu trúc, văn phong (K) |
| `intermediate_zoom_out_report.md` | Stage 8: xem lại phạm vi sau Stage 5–7; phân loại mọi item là cần, thu nhỏ hay bỏ (Z) |
| `implementation_readiness_report.md` | Stage 9: mức sẵn sàng để code của phần kế hoạch (H, gộp từ R, D, S) |
| `consolidated_review_report.md` | File này |
| `review-1/` | Lần review 1 (T1–T40) và 6 vòng sửa |

## Bảng thuật ngữ

| Thuật ngữ | Nghĩa trong báo cáo này |
| :--- | :--- |
| Stage 5–9 | Các bước review của quy trình EGM: 5 xem phạm vi, 6 kiểm tra mức dễ hiểu, 7 phản biện đặc tả, 8 xem lại phạm vi, 9 kiểm tra mức sẵn sàng để code |
| Goldfish | Reviewer chạy trong phiên riêng, không thấy hội thoại của tác giả hay reviewer khác |
| Phần đặc tả / phần kế hoạch | Dòng 1–421 / dòng 422–743 của tài liệu |
| Technical Plan §N | Mục `### N.` trong "## Technical Plan (Architecture)" |
| file #N | Mục `#### N.` trong "### Target Files to Create/Modify" |
| Phase 0–6 | Các phase của kế hoạch hiện thực; Phase 0 là bước thử với `claude` CLI thật trước khi dựng kiến trúc |
| Lát dọc | Làm một luồng chạy được từ đầu tới cuối trước, rồi mới mở rộng, thay vì làm xong từng tầng |
| `holdout` / `optimization` | Hai tập của bộ test: `optimization` dùng trong vòng lặp sửa skill; `holdout` chỉ chấm một lần ở cuối để quyết định đạt hay không |
| Nhánh có skill / không skill | Chạy cùng một case hai lần, có và không có skill, để so |
| Baseline cache | Lưu kết quả nhánh không skill để không chạy lại |
| Bộ chấm (judge) | Lượt gọi LLM so hai câu trả lời và chọn bên tốt hơn hoặc hòa |
| Bộ sửa | Lượt gọi `skill-creator` sửa `SKILL.md` và `references/` sau mỗi vòng |
| `TriggerF1` / `QualityWinRate` | Điểm kích hoạt đúng lúc / tỉ lệ câu trả lời có skill thắng câu trả lời không skill |
| Bảng tác động | Bảng in ra trước khi chạy agent, để người dùng đồng ý: tool, file `scripts/`, thư mục, số lượt gọi, chi phí ước tính |
| `dontAsk` | Chế độ quyền của Claude Code: tool ngoài danh sách bị từ chối mà không hỏi (cần xác minh ở Phase 0) |
| OQ4 | Open Question 4: skill, `CLAUDE.md`, MCP cấp user có thể làm nhiễu số đo |
| Nút thắt 1–4 | Bốn vấn đề ở mục "## The Problem": tốn thời gian soạn, không đo được chất lượng, khó phát hành, khó dùng chung |
| GHES | GitHub Enterprise Server |
| `skill-creator` | Skill của Anthropic (repo `anthropics/skills`) giúp soạn và sửa skill |
| `promptfoo` | Công cụ chạy eval cho LLM |
| CUJ | Critical User Journey: luồng dùng chính của người dùng |
| NG / G / S | Non-Goal / Goal / chỉ số thành công trong tài liệu |
