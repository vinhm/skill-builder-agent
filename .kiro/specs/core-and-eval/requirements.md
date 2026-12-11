---
depends_on: [.kiro/steering/roadmap.md, .kiro/specs/core-and-eval/brief.md]
---
# Tài liệu Yêu cầu: `core-and-eval`

## Introduction
`core-and-eval` xây dựng nền tảng lõi không giao diện (Headless Core), các hợp đồng cổng kết nối (ports), hệ thống quản lý trạng thái và ngân sách, cơ chế làm sạch bí mật và thực thi tiến trình an toàn, bộ điều hợp chạy `claude -p`, kịch bản kiểm chứng thực nghiệm Phase 0, và bộ máy đánh giá định lượng Agent Skills cho **SkillBuilderAgent** (`skillbuilder`).

Tính năng này phục vụ trực tiếp nhóm kỹ thuật (Dev, QC/QA, BrSE) bằng cách hiện thực hóa năng lực cốt lõi ưu tiên số 1 của V1 — **CUJ 5 (`eval <skill-dir>`)** để đo lường định lượng các skill viết tay hiện có (`triggerF1`, `qualityWinRate`, `score`) — đồng thời cung cấp nền tảng ổn định cho hai spec tiếp theo (`build-and-mcp` và `registry-and-cli`).

## Boundary Context
- **In scope**:
  - Khởi tạo gói phần mềm TypeScript ESM (Node.js ≥ 22) với 3 điểm xuất công khai (`skillbuilder/core`, `skillbuilder/adapters`, `skillbuilder/cli`) và cơ chế kiểm tra tự động ranh giới phụ thuộc giữa tầng lõi và tầng hạ tầng.
  - Cấu hình hệ thống (`skillbuilder.config.json` + ghi đè từ tham số gọi), mô hình lỗi chuẩn hóa theo phân loại (`kind`), và các hợp đồng artifact có `schema_version: "1.0"`.
  - Quản lý trạng thái phiên chạy nguyên tử dưới `.skillbuilder/runs/<run-id>/`, tệp khóa `.lock`, bảo vệ `.skillbuilder/.gitignore`, và bộ theo dõi ngân sách/chỉ số vận hành tập trung (`metrics.json`).
  - Bộ quét và làm sạch bí mật (secret redaction) tách biệt qua cổng giao tiếp, cùng trình chạy tiến trình con an toàn (truyền đầu vào qua stdin, lọc biến môi trường theo danh sách cho phép, dừng cả cây tiến trình khi quá giờ).
  - Bộ kiểm chứng thực nghiệm Phase 0 trên `claude -p`, bộ điều hợp chạy `claude -p` trong thư mục làm việc tạm cô lập, phân tích dấu vết kích hoạt (`TriggerTrace`), và bộ cung cấp LLM có cấu trúc kèm thử lại.
  - Bước sinh bộ test độc lập (`test-gen`) đọc từ nguồn thô hoặc bản sao skill, và bộ máy đánh giá định lượng (`eval`) chạy ma trận `with-skill` / `no-skill` kèm baseline cache theo từng phiên chạy, chấm điểm so cặp duy nhất một đường qua bộ cung cấp LLM, và tuân thủ đủ 5 quy tắc của CUJ 5.
- **Out of scope**:
  - Đọc/ingest tài liệu cục bộ (Markdown, codebase, DOCX, PDF), chia đoạn văn bản (`chunker`) và nguồn ngoài qua MCP (`AgentMcpSource`) — thuộc `build-and-mcp`.
  - Vòng lặp soạn và tối ưu skill (`design`, `optimize`, `package`, `SkillCreatorAuthor`, `OptimizeController`, `agentskills-validator`, `SKILL_DESIGN.md`, `PipelineOrchestrator`, `ImpactConfirmer`) — thuộc `build-and-mcp`.
  - Kho phân phối GitHub/GHES (`GitHubRegistryAdapter`, `publish`, `rollback`, `list`, `inspect`) và giao diện CLI/TUI (`commander`, `dashboard`, ánh xạ mã thoát) — thuộc `registry-and-cli`.
  - Các hạng mục ngoài phạm vi V1: `userTestCommand`, `fixtures`, baseline cache dùng chung nhiều phiên chạy, Docker sandbox, CI eval gate, GitHub Copilot, Web UI.
- **Adjacent expectations**:
  - `build-and-mcp` sẽ tiêu thụ trực tiếp các cổng giao tiếp, schema dữ liệu, `SkillBuilderError`, `StateStore`, `BudgetTracker`, `SecretScanner`, bộ điều hợp Claude CLI, bộ cung cấp LLM, `test-gen` và `eval` do `core-and-eval` xuất ra.
  - `registry-and-cli` sẽ tiêu thụ `SkillBuilderError`, cấu hình, `StateStore`, cổng `SkillRegistry`, và cấu trúc `EvalReport` / `RunManifest` để ánh xạ mã thoát CLI, hiển thị trạng thái và mở Pull Request phát hành.

## Requirements

### Requirement 1: Khởi tạo gói phần mềm và cưỡng chế ranh giới kiến trúc
**Objective:** As a kỹ sư phát triển `SkillBuilderAgent`, I want một cấu trúc gói phần mềm thống nhất có ranh giới phụ thuộc được kiểm tra tự động, so that tầng lõi luôn tách biệt khỏi hạ tầng và có thể tái sử dụng cho cả CLI lẫn V2 Web UI.

#### Acceptance Criteria
1. The SkillBuilderAgent package shall hỗ trợ môi trường chạy Node.js phiên bản từ 22 trở lên theo chuẩn mô-đun ESM và xuất công khai ba điểm vào riêng biệt gồm tầng lõi (`skillbuilder/core`), tầng bộ điều hợp (`skillbuilder/adapters`) và tầng giao diện dòng lệnh (`skillbuilder/cli`).
2. When thực hiện kiểm tra mã nguồn tĩnh, the SkillBuilderAgent build toolchain shall báo lỗi ngay lập tức nếu bất kỳ tệp nào trong tầng lõi nhập (import) trực tiếp từ tầng bộ điều hợp, tầng giao diện dòng lệnh hoặc thư viện hạ tầng bên ngoài.
3. When hệ thống khởi tạo thư mục lưu trữ cục bộ `.skillbuilder/` trong thư mục làm việc của người dùng, the State Store shall tự động tạo tệp `.skillbuilder/.gitignore` chứa quy tắc bỏ qua toàn bộ nội dung (`*`) để ngăn commit nhầm tài liệu nguồn, cache hoặc trace kiểm thử.

### Requirement 2: Cấu hình hệ thống và mô hình lỗi chuẩn hóa
**Objective:** As a Dev/QC vận hành công cụ, I want cấu hình nhất quán không phụ thuộc biến môi trường ẩn và phân loại lỗi rõ ràng, so that hành vi hệ thống luôn dự đoán được và dễ chẩn đoán sự cố.

#### Acceptance Criteria
1. When nạp cấu hình cho một phiên chạy, the Configuration Loader shall hợp nhất giá trị theo đúng thứ tự ưu tiên: tham số ghi đè từ lời gọi lệnh > tệp `skillbuilder.config.json` trong thư mục làm việc > giá trị mặc định, và không đọc lớp biến môi trường `SKILLBUILDER_*`.
2. If tệp cấu hình hoặc tham số ghi đè chứa giá trị sai kiểu dữ liệu, nằm ngoài khoảng hợp lệ hoặc thiếu trường bắt buộc, then the Configuration Loader shall từ chối thực thi với lỗi phân loại cấu hình và nêu rõ khóa cấu hình bị sai.
3. The Configuration Loader shall đặt mặc định tắt khả năng sinh script (`design.allowScriptGeneration = false`) và tắt khả năng chạy script phụ trợ của `skill-creator` (`skillCreator.allowScripts = false`), đồng thời không chấp nhận cấu hình vòng lặp không giới hạn.
4. The Configuration Loader shall không bao giờ đọc bí mật xác thực từ tệp cấu hình và đảm bảo bản chụp cấu hình lưu trong `manifest.json` không chứa bất kỳ chuỗi token hay khóa API nào.
5. The Core Error Model shall biểu diễn mọi lỗi nghiệp vụ, cấu hình, khóa tài nguyên, ngân sách và hạ tầng bằng một kiểu lỗi chuẩn hóa mang mã phân loại (`kind`), không tự gọi thoát tiến trình trong tầng lõi để tầng điều phối và tầng CLI ánh xạ chính xác sang trạng thái phiên chạy và mã thoát (`0`, `1`, `2`, `3`, `4`).

### Requirement 3: Hợp đồng dữ liệu có phiên bản, trạng thái nguyên tử và khóa phiên chạy
**Objective:** As a kỹ sư chạy các phiên đánh giá hoặc xây dựng dài hơi, I want mọi artifact được kiểm định schema, ghi nguyên tử và bảo vệ chống ghi đè đồng thời, so that tiến trình có thể khôi phục an toàn mà không bị hỏng dữ liệu.

#### Acceptance Criteria
1. The Artifact Contract Layer shall gắn trường `schema_version` cố định bằng `"1.0"` cho toàn bộ artifact phiên chạy dưới `.skillbuilder/runs/<run-id>/` và kiểm định hợp lệ trước khi lưu trữ hoặc chuyển sang bước kế tiếp.
2. When khởi tạo một phiên chạy mới, the State Store shall cấp định danh `run-id` có thể sắp xếp theo thời gian (`YYYYMMDD-HHMMSS-<6 ký tự hex>`) và lưu `manifest.json` gồm loại phiên chạy (`kind: "build" | "eval"`), trạng thái hiện tại, bước hiện hành, phiên bản CLI, `gitSha`, `seed`, tên model thực tế và bản chụp cấu hình đã loại bỏ bí mật.
3. When ghi bất kỳ artifact hoặc tệp trạng thái nào vào thư mục phiên chạy, the State Store shall thực hiện ghi nguyên tử (ghi vào tệp tạm cùng thư mục rồi đổi tên thay thế) để không để lại tệp ghi dở khi tiến trình bị ngắt đột ngột.
4. While một phiên chạy đang hoạt động, the State Store shall duy trì tệp khóa `.lock` chứa PID, tên máy và thời điểm khóa; if một tiến trình khác yêu cầu chạy cùng `run-id` khi tiến trình giữ khóa còn sống, then the State Store shall từ chối bằng lỗi xung đột khóa và không ghi đè trạng thái của phiên đang chạy.
5. If tiến trình ghi trong tệp `.lock` không còn tồn tại, then the State Store shall cho phép phiên chạy mới thu hồi khóa và tiếp tục thực thi.
6. When khôi phục (`resume`) một phiên chạy, if `schema_version` trong thư mục phiên chạy khác phiên bản hiện hành hoặc thiếu/hỏng artifact bắt buộc, then the State Store shall từ chối khôi phục với lỗi cấu hình/dữ liệu và chỉ rõ đường dẫn tệp bị lỗi.

### Requirement 4: Kiểm soát ngân sách tập trung và ghi nhận chỉ số vận hành
**Objective:** As a quản lý kỹ thuật hoặc Dev chạy eval trên máy cá nhân, I want hệ thống giám sát chặt giới hạn số lượt gọi, chi phí, token và thời gian tại một điểm duy nhất, so that chi phí và thời gian chạy không bao giờ vượt ngoài kiểm soát.

#### Acceptance Criteria
1. When chuẩn bị thực hiện một lượt gọi agent hoặc LLM, the Budget Tracker shall kiểm tra và giữ chỗ ngân sách theo các trần cấu hình (`maxAgentCalls`, `maxCostUsd`, `maxTokens`, `maxMinutes`), đồng thời bảo lưu đủ ngân sách tối thiểu cho lượt chấm `holdout` cuối cùng trong luồng tối ưu.
2. If một lượt gọi làm vượt bất kỳ trần ngân sách nào hoặc tiến trình nhận lỗi hết hạn mức thuê bao (subscription quota), then the Budget Tracker shall ném lỗi phân loại vượt ngân sách để phiên chạy dừng ở trạng thái `BUDGET_EXCEEDED`.
3. When một lượt gọi agent hoặc LLM hoàn tất, the Budget Tracker shall cộng dồn số token đầu vào/đầu ra, chi phí ước tính (`costUsd`) và độ trễ rồi lưu tập trung vào `metrics.json` thông qua thao tác ghi nguyên tử của `StateStore`, đảm bảo không mất số liệu khi nhiều tác vụ chạy song song.

### Requirement 5: Làm sạch bí mật và thực thi tiến trình con an toàn
**Objective:** As a kỹ sư doanh nghiệp xử lý tài liệu nội bộ, I want mọi bí mật được phát hiện và che trước khi lưu đĩa hoặc gửi đi, và các tiến trình con chạy với môi trường tối thiểu, so that dữ liệu nhạy cảm và khóa xác thực cục bộ không bị rò rỉ.

#### Acceptance Criteria
1. When xử lý văn bản đầu vào, the Secret Redaction Service shall phát hiện và thay thế các chuỗi bí mật đã biết (gồm GitHub PAT, AWS key, private key và các luật riêng cho Notion `secret_`/`ntn_`, Atlassian API token, Backlog API key, Anthropic `sk-ant-`) bằng chuỗi `[REDACTED:<tên luật>]`, đồng thời trả về số lượng chuỗi đã che (`redactedCount`) và danh sách tên luật đã khớp.
2. The Secret Redaction Service shall không che nhầm các chuỗi hash SHA-256, UUID hoặc dữ liệu mã hóa base64 thông thường trong mã nguồn.
3. The SkillBuilderAgent Core shall áp dụng làm sạch bí mật tại các điểm bắt buộc thuộc phạm vi lõi: trước khi ghi nguồn chuẩn hóa, trước khi gửi nội dung lên LLM, trước khi lưu transcript và báo cáo eval, và cung cấp hàm kiểm tra chặn để bước phát hành từ chối khi thư mục skill còn chứa bí mật.
4. When thực thi một tiến trình con bên ngoài, the Process Runner shall truyền prompt đầu vào qua luồng nhập chuẩn (stdin), áp dụng giới hạn dung lượng bộ đệm đầu ra (`maxBufferBytes`), và chỉ cấp các biến môi trường nằm trong danh sách cho phép tường minh (không kế thừa toàn bộ biến môi trường tiến trình cha, loại bỏ các khóa nhạy cảm như `ANTHROPIC_API_KEY`).
5. If tiến trình con vượt quá thời gian chờ (`timeoutMs`), then the Process Runner shall chấm dứt toàn bộ cây tiến trình con trên cả Windows và POSIX và trả về kết quả có cờ `timedOut: true`.

### Requirement 6: Kiểm chứng thực nghiệm Phase 0 và bộ điều hợp chạy Claude CLI
**Objective:** As a kiến trúc sư và lập trình viên `SkillBuilderAgent`, I want kiểm chứng các giả định thực tế của `claude -p` trước khi triển khai sâu và có bộ điều hợp chạy Claude ổn định, so that kết quả kích hoạt skill và gọi LLM có độ tin cậy cao trên máy dev thật.

#### Acceptance Criteria
1. The Phase 0 Verification Harness shall cung cấp bộ kiểm thử độc lập chạy trên `claude -p` để xác minh và ghi nhận: quy tắc nhận biết kích hoạt skill đạt độ khớp ≥ 95% so với nhãn thủ công, hiệu lực chế độ quyền `dontAsk` cùng danh sách `--allowedTools` (gồm cả tool `Skill` và tên từng tool MCP), các cờ cô lập cấu hình cấp user (OQ4) và không lưu phiên, truyền prompt qua stdin, tỷ lệ trả JSON đúng schema ngay lần đầu ≥ 90%, và lưu fixture mẫu đã che bí mật cùng đường dẫn máy.
2. When chạy một lượt kiểm thử skill bằng `claude -p`, the Claude CLI Adapter shall chuẩn bị thư mục làm việc tạm cô lập (`os.tmpdir()/sba-eval-<id>`), sao chép thư mục skill vào `.claude/skills/<name>/` đối với nhánh `with-skill` (không sao chép đối với nhánh `no-skill`), truyền đúng danh sách tool cho phép của từng loại lượt gọi, giữ nguyên phiên đăng nhập người dùng hiện có, và xóa thư mục tạm sau khi lượt chạy kết thúc.
3. When `claude -p` trả luồng sự kiện JSONL, the Trigger Trace Parser shall phân tích và xuất đối tượng `TriggerTrace` chuẩn hóa đường dẫn, xác định kích hoạt skill khi có lời gọi tool `Skill` khớp tên skill hoặc hành vi đọc tệp `<skillDir>/SKILL.md`, đồng thời ghi nhận danh sách tệp trong `references/` đã đọc (`referencesRead`), tệp trong `scripts/` đã chạy (`scriptsRun`), kết quả gọi tool (`toolResults`) và thông số sử dụng (`usage`).
4. If một lượt gọi `claude -p` gặp lỗi hạ tầng tạm thời (như lỗi mạng nhất thời hoặc tiến trình thoát bất thường), then the Claude CLI Adapter shall thử lại có giới hạn trước khi báo lỗi hạ tầng, đồng thời phân biệt rõ lỗi hết hạn mức thuê bao để không nhầm thành lỗi hạ tầng.
5. When gọi LLM yêu cầu đầu ra JSON có cấu trúc (hỗ trợ chỉ định `model` tùy chọn cho bộ chấm), the CLI LLM Provider shall chạy `claude -p` trong thư mục tạm rỗng không cấp bất kỳ tool nào và kiểm định kết quả theo schema; if đầu ra sai schema, then the CLI LLM Provider shall gửi lại kèm thông báo lỗi tối đa 2 lần trước khi báo lỗi dừng.
6. The Prompt Registry shall lưu trữ toàn bộ mẫu prompt hệ thống dưới dạng hằng số trong mã nguồn biên dịch kèm hàm nội suy biến an toàn, đảm bảo gói sau khi build và cài đặt hoạt động đầy đủ mà không cần đọc tệp `.md` rời bên ngoài `dist/`.

### Requirement 7: Sinh bộ test độc lập từ nguồn thô (`test-gen`)
**Objective:** As a QC/Dev, I want hệ thống tự động sinh bộ test đánh giá skill độc lập khỏi quá trình soạn skill, so that bộ test phát hiện được thiếu sót thực sự thay vì chỉ kiểm tra độ tự nhất quán.

#### Acceptance Criteria
1. When thực thi bước `test-gen` cho phiên chạy `build`, the Test Generator shall đọc trực tiếp các tệp nguồn thô đã làm sạch (`01-sources/*.md`) và không sử dụng kết quả phân tích trung gian hay thư mục skill đã soạn làm đầu vào.
2. When thực thi bước `test-gen` cho phiên chạy `eval` một skill viết tay không có `--suite`, the Test Generator shall đọc nội dung từ bản sao của skill nằm trong thư mục phiên chạy (`runs/<run-id>/skill/`).
3. The Test Generator shall sinh bộ test gồm đầy đủ ba loại case: `trigger-positive`, `trigger-negative` và `quality` (mọi case `quality` bắt buộc có trường `rubric`), gắn `origin: "generated"` và lưu thành `04-eval.suite.yaml` hợp lệ theo schema phiên bản `"1.0"`.
4. Where phiên chạy thuộc loại `build`, the Test Generator shall phân chia mỗi loại case thành hai tập `optimization` và `holdout` bằng bộ sinh số ngẫu nhiên có seed cố định theo công thức `holdoutCount = max(1, floor(n * holdoutRatio))` (mặc định nghiêng về `holdout`, khoảng 10 case `optimization` và 22 case `holdout`), đảm bảo mỗi tập có ít nhất 1 case cho mỗi loại và mọi case do người dùng bổ sung (`origin: "user"`) luôn nằm trong tập `holdout`.

### Requirement 8: Bộ máy đánh giá định lượng, chấm điểm so cặp và quy tắc CUJ 5 (`eval`)
**Objective:** As a Dev/QC đánh giá một skill viết tay hoặc skill mới tạo, I want đo lường khách quan độ chính xác kích hoạt và mức cải thiện chất lượng đầu ra so với không dùng skill, so that tôi ra quyết định đạt/không đạt dựa trên số liệu tin cậy.

#### Acceptance Criteria
1. When đánh giá một tập case, the Evaluation Engine shall chạy ma trận so sánh `with-skill` và `no-skill` với giới hạn song song (`concurrency`) và số lần lặp lẻ (`repeats`, mặc định là số lẻ ≥ 1), quyết định trạng thái kích hoạt của từng case theo đa số để không xảy ra hòa, và bỏ qua nhánh `no-skill` đối với các case chỉ đo kích hoạt (`trigger-*`) khi không cần so sánh chất lượng.
2. While chạy đánh giá trong một phiên chạy, the Evaluation Engine shall sử dụng baseline cache cho nhánh `no-skill` giới hạn bên trong thư mục phiên chạy `.skillbuilder/runs/<run-id>/` gắn với tên model thực tế; when `resume` với tên model khác, the Evaluation Engine shall vô hiệu hóa cache cũ và chạy lại nhánh baseline.
3. When chấm điểm một case `quality`, the Pairwise Judge shall sử dụng duy nhất một đường chấm điểm qua `LlmProvider` (tùy chọn `runner.judgeModel`), xáo trộn ngẫu nhiên thứ tự câu trả lời `with-skill` và `no-skill` theo seed cố định, đối chiếu `rubric` và trả về kết quả `{ winner: "A" | "B" | "tie"; reason }` (thắng = 1, hòa = 0.5, thua = 0); if nhánh `with-skill` bị quá giờ (`timedOut`), then the Evaluation Engine shall tính case đó là thua (`0`).
4. When tổng hợp kết quả đánh giá, the Unified Scorer shall tính `triggerPrecision` (trả về `0` nếu tổng số lần kích hoạt bằng `0`), `triggerRecall`, `triggerF1`, `qualityWinRate`, điểm tổng hợp `score = 0.5 * triggerF1 + 0.5 * qualityWinRate`, kiểm tra điều kiện đạt (`score >= passThreshold` và `qualityWinRate >= qualityFloor`), thống kê riêng kết quả của các case do người viết (`origin: "user"`), gắn cờ `onlyGeneratedTests`, và lưu chi tiết từng case (`cases[]`) vào `eval.report.json` cùng `trigger-trace.json` và `transcripts/*.jsonl` đã làm sạch bí mật.
5. If bộ test thiếu ít nhất 1 case `trigger-positive` hoặc 1 case `trigger-negative`, then the Evaluation Stage shall dừng với lỗi cấu hình; if số case lỗi hạ tầng vượt đồng thời ngưỡng phần trăm (> 10%) và ngưỡng số lượng tuyệt đối tối thiểu, then the Evaluation Stage shall dừng phiên chạy với lỗi hạ tầng.
6. When thực thi luồng CUJ 5 (`eval <skill-dir>`), the Evaluation Stage shall thực hiện đầy đủ năm quy tắc: ghi `kind: "eval"` trong `manifest.json`; sao chép thư mục skill vào `runs/<run-id>/skill/` và không bao giờ sửa đổi thư mục skill gốc; chấm toàn bộ case trong bộ test một lần không chia tập; không bao giờ chạy tối ưu hoặc đóng gói kể cả khi `resume`; và giữ nguyên bản sao skill cùng báo cáo trong thư mục phiên chạy để bước phát hành về sau có thể sử dụng trực tiếp.
