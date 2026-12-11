# Stage 9: Kiểm tra mức sẵn sàng hiện thực — `SkillBuilderAgent`

*   **Tài liệu được review:** `docs/designs/skill-builder-agent.md`, chỉ phần "## Detailed Implementation Plan" (dòng 296–462). Dòng 1–295 chỉ đọc làm nền.
*   **Reviewer (chạy song song, mỗi reviewer một lượt):**
    *   Reviewer mức sẵn sàng hiện thực (`egm-implementation-readiness`), chuẩn `implementation-readiness-standard` — mã nguồn **SS**
    *   Reviewer đối chiếu kỹ thuật và thư viện (`egm-codebase-details`), chuẩn `implementation-readiness-standard` — mã nguồn **KT**
    *   Reviewer văn phong (`egm-style`), không có chuẩn riêng — mã nguồn **VP**
*   **Ngữ cảnh nền:** `concepts_brief.md` và 4 file trong `goldfish_context/`.
*   **Ngày:** 2026-12-11
*   **Kết luận:** **Chưa sẵn sàng để hiện thực.**

| Reviewer | Chặn | Lớn | Nhỏ |
| :--- | ---: | ---: | ---: |
| Sẵn sàng hiện thực (SS) | 12 | 18 | 4 |
| Đối chiếu kỹ thuật (KT) | 5 | 24 | 5 |
| Văn phong (VP) | 1 | 15 | 16 |
| **Sau khi gộp trùng** | **12** | **21** | **8** |

Kế hoạch có danh sách file và thứ tự phụ thuộc hợp lý. Nhưng nó vi phạm quy tắc "người code không phải tự quyết" của chuẩn ở mọi đường chính: cách gọi LLM, cách nhận biết skill được kích hoạt, runner trên CI, cách cô lập, sandbox, ánh xạ MCP, nơi lưu bộ test, quy tắc version và tag. Kế hoạch cũng không chia phase có điểm kiểm tra.

Chưa có mã nguồn, nên không có lỗi loại "tài liệu nói khác code". Reviewer KT kiểm tra các khẳng định về thư viện, CLI, cấu hình và bố cục file. Những điểm không xác nhận được từ file được cung cấp ghi **(cần xác minh)**; ghi **(cần xác minh – tin cậy cao)** là reviewer khá chắc nhưng không có nguồn trong ngữ cảnh.

**So với báo cáo Stage 9 lần trước** (`implementation_readiness_report.prev.md`): cả 6 lỗi chặn của lần đó đều xuất hiện lại ở đây — thiếu adapter `LlmProvider` (H9-1); `NodeNext` + JSX + thiếu `@types/*` (H9-15); clean-room đổi `HOME` và `dontAsk` (H9-4, H9-7); Docker `--read-only` thiếu `--tmpfs` (H9-22); cú pháp URI MCP (H9-8); `fast-glob` không đọc `.gitignore` và thiếu module stage (H9-30, H9-2). Tài liệu chưa được sửa theo lần review đó.

Mức độ: 🔴 Chặn · 🟡 Lớn · 🟢 Nhỏ.

--------------------------------------------------------------------------------

## 🔴 Lỗi chặn

### H9-1. Không có adapter nào hiện thực `LlmProvider`; không chọn SDK, model, prompt

*   **Nguồn:** SS-B1, KT-B1, VP-B1 (một phần), VP-M4
*   **Mục:** "#### 4. `src/core/ports/interfaces.ts` (Create)"; "#### 7. …"; "#### 1. `package.json`, …"
*   **Trích:** "`LlmProvider`: `generateStructured<T>(prompt, schema): Promise<T>`."; "`analyze.ts`: Tiêu thụ `NormalizedSourceBundle` (thuần túy, không gọi mạng)"
*   **Vấn đề:** `analyze`, `design`, `test-gen`, bộ sửa trong `optimize` và bước LLM chấm điểm đều cần LLM. Mục 10–15 không có file hiện thực port này; dependency không có `@anthropic-ai/sdk`, `openai` hay `@anthropic-ai/claude-agent-sdk`. Không có model mặc định, nguồn key ở local (khi người dùng chỉ đăng nhập OAuth của CLI), cách hỗ trợ "custom LLM base URL" mà NFR yêu cầu, file prompt hay schema đầu ra cho từng bước. Cách đổi Zod sang JSON Schema phụ thuộc phiên bản Zod (v4 có `z.toJSONSchema()`, v3 cần `zod-to-json-schema`), mà Zod chưa được ghim. "không gọi mạng" mâu thuẫn với việc trích flows/rules bằng LLM.
*   **Hướng xử lý:** Thêm file adapter cụ thể (ví dụ `src/adapters/llm/…`), chốt SDK + phiên bản + model + nguồn key cho local và CI, liệt kê file prompt và schema Zod đầu ra từng bước. Sửa câu thành "chỉ gọi LLM qua `LlmProvider` được tiêm vào".

### H9-2. Thiếu file cho 4/8 bước pipeline; lệnh `import` chưa có logic; danh sách file tự nhận là "toàn bộ"

*   **Nguồn:** SS-B2, VP-B1, VP-M15, KT-M24 (một phần)
*   **Mục:** "## Detailed Implementation Plan" (đoạn mở đầu); "#### 6."; "#### 7."; "#### 8."; "#### 16."; "#### 18."
*   **Trích:** "Toàn bộ các file cần tạo được liệt kê dưới đây theo đúng thứ tự phụ thuộc"; "`orchestrator.ts`: Điều phối tuần tự 8 bước (`ingest → analyze → design → test-gen → eval → optimize → package → registry`)"
*   **Vấn đề:** Chỉ có `analyze.ts`, `design.ts`, `test-gen.ts`, `optimize.ts`. Không có file cho `ingest` (chọn connector, gọi `redactSecrets`/`budgetSources`, ghi `01-sources.*`), `eval` (ghi `iterations/iter-NN/*`), `package` (validator, version, `07-package.manifest.json`), `registry`. Không rõ `build` có chạy bước `registry` không; e2e ở mục 18 chỉ chạy 7 bước. `import.ts` chỉ ghi "Gọi `PipelineOrchestrator`". Không có file hay workflow tạo tag sau merge.
*   **Hướng xử lý:** Thêm `src/core/stages/ingest.ts`, `eval.ts`, `package.ts`, `registry.ts` (hoặc nói rõ phần này nằm trong `orchestrator.ts`) kèm đầu vào/đầu ra. Chốt `build` dừng ở bước nào. Bỏ chữ "Toàn bộ" hoặc bổ sung đủ.

### H9-3. Schema artifact và kiểu của port chỉ có tên trường

*   **Nguồn:** SS-B3, SS-B4, SS-N2, KT-M14, VP-M3, VP-N12
*   **Mục:** "#### 3. `src/core/schemas/artifacts.ts` (Create)"; "#### 4."; "#### 9."; "#### 18."
*   **Trích:** "`EvalSuiteSchema` (`optimizationCases`, `holdoutCases`, `negativeTriggers`, `unitTests`, `lockedByHuman: boolean`)."; "`RegistryIndexSchema` (`skills-registry.json`)"; "Kiểm tra Zod schema cho toàn bộ 8 artifact"
*   **Vấn đề:** Không có kiểu, trường bắt buộc/tùy chọn, cấu trúc lồng nhau. `NormalizedSourceItem` dùng ở mục 4 nhưng không định nghĩa. `RegistryIndexSchema` và `TriggerTraceSchema` không có trường nào. `EvalSuite` là file người dùng sửa tay (CUJ 2) nhưng không có định dạng một test case. `negativeTriggers` thuộc tập nào? Thuật toán `checksums`? Chưa có các kiểu `RunnerInput`, `RunnerOutput`, `SandboxPolicy`, `ExecResult`, `PreflightStatus`, `TargetPackageResult`, kiểu trả về của `fetchIndex`/`publishViaPr`/`rollbackViaPr`. Chữ ký `runSuite` không chọn được tập (optimization/holdout) hay nhánh (có/không skill), và thiếu tham số `ExecutionRuntime`. Mục 9 gọi sự kiện tiến trình là "hợp đồng ổn định" nhưng không có danh sách sự kiện. Mục 3 có 10 schema, mục 18 nói "8 artifact".
*   **Hướng xử lý:** Viết đủ Zod schema hoặc bảng trường/kiểu/ràng buộc, kèm YAML mẫu cho `04-eval.suite.yaml` và JSON mẫu cho `skills-registry.json`. Viết đủ chữ ký TypeScript, class lỗi, danh sách sự kiện và payload. Liệt kê đúng tên schema cần test.

### H9-4. Chưa có quy tắc nhận biết "skill đã được kích hoạt" — chỉ số chính không tính được

*   **Nguồn:** SS-B5, KT-M8, KT-M9
*   **Mục:** "#### 12. `src/adapters/runners/clean-room.ts`, `claude-cli-adapter.ts`, `copilot-cli-adapter.ts`, `headless-api-adapter.ts` (Create)"
*   **Trích:** "`claude -p ... --output-format stream-json --verbose --permission-mode dontAsk`, parse stream JSONL trích xuất `TriggerTrace` và token usage."; "`copilot -p ... --output-format=json --allow-all-tools`"
*   **Vấn đề:** Không nói sự kiện nào trong output của `claude`/`copilot` được tính là "kích hoạt skill" hay "đọc file `references/`"; không có ví dụ đầu vào/đầu ra. Bài Anthropic tả việc kích hoạt bằng "invoking a Bash tool to read the contents of `pdf/SKILL.md`", nên cần cả luật theo `tool_use` tên `Skill` lẫn luật theo lệnh đọc `SKILL.md`. `dontAsk` tự từ chối tool chưa được cho phép trước (cần xác minh); với HOME sạch không có luật allow nào, nên Bash chạy `scripts/` bị từ chối — cần `--allowedTools` cụ thể. Chưa xác nhận `copilot --output-format=json` có xuất sự kiện gọi tool (cần xác minh). Prompt qua argv bị giới hạn độ dài trên Windows.
*   **Hướng xử lý:** Bảng ánh xạ sự kiện → `TriggerTrace` cho từng runner, kèm fixture JSONL mẫu dùng trong test. Ghi phiên bản `copilot` tối thiểu mà `doctor` kiểm tra và cách dự phòng (ví dụ đọc log qua `--log-dir`). Event `result` có `usage`/`total_cost_usd` (cần xác minh) dùng được cho `maxCostUsd`.

### H9-5. `HeadlessApiAdapter` không có cơ chế chạy skill

*   **Nguồn:** SS-B6, KT-B2, VP-M9
*   **Mục:** "#### 12. …"
*   **Trích:** "`headless-api-adapter.ts`: Hiện thực runner không tương tác dùng API key (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GITHUB_TOKEN` GitHub Models) làm mặc định cho GitHub Actions/CI."
*   **Vấn đề:** Gọi API thô không có hệ thống file và cơ chế nạp skill: ai đưa `name`/`description` vào system prompt, ai cung cấp tool đọc `SKILL.md` và chạy `scripts/`, `TriggerTrace` sinh ra thế nào? Với OpenAI và GitHub Models không có harness skill nào. Phần nền nhắc "Agent SDK" và "provider của `promptfoo`" nhưng kế hoạch không chọn. GitHub Models trên GHES chưa rõ (cần xác minh). Điểm CI vì vậy không so được với điểm local.
*   **Hướng xử lý:** Chốt một cách cụ thể kèm thư viện, phiên bản, model và cách sinh trace. Bài Anthropic xác nhận Claude Agent SDK hỗ trợ Skills; `@anthropic-ai/claude-agent-sdk` trả message cùng dạng `stream-json` nên dùng chung parser với `ClaudeCliAdapter`; promptfoo có thể có provider dựng sẵn cho Agent SDK (cần xác minh). Nói rõ target Copilot trên CI được đo bằng gì, hoặc không đo.

### H9-6. Script do agent tự chạy khi eval không đi qua Docker; skill `procedural` chạy `--allow-all-tools` trên host

*   **Nguồn:** SS-B7, KT-B4
*   **Mục:** "#### 13. `src/adapters/runtime/tiered-sandbox.ts` & `src/adapters/eval/promptfoo-adapter.ts` (Create)"; "#### 12. …"
*   **Trích:** "chạy trực tiếp trong clean-room temp dir cho `procedural`; chạy trong Docker (`--network=none`, `--read-only`, `--cap-drop=ALL`, giới hạn CPU/RAM/timeout) cho `scripted` và test code"
*   **Vấn đề:** `ExecutionRuntime.execute(command, …)` chỉ bọc lệnh do harness tự chạy. Với skill `scripted`, chính `claude`/`copilot` gọi `scripts/*` qua tool shell của nó, trên host. Đưa cả agent vào container thì `--network=none` chặn lời gọi model. Skill `procedural` chạy trên host với `--allow-all-tools`, nên agent vẫn chạy shell và đọc được `~/.ssh` bằng đường dẫn tuyệt đối, trong khi nguồn ingest là dữ liệu bán tin cậy.
*   **Hướng xử lý:** Chốt một kiến trúc: (a) chạy cả runner trong container, chỉ mở mạng tới endpoint API; (b) chặn Bash trên host và chuyển sang container; hoặc (c) chỉ cho chạy script qua một tool riêng của skillbuilder. Kèm danh sách tool được phép, chính sách mạng và test chứng minh. Có thể dùng sandbox Bash của Claude Code hoặc `@anthropic-ai/sandbox-runtime` (cần xác minh).

### H9-7. Cô lập bằng `HOME`/`XDG_CONFIG_HOME` làm mất đăng nhập CLI và không có tác dụng trên Windows

*   **Nguồn:** KT-B3, SS-M10, VP-N8
*   **Mục:** "#### 12. …"
*   **Trích:** "Tạo thư mục làm việc tạm `os.tmpdir()/sba-eval-<id>` và `HOME`/`XDG_CONFIG_HOME` cô lập chỉ mount đúng skill đang kiểm thử, lọc biến môi trường nhạy cảm"
*   **Vấn đề:** Đổi HOME làm `claude` không thấy file đăng nhập và `copilot` không thấy token (cần xác minh vị trí); nếu bước lọc xóa luôn `ANTHROPIC_API_KEY`/`GH_TOKEN`/`COPILOT_GITHUB_TOKEN` thì CLI lỗi ngay, mà CUJ 1 dựa vào đăng nhập sẵn có. Trên Windows `os.homedir()` đọc `USERPROFILE`, không đọc `HOME` (cần xác minh – tin cậy cao), nên `~/.claude`, `~/.copilot` không bị cô lập. "mount" chưa rõ là copy hay symlink (symlink trên Windows cần quyền), và đặt skill ở thư mục nào cho từng runner. Đổi HOME không chặn cấu hình managed/enterprise, hay `CLAUDE.md` ở thư mục cha của `os.tmpdir()`. "lọc biến nhạy cảm" là danh sách chặn, khác mục 5 phần đặc tả ("chỉ giữ biến cần cho runner") là danh sách cho phép.
*   **Hướng xử lý:** Ghi allowlist biến môi trường, cách đưa credential, cách làm trên Windows, vị trí đặt skill cho từng runner, danh sách tool được phép. Có thể dùng cờ có sẵn của Claude Code: `CLAUDE_CONFIG_DIR`, `--setting-sources`, `--strict-mcp-config`, `--mcp-config`; truyền token tường minh qua `CLAUDE_CODE_OAUTH_TOKEN` hoặc `ANTHROPIC_API_KEY` (cần xác minh).

### H9-8. Kết nối MCP/CLI chưa có cú pháp URI và cách ánh xạ sang lời gọi tool

*   **Nguồn:** SS-B8, KT-B5
*   **Mục:** "#### 11. `src/adapters/ingest/host-mcp-discovery.ts` & `src/adapters/ingest/mcp-cli-connector.ts` (Create)"
*   **Trích:** "gọi các MCP server đã phát hiện (GitHub, Backlog, Notion, Confluence) và gọi các CLI local (`gh`) nhằm chuyển đổi issue/page thành `NormalizedSourceItem`"
*   **Vấn đề:** Không định nghĩa cách tách `mcp://notion/page-123` (CUJ 1); gọi tool nào với tham số gì (mỗi server khác nhau); dùng `resources/read` hay `tools/call`; phân trang; chuyển sang Markdown; timeout và lỗi; chạy lệnh `gh` nào; CLI nào cho Backlog/Notion/Confluence; quy tắc `canHandle(uri)`. MCP server từ xa dùng OAuth lưu token trong kho của host, không nằm trong file config (cần xác minh), nên quét config xong vẫn không gọi được nếu không tự làm OAuth — trái NG3.
*   **Hướng xử lý:** Bảng mẫu URI → connector → tool/lệnh + tham số → trường của `NormalizedSourceItem`; hành vi khi server không có tool phù hợp; tuyên bố V1 có hỗ trợ server OAuth hay không.

### H9-9. CI không có bộ test để chạy

*   **Nguồn:** SS-B9, VP-M7
*   **Mục:** "#### 1." (`.gitignore`); "#### 16."; "#### 17. `.github/workflows/skill-eval-ci.yml` & `README.md` (Create)"
*   **Trích:** "`.gitignore`: Bỏ qua `node_modules/`, `dist/`, `.skillbuilder/`"; "`skill-eval-ci.yml`: Workflow mẫu chạy `skillbuilder doctor --ci` và `skillbuilder eval --ci` trên Pull Request"
*   **Vấn đề:** `04-eval.suite.yaml` chỉ nằm trong `.skillbuilder/runs/<run-id>/`, bị gitignore. Checkout mới trên CI không có run nào, nên `eval --ci` không biết lấy skill nào và bộ test nào. Không nói bộ test được commit ở đâu, `eval` nhận tham số gì, PR đổi nhiều skill thì sao. Ngoài ra, `.gitignore` ở mục 1 là của repo công cụ; lời giải thích "(ngăn commit dữ liệu SOP thô …)" thuộc về repo của người dùng, nhưng không file nào thêm hay kiểm tra dòng này ở đó.
*   **Hướng xử lý:** Chốt vị trí commit bộ test và holdout trong repo skill; cú pháp ví dụ `skillbuilder eval <skill-path> --suite <path> --ci`; cách workflow tìm skill bị đổi trong PR. Chuyển phần thêm `.skillbuilder/` vào `.gitignore` của repo người dùng sang lệnh `build` hoặc `doctor`.

### H9-10. Chưa chốt quy tắc SemVer, việc tạo tag sau merge, và bố cục repo registry

*   **Nguồn:** SS-B10, VP-M12, KT-M19 (một phần)
*   **Mục:** "#### 15. `src/adapters/registry/github-registry.ts` & `src/adapters/index.ts` (Create)"; "#### 17. …"
*   **Trích:** "hỗ trợ gắn SemVer tag và tuân thủ cấu trúc tương thích `gh skill`."
*   **Vấn đề:** Không nói phiên bản đầu và quy tắc tăng major/minor/patch. Tag cần tạo "khi merge" nhưng CLI chỉ mở PR, và mục 17 không có workflow chạy khi merge. Một repo nhiều skill cần tag có tiền tố tên skill; `rollback <skill>@<version>` dựa vào định dạng này. Bố cục "tương thích `gh skill`" chưa được mô tả, nguồn ("GitHub CLI ≥ v2.90 documentation") không có link (cần xác minh).
*   **Hướng xử lý:** Ghi quy tắc version, mẫu tag (ví dụ `<skill>/v1.3.0`), bố cục repo registry; thêm workflow chạy khi merge hoặc chỉ rõ bước nào tạo tag.

### H9-11. Công thức điểm chưa đủ để quyết định đạt hay không đạt

*   **Nguồn:** SS-B11, VP-M1, KT-M13 (một phần), KT-M15 (một phần)
*   **Mục:** "#### 2. `skillbuilder.config.example.json` & `src/core/config/schema.ts` (Create)"; "#### 8."; "#### 13."
*   **Trích:** "`scoring` (trọng số `triggerF1`, `qualityDelta`, `testPassRate` và `passThreshold`)"
*   **Vấn đề:** `passThreshold` không có mặc định, nên không biết khi nào trả `0` hay `1`. Có 2 bộ trọng số theo mode nhưng config chỉ có một. `qualityDelta` có thể âm; chưa có thang đo và cách chuẩn hóa. LLM chấm điểm chưa có model, rubric, thang điểm. F1 khi không có case dương hoặc âm? Một chỉ số có nhiều tên: `minDelta`/`epsilon`; `testPassRate`/`unitTestPassRate`/`UnitTestPassRate`; `qualityDelta`/`QualityDeltaVsBaseline`; `compositeScore`/`Score`.
*   **Hướng xử lý:** Công thức đầy đủ kèm cách chuẩn hóa; `passThreshold` tạm (ghi rõ là tạm, theo OQ3); trọng số theo từng mode; rubric cho bộ chấm; một tên cho mỗi đại lượng ở config, schema, scorer và phần đặc tả.

### H9-12. Chưa xác định cách sinh bộ test; mẫu `grader`/`comparator`/`analyzer` bị đặt sai chỗ

*   **Nguồn:** SS-B12, KT-M17, VP-M10
*   **Mục:** "#### 7. `src/core/stages/analyze.ts`, `src/core/stages/design.ts`, `src/core/stages/test-gen.ts` (Create)"
*   **Trích:** "`test-gen.ts`: Port mẫu `grader`/`comparator`/`analyzer` của `anthropics/skills` sang TypeScript để sinh `04-eval.suite.yaml`"
*   **Vấn đề:** Không nói số case mỗi loại, tỉ lệ chia `optimization`/`holdout`, cách chọn case vào holdout, cách sinh near-miss negative, nguồn mô tả các skill khác cho "cross-skill collision tests". Theo tên gọi, `grader`/`comparator`/`analyzer` là vai trò chấm và so sánh, thuộc eval/optimize, không phải sinh test; mã nguồn không có trong ngữ cảnh nên người code không "port" được mà không tự thiết kế (cần xác minh). `analyzer` trùng tên bước `analyze`.
*   **Hướng xử lý:** Thuật toán sinh test (số lượng, tỉ lệ, seed) và nguồn cho collision test. Tóm tắt cụ thể logic cần port, đặt `grader`/`comparator` vào eval/scorer.

--------------------------------------------------------------------------------

## 🟡 Lỗi lớn

### H9-13. Không chia phase có điểm kiểm tra build/test

*   **Nguồn:** SS-M1, KT-M23
*   **Mục:** "## Detailed Implementation Plan"; "#### 1."
*   **Trích:** "`tsup.config.ts`: Build 3 entry points (`src/core/index.ts`, `src/adapters/index.ts`, `src/cli/index.ts`)"
*   **Vấn đề:** Chuẩn bắt buộc chia phase tăng dần, mỗi phase build và test được. Kế hoạch chỉ có thứ tự 1–18, mọi test dồn ở mục 18. Sau mục 1, `npm run build` sẽ lỗi cho tới mục 16 vì 3 entry chưa tồn tại.
*   **Hướng xử lý:** Ví dụ P1 khung dự án + schema; P2 core với adapter giả; P3 ingest; P4 runner, sandbox, eval; P5 package + registry; P6 CLI + CI. Mỗi phase có lệnh kiểm tra và test bắt buộc pass.

### H9-14. Danh sách file dùng glob và còn thiếu file

*   **Nguồn:** SS-M2, KT-M24
*   **Mục:** "#### 12."; "#### 14."; "#### 16."; "#### 18."
*   **Trích:** "`src/cli/commands/*.ts`"; "`tests/unit/**/*.test.ts` & `tests/integration/**/*.test.ts`"
*   **Vấn đề:** Chuẩn chỉ cho glob với file sinh tự động. Mục 12, 14 ghi tên file trần (`claude-cli-adapter.ts`). Thiếu `src/cli/commands/dashboard.ts`, `vitest.config.ts`, fixtures (DOCX, PDF có/không lớp text, JSONL mẫu), file prompt, Dockerfile cho sandbox, workflow CI của chính công cụ. `skillbuilder.config.example.json` không có nội dung mẫu.
*   **Hướng xử lý:** Liệt kê từng đường dẫn đầy đủ.

### H9-15. `package.json` và `tsconfig.json` chưa đủ để build; Node 20 đã hết hỗ trợ

*   **Nguồn:** SS-M3, KT-M2, KT-M3, KT-M4, KT-N1, VP-N2, VP-N14
*   **Mục:** "## Detailed Implementation Plan"; "#### 1."; "### Verification Plan"
*   **Trích:** "`tsconfig.json`: Bật `strict: true`, `moduleResolution: "NodeNext"`, `noUncheckedIndexedAccess: true`."; "(Node.js ≥ 20, ESM, `tsup` build, `vitest` test runner, ..."
*   **Vấn đề:**
    *   `tsconfig.json`: TypeScript báo lỗi TS5110 khi có `moduleResolution: "NodeNext"` mà thiếu `module: "NodeNext"`; không có `jsx` nên `tui.tsx` lỗi; thiếu `target`, `include`; cần ghi rõ import tương đối phải có đuôi `.js` (cần xác minh – tin cậy cao).
    *   `package.json`: thiếu `scripts` (`build`, `test`, `test:integration`, `lint` mà Verification Plan gọi), `engines`, `name`, điều kiện `types`/`import` trong `exports`, shebang cho `bin`. `npm test` = `vitest run` sẽ chạy cả integration nếu không cấu hình.
    *   Không ghim phiên bản nào (Zod 3/4 khác API; Ink và React phải đúng cặp). `@typescript-eslint/*` là wildcard. `ink`/`react` "tùy chọn" chưa rõ là dependency loại nào.
    *   Thiếu gói (cần xác minh – tin cậy cao): `@types/node`, `@types/turndown`, `@types/react`, `@vitest/coverage-v8` (bắt buộc cho 85% coverage), `turndown-plugin-gfm` (bảng trong SOP), SDK LLM.
    *   "dependencies thuần TypeScript": `mammoth`, `turndown`, `commander`, `react` là thư viện JavaScript; `promptfoo` kéo module native như `better-sqlite3` (cần xác minh).
    *   Node 20 hết vòng đời 2026-04-30 (cần xác minh – tin cậy cao). `tsup` có thể đã khuyên chuyển sang `tsdown` (cần xác minh).
*   **Hướng xử lý:** Ghi nguyên khối `package.json` và `tsconfig.json`; chốt Node ≥ 22 hoặc 24 LTS trong `engines` và ma trận CI.

### H9-16. Luật ranh giới import ở mục 1 không khớp phần Verification

*   **Nguồn:** SS-M4, KT-M5, VP-M13
*   **Mục:** "#### 1."; "### Verification Plan"
*   **Trích:** "cấm `src/core/**` import từ `src/cli/**` hoặc trực tiếp từ các thư viện hạ tầng (`@octokit/rest`, `promptfoo`, `@modelcontextprotocol/sdk`, `mammoth`, `unpdf`)"; "đảm bảo `src/core/` không import từ `src/cli/` hoặc hạ tầng adapter"
*   **Vấn đề:** Mục 1 không cấm `src/adapters/**`, nhưng Verification lại kiểm tra điều đó. Danh sách thiếu `fast-glob`, `turndown`, `commander`, `ink`, `react`, SDK LLM. `no-restricted-imports` so theo chuỗi import nên `../../adapters/...` dễ lọt. "kiểm tra riêng" không nói bằng công cụ gì.
*   **Hướng xử lý:** Ghi nguyên văn cấu hình (`paths` và `patterns`), thêm `src/adapters/**`, thêm một test vi phạm cố ý. Có thể dùng `import/no-restricted-paths`, `eslint-plugin-boundaries` hoặc `dependency-cruiser`.

### H9-17. Schema cấu hình thiếu mặc định, thứ tự ưu tiên, và có nguy cơ ghi lộ key

*   **Nguồn:** SS-M5, KT-M13, VP-M2, VP-N15
*   **Mục:** "#### 2. `skillbuilder.config.example.json` & `src/core/config/schema.ts` (Create)"
*   **Trích:** "`optimize` (`maxIterations` mặc định `5`, `plateauWindow` mặc định `2`, `minDelta` mặc định `0.02`, `maxCostUsd`, `maxTokens`, `allowUnlimited`)"; "(`GITHUB_API_URL`, `SKILLBUILDER_MCP_CONFIG`, `ANTHROPIC_API_KEY`, ...)"
*   **Vấn đề:** Thiếu mặc định cho `maxCostUsd`, `maxTokens`, trọng số, `passThreshold`, `maxInputTokens`; thiếu kiểu và giá trị hợp lệ của `proceduralIsolation`, `localDefault`, `ciDefault`, `dockerImage`. JSON không biểu diễn được `Infinity`; quan hệ `allowUnlimited` / `--unlimited` / `maxIterations` chưa rõ. Không có thứ tự ưu tiên file/env/CLI. `loadConfig` đọc `ANTHROPIC_API_KEY` trong khi `manifest.json` lưu "Config snapshot". Chưa có quy tắc nhận biết đang chạy CI (cờ `--ci` hay cả biến `CI`/`GITHUB_ACTIONS`), mà luật cấm `--allow-host-exec` phụ thuộc vào đó. Danh sách env bỏ ngỏ bằng "...".
*   **Hướng xử lý:** Bảng trường (kiểu, mặc định, nguồn env, cờ CLI), thứ tự ưu tiên, quy tắc che secret khi chụp snapshot, quy tắc phát hiện CI.

### H9-18. `SecretRedactor` và `chunker` thiếu thông số và điểm gọi

*   **Nguồn:** SS-M6, KT-M16, VP-N7
*   **Mục:** "#### 5. `src/core/security/secret-redactor.ts` & `src/core/utils/chunker.ts` (Create)"
*   **Trích:** "quét và thay thế GitHub PAT, AWS key, Bearer token, private key block, chuỗi entropy cao"; "Hàm `budgetSources(bundle, maxInputTokens)` cắt chunk theo tiêu đề Markdown và áp trần token cho mỗi nguồn"
*   **Vấn đề:** Không có regex, ngưỡng entropy, chuỗi thay thế, cách tránh che nhầm hash/base64. Thiếu định dạng token của chính các nguồn ingest: Notion (`secret_`/`ntn_`), Atlassian, Backlog API key, `sk-ant-...`, `sk-...`, Slack. Không nói module nào bắt buộc gọi redactor trước khi gửi LLM và trước khi ghi transcript. Chunker: đếm token bằng gì, mặc định bao nhiêu, làm gì với phần vượt trần; tên tham số gợi trần tổng nhưng mô tả nói trần cho từng nguồn.
*   **Hướng xử lý:** Danh sách regex, ngưỡng, định dạng thay thế; các điểm gọi redactor; cách đếm token và hành vi khi vượt trần. Có thể dùng `secretlint` + `@secretlint/secretlint-rule-preset-recommend`, hoặc bộ luật gitleaks (cần xác minh).

### H9-19. State store và resume thiếu quy tắc; chưa rõ thư mục skill được ghi ở đâu

*   **Nguồn:** SS-M7, SS-N4
*   **Mục:** "#### 6. `src/core/pipeline/state-store.ts` & `src/core/pipeline/orchestrator.ts` (Create)"; "#### 7."
*   **Trích:** "`state-store.ts`: Quản lý cấu trúc `.skillbuilder/runs/<run-id>/`"; "hỗ trợ `resume(runId, fromStage)`"; "lưu `skill.diff` qua từng vòng tối ưu"
*   **Vấn đề:** Chưa có định dạng `run-id`. Resume làm lại artifact nào? Ai bật `lockedByHuman`? Cây artifact không có thư mục chứa skill đang tạo (`SKILL.md`, `references/`, `scripts/`, `SKILL_DESIGN.md`) nên không rõ `design.ts` ghi ra đâu và "bản tốt nhất" lưu ở đâu. Thiếu `metrics.json` và file cho `OptimizeHistorySchema`. Chưa nói ghi file atomic và xử lý hai run song song. Mục 8 cho sửa cả `references/`, `scripts/` nhưng diff chỉ nói về `SKILL.md`.
*   **Hướng xử lý:** Cây thư mục run đầy đủ; bảng "resume từ bước X thì làm lại những bước nào"; định dạng run-id; diff bao trọn tập file bộ sửa được sửa.

### H9-20. Ngữ nghĩa vòng lặp `optimize` và mã thoát khi dừng chưa rõ

*   **Nguồn:** SS-M8, KT-M15, VP-M6, VP-N10, VP-N13
*   **Mục:** "#### 6."; "#### 8. `src/core/stages/optimize.ts` & `src/core/scoring/scorer.ts` (Create)"; "#### 18."
*   **Trích:** "dừng và khôi phục phiên bản tốt nhất khi điểm `holdout` tụt"; "đóng gói báo cáo leo thang HITL nếu không hội tụ"
*   **Vấn đề:** "Đi ngang" so với vòng trước hay điểm tốt nhất? "Holdout tụt" có ngưỡng chịu nhiễu không? "Không hội tụ" chưa định nghĩa, mà mã thoát phụ thuộc vào nó (CUJ 2 nói `4`, NFR nói `3`). Bộ đề xuất sửa không có tên, file, prompt, giới hạn. `maxCostUsd` lấy chi phí từ đâu (Copilot tính theo premium request, không theo USD)? "Khóa chỉ đọc" `04-eval.suite.yaml` bằng hash hay chmod? "Bản tốt nhất" chọn theo tập nào? Dùng holdout để dừng và chọn bản tốt nhất biến holdout thành tập kiểm định. Core "ánh xạ lỗi sang bảng Exit Code" và CLI "xử lý mã thoát" cùng nhận một việc. Mục 18 gọi "read-only `EvalSuite` guard", "baseline cache hit" là circuit breaker và thiếu `maxCostUsd`/`maxTokens`.
*   **Hướng xử lý:** Giả mã vòng lặp; bảng "lý do dừng → trạng thái trong `manifest.json` → mã thoát"; nguồn tính chi phí; ghi rõ core trả gì và CLI đổi sang mã nào.

### H9-21. `HostMcpDiscovery` chưa xử lý định dạng file khác nhau của từng host

*   **Nguồn:** SS-M9, KT-M7, KT-N4
*   **Mục:** "#### 11. …"
*   **Trích:** "theo thứ tự ưu tiên `./.mcp.json` → `~/.claude.json` / `~/.claude/settings.json` → VS Code/Copilot `mcp.json` (theo OS) → `SKILLBUILDER_MCP_CONFIG` (CI)"
*   **Vấn đề (cần xác minh):** `~/.claude/settings.json` không chứa định nghĩa server, chỉ có khóa bật/tắt như `enabledMcpjsonServers`. Server phạm vi "local" trong `~/.claude.json` nằm dưới `projects["<path>"].mcpServers`. Thiếu `.vscode/mcp.json` của workspace và `~/.copilot/mcp-config.json`. VS Code dùng khóa gốc `servers` và biến `${input:...}` cần hỏi người dùng; `.mcp.json` dùng `${VAR}`. Tự khởi chạy server stdio từ `.mcp.json` của repo lạ là chạy lệnh tùy ý; Claude Code bắt người dùng duyệt trước, kế hoạch nên tôn trọng danh sách đã duyệt. `SKILLBUILDER_MCP_CONFIG` là đường dẫn hay JSON, và vì sao biến đặt tường minh lại có ưu tiên thấp nhất? Chỉ nhắc stdio và Streamable HTTP, bỏ sót transport SSE cũ.
*   **Hướng xử lý:** Bảng file → khóa đọc → cách chuẩn hóa; quy tắc cho biến chưa giải được; server nào bị bỏ qua khi chạy không tương tác.

### H9-22. Docker sandbox và `--allow-host-exec` thiếu chi tiết để chạy được

*   **Nguồn:** SS-M11, KT-M12
*   **Mục:** "#### 13. …"
*   **Trích:** "Chặn an toàn (fail closed) nếu thiếu Docker trừ khi ở local có `--allow-host-exec` + xác nhận danh sách lệnh; cấm tắt sandbox khi `--ci`."
*   **Vấn đề:** Chưa có image mặc định (script skill thường là Python). Gọi bằng `docker` CLI hay `dockerode`? Mount workspace thế nào? Với `--read-only` thì test ghi vào đâu — `--tmpfs /tmp` gần như bắt buộc. Thiếu user không phải root, `--pids-limit`, `no-new-privileges`, giá trị CPU/RAM/timeout. `--network=none` thì dependency phải dựng sẵn trong image. "Danh sách lệnh" để xác nhận lấy từ đâu khi lệnh do agent sinh lúc chạy? Không có TTY thì sao? Runner macOS của GitHub không có Docker; runner Windows chỉ chạy Windows container (cần xác minh – tin cậy cao).
*   **Hướng xử lý:** Lệnh `docker run` mẫu, image kèm tag, giá trị mặc định, hành vi khi không có TTY; ghim workflow vào `ubuntu-latest`.

### H9-23. Cách tích hợp `promptfoo` để người code tự quyết quá nhiều

*   **Nguồn:** SS-M12, KT-M11, VP-N9, VP-N11
*   **Mục:** "#### 13. …"
*   **Trích:** "`promptfoo-adapter.ts`: Hiện thực `EvalEngine` gọi programmatic API của `promptfoo`, gắn các `AgentRunnerAdapter` làm custom provider, thực thi ma trận `with_skill` vs. `no_skill` (đọc/ghi baseline cache)"
*   **Vấn đề:** Không nói hàm API (`evaluate()`, cần xác minh); cách map `EvalSuite` sang `tests`/`assert`/`providers`; loại assertion cho từng loại case; model chấm (promptfoo tự chọn theo API key đang có nếu không đặt — cần xác minh); số lần lặp mỗi case (`repeat`) và độ song song — trigger là ngẫu nhiên, chạy một lần thì nhiễu lớn hơn `minDelta` 0.02; cách chạy unit test qua `ExecutionRuntime`; khóa cache `(testCaseHash, modelId, harnessVersion)` hash trên trường nào, `harnessVersion` lấy từ đâu. README promptfoo ghi có caching, vậy vì sao tự viết baseline cache? promptfoo mặc định lưu kết quả vào `~/.promptfoo/` và gửi telemetry (cần xác minh), nên SOP thô bị ghi ra ngoài `.skillbuilder/`. `with_skill`/`no_skill` khác `no-skill` ở phần đặc tả; "treatment" chưa định nghĩa.
*   **Hướng xử lý:** Bảng ánh xạ, công thức hash, giá trị `repeat`/concurrency/retry, cấu hình tắt telemetry và vị trí lưu kết quả.

### H9-24. Packager chưa có bảng chuyển frontmatter; validator thiếu luật của chuẩn

*   **Nguồn:** SS-M13, KT-M18, VP-M11
*   **Mục:** "#### 14. `src/adapters/package/agentskills-validator.ts`, `claude-target.ts`, `copilot-target.ts` (Create)"
*   **Trích:** "chuyển đổi cú pháp `allowed-tools` / `user-invocable` và ghi nhận cảnh báo tương thích vào `PackageManifest`."; "(tên lowercase ≤ 64 ký tự, YAML frontmatter hợp lệ, cấu trúc thư mục, quét secret)"
*   **Vấn đề:** Không nói chuyển từ cú pháp nào sang cú pháp nào, trường nào giữ/bỏ; danh sách trường khác mục 6 phần đặc tả (`allowed-tools`, `model`, `context`). Chuẩn còn các luật (cần xác minh): `name` trùng tên thư mục; chỉ chữ thường, số, gạch nối; không có gạch nối liên tiếp; `description` ≤ 1024 ký tự. Brief nhắc `skills-ref`/`skills-ref-ts` nhưng kế hoạch không chọn dùng lại hay tự viết. Không nói gói đầu ra ghi vào đâu. Copilot cũng đọc `.claude/skills/`, nên xuất ra cả hai thư mục có thể làm Copilot thấy một skill hai lần (cần xác minh).
*   **Hướng xử lý:** Bảng trường frontmatter × target (giữ / đổi từ → sang / bỏ kèm cảnh báo).

### H9-25. Registry: token, nội dung PR, xung đột index, rollback, chi tiết kỹ thuật

*   **Nguồn:** SS-M14, KT-M19, VP-N4
*   **Mục:** "#### 15. …"
*   **Trích:** "auth qua `GITHUB_TOKEN` hoặc `gh auth token`"; "Thao tác `publishViaPr` và `rollbackViaPr` tạo nhánh + mở Pull Request kèm tóm tắt `eval.report.json`"
*   **Vấn đề:** `GITHUB_TOKEN` chỉ có quyền trên repo đang chạy workflow, nên không mở được PR ở `org/skills-registry`; PR do `GITHUB_TOKEN` tạo không kích hoạt workflow, nên cổng eval CI bị bỏ qua (cần xác minh – tin cậy cao) — cần chốt PAT hay GitHub App token. Chưa có tên nhánh, nội dung PR, loại API commit. Rollback lấy cây file ở tag cũ thế nào? Hai PR cùng sửa `skills-registry.json` sẽ xung đột. Dashboard cần "lịch sử" nhưng index không có trường lịch sử. Octokit ném lỗi khi nhận 304 (đường ETag). `fetch` của Node không tự đọc `HTTPS_PROXY` (cần xác minh). GHES cần `gh auth token --hostname`. "`O(1)` API call" nên ghi số lời gọi cụ thể.
*   **Hướng xử lý:** Từng bước gọi API cho publish và rollback; quy tắc tránh xung đột index; thứ tự lấy token. Dùng `@octokit/plugin-retry`, `@octokit/plugin-throttling`, `undici` (`EnvHttpProxyAgent`).

### H9-26. Bề mặt CLI chưa đủ để code

*   **Nguồn:** SS-M15, KT-M20, VP-M5
*   **Mục:** "#### 16. `src/cli/index.ts`, `src/cli/commands/*.ts`, `src/cli/dashboard/tui.tsx` (Create)"
*   **Trích:** "`src/cli/commands/build.ts`, `resume.ts`, `eval.ts`, `package.ts`, `publish.ts`, `import.ts`, `rollback.ts`: Gọi `PipelineOrchestrator`, hỗ trợ `--mode`, `--hitl-review`, `--ci`, `--allow-host-exec`, `--unlimited`, `--json`."
*   **Vấn đề:** Một danh sách cờ chung cho 7 lệnh (đọc ra thì `rollback --hitl-review` cũng hợp lệ). Thiếu cờ CUJ dùng: `--source`, `--target`, `--from`, `--repo`. `doctor --ci` (mục 17) chưa được định nghĩa. `resume` lúc là cờ (`--resume`, G1 và mục 18), lúc là lệnh con. `rollback` chạy qua `SkillRegistry`, không qua `PipelineOrchestrator`. `status` báo trạng thái run hay skill? `src/cli/index.ts` vừa là `bin` vừa là export `./cli` và gọi `process.exit`, nên import từ V2 hay test sẽ chạy CLI. Kênh phân phối công cụ (npm hay GitHub Packages trên GHES) chưa chốt. Chưa có mẫu nội dung `$GITHUB_STEP_SUMMARY`.
*   **Hướng xử lý:** Bảng lệnh × tham số × cờ × mặc định × mã thoát; một dạng duy nhất cho `resume`; tách file entry của `bin`.

### H9-27. Workflow CI đặt sai chỗ; thiếu CI cho chính công cụ

*   **Nguồn:** SS-M16, KT-M21, VP-N5, KT-N3
*   **Mục:** "#### 17. `.github/workflows/skill-eval-ci.yml` & `README.md` (Create)"; "### Verification Plan"
*   **Trích:** "`skill-eval-ci.yml`: Workflow mẫu chạy `skillbuilder doctor --ci` và `skillbuilder eval --ci` trên Pull Request"; "kiểm tra `skillbuilder doctor` trên Windows và Linux (GitHub Actions)"
*   **Vấn đề:** Đặt workflow "mẫu" trong `.github/workflows/` của repo công cụ thì nó chạy trên PR của repo công cụ. Không nói repo skill cài `skillbuilder` thế nào, Node version nào, secret nào. Không có workflow build/lint/test với ma trận Windows/Linux, không có workflow gắn tag. "chặn merge khi exit code khác `0`" chỉ đúng khi job là required status check — bước cấu hình này nên ở `README.md`. GitHub Models qua `GITHUB_TOKEN` cần quyền `models: read` (cần xác minh).
*   **Hướng xử lý:** Hai file: CI cho repo công cụ (ma trận OS) và template workflow cho repo skill đặt ở thư mục không bị GitHub tự kích hoạt.

### H9-28. Kế hoạch test chỉ nêu chủ đề; thiếu case, module và hạ tầng test

*   **Nguồn:** SS-M17, KT-M22, VP-M14, VP-M15
*   **Mục:** "#### 18. `tests/unit/**/*.test.ts` & `tests/integration/**/*.test.ts` (Create)"; "### Verification Plan"
*   **Trích:** "Tối thiểu **85% branch coverage** cho toàn bộ `src/core/**` (đặc biệt `optimize.ts`, `scorer.ts`, `secret-redactor.ts`, `state-store.ts`)"; "chạy thử 1 bài kiểm chứng thực tế trên 1 skill mẫu"
*   **Vấn đề:** Không có đầu vào và kết quả mong đợi cho từng case. Thiếu test cho: `scorer.ts`, `state-store.ts` (dù bị đòi coverage), `chunker.ts`, `orchestrator.ts`, `loadConfig`, parser JSONL của hai CLI, `clean-room.ts`, `tiered-sandbox.ts` (fail closed, từ chối `--ci` + `--allow-host-exec`), `github-registry.ts` (304, tạo PR), `local-file-connector.ts`, `agentskills-validator.ts`, resume, CLI và fallback TUI khi không có TTY. Với từng ấy test khó đạt 85% vì `analyze`/`design`/`test-gen`/`orchestrator` chưa có test. E2e không nói có mock `LlmProvider` không, nên không biết có cần API key và có tốn tiền không. "toàn bộ exit codes `0`–`4`" không nói kịch bản nào ra mã nào. "1 skill mẫu" không nói skill nào, kết quả mong đợi gì. `CopilotCliAdapter` và đường dẫn macOS không có bước kiểm chứng. `host-mcp-discovery` chưa nhận `platform`/`homedir`/`env` qua tham số nên chưa mock được. Thiếu edge case: MCP timeout, vượt ngân sách (mã `3`), `schema_version` lệch khi resume, thư mục run hỏng.
*   **Hướng xử lý:** Với mỗi file test, liệt kê case (tên, fixture, kết quả mong đợi); thêm file test cho module còn thiếu; liệt kê mọi port được mock trong e2e; thêm `vitest.config.ts` và fixtures vào danh sách file.

### H9-29. Bộ phân loại `procedural`/`scripted` chưa có quy tắc chính thức

*   **Nguồn:** SS-M18, KT-B1 (một phần), VP-N3 (một phần)
*   **Mục:** "#### 7. …"
*   **Trích:** "chạy bộ phân loại minh bạch `procedural` vs. `scripted` (tôn trọng `--mode`)"
*   **Vấn đề:** Phần nền chỉ đưa tiêu chí dạng "ví dụ". Chưa rõ phân loại bằng luật cố định hay LLM, `modeRationale` tạo thế nào, xử lý khi tín hiệu lẫn lộn. "minh bạch" không thêm thông tin.
*   **Hướng xử lý:** Danh sách tiêu chí chính thức và cách ra quyết định.

### H9-30. `fast-glob` không tự đọc `.gitignore`; chưa có cách lọc file nhị phân

*   **Nguồn:** KT-M6
*   **Mục:** "#### 10. `src/adapters/ingest/local-file-connector.ts` (Create)"
*   **Trích:** "đọc Markdown/codebase qua `fast-glob` (tôn trọng `.gitignore`)"
*   **Vấn đề:** `fast-glob` chỉ có tùy chọn `ignore` nhận pattern, không đọc file `.gitignore` (cần xác minh – tin cậy cao). Cách lọc file nhị phân và ngưỡng nhận biết "PDF là ảnh scan" chưa có.
*   **Hướng xử lý:** Dùng `globby` (`gitignore: true`), gói `ignore`, hoặc `git ls-files -co --exclude-standard`; lọc nhị phân bằng `isbinaryfile`.

### H9-31. Gọi CLI trên Windows bằng `child_process` sẽ lỗi

*   **Nguồn:** KT-M10
*   **Mục:** "#### 12. …"; "#### 13. …"
*   **Trích:** "Gọi `copilot -p ... --output-format=json --allow-all-tools`"
*   **Vấn đề:** Cài qua npm trên Windows tạo `claude.cmd`/`copilot.cmd`; từ bản vá Node tháng 4/2024, `spawn` file `.cmd` mà không có `shell: true` ném `EINVAL` (cần xác minh – tin cậy cao). Chưa nói timeout, kill cả cây tiến trình, giới hạn kích thước output.
*   **Hướng xử lý:** Dùng `execa` hoặc `cross-spawn`; ghi timeout và giới hạn output.

### H9-32. Tên component trong kế hoạch lệch với phần đặc tả

*   **Nguồn:** VP-M8
*   **Mục:** "#### 8."; "#### 10." – "#### 15."
*   **Trích:** "`headless-api-adapter.ts`" (kế hoạch) so với "HeadlessApiRunner" (sơ đồ phần đặc tả)
*   **Vấn đề:** Kế hoạch chỉ ghi tên file, không ghi tên export, nên không nối được với `LocalFileIngestor`, `McpClientAdapter`, `LocalCliAdapter`, `DockerSandbox`, `PromptfooAdapter`, `OptimizeController`, `Packager`, `GitHubRegistryAdapter`, `ClaudeCodeTarget`. `McpClientAdapter` và `LocalCliAdapter` bị gộp vào `mcp-cli-connector.ts` mà không giải thích.
*   **Hướng xử lý:** Ghi tên class/hàm export cho từng file, khớp với tên ở phần đặc tả.

### H9-33. Đường dẫn gốc là đường dẫn Windows tuyệt đối, không khớp workspace

*   **Nguồn:** KT-M1, SS-N1, VP-N1
*   **Mục:** "## Detailed Implementation Plan" (đoạn mở đầu)
*   **Trích:** "Dự án được khởi tạo tại thư mục gốc `e:\Workspaces\Workspaces\SkillBuilderAgent`"
*   **Vấn đề:** Tài liệu thật nằm ở `/home/vm/WP/SkillBuilderAgent/docs/designs/`; chuẩn yêu cầu đường dẫn tương đối theo repo. Không nói package tạo cạnh `docs/` hay trong thư mục con, có `git init` riêng không. Thư mục này hiện nằm, chưa được track, trong một repo git cha, nên `.gitignore` mới và việc lấy `gitSha` sẽ hành xử khác dự kiến.
*   **Hướng xử lý:** Ghi "gốc repo" và nói rõ vị trí package so với `docs/`.

--------------------------------------------------------------------------------

## 🟢 Lỗi nhỏ

*   **H9-N1.** NFR yêu cầu "in ước tính số test case / chi phí trước khi chạy vòng `optimize`" nhưng không file nào làm việc này; gán vào `optimize.ts` hoặc lệnh CLI. (SS-N3)
*   **H9-N2.** "#### 16.": "ghi tóm tắt Markdown vào `$GITHUB_STEP_SUMMARY`": chốt dùng `@actions/core` (`core.summary`) hay chỉ append file. (KT-N2)
*   **H9-N3.** "#### 15.": "`src/adapters/index.ts`: Export tập trung các adapter": `list`/`doctor` sẽ nạp cả `promptfoo` và `ink` lúc khởi động; nên import động. (KT-N5)
*   **H9-N4.** Từ thừa hoặc mang tính đánh giá: "Toàn bộ các file" ("toàn bộ" và "các" lặp ý); "theo đúng thứ tự"; "hợp đồng ổn định" chưa có cơ chế đi kèm; "Quản lý … quản lý". (VP-N3)
*   **H9-N5.** "#### 7.": "giới hạn mềm ≤ 500 dòng" không nói vượt thì sao. (VP-N6)
*   **H9-N6.** Câu tiếng Việt thiếu từ hoặc dịch sát: "parse stream JSONL trích xuất" (thiếu "để"); "`GITHUB_TOKEN` GitHub Models" (thiếu "với"); "Tiêu thụ `NormalizedSourceBundle`" dịch sát "consume", nên viết "Nhận đầu vào là". (VP-N16)
*   **H9-N7.** "#### 12.": kế hoạch bỏ "`--allow-tool` thu hẹp khi cần" mà phần đặc tả có nhắc. (VP-N8, một phần)
*   **H9-N8.** "#### 3.": `negativeTriggers` nằm riêng, trong khi phần đặc tả xếp near-miss negative trigger vào holdout. (VP-N12, một phần; xem thêm H9-3)

--------------------------------------------------------------------------------

## Thư viện có sẵn dùng lại được thay vì tự viết (theo reviewer KT)

| Việc | Thư viện / tính năng có sẵn |
| :--- | :--- |
| Runner Claude trên CI | `@anthropic-ai/claude-agent-sdk` (bài Anthropic xác nhận Agent SDK hỗ trợ Skills) |
| Provider promptfoo cho Claude | Provider Claude Agent SDK có sẵn trong promptfoo (cần xác minh) |
| Cache baseline | Cache có sẵn của promptfoo |
| Quét file theo `.gitignore` | `globby` (`gitignore: true`), `ignore` |
| Lọc file nhị phân | `isbinaryfile` |
| Gọi CLI trên Windows | `execa` hoặc `cross-spawn` |
| Ẩn secret | `secretlint` |
| Ép ranh giới import | `eslint-plugin-boundaries`, `import/no-restricted-paths`, `dependency-cruiser` |
| Kiểm tra chuẩn skill | `skills-ref` hoặc `skills-ref-ts` |
| Retry và giới hạn tốc độ GitHub API | `@octokit/plugin-retry`, `@octokit/plugin-throttling` |
| Proxy cho Octokit | `undici` (`EnvHttpProxyAgent`) |
| Bảng Markdown khi đổi DOCX | `turndown-plugin-gfm` |
| Cô lập Claude Code | Cờ có sẵn: `CLAUDE_CONFIG_DIR`, `--setting-sources`, `--strict-mcp-config` (cần xác minh) |
| Sandbox cho script do agent chạy | Sandbox Bash của Claude Code hoặc `@anthropic-ai/sandbox-runtime` (cần xác minh) |

--------------------------------------------------------------------------------

## Bảng truy vết nguồn → mục đã gộp

| Mục gộp | Sẵn sàng (SS) | Kỹ thuật (KT) | Văn phong (VP) |
| :--- | :--- | :--- | :--- |
| H9-1 | B1 | B1 | B1 (một phần), M4 |
| H9-2 | B2 | M24 (một phần) | B1, M15 |
| H9-3 | B3, B4, N2 | M14 | M3, N12 |
| H9-4 | B5 | M8, M9 | — |
| H9-5 | B6 | B2 | M9 |
| H9-6 | B7 | B4 | — |
| H9-7 | M10 | B3 | N8 |
| H9-8 | B8 | B5 | — |
| H9-9 | B9 | — | M7 |
| H9-10 | B10 | M19 (một phần) | M12 |
| H9-11 | B11 | M13 (một phần), M15 (một phần) | M1 |
| H9-12 | B12 | M17 | M10 |
| H9-13 | M1 | M23 | — |
| H9-14 | M2 | M24 | — |
| H9-15 | M3 | M2, M3, M4, N1 | N2, N14 |
| H9-16 | M4 | M5 | M13 |
| H9-17 | M5 | M13 | M2, N15 |
| H9-18 | M6 | M16 | N7 |
| H9-19 | M7, N4 | — | — |
| H9-20 | M8 | M15 | M6, N10, N13 |
| H9-21 | M9 | M7, N4 | — |
| H9-22 | M11 | M12 | — |
| H9-23 | M12 | M11 | N9, N11 |
| H9-24 | M13 | M18 | M11 |
| H9-25 | M14 | M19 | N4 |
| H9-26 | M15 | M20 | M5 |
| H9-27 | M16 | M21, N3 | N5 |
| H9-28 | M17 | M22 | M14, M15 |
| H9-29 | M18 | B1 (một phần) | N3 (một phần) |
| H9-30 | — | M6 | — |
| H9-31 | — | M10 | — |
| H9-32 | — | — | M8 |
| H9-33 | N1 | M1 | N1 |
| H9-N1 … H9-N8 | N3 | N2, N5 | N3, N6, N8, N12, N16 |
