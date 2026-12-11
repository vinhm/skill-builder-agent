# Stage 5: Xem lại phạm vi và độ đơn giản — `SkillBuilderAgent`

*   **Tài liệu được review:** `docs/designs/skill-builder-agent.md`, toàn bộ (dòng 1–462)
*   **Reviewer:**
    *   Reviewer phạm vi và độ đơn giản (`egm-zoom-out`), theo chuẩn `zoom-out-standard`
    *   Reviewer tìm thỏa hiệp sai (`egm-inventive-catalyst`, chế độ REVIEW)
*   **Ngữ cảnh nền đưa cho reviewer:**
    *   `concepts_brief.md`
    *   `goldfish_context/anthropic-equipping-agents-with-agent-skills.md` (bài Anthropic, trích chữ từ bản MHTML người dùng lưu)
    *   3 file README trong `goldfish_context/`: `agentskills`, `anthropics/skills`, `promptfoo`
*   **Ngày:** 2026-12-11
*   **Kết luận:** **Chưa đạt.**
    *   Reviewer phạm vi: 2 lỗi chặn, 9 lỗi lớn, 5 lỗi nhỏ.
    *   Reviewer thỏa hiệp sai: 7 lỗi lớn, 3 lỗi nhỏ. Thiết kế có thỏa hiệp sai thật, nên kết luận **không phải** "No false compromise detected".

Mức độ: 🔴 Chặn (phải sửa trước khi làm) · 🟡 Lớn · 🟢 Nhỏ.

## Các điểm hai reviewer cùng phát hiện độc lập

| Vấn đề | Reviewer phạm vi | Reviewer thỏa hiệp sai |
| :--- | :--- | :--- |
| Sandbox chỉ bao `scripts/`, còn agent CLI chạy trên máy host | A-B1 | B-1 |
| CI đo bằng lời gọi API thẳng, không phải harness thật của Claude Code/Copilot | A-B2 | B-4 |
| Registry `skills-registry.json` không đáng làm ở V1 hoặc thiết kế sai cách cập nhật | A-M3 | B-7 |
| Tự quét cấu hình MCP trên máy | A-M4 | B-2 |
| Đóng gói hai target riêng | A-M9 | B-8 |
| Chi phí token, con số "~40–50%" chưa có cơ sở | A-N2 | B-6 |

Một vấn đề được hai reviewer tìm ra độc lập thì nhiều khả năng là vấn đề thật.

--------------------------------------------------------------------------------

## Phần A — Reviewer phạm vi và độ đơn giản

**Đánh giá theo tiêu chí:**

*   **Đủ ngữ cảnh: Đạt.** Mục tiêu và lý do rõ, nhờ 5 nút thắt ở mục "The Problem".
*   **Bám vấn đề gốc: Đúng hướng, nhưng dàn trải.** Vấn đề gốc là chưa đo được chất lượng skill. V1 lại cố giải cả 5 nút thắt cùng lúc, và để giả định rủi ro nhất được kiểm chứng sau cùng.
*   **Đơn giản: Chưa đạt.** Nhiều phần được làm trước cho nhu cầu tương lai, và vài interface chỉ có đúng một bản cài đặt.

Thư mục `SkillBuilderAgent` chưa có mã nguồn, nên không có thành phần nội bộ nào để dùng lại. Phần dùng lại chỉ được xét với các công cụ ngoài có trong ngữ cảnh.

### 🔴 A-B1. Sandbox đặt sai tầng: script do agent tự chạy nằm ngoài Docker

*   **Vị trí:** "### 5. Động cơ Eval (`promptfoo`), Tối ưu chống Overfit & Cách ly thực thi"; "## Non-Functional Requirements" → Security; mục file #13 `tiered-sandbox.ts`.
*   **Trích:** "ép Docker sandbox mặc định cho mọi mã `scripts/` hoặc test code do AI sinh"; "`--network=none`"
*   **Vấn đề:**
    *   Theo chuẩn Agent Skills, chính agent quyết định có chạy `scripts/` hay không, và chạy bằng tool của nó. Bài Anthropic viết: "Skills can also include code for Claude to execute as tools at its discretion".
    *   Khi eval, agent CLI chạy trên máy host, trong thư mục tạm, với quyền cao (`--allow-all-tools`). Script mà agent chạy trong một test case đi qua tiến trình CLI này, không đi qua `ExecutionRuntime.execute(...)`.
    *   Tài liệu không nói runner chạy trong container. Nếu đưa runner vào container thì `--network=none` chặn luôn lời gọi tới model API.
    *   Hiểu theo cách nào thì cam kết ở NG4 (không chạy mã AI sinh trên host) và phần Security cũng không giữ được.
    *   Cần kiểm chứng: nếu `--permission-mode dontAsk` từ chối mọi tool chưa được cho phép trước, skill `scripted` sẽ không chạy được script khi eval, và điểm đo không phản ánh thực tế.
*   **Đề xuất:** Dùng một ranh giới duy nhất. Mỗi test case chạy cả runner, workspace và skill trong một container mới, chỉ mở mạng tới endpoint của model. Container này cho sẵn "clean room" (HOME mới, không có `~/.claude`). Khi đó có thể bỏ `clean-room.ts`, bỏ việc chia sandbox 2 tầng `procedural`/`scripted`, và có thể bỏ cả `--allow-host-exec`.

### 🔴 A-B2. Local và CI đo hai thứ khác nhau; clean room làm mất phiên đăng nhập

*   **Vị trí:** "## Goals" (G5); "### 5. …" → mục `AgentRunnerAdapter` và "Cô lập môi trường sạch"; "### CUJ 3".
*   **Trích:** "gọi trực tiếp qua API key (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, hoặc `GITHUB_TOKEN` với GitHub Models) thông qua provider của `promptfoo`"
*   **Vấn đề:**
    *   Trigger là hành vi của harness agent: khi khởi động, agent nạp `name`/`description` của mọi skill rồi tự quyết định có mở `SKILL.md` không (README `agentskills`: Discovery → Activation → Execution).
    *   Lời gọi API thẳng tới model, nhất là OpenAI hay GitHub Models, không có bước nạp skill này. Trên CI, trigger precision/recall hoặc không đo được, hoặc phải đo bằng một harness giả lập.
    *   CUJ 3 lại dùng chính con số này để chặn merge. Điều đó trái với G5 "Thực thi nhất quán giữa Local và GitHub Actions/CI".
    *   Clean room "không kế thừa `~/.claude`, `~/.copilot`", mà đó cũng là nơi CLI lưu phiên đăng nhập. Tài liệu không nói CLI đăng nhập thế nào trong HOME tạm.
*   **Đề xuất:** Chọn một harness cho cả local và CI: chạy đúng agent thật (CLI hoặc Claude Agent SDK; bài Anthropic ghi Skills được hỗ trợ trong "the Claude Agent SDK"), xác thực bằng key ở cả hai nơi. Bỏ nhánh gọi API thẳng như một đường đo riêng. Nếu vẫn muốn dùng phiên đăng nhập OAuth ở local, phải ghi cách đưa phiên đăng nhập vào HOME tạm và chứng minh số đo local và CI so được với nhau.

### 🟡 A-M1. V1 quá rộng, phần giá trị nhất bị giấu đi

*   **Vị trí:** "## The Problem"; "## Goals" G1–G6; NFR → "Rollout, Backward Compatibility & Rollback".
*   **Trích:** "Hỗ trợ lệnh `skillbuilder import <path>` để tiếp nhận các skill viết tay sẵn có"
*   **Vấn đề:** Nút thắt số 2 ("không có thước đo định lượng") là chỗ chưa có công cụ nào giải. V1 lại giải cả 5 nút thắt: 8 giai đoạn, 2 target, 3 runner, tự quét MCP, registry, dashboard. Đo skill viết tay sẵn có là đường ngắn nhất ra giá trị, nhưng chỉ xuất hiện ở một dòng NFR, không có CUJ nào. Bài Anthropic khuyên "Start with evaluation". Phương án "agent + `skill-creator` soạn skill, SkillBuilder chỉ đo và chặn" chưa được cân nhắc.
*   **Đề xuất:** Chia V1 thành bậc: (1) `eval` và cổng CI cho mọi thư mục skill, kể cả skill viết tay; (2) `optimize` có người duyệt; (3) sinh skill từ file local. Hoãn tự quét MCP, registry, dashboard. Thêm phương án trên vào "Alternatives Considered".

### 🟡 A-M2. Giả định rủi ro nhất được kiểm chứng sau cùng

*   **Vị trí:** "### Verification Plan"; mục file #18; "### 5. …".
*   **Trích:** "chạy thử 1 bài kiểm chứng thực tế trên 1 skill mẫu"
*   **Vấn đề:** Toàn bộ giá trị sản phẩm dựa vào việc đọc được từ output JSON của `claude` và `copilot` hai điều: skill nào được kích hoạt, và file `references/` nào được đọc. Tài liệu không có bằng chứng cả hai CLI phát ra các sự kiện này ổn định, nhất là Copilot. Kế hoạch dựng 18 nhóm file, test chủ yếu bằng mock, rồi cuối cùng mới chạy thật một lần.
*   **Đề xuất:** Làm thử nghiệm nhỏ trước: 1 skill viết tay, `promptfoo` và 2 CLI thật, đo trigger trên khoảng 20 prompt (có prompt âm). Chỉ dựng các tầng khác khi đã chứng minh đo được.

### 🟡 A-M3. Registry, dashboard, rollback và cache ETag làm trước cho tương lai

*   **Vị trí:** "## The Problem" mục 5; G6; "### CUJ 4"; "### 6. Đóng gói đa nền tảng, Quản trị GitHub Enterprise & CLI Dashboard"; NFR Performance.
*   **Trích:** "Khi số lượng skill tăng lên"; "tránh chạm giới hạn 5.000 req/giờ của GitHub API"
*   **Vấn đề:** Nhu cầu chỉ được mô tả bằng "khi … tăng lên", không có số liệu. Git, PR và tag đã cho sẵn lịch sử và cách quay lại (một PR revert). `gh skill` đã lo việc cài đặt; `promptfoo view` đã có màn hình xem kết quả. `skills-registry.json` là nguồn dữ liệu thứ hai phải giữ khớp. Một nhóm nhỏ chạy `list` khó chạm ngưỡng 5.000 req/giờ. TUI kéo thêm `ink`/`react`. Câu "lịch sử thay đổi chỉ với `O(1)` lời gọi GitHub API" khó đúng nếu lịch sử không nằm trong file chỉ mục.
*   **Đề xuất:** V1 chỉ giữ `publish` qua PR + tag, và `list` đọc cây thư mục. Hoãn `skills-registry.json`, cache ETag, `dashboard`/TUI và lệnh `rollback` riêng.

### 🟡 A-M4. `HostMcpDiscovery` dựa vào file cấu hình của sản phẩm khác, và không lấy được phiên đăng nhập

*   **Vị trí:** "### 3. Tầng Ingest thuần TypeScript & Tự động nạp MCP/CLI trên máy local"; "### CUJ 1"; Alternative C, F; mục file #11.
*   **Trích:** "Dùng `@modelcontextprotocol/sdk` (stdio / Streamable HTTP) để liệt kê và gọi công cụ đọc dữ liệu từ các MCP server sẵn có"
*   **Vấn đề:**
    *   Định dạng file cấu hình của Claude Code và VS Code trên 3 hệ điều hành là của sản phẩm khác, có thể đổi bất cứ lúc nào. Nhãn ghi "Claude Code / Claude Desktop" nhưng chỉ liệt kê đường dẫn của Claude Code (Claude Desktop dùng file khác, cần kiểm chứng).
    *   File cấu hình chỉ nói cách khởi động server, không chứa token đăng nhập. Với server từ xa dùng OAuth, SkillBuilder sẽ phải tự làm OAuth, trái với NG3.
    *   Mỗi MCP server có tên tool và tham số riêng. Biến `mcp://notion/page-123` thành lời gọi đúng cần code riêng cho từng server, tức đúng loại connector mà Alternative C muốn tránh. Tài liệu không mô tả bước ánh xạ này.
*   **Đề xuất:** V1 chỉ nhận file, thư mục local và `import`. Với Notion/Backlog/Confluence, để agent của người dùng (đã đăng nhập sẵn MCP) kéo nội dung ra Markdown, hoặc dùng file cấu hình tường minh (Alternative F), vốn CI cũng cần.

### 🟡 A-M5. Tự viết lại những gì `promptfoo` đã có

*   **Vị trí:** "### 5. …"; mục file #12; mục file #13 `promptfoo-adapter.ts`; `concepts_brief.md`.
*   **Trích (thiết kế):** "gắn các `AgentRunnerAdapter` làm custom provider, thực thi ma trận `with_skill` vs. `no_skill` (đọc/ghi baseline cache)"
*   **Trích (brief):** "đã hỗ trợ kiểm thử Agent Skills, so sánh ma trận `with_skill` vs. `without_skill`, có sẵn cơ chế custom provider cho `claude` CLI và `copilot` CLI"
*   **Vấn đề:** Brief nói `promptfoo` đã có phần lớn những thứ này; README promptfoo nêu có "caching" và "Automate checks in CI/CD". Thiết kế vẫn tự viết `ClaudeCliAdapter`, `CopilotCliAdapter`, ma trận có/không skill và cache baseline riêng, mà không nói `promptfoo` thiếu gì. Việc này đi ngược NG2 của chính tài liệu.
*   **Đề xuất:** Liệt kê những gì `promptfoo` đã làm được; chỉ viết adapter cho phần còn thiếu và ghi lý do.

### 🟡 A-M6. `grader`/`comparator`/`analyzer` đặt sai giai đoạn

*   **Vị trí:** "## Detailed Implementation Plan" → mục file #7 `test-gen.ts`; Alternative A.
*   **Trích:** "`test-gen.ts`: Port mẫu `grader`/`comparator`/`analyzer` của `anthropics/skills` sang TypeScript để sinh `04-eval.suite.yaml`"
*   **Vấn đề:** Ba vai trò này là chấm điểm, so sánh và phân tích lỗi, không phải sinh test. `grader` (LLM chấm điểm) và `comparator` (so có skill với không skill) thuộc `eval`; `analyzer` (đọc trace lỗi để đề xuất sửa) thuộc `optimize`. Brief mô tả `skill-creator` gồm "Python scripts + Markdown prompts"; phần prompt dùng lại nguyên văn được.
*   **Đề xuất:** Chuyển `grader`, `comparator` vào `eval` (dùng assertion của promptfoo + prompt gốc), `analyzer` vào `optimize`. Đổi "port sang TypeScript" thành "dùng lại prompt, viết một vòng lặp mỏng".

### 🟡 A-M7. Interface và `schema_version` cho thứ chỉ có một bản cài đặt hoặc chỉ là dữ liệu tạm

*   **Vị trí:** "### 1. Kiến trúc tổng thể & Ranh giới Module"; "### 2. Hợp đồng dữ liệu giữa 8 giai đoạn (Versioned Artifact Contracts)"; mục file #3, #4; NFR.
*   **Trích:** "Mỗi artifact đều mang trường `schema_version: "1.0"`"; "`EvalEngine`: `runSuite(skillDir, suite, runner, baselineCache): Promise<EvalReport>`"
*   **Vấn đề:** `EvalEngine` và `SkillRegistry` mỗi cái chỉ có một bản cài đặt và tài liệu cam kết giữ nguyên (NG2, Alternative D: chỉ `promptfoo`; registry chỉ GitHub). V2 cần tách `core` khỏi CLI, không cần đổi động cơ eval. `schema_version` trên file tạm trong `.skillbuilder/runs/` (đã gitignore) không ai đọc lại qua phiên bản. Thực tế chỉ có 2 điểm dừng (sau `test-gen` và trong `optimize`), nhưng thiết kế cho resume từ bất kỳ bước nào trong 8 bước với 8 schema Zod.
*   **Đề xuất:** Giữ tách `core`/`cli`. Bỏ port cho thứ chỉ có một bản. Chỉ đánh version cho thứ được phát hành. Checkpoint đúng 2 điểm dừng thật.

### 🟡 A-M8. `LlmProvider` không có bản cài đặt, không rõ cách xác thực

*   **Vị trí:** mục file #4 `src/core/ports/interfaces.ts`; sơ đồ "Adapters Layer" trong "### 1. …"; "### CUJ 1".
*   **Trích:** "`LlmProvider`: `generateStructured<T>(prompt, schema): Promise<T>`."
*   **Vấn đề:** `analyze`, `design`, `test-gen`, `optimize` đều gọi LLM, nhưng sơ đồ adapter và danh sách file không có adapter LLM nào. CUJ 1 chỉ yêu cầu CLI đã đăng nhập, không nhắc API key. Phụ thuộc được dùng nhiều nhất của lõi lại chưa được định nghĩa.
*   **Đề xuất:** Dùng lại lớp provider của `promptfoo` (đã là dependency, README có Azure, Bedrock như NFR cần), hoặc dùng chính runner. Ghi rõ local và CI xác thực ra sao.

### 🟡 A-M9. Đóng gói 2 target riêng, trong khi chuẩn hướng tới "viết một lần"

*   **Vị trí:** "### 6. …" → `Packager`; mục file #14; "### CUJ 3".
*   **Trích:** "`CopilotTarget`: xuất vào `.github/skills/<name>/`"
*   **Vấn đề:** Brief ghi Copilot "hỗ trợ đọc `.claude/skills/`". README `agentskills`: "Build a skill once and use it across any skills-compatible agent". Hai packager tạo hai bản sao phải giữ khớp, kéo theo cột "target" trong registry và dashboard.
*   **Đề xuất:** Xuất một thư mục theo chuẩn mở, cộng bước kiểm tra tính di động để cảnh báo trường riêng của từng host (`allowed-tools`, `model`, `context`, `user-invocable`).

### 🟢 A-N1. Chế độ không giới hạn vòng lặp

*   **Vị trí:** "### 5. …" (Circuit Breakers); mục file #2 (`allowUnlimited`).
*   **Trích:** "có thể đặt `maxIterations: Infinity` hoặc `--unlimited` khi cần"
*   **Vấn đề và đề xuất:** "The Problem" số 3 gọi vòng lặp vô hạn là rủi ro, nhưng thiết kế lại mở đường bật nó. Bỏ `--unlimited` và `Infinity`; ai cần nhiều vòng thì đặt số lớn hơn.

### 🟢 A-N2. Con số chưa có cơ sở, và có 2 công thức điểm

*   **Vị trí:** "### 5. …" (Công thức điểm mặc định); NFR Performance.
*   **Trích:** "giảm ~40–50% chi phí token"
*   **Vấn đề và đề xuất:** Con số chưa được đo; trọng số 0.50/0.35/0.30 cũng chưa có cơ sở (OQ3 đã thừa nhận). Dùng một công thức, trong đó `UnitTestPassRate` chỉ tính khi có test.

### 🟢 A-N3. Chi tiết lặp lại nhiều chỗ và đã lệch nhau

*   **Vị trí:** Goals, Technical Plan, NFR, Detailed Implementation Plan.
*   **Trích:** "`metrics.json` (token, chi phí, độ trễ, điểm từng vòng)"
*   **Vấn đề và đề xuất:** Cờ Docker, mã thoát, thứ tự quét MCP, `maxIterations: 5` lặp lại 3–5 lần. Đã lệch: `metrics.json` và `OptimizeHistorySchema` không có trong cây artifact ở mục "### 2. …". Phần kiến trúc nên dừng ở mức thành phần và luồng dữ liệu; cờ và giá trị chỉ ghi một lần.

### 🟢 A-N4. Đường dẫn máy cá nhân

*   **Vị trí:** "## Detailed Implementation Plan" (đoạn mở đầu).
*   **Trích:** "`e:\Workspaces\Workspaces\SkillBuilderAgent`"
*   **Đề xuất:** Bỏ, dùng đường dẫn tương đối trong repo.

### 🟢 A-N5. Tự viết những thứ đã có thư viện

*   **Vị trí:** mục file #5 `secret-redactor.ts`; mục file #14 `agentskills-validator.ts`.
*   **Trích:** "quét và thay thế GitHub PAT, AWS key, Bearer token, private key block, chuỗi entropy cao"
*   **Đề xuất:** `secret-redactor.ts` là cổng bảo mật bắt buộc; nên dùng bộ luật có người bảo trì (ví dụ `secretlint`, hoặc bộ luật gitleaks — cần kiểm chứng). Brief có nêu `skills-ref-ts` cho việc kiểm tra skill, nhưng thiết kế bỏ mà không nói lý do.

### Ghi chú ngoài phạm vi (cho reviewer bảo mật)

NFR Security viết "Chặn prompt injection gián tiếp bằng cách tách tầng dữ liệu nguồn khỏi lệnh hệ thống". Nhưng nội dung từ nguồn chỉ tin được một phần sẽ trở thành chỉ dẫn trong `SKILL.md`. Tách tầng không chặn được việc này; lớp bảo vệ thật là người duyệt PR.

### Gợi ý V1 tối giản của reviewer phạm vi

1.  Thử nghiệm nhỏ đo trigger thật (A-M2).
2.  `eval` và cổng CI cho mọi thư mục skill, một harness trong một container cho cả local và CI (A-B1, A-B2, A-M5).
3.  `optimize` có người duyệt sau `test-gen`, giới hạn số vòng cố định.
4.  Sinh skill từ file local.
5.  Publish bằng PR + tag, một thư mục theo chuẩn.

Hoãn: `HostMcpDiscovery`, `skills-registry.json` + cache ETag, `dashboard`/TUI, lệnh `rollback`, `CopilotTarget` riêng, `--unlimited`, các port chỉ có một bản cài đặt.

--------------------------------------------------------------------------------

## Phần B — Reviewer tìm thỏa hiệp sai

**Giới hạn cố định, không coi là mâu thuẫn cần xoá:** kết quả LLM thay đổi giữa các lần chạy; rate limit của API; nhiều tổ chức chặn token Copilot seat trên CI (brief đã nêu). Các đề xuất dưới đây chấp nhận các giới hạn này.

### 🟡 B-1. Sandbox chỉ bao quanh `scripts/`, nhưng thứ thật sự chạy lệnh là agent CLI

*   **Vị trí:** "### 5. …" → "Phân tầng Sandbox (`ExecutionRuntime`)"; mục file #4; NFR.
*   **Trích:** "Chạy trong thư mục làm việc tạm cô lập và tập biến môi trường đã lọc"; "--allow-all-tools"; "`execute(command, workspaceDir, policy: SandboxPolicy): Promise<ExecResult>`"
*   **Thỏa hiệp sai:** Tác giả coi skill `procedural` an toàn nên cho chạy trên host, chỉ `scripted` cần Docker. Nhưng rủi ro đến từ quyền của agent, không từ nhãn skill. Ở cả hai tầng agent chạy với cờ quyền rộng (brief tự gọi `dontAsk` / `--allow-all-tools` là "cờ cấp quyền cao"), đọc nội dung từ nguồn bán tin cậy, nên vẫn có thể gọi shell, đọc đường dẫn tuyệt đối ngoài thư mục tạm, gọi mạng. Đổi `HOME` và lọc biến môi trường không chặn được. Lệnh agent tự sinh không đi qua `ExecutionRuntime.execute(...)`. Đưa agent vào container thì `--network=none` chặn luôn lời gọi model API.
*   **Đề xuất:** Đặt ranh giới cách ly quanh toàn bộ tiến trình agent CLI. Container chỉ ra ngoài qua một proxy cho phép đúng endpoint model API. Với tầng `procedural`, suy ra quyền tool từ tầng: agent chỉ được đọc file trong clean-room, không shell, không mạng; case nào cần shell thì chuyển sang tầng Docker.
*   **Chi phí phụ:** vận hành proxy và danh sách endpoint; image phải có `claude`/`copilot` CLI và cách đưa credential vào; container khởi động chậm (nhất là Docker Desktop trên Windows); danh sách tool khác nhau giữa Claude và Copilot. Cắt tool có thể làm sai số đo trigger: bài Anthropic mô tả Claude kích hoạt skill bằng Bash tool để đọc `SKILL.md`.

### 🟡 B-2. Tự quét cấu hình MCP để repo lạ chạy lệnh và đè server của người dùng

*   **Vị trí:** "### 3. Tầng Ingest …"; "### Alternative F: …".
*   **Trích:** "Project-level: `./.mcp.json`"; "nguồn có độ ưu tiên cao hơn thắng"
*   **Thỏa hiệp sai:** Alternative F bị loại vì người dùng "phải khai báo lặp lại". Ba hệ quả không được nêu: (a) server MCP kiểu stdio là một lệnh sẽ được khởi chạy, và `./.mcp.json` của repo vừa clone có ưu tiên cao nhất, nên repo đó có thể làm SkillBuilder chạy lệnh tùy ý ngay ở `ingest`; (b) repo có thể khai báo server tên `notion` để đè server thật và nhận dữ liệu nguồn; (c) tập server phụ thuộc cấu hình IDE lúc chạy, nên `resume` hoặc chạy trên máy khác không tái lập được.
*   **Đề xuất ("quét rồi ghim"):** `skillbuilder doctor` hoặc lần chạy đầu quét và hiện danh sách server kèm command/URL để người dùng duyệt một lần; ghi vào file khoá (tên → command/URL + hash). Các run sau chỉ khởi chạy server đã ghim; server mới hoặc command đổi phải duyệt lại. Server từ `./.mcp.json` trùng tên server cấp user phải được xác nhận. Ghi tập server đã ghim vào `manifest.json`.
*   **Chi phí phụ:** thêm bước duyệt ban đầu; file khoá lệch khi sửa cấu hình IDE; thêm một file quản lý; CI vẫn cần `SKILLBUILDER_MCP_CONFIG`.

### 🟡 B-3. Clean-room chỉ có một skill nên test va chạm giữa các skill không đo được

*   **Vị trí:** "### 5. …" → "Cô lập môi trường sạch (Clean-Room Isolation)" và "Vòng lặp tối ưu chống Overfit (`OptimizeController`)".
*   **Trích:** "chỉ mount đúng skill đang kiểm thử"; "cross-skill collision tests"
*   **Thỏa hiệp sai:** Để số trigger tái lập được, môi trường chỉ có đúng một skill. Nhưng test va chạm (skill A có giành prompt của skill B không) cần các skill khác cùng có mặt ở pha Discovery. Chỉ có một skill thì agent không có lựa chọn nào khác; test va chạm luôn đẹp giả và precision đo được cao hơn thực tế, nơi repo có "hàng chục skill" như chính target viết.
*   **Đề xuất:** Chụp frontmatter các skill hiện có tại một phiên bản cố định của `skills-registry.json` làm "bộ hàng xóm", mount cố định vào clean-room cùng skill đang test, ghi hash bộ này vào `EvalReport` và khoá cache. Baseline cho test va chạm là "bộ hàng xóm, không có skill mới".
*   **Chi phí phụ:** bản chụp cũ dần; publish skill mới làm hết hạn cache trigger của skill khác; tốn thêm token ở pha Discovery; cần chính sách khi skill hàng xóm đổi làm skill cũ đang đạt thành không đạt.

### 🟡 B-4. CI đo trên một bộ chạy agent khác với bộ chạy người dùng dùng thật

*   **Vị trí:** "### 5. …" → `AgentRunnerAdapter` cho Local & CI; "## Goals" (G5).
*   **Trích:** "thông qua provider của `promptfoo`, loại bỏ hoàn toàn phụ thuộc OAuth tương tác"; "Thực thi nhất quán giữa Local và GitHub Actions/CI"; "điểm eval gần nhất"
*   **Thỏa hiệp sai:** "CI không có OAuth tương tác" bị coi là phải bỏ harness thật và gọi API thô. Gọi API thô không có cơ chế nạp skill, nên adapter phải tự mô phỏng Discovery/Activation, tức CI đo trên một harness thứ ba do SkillBuilder tự viết. Khoá cache có `harnessVersion` (tác giả biết harness ảnh hưởng kết quả), nhưng `skills-registry.json` chỉ giữ "điểm eval gần nhất", không biết đo bằng harness nào. Với `OPENAI_API_KEY` hay GitHub Models thì không có harness skill gốc nào.
*   **Đề xuất:** Tách "nguồn credential" khỏi "harness". Trên CI giữ đúng harness, chỉ đổi cách xác thực (CLI với credential không tương tác, hoặc Claude Agent SDK). Chạy harness trong container dùng một lần, ghim phiên bản CLI. Với Copilot nếu bị chặn seat trên CI: ghi trường `harness` vào `EvalReport` và registry, chỉ so điểm cùng harness, đánh dấu điểm Copilot là "chỉ đo local".
*   **Chi phí phụ:** bảo trì image chứa CLI; chi phí CI cao hơn gọi model thô; container khởi động chậm; registry và dashboard phức tạp hơn; Copilot có thể vẫn không có cổng CI thật.

### 🟡 B-5. Tập holdout vừa dùng để dừng và chọn vòng tốt nhất, vừa được coi là cổng "ẩn"

*   **Vị trí:** "### 5. …" → "Circuit Breakers mặc định"; mục file #8 `optimize.ts` & `scorer.ts`.
*   **Trích:** "dừng ngay và rollback về vòng tốt nhất nếu điểm `holdout` giảm"; "chạy đánh giá tập `holdout` sau mỗi lần cải thiện"; "ẩn hoàn toàn khỏi bộ sửa"
*   **Thỏa hiệp sai:** Brief định nghĩa holdout là "chỉ dùng chấm cổng cuối"; target đổi thành chạy holdout sau mỗi vòng và dùng để chọn vòng tốt nhất. Bộ sửa không đọc trace của holdout, nhưng bộ điều khiển chọn phiên bản theo điểm holdout, nên sau vài vòng điểm holdout không còn khách quan. "Nếu điểm `holdout` giảm" không có ngưỡng như `epsilon` (0.02) của tập optimization; chỉ một case lật là vòng lặp dừng. Bộ test thật do người dùng nộp bị dùng mòn ở mọi vòng.
*   **Đề xuất:** Chia ba tập: `optimization` (bộ sửa được xem trace), `validation` (bộ điều khiển dùng để dừng và chọn vòng, có ngưỡng giảm cho phép), `sealed` (test thật của người dùng + test va chạm, chỉ chạy một lần ở cổng cuối hoặc CI, để nơi `optimize` không đọc được).
*   **Chi phí phụ:** cần nhiều test case hơn; mỗi tập nhỏ hơn nên dao động hơn; chạy lặp để giảm dao động tốn token; thêm cấu hình.

### 🟡 B-6. Kiểm soát chi phí chỉ bằng "cache baseline + đặt trần"

*   **Vị trí:** NFR → "Performance & Token Economics"; "### 5. …".
*   **Trích:** "Cache kết quả `no-skill` baseline giúp giảm ~40–50% chi phí token ở các vòng lặp tối ưu từ vòng 2 trở đi."; "hỗ trợ trần `maxCostUsd` / `maxTokens`"
*   **Thỏa hiệp sai:** Ngoài cache baseline, cách giảm chi phí duy nhất là đặt trần, tức chấp nhận "rẻ hơn = đo ít hơn". Mọi case có skill, kể cả test trigger, vẫn chạy agent tới hết task ở mỗi vòng, trong khi chính target nói quyết định trigger chỉ phụ thuộc Phase 1 (`name`, `description`).
*   **Đề xuất:** Test trigger dừng ngay khi thấy sự kiện kích hoạt (hoặc hành động đầu tiên không dùng skill), giới hạn số lượt thấp; chỉ chạy đủ task cho test chất lượng. Cache kết quả có skill theo hash phần skill mà case phụ thuộc (trigger: hash frontmatter + bộ hàng xóm + model + harness). Nếu `skill.diff` chỉ sửa thân `SKILL.md` hoặc `references/` thì dùng lại kết quả trigger.
*   **Chi phí phụ:** cache có thể trúng sai nếu harness dựa vào nhiều thứ hơn frontmatter; dừng sớm có thể bỏ sót kích hoạt muộn; mỗi harness cần logic dừng riêng; cache giữ luôn độ dao động của lần chạy đó.

### 🟡 B-7. Một file `skills-registry.json` chung bị sửa trong mọi PR publish

*   **Vị trí:** "### 6. …" → "Quản trị kho GitHub / GHES (`GitHubRegistryAdapter`)"; mục file #17.
*   **Trích:** "Duy trì file chỉ mục nhẹ `skills-registry.json` ở gốc repo"; "gắn **SemVer Git tag** khi merge"
*   **Thỏa hiệp sai:** Để dashboard chỉ tốn `O(1)` lời gọi API, một file chỉ mục chung bị sửa trong từng PR publish/rollback. Hai người publish hai skill cùng lúc sẽ conflict. Điểm eval ghi trước khi merge có thể đã cũ lúc merge. "Gắn tag khi merge" không có ai thực hiện: CLI không chạy lúc merge, và kế hoạch chỉ có `skill-eval-ci.yml` chạy trên Pull Request.
*   **Đề xuất:** PR chỉ chứa thư mục skill và manifest riêng. Một workflow chạy sau merge sinh lại `skills-registry.json` từ các manifest và tạo SemVer tag.
*   **Chi phí phụ:** cần workflow sau merge có quyền ghi vào nhánh được bảo vệ (hoặc lưu chỉ mục ở nhánh riêng/release asset); có độ trễ ngắn; thêm một workflow trên GHES.

### 🟢 B-8. Đánh giá bản chuẩn chung, nhưng phát hành bản đã biến đổi theo target

*   **Vị trí:** "## Overview" (thứ tự pipeline); "### 6. …" → `Packager`.
*   **Trích:** "eval → optimize → package"; "phát cảnh báo tường minh nếu skill dùng trường không được Copilot hỗ trợ"
*   **Thỏa hiệp sai:** Thứ tự pipeline ngầm coi đóng gói không đổi hành vi, nhưng target thừa nhận bước này có mất mát (đổi/bỏ `allowed-tools`, `user-invocable`). Bản Copilot thật không bao giờ được đo. Clean-room vốn đã phải đặt skill vào thư mục harness đọc, tức có một bước "đóng gói ngầm" không được mô tả.
*   **Đề xuất:** Đóng gói cho từng target trước khi eval; eval từng gói bằng runner tương ứng; bộ sửa vẫn sửa bản chuẩn rồi đóng gói lại; cổng lấy theo target yếu nhất.
*   **Chi phí phụ:** chi phí eval nhân theo số target; cần chính sách khi điểm hai target lệch; nhiều artifact hơn.

### 🟢 B-9. Công thức tổng có trọng số cho phép đổi chỉ số này lấy chỉ số kia

*   **Vị trí:** "### 5. …" → "Công thức điểm mặc định".
*   **Trích:** "`Score = 0.50 * TriggerF1 + 0.50 * QualityDeltaVsBaseline`"
*   **Thỏa hiệp sai:** Bộ sửa có thể làm trigger tệ đi để chất lượng tốt lên (hoặc ngược lại) mà tổng vẫn tăng — đúng kiểu gian lận điểm mà Problem 3 muốn chặn.
*   **Đề xuất:** Mỗi chỉ số có mức sàn riêng làm cổng; tổng có trọng số chỉ để xếp hạng các vòng đã vượt mọi sàn.
*   **Chi phí phụ:** thêm tham số (OQ3 lớn hơn); nhiều vòng bị loại hơn, phải nhờ người duyệt nhiều hơn.

### 🟢 B-10. Tín hiệu "điểm đi ngang" luôn bị đẩy về việc sửa bộ test

*   **Vị trí:** "### 2. Hợp đồng dữ liệu …"; NFR (mã thoát).
*   **Trích:** "do cờ `--hitl-review` hoặc vòng `optimize` gặp điểm đi ngang"; "`3` (chạm trần vòng lặp/chi phí/timeout), `4` (cần người dùng duyệt HITL)"
*   **Thỏa hiệp sai:** Khi điểm đi ngang, hệ thống luôn dừng ở `test-gen` và bảo người dùng sửa `04-eval.suite.yaml`. Nhưng nguyên nhân có thể là test hỏng, case không ổn định, lỗi `description` hoặc lỗi thân skill. Gộp tất cả thành "sửa test" vừa phí công vừa khuyến khích nới test. Đi ngang vừa giống mã `3` vừa được gán mã `4`.
*   **Đề xuất:** Biến tín hiệu đi ngang thành báo cáo phân loại nguyên nhân, chỉ ra nên sửa artifact nào; điểm resume theo nhóm; một mã thoát duy nhất cho trường hợp đi ngang.
*   **Chi phí phụ:** thêm logic điều phối, phân loại có thể sai; phải chạy lặp để phát hiện case không ổn định.

### Những phần đã cân bằng (không có thỏa hiệp sai)

*   Single package + subpath exports + ESLint `no-restricted-imports` (Alternative E): giải đúng mâu thuẫn giữa giữ ranh giới module và chi phí vận hành V1.
*   Parser thuần TypeScript + adapter tùy chọn ngoài lõi cho PDF scan (Alternative B, NG5): không ép cài Python.
*   Fail closed khi thiếu Docker và cấm `--allow-host-exec` khi `--ci`. Vấn đề phạm vi sandbox nằm ở B-1.
*   `eval.suite.yaml` chỉ đọc trong pha `optimize`. Vấn đề cách dùng holdout nằm ở B-5.
