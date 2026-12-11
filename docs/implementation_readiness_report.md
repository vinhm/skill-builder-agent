# Stage 9: Implementation Readiness Report — `SkillBuilderAgent` (Bản 743 dòng)

*   **Target Document:** `docs/designs/skill-builder-agent.md` (`DetailedRange`: lines 422–743; tổng 743 dòng)
*   **Reviewers:** `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`
*   **Date:** 2026-12-11
*   **Verdict:** **Chưa đạt — Rất gần đạt (Not Ready; 5 Blocker cụ thể, 8 Major, 5 Nit)**
    *   *Nhận xét chung:* Kiến trúc V1, cổng thử nghiệm Phase 0, bảng cấu hình, bảng trạng thái/mã thoát và ma trận 65 test case đã rất rõ ràng. Chỉ còn 5 lỗi mâu thuẫn nội bộ về lint, thư viện, cờ CLI và thứ tự Phase sẽ làm gãy build/test ở Phase 1–4 nếu không sửa trước khi code.

---

## 🔴 Blockers (Cần sửa trước khi bắt đầu Phase 1)

### B1. Mâu thuẫn trực tiếp: `eslint.config.mjs` cấm `secretlint` trong `src/core/**` nhưng `src/core/security/secret-redactor.ts` lại import nó
*   **Sources:** `egm-implementation-readiness` (#1), `egm-codebase-details` (#1), `egm-style` (#1)
*   **Affected Scope:** Lines 469, 544, 548, 614
*   **Finding:** Dòng 469 cấu hình `no-restricted-imports` cấm `secretlint` và `@secretlint/*` trong `src/core/**`, nhưng mục 5 (dòng 544–548) đặt `secret-redactor.ts` trong `src/core/security/` và bọc trực tiếp `secretlint`. Chạy `npm run lint` ở Phase 2 sẽ fail ngay lập tức.
*   **Fix:** Chọn 1 trong 2: (a) khai báo port `SecretRedactor` trong `src/core/ports/interfaces.ts`, chuyển phần hiện thực `secretlint` sang `src/adapters/security/secretlint-redactor.ts` và tiêm vào `ingest.ts`, `eval.ts`, `agentskills-validator.ts`, `publish`; **hoặc** (b) bỏ `secretlint` / `@secretlint/*` khỏi danh sách cấm ở dòng 469.

### B2. `secretlint` là gói CLI — cần `@secretlint/core` và chữ ký `async` (`Promise`)
*   **Sources:** `egm-codebase-details` (#2)
*   **Affected Scope:** Lines 209, 463, 548
*   **Finding:** Dòng 463 cài `secretlint` (gói CLI) thay vì `@secretlint/core` (xuất hàm `lintSource` quét chuỗi trong bộ nhớ). Ngoài ra dòng 548 khai báo chữ ký đồng bộ `redactSecrets(text): { ... }`, trong khi `lintSource` của `@secretlint/core` là **bất đồng bộ** (`Promise<SecretLintCoreResult>`).
*   **Fix:** Thay `secretlint` bằng `@secretlint/core` ở dòng 463 (và danh sách ESLint nếu giữ trong adapters), đổi kiểu trả về của `redactSecrets` thành `Promise<{ sanitized: string; redactedCount: number; rules: string[] }>`.

### B3. `claude -p` trong `CliLlmProvider` thiếu cờ `--tools ""` và `--strict-mcp-config`
*   **Sources:** `egm-codebase-details` (#3)
*   **Affected Scope:** Lines 146, 592, 600
*   **Finding:** Dòng 146 và 592 yêu cầu `CliLlmProvider` chạy `claude -p` "không cấp tool nào", nhưng dòng 600 chỉ truyền `--permission-mode dontAsk --allowedTools "<list>"`. Trong Claude Code CLI, `--allowedTools` là danh sách cho phép cộng thêm, không xóa định nghĩa tool tích hợp hoặc MCP cấp user khỏi ngữ cảnh model.
*   **Fix:** Khi `allowedTools` rỗng (`cli-llm-provider.ts`), truyền `--tools ""` kèm `--strict-mcp-config`; khi không rỗng, truyền `["--allowedTools", allowedTools.join(",")]` dưới dạng mảng argv riêng cho `execa` (không bọc dấu ngoặc kép cứng).

### B4. Đảo thứ tự Phase 2 vs. Phase 5: `package.ts` (Phase 2) gọi trực tiếp `agentskills-validator.ts` & `skill-design-doc.ts` (Phase 5)
*   **Sources:** `egm-style` (#2), `egm-codebase-details` (#8)
*   **Affected Scope:** Lines 446, 448, 449, 573, 611–614, 659, 727
*   **Finding:** Phase 2 (dòng 446) build mục 8 (`package.ts`) và chạy `pipeline-e2e.test.ts` (kiểm tra có `SKILL_DESIGN.md`), và Phase 4 (`skill-creator-author.test.ts`, dòng 659) cũng gọi validator — nhưng cả `agentskills-validator.ts` và `skill-design-doc.ts` (mục 14) lại nằm ở Phase 5 (dòng 449).
*   **Fix:** Đưa mục 14 (`src/core/package/agentskills-validator.ts`, `skill-design-doc.ts`) cùng `validator.test.ts` và `skill-design-doc.test.ts` từ Phase 5 lên **Phase 2**.

### B5. Đảo thứ tự Phase 3 vs. Phase 4: `agent-mcp-source.ts` (Phase 3) phụ thuộc `ClaudeCliAdapter` & `process-runner.ts` (Phase 4)
*   **Sources:** `egm-style` (#3)
*   **Affected Scope:** Lines 447, 448, 591
*   **Finding:** Phase 3 (dòng 447) build `agent-mcp-source.ts` và yêu cầu chạy tay với nguồn MCP thật, nhưng dòng 591 gắn thẳng vào `ClaudeCliAdapter.runPrompt`, trong khi mục 12 (`claude-cli-adapter.ts`) và mục 13 (`process-runner.ts`) mới được viết ở Phase 4.
*   **Fix:** Tiêm port `AgentRunnerAdapter` vào `agent-mcp-source.ts` (không gọi trực tiếp `ClaudeCliAdapter`), và chuyển bước chạy tay MCP thật sang Phase 4 (hoặc đưa `process-runner.ts` + `claude-cli-adapter.ts` lên Phase 3).

---

## 🟡 Major Findings

### M1. Thiếu dữ liệu trả về trên các Port (`EvalEngine.runSuite`, `LlmProvider`, `SourceConnector.ingest`, `RunnerInput`)
*   **Sources:** `egm-implementation-readiness` (#2, #3), `egm-codebase-details` (#7), `egm-style` (#6)
*   **Affected Scope:** Lines 519, 523–524, 535–540, 572, 575, 592
*   **Fix:**
    1. `EvalEngine.runSuite`: đổi kiểu trả về thành `Promise<{ report: EvalReport; traces: TriggerTrace[]; transcripts: Record<string, string>; caseResults: EvalCaseResult[] }>` (để `eval.ts` ghi `trigger-trace.json`, `transcripts/*.jsonl` và `optimize.ts` lọc trace lỗi + ghi `optimize-report.md`), bổ sung `concurrency` và chính sách thực thi vào `opts`.
    2. `SourceConnector.ingest`: đổi kiểu trả về thành `Promise<{ items: NormalizedSourceItem[]; droppedItems: { uri: string; reason: string }[] }>` và thêm `args?: unknown` vào `NormalizedSourceItem.provenance`.
    3. `RunnerInput`: thêm `caseId?: string` (hoặc để `EvalEngine` gắn `caseId`/`arm` vào `TriggerTrace`).
    4. `LlmProvider.generateStructured`: trả `{ data: T; usage }` (hoặc nhận callback usage) để `StateStore` sở hữu việc ghi `metrics.json`, và bổ sung `MetricsSchema` vào mục 3.

### M2. `tsup` không tự copy `src/core/prompts/*.md` vào `dist/`
*   **Sources:** `egm-implementation-readiness` (#4)
*   **Affected Scope:** Lines 467, 536, 566
*   **Fix:** Đóng gói prompt thành module TypeScript (`src/core/prompts/index.ts` export `loadPrompt(name)`) để `tsup` bundle thẳng vào `dist/`, hoặc thêm bước copy `dist/prompts/*.md` trong `tsup.config.ts` kèm `"files": ["dist"]` và đọc theo `import.meta.url`.

### M3. Mâu thuẫn `promptfoo` `select-best` vs. `judge-pairwise` qua `LlmProvider` & khởi tạo env `promptfoo`
*   **Sources:** `egm-implementation-readiness` (#5), `egm-codebase-details` (#4)
*   **Affected Scope:** Lines 248, 256–258, 609
*   **Fix:** Thống nhất dòng 256 với dòng 609: `promptfoo` chỉ chạy ma trận provider (`claude-with-skill` vs. `claude-no-skill`) + JS trigger assertions; chấm `quality` so cặp (`win=1 / tie=0.5 / loss=0`, thứ tự ngẫu nhiên) chạy qua `LlmProvider` (`judge-pairwise`), không dùng `select-best` mặc định (đòi `OPENAI_API_KEY` và không hỗ trợ hòa `0.5`). Đặt `PROMPTFOO_DISABLE_TELEMETRY=1` và `PROMPTFOO_CONFIG_DIR=.skillbuilder/promptfoo` **trước** khi gọi dynamic `import("promptfoo")`.

### M4. `tsconfig.json` bỏ sót `tests/` khi `typecheck` & `turndown-plugin-gfm` thiếu type dưới `NodeNext` + `strict`
*   **Sources:** `egm-codebase-details` (#5)
*   **Affected Scope:** Lines 462–466, 585
*   **Fix:** Bỏ `rootDir: "src"` (vì `tsup` xuất `dist/`) hoặc thêm `tsconfig.typecheck.json` (`include: ["src", "tests", "*.config.ts"]`) cho `npm run typecheck`. Thay `turndown-plugin-gfm` bằng `@truto/turndown-plugin-gfm` (ESM + có sẵn `.d.ts`) hoặc khai báo file ambient `.d.ts`.

### M5. `@octokit/rest` xóa file thừa (`sha: null`) khi `publish`/`rollback`, thiếu tham số `publishViaPr`, & `RunManifestSchema` thiếu trường
*   **Sources:** `egm-implementation-readiness` (#6), `egm-codebase-details` (#6), `egm-style` (#5)
*   **Affected Scope:** Lines 158, 268–269, 495, 511, 525, 542, 593, 620
*   **Fix:**
    1. Ghi rõ luồng Git Data API (`getRef → getCommit → createTree → createCommit → createRef → pulls.create`) kèm xóa file cũ không còn trong phiên bản mới/rollback bằng `{ path, mode: "100644", type: "blob", sha: null }` trong `createTree`.
    2. Mở rộng `publishViaPr` nhận `{ skillDir, manifest, bump, prBody }` (hoặc `skillDesignMd`, `evalReport`, `provenance`) và nêu rõ `publish <run-id>` cho CUJ 5 có tự sinh manifest/`SKILL_DESIGN.md` khi chưa chạy `package` hay không.
    3. Thêm `configSnapshot`, `seed`, `skillDir`, `skillCreatorVersion` vào `RunManifestSchema` (dòng 525).

### M6. `llm-outputs.ts` thừa `design`/`optimize`, `design.ts` chưa rõ cách tạo `03-design.spec.json`, & 3 khóa config non-null sai kiểu
*   **Sources:** `egm-implementation-readiness` (#7), `egm-codebase-details` (#10), `egm-style` (#4, #8)
*   **Affected Scope:** Lines 505–508, 521, 528, 564
*   **Fix:** Rút gọn `llm-outputs.ts` còn 3 bước gọi `LlmProvider` (`analyze`, `test-gen`, `judge-pairwise`); ghi rõ `design.ts` dựng `03-design.spec.json` bằng code từ `skillDir` (dùng chung parser với `skill-design-doc.ts`) hoặc bỏ `03-design.spec.json`; đổi kiểu `skillCreator.allowScripts` (`boolean | null`), `github.registryRepo` (`string | null`), `github.defaultBranch` (`string | null`) mặc định `null` để adapter/CLI resolve ở runtime.

### M7. Mâu thuẫn phạm vi `ImpactConfirmer` trong `orchestrator.ts`, Phase 0 & test Phase 2 chứa `publish`
*   **Sources:** `egm-implementation-readiness` (#8, #9), `egm-style` (#7, #9, #10)
*   **Affected Scope:** Lines 433, 446, 556, 600, 607, 609, 623, 628, 646, 677
*   **Fix:** Cập nhật dòng 556 nêu rõ `orchestrator.ts` gọi `ImpactConfirmer` trước mọi bước gọi `claude` CLI có tool (MCP `ingest`, `design`, `eval`/`optimize`) và cung cấp `evalOnly(skillDir, opts)` cho CUJ 5; đổi `agentskills-validator` ở Phase 0 (dòng 433) thành kiểm tra theo spec `agentskills.io`/`skills-ref-ts` và gom các mục "cần xác minh" (`claude -p` stdin, `promptfoo` API, `skill-creator` detection) vào Phase 0; chuyển case test `publish` chặn secret từ `secret-redactor.test.ts` (Phase 2) sang `cli.test.ts` (Phase 5); bổ sung `src/cli/bin.ts` và `src/cli/commands/dashboard.ts` vào mục 16.

### M8. Tiêu chí nghiệm thu E2E trong Verification Plan chưa định lượng
*   **Sources:** `egm-style` (#11)
*   **Affected Scope:** Line 737
*   **Fix:** Thay "chạy thử 1 bài kiểm chứng thực tế" bằng tiêu chí đo được: `skillbuilder doctor --json` thoát `0` với JSON hợp lệ trên Windows và Linux; `skillbuilder eval <sample-skill-dir> --yes` thoát `0` hoặc `1` khớp `eval.report.json` và tạo `trigger-trace.json` + `transcripts/*.jsonl` không rỗng.

---

## 🟢 Nits

1. **`execa` v9 (`L607`):** Dùng sẵn `killDescendants: true`, `timeout`, `maxBuffer` của `execa` v9 thay vì tự viết `taskkill /T /F` / process group thủ công.
2. **Phiên bản `vitest` & `zod` (`L463–468`):** Ghi rõ `vitest >= 3.2` (cho `test.projects`), và lưu ý kiểm tra không xung đột peer-dep giữa `zod` v4 và `promptfoo` (`zod` v3) khi `npm install` ở Phase 1.
3. **ESLint & Config details (`L459, L469, L496–510, L522`):** Thêm `turndown-plugin-gfm` (hoặc `@truto/turndown-plugin-gfm`) vào danh sách cấm của ESLint; bỏ ghi chú suy đoán Node 20 EOL (L459); thêm cận `≥ 1` cho `maxTokensPerSource`, `maxTotalTokens`, `timeoutMs`; ghi quy tắc map biến môi trường `SKILLBUILDER_<SECTION>_<KEY>`; ghi rõ `userTestCommand` trong `04-eval.suite.yaml` ghi đè config khi sửa HITL.
4. **Tham chiếu & trình bày (`L435, L445–449, L535, L602, L652`):** Đổi "mục 12" (L435) thành "mục #12 của Detailed Implementation Plan"; thống nhất đường dẫn file test trong bảng Phase; làm rõ kiểm tra không TTY / `--yes` thuộc CLI `ImpactConfirmer`; xóa dòng trống thừa ở L602.
