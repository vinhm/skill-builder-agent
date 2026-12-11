---
depends_on: [requirements.md, design.md]
---
# Kế hoạch Hiện thực: `build-and-mcp`

- [ ] 1. Tầng nạp tài liệu cục bộ và cắt ngân sách ngữ cảnh
- [ ] 1.1 (P) Xây dựng tiện ích ước lượng token đa ngôn ngữ và cắt ngữ cảnh theo tiêu đề Markdown
  - Hiện thực ước lượng token bảo thủ phân biệt ký tự ASCII và ký tự ngoài ASCII (tiếng Việt, tiếng Nhật), trừ khoảng đệm cho prompt hệ thống trước khi áp trần tổng.
  - Hiện thực cắt nội dung theo ranh giới tiêu đề Markdown (hoặc ranh giới đoạn văn khi tệp không có tiêu đề) theo trần từng nguồn và trần tổng, giữ nguyên thứ tự nguồn đầu vào và ghi nhận phần bị cắt hoặc loại bỏ vào `droppedItems`.
  - Hoàn thành quan sát được: các tệp nguồn lớn và đa ngôn ngữ được cắt đúng ngưỡng token mà không phá vỡ cấu trúc tiêu đề, trả về danh sách nguồn hợp lệ cùng `droppedItems` chính xác.
  - _Boundary: src/core/utils/chunker.ts_
  - _Requirements: 1.4_

- [ ] 1.2 (P) Xây dựng bộ kết nối nguồn cục bộ hỗ trợ Markdown, codebase, DOCX giữ bảng và text PDF
  - Hiện thực quét tệp và thư mục cục bộ tôn trọng `.gitignore`, lọc bỏ tệp nhị phân, giữ mỗi tệp hợp lệ thành một mục nguồn độc lập và sinh thêm mục tóm tắt cây thư mục cho nguồn dạng thư mục mã nguồn.
  - Hiện thực chuyển đổi tài liệu DOCX sang Markdown GFM giữ nguyên cấu trúc bảng (tự chuẩn hóa hàng đầu tiên thành tiêu đề bảng khi bảng gốc không có hàng tiêu đề) kèm khai báo kiểu TypeScript cần thiết.
  - Hiện thực trích xuất văn bản từ PDF có lớp chữ; tự động bỏ qua tệp PDF ảnh scan không có chữ, ghi lý do vào `droppedItems` mà không làm gián đoạn các nguồn khác.
  - Hoàn thành quan sát được: bộ kết nối xử lý đầy đủ Markdown, thư mục mã nguồn, DOCX có bảng và PDF có/không có lớp chữ, trả về `IngestResult` khớp hợp đồng cổng kết nối.
  - _Boundary: src/adapters/ingest/local-file-connector.ts, src/adapters/ingest/turndown-plugin-gfm.d.ts_
  - _Requirements: 1.1, 1.2, 1.3_

- [ ] 1.3 Xây dựng giai đoạn nạp nguồn kết hợp làm sạch bí mật, cắt ngữ cảnh và lưu nguyên tử
  - Chọn đúng bộ kết nối nguồn cho từng URI đầu vào (báo lỗi cấu hình nếu không có bộ kết nối phù hợp), cho toàn bộ nội dung đi qua dịch vụ làm sạch bí mật trước khi cắt ngân sách token.
  - Lưu từng tệp nguồn đã chuẩn hóa vào `01-sources/*.md` và bản tổng hợp `01-sources.bundle.json` (kèm `droppedItems` và `provenance`) bằng thao tác ghi nguyên tử.
  - Dừng phiên chạy với lỗi dữ liệu khi toàn bộ nguồn bị loại bỏ không còn nội dung hợp lệ.
  - Hoàn thành quan sát được: chạy giai đoạn `ingest` tạo ra thư mục `01-sources/` sạch bí mật và `01-sources.bundle.json` hợp lệ schema `"1.0"`, hoặc ném lỗi rõ ràng khi không còn nguồn nào.
  - _Boundary: src/core/stages/ingest.ts_
  - _Depends: 1.1_
  - _Requirements: 1.4, 1.5, 6.6_

- [ ] 2. Kiểm định chuẩn `agentskills.io`, tài liệu thiết kế tất định và đóng gói
- [ ] 2.1 (P) Xây dựng bộ kiểm định chuẩn `agentskills.io` phân mức lỗi và cảnh báo
  - Hiện thực đầy đủ bảng luật kiểm định: báo mức `error` khi thiếu `SKILL.md`, YAML frontmatter lỗi, tên sai định dạng lowercase/gạch ngang hoặc dài hơn 64 ký tự hoặc không khớp tên thư mục, thiếu `description`, chứa `allowed-tools` khi cờ cấm được bật, hoặc phát hiện bí mật qua dịch vụ làm sạch bí mật.
  - Báo mức `warning` khi phần thân `SKILL.md` vượt quá 500 dòng mà không chặn kết quả kiểm định đạt.
  - Hoàn thành quan sát được: hàm kiểm định trả về danh sách vấn đề phân tách rõ `error`/`warning` và trạng thái `ok` phản ánh chính xác tính hợp lệ của thư mục skill.
  - _Boundary: src/core/package/agentskills-validator.ts_
  - _Requirements: 2.3, 4.1_

- [ ] 2.2 (P) Xây dựng bộ sinh `SKILL_DESIGN.md` tất định từ cấu trúc thư mục skill
  - Phân tích frontmatter `SKILL.md`, cây tệp thực tế (`references/`, `scripts/`, `assets/`) và các tham chiếu trong thân `SKILL.md` theo cả liên kết Markdown lẫn tên tệp trần.
  - Sinh hoàn toàn tất định bằng mã (không gọi LLM) tài liệu `SKILL_DESIGN.md` gồm sơ đồ Mermaid 3 pha (`Discovery`, `Activation`, `Execution`) và bảng phân loại vai trò cùng thời điểm nạp từng tệp.
  - Hoàn thành quan sát được: gọi bộ sinh nhiều lần trên cùng một thư mục skill tạo ra nội dung Markdown giống hệt nhau từng byte, liệt kê đúng toàn bộ tệp được tham chiếu và chưa tham chiếu.
  - _Boundary: src/core/package/skill-design-doc.ts_
  - _Requirements: 4.2_

- [ ] 2.3 Xây dựng giai đoạn đóng gói kiểm định, xuất `SKILL_DESIGN.md` và sao chép an toàn vào `.claude/skills/`
  - Chạy lại bộ kiểm định chuẩn `agentskills.io` trên bản skill đạt chuẩn, sinh và lưu `SKILL_DESIGN.md` vào thư mục phiên chạy `.skillbuilder/runs/<run-id>/SKILL_DESIGN.md` (không đặt vào bên trong thư mục skill phát hành và không tạo `07-package.manifest.json`).
  - Sao chép thư mục skill vào `.claude/skills/<name>/` theo thư mục làm việc hiện tại; nếu đích đã tồn tại và không bật cờ ghi đè, giữ nguyên thư mục hiện có và trả về đường dẫn bản trong phiên chạy kèm lý do bỏ qua.
  - Hoàn thành quan sát được: giai đoạn `package` tạo `runs/<run-id>/SKILL_DESIGN.md` và xuất hoặc bảo vệ `.claude/skills/<name>/` đúng theo cờ `force`.
  - _Boundary: src/core/stages/package.ts_
  - _Depends: 2.1, 2.2_
  - _Requirements: 4.3, 4.4, 4.5_

- [ ] 3. Soạn thảo skill (`design`) và vòng lặp tối ưu hóa chống overfit (`optimize`)
- [ ] 3.1 (P) Xây dựng bộ soạn skill dùng bản ghim `skill-creator` kèm chế độ tắt script mặc định và dự phòng
  - Sao chép duy nhất một bản ghim `skill-creator` vào thư mục làm việc tạm cho mỗi lượt soạn/sửa (không dùng bản cài cấp người dùng), ghi nhận phiên bản bản ghim và giữ mặc định tắt chạy/sinh script (`allowScripts: false`, `allowScriptGeneration: false`).
  - Hỗ trợ chế độ dự phòng tự động chuyển sang mẫu prompt nội bộ khi kiểm chứng Phase 0 hoặc môi trường cho thấy `skill-creator` không tương thích chế độ dòng lệnh không tương tác.
  - Hỗ trợ tính unified diff giữa bản skill trước và sau trong thao tác sửa (`revise`) và truyền cờ chặn đường dẫn `.skillbuilder/**` nếu CLI hỗ trợ.
  - Hoàn thành quan sát được: bộ soạn skill đáp ứng trọn vẹn cổng `SkillAuthor` cho cả chế độ bản ghim lẫn dự phòng, không cấp quyền shell khi `allowScripts` tắt.
  - _Boundary: src/adapters/authoring/skill-creator-author.ts, assets/skill-creator/.gitkeep_
  - _Requirements: 2.2, 2.3, 2.4, 3.2_

- [ ] 3.2 Xây dựng giai đoạn `design` đọc trực tiếp nguồn đã chuẩn hóa và kiểm định bản skill khởi đầu
  - Gộp phân tích vào `design` bằng cách đọc trực tiếp `01-sources/*.md` vào thư mục làm việc tạm cô lập (không tạo `02-analysis.ir.json` hay `03-design.spec.json`).
  - Giữ chỗ và ghi nhận mức sử dụng qua `BudgetTracker`, gọi `SkillAuthor.draft`, kiểm định kết quả với cờ cấm `allowed-tools`, cập nhật phiên bản `skill-creator` vào `manifest.json` và sao chép bản khởi đầu hợp lệ vào `runs/<run-id>/skill/`.
  - Hoàn thành quan sát được: giai đoạn `design` xuất bản skill khởi đầu vượt qua bộ kiểm định tại `runs/<run-id>/skill/` và cập nhật đủ thông số sử dụng trong `metrics.json`.
  - _Boundary: src/core/stages/design.ts_
  - _Depends: 2.1_
  - _Requirements: 2.1, 2.2, 2.5_

- [ ] 3.3 Xây dựng bộ điều khiển vòng lặp tối ưu chống overfit, kiểm soát diff và chấm `holdout` một lần
  - Đánh giá vòng 0 (`iterations/iter-00/`) trên tập `optimization`, đặt mức dự phòng ngân sách cho lượt chấm `holdout` trong `BudgetTracker` và lưu đầy đủ bản sao thư mục skill (`iterations/iter-NN/skill/`) ở mọi vòng.
  - Chuẩn bị thư mục làm việc tạm cho bộ sửa chỉ chứa bản sao skill hiện tại và dấu vết lỗi tập `optimization` (không đưa tệp `04-eval.suite.yaml`), áp cơ chế lọc diff loại bỏ mọi sửa đổi ngoài `SKILL.md`/`references/` (đặc biệt `scripts/` và `allowed-tools`) kèm cảnh báo.
  - Áp đủ 4 điều kiện dừng (đạt `passThreshold` và sàn chất lượng, hết `maxIterations`, đi ngang theo `plateauWindow`/`minDelta`, hoặc chạm trần ngân sách), chọn vòng tốt nhất theo điểm `optimization`, cập nhật `runs/<run-id>/skill/` và chấm `holdout` đúng 1 lần duy nhất vào `holdout.report.json`.
  - Ghi `optimize.history.json` (kèm `holdoutEvalCount` và điểm trước đó); nếu `holdout` không đạt, sinh `optimize-report.md` nhóm các case thất bại theo loại.
  - Hoàn thành quan sát được: vòng lặp tối ưu dừng đúng điều kiện, chỉ gọi chấm `holdout` duy nhất 1 lần trên vòng tốt nhất, bảo toàn thư mục từng vòng và sinh báo cáo lỗi khi `FAILED`.
  - _Boundary: src/core/stages/optimize.ts_
  - _Depends: 2.1_
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

- [ ] 4. Điều phối pipeline 6 giai đoạn, xác nhận tác động một lần, HITL và `resume`
- [ ] 4.1 Xây dựng bộ điều phối pipeline 6 giai đoạn cho `build`, `eval` và `resume` với `ImpactConfirmer` thống nhất
  - Điều phối tuần tự 6 giai đoạn (`ingest → design → test-gen → eval → optimize → package`), cập nhật `manifest.json` sau từng bước và phát đầy đủ các sự kiện tiến trình `PipelineEvent`.
  - Dựng `ImpactSummary` tổng hợp toàn bộ tool của phiên chạy và gọi `ImpactConfirmer.confirm()` duy nhất 1 lần ở đầu lệnh; dừng ngay `ABORTED` không gọi agent nếu bị từ chối; chỉ gọi lại trước `eval` nếu skill sinh ra có `scripts/` và không cho phép cờ tự động đồng ý bỏ qua xác nhận đối với script do AI sinh.
  - Hỗ trợ điểm dừng `PAUSED_HITL` sau `test-gen` khi bật `hitlReview`, và hỗ trợ `resume` trên `PAUSED_HITL`, `FAILED`, `BUDGET_EXCEEDED`, `ABORTED` (khi artifact bước 1–4 hợp lệ) bằng cách chuyển `iterations/` sang `iterations.prev-<n>/`, đặt lại ngân sách/bộ đếm vòng và chạy từ bản `runs/<run-id>/skill/` tốt nhất hiện có (tuyệt đối không chạy `optimize`/`package` cho phiên chạy `kind: "eval"`).
  - Bắt mọi `SkillBuilderError`, bảo vệ khóa `.lock` không ghi đè `manifest.json` khi gặp `LOCK_CONFLICT`, ánh xạ đúng `ErrorKind` sang `RunState` và trả `RunResult` mà không gọi `process.exit()`.
  - Hoàn thành quan sát được: `PipelineOrchestrator` thực thi trọn vẹn cả 3 phương thức `runBuild`, `runEval`, `runResume` theo đúng bảng trạng thái và quy tắc xác nhận tác động.
  - _Boundary: src/core/pipeline/orchestrator.ts_
  - _Depends: 1.3, 2.3, 3.2, 3.3_
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_

- [ ] 5. Lát cắt nguồn ngoài qua MCP có cổng kiểm chứng Phase 0 và xuất công khai
- [ ] 5.1 (P) Xây dựng bộ kết nối nguồn MCP với cổng Phase 0, danh sách tool đọc tường minh và trích xuất `toolResults`
  - Hiện thực kiểm soát cổng Phase 0: khi cờ xác nhận lọc từng tool MCP chưa bật, báo không khả dụng ở `preflight()` và từ chối URI `mcp:*` bằng lỗi cấu hình hướng dẫn xuất Markdown cục bộ mà không ảnh hưởng luồng cục bộ.
  - Hiện thực phân tích `mcp:<server>:<ref>` (tách ở dấu `:` đầu tiên sau `mcp:` để giữ nguyên URL), xác thực `<ref>` chỉ nhận URL `http(s)://` hoặc mã định danh không khoảng trắng, và bắt buộc `mcp.allowedReadTools[server]` có ít nhất 1 tool đọc tường minh (tuyệt đối cấm wildcard `mcp__<server>`).
  - Gọi `AgentRunnerAdapter` trong thư mục tạm rỗng, dựng nội dung nguồn từ toàn bộ `toolResults` thành công (bỏ qua `finalText`), ghi đầy đủ `provenance.calls`, báo lỗi nếu không có kết quả tool nào, và gắn ghi chú giới hạn làm sạch bí mật sau lượt gọi đầu tiên.
  - Hoàn thành quan sát được: `AgentMcpSource` vượt qua mọi kiểm tra an toàn quyền đọc và cổng Phase 0, chuyển đổi `toolResults` thành `IngestResult` hợp lệ hoặc từ chối sạch khi cấu hình/cổng không đạt.
  - _Boundary: src/adapters/ingest/agent-mcp-source.ts_
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_

- [ ] 5.2 Cập nhật điểm xuất công khai cho toàn bộ thành phần mới của `build-and-mcp`
  - Bổ sung re-export các module mới của `build-and-mcp` trong `src/core/index.ts` và `src/adapters/index.ts`, giữ nguyên toàn bộ các biểu tượng đã xuất từ `core-and-eval`.
  - Hoàn thành quan sát được: `npm run build` và `npm run typecheck` thành công, các biểu tượng mới có thể được import từ `skillbuilder/core` và `skillbuilder/adapters` mà không vi phạm ranh giới ESLint.
  - _Boundary: src/core/index.ts, src/adapters/index.ts_
  - _Depends: 1.2, 3.1, 4.1, 5.1_
  - _Requirements: 1.1, 2.1, 3.1, 4.1, 5.1, 6.1_

- [ ] 6. Kiểm thử đơn vị và kiểm thử tích hợp đầu-cuối cho luồng `build`, `resume` và MCP
- [ ] 6.1 (P) Xây dựng bộ kiểm thử đơn vị phủ toàn bộ thành phần lõi và adapter của `build-and-mcp`
  - Viết unit test kiểm chứng `ContextChunker`, `IngestStage`, `LocalFileConnector`, `DesignStage`, `SkillCreatorAuthor`, `AgentSkillsValidator`, `SkillDesignDocGenerator`, `PackageStage`, `OptimizeController`, `PipelineOrchestrator` và `AgentMcpSource` với adapter giả và đầy đủ tình huống biên.
  - Hoàn thành quan sát được: toàn bộ bộ kiểm thử đơn vị mới chạy xanh 100% qua `npm run test:unit` và duy trì ngưỡng phủ nhánh ≥ 85% cho `src/core/**`.
  - _Boundary: tests/unit/chunker.test.ts, tests/unit/ingest-stage.test.ts, tests/unit/local-file-connector.test.ts, tests/unit/design-stage.test.ts, tests/unit/skill-creator-author.test.ts, tests/unit/validator.test.ts, tests/unit/skill-design-doc.test.ts, tests/unit/package-stage.test.ts, tests/unit/optimize.test.ts, tests/unit/orchestrator.test.ts, tests/unit/agent-mcp-source.test.ts_
  - _Depends: 5.2_
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 4.1, 4.2, 4.3, 4.4, 4.5, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_

- [ ] 6.2 (P) Xây dựng kiểm thử tích hợp đầu-cuối cho pipeline 6 giai đoạn, HITL, `resume` và `AgentMcpSource`
  - Chuẩn bị fixture nguồn cục bộ (Markdown, DOCX có bảng, PDF có chữ, PDF ảnh scan) và fixture JSONL nguồn MCP; chạy trọn vẹn 6 giai đoạn `build` với adapter giả.
  - Xác minh toàn bộ luồng: `PAUSED_HITL` → `resume` từ `runs/<run-id>/skill/` kèm `iterations.prev-<n>/`, phục hồi `ABORTED`, không ghi đè `.claude/skills/<name>/` khi thiếu `force`, sinh `SKILL_DESIGN.md` tất định, và luồng `AgentMcpSource` khi bật/tắt cổng Phase 0.
  - Hoàn thành quan sát được: bộ kiểm thử tích hợp đầu-cuối chạy xanh qua `npm run test:integration` không cần gọi CLI thật hay mạng ngoài.
  - _Boundary: tests/integration/build-pipeline-e2e.test.ts, tests/fixtures/sources/.gitkeep, tests/fixtures/mcp-source/.gitkeep_
  - _Depends: 5.2_
  - _Requirements: 1.1, 1.4, 2.1, 3.1, 3.5, 4.2, 4.4, 5.1, 5.4, 5.5, 6.1, 6.5_
