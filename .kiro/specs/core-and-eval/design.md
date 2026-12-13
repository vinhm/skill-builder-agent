---
depends_on: [requirements.md, research.md]
id: core-and-eval
type: module-design
title: "core-and-eval — Headless core and quantitative eval engine"
status: active
parent: skillbuilder-architecture
---
# Tài liệu Thiết kế Kỹ thuật: `core-and-eval`

## Implementation status (import)

> **Đã hiện thực đầy đủ.** Toàn bộ lõi (config, errors, PRNG, prompts, schemas, ports, secret-redactor, StateStore, BudgetTracker, scorer, `test-gen`, `eval`) và toàn bộ adapter (`SecretlintScanner`, `ProcessRunner`, `CleanRoomWorkspace`, `TriggerTraceParser`, `ClaudeCliAdapter`, `CliLlmProvider`, `PromptfooEvalEngine`) cùng barrel `src/core/index.ts` / `src/adapters/index.ts` đã có. `npm run build` sinh đủ 4 entry kèm `.d.ts`; `typecheck`, `lint` xanh; **182 test** (21 file) pass, độ phủ nhánh `src/core/**` 90.82%.
>
> Sai lệch có chủ đích so với kế hoạch tệp: test đặt tại `tests/core/**`, `tests/adapters/**`, `tests/integration/**` (không dùng `tests/unit/**` như bảng File Ownership); `test:unit` / `test:integration` trỏ đúng các cây thực tế. `scripts/phase0-verify.ts` đã có và chạy `--dry-run` thành công, **chưa chạy với `claude` thật** nên các giả định Phase 0 (nhận biết kích hoạt, cô lập cấu hình user, tên sự kiện `stream-json`) vẫn là chưa xác nhận.

## Overview
**Purpose**: `core-and-eval` cung cấp nền tảng kiến trúc Hexagonal không giao diện (Headless Core), hệ thống cấu hình, lỗi chuẩn hóa, lưu trữ trạng thái nguyên tử, kiểm soát ngân sách tập trung, làm sạch bí mật, thực thi tiến trình an toàn, bộ điều hợp `claude -p`, kịch bản kiểm chứng Phase 0, và bộ máy đánh giá định lượng Agent Skills (`test-gen` và `eval`) cho **SkillBuilderAgent**.

**Users**: Đội ngũ kỹ thuật (Dev, QC/QA, BrSE) sử dụng trực tiếp năng lực đánh giá định lượng **CUJ 5 (`eval <skill-dir>`)** trên máy dev cục bộ; hai spec kế tiếp (`build-and-mcp` và `registry-and-cli`) tiêu thụ các port, schema và dịch vụ lõi do spec này ổn định.

### Goals
- Khởi tạo Single TypeScript Package (Node.js ≥ 22, ESM) với 3 subpath exports (`skillbuilder/core`, `skillbuilder/adapters`, `skillbuilder/cli`) và cưỡng chế ranh giới phụ thuộc tầng lõi bằng ESLint.
- Ổn định toàn bộ hợp đồng dữ liệu Zod (`schema_version: "1.0"`), cổng giao tiếp Hexagonal, `SkillBuilderError`, `StateStore` nguyên tử + `.lock`, và `BudgetTracker` tập trung.
- Hoàn thiện bộ kiểm chứng thực nghiệm Phase 0 cho `claude -p` và lớp adapter chạy `claude -p` an toàn (`extendEnv: false`, `ENV_ALLOWLIST`, `stdin`, tree-kill, thư mục tạm cô lập).
- Hiện thực trọn vẹn bộ máy `test-gen` (đọc trực tiếp `01-sources/*.md` hoặc bản sao skill) và `eval` (`promptfoo` matrix runner + duy nhất 1 đường pairwise judge qua `CliLlmProvider` + run-scoped baseline cache + 5 quy tắc CUJ 5).

### Non-Goals
- Không hiện thực ingest tài liệu cục bộ (`LocalFileConnector`, `chunker`) hay nguồn ngoài MCP (`AgentMcpSource`) — thuộc `build-and-mcp`.
- Không hiện thực `SkillCreatorAuthor`, `OptimizeController`, `PipelineOrchestrator`, `agentskills-validator`, `SKILL_DESIGN.md` — thuộc `build-and-mcp`.
- Không hiện thực `GitHubRegistryAdapter`, các lệnh CLI `commander` đầy đủ hay Ink `dashboard` — thuộc `registry-and-cli`.
- Không hỗ trợ `userTestCommand`, `fixtures`, baseline cache dùng chung nhiều run, lớp biến môi trường `SKILLBUILDER_*`, Docker sandbox, GitHub Copilot hoặc Web UI.

---

## Boundary Commitments

### This Spec Owns
- Cấu hình dự án, toolchain build/lint/test (`package.json`, `tsconfig.json`, `tsup.config.ts`, `vitest.config.ts`, `eslint.config.mjs`, `.gitignore`, `skillbuilder.config.example.json`) và 2 stub entry tối thiểu `src/cli/index.ts`, `src/cli/bin.ts` để build đủ 4 entry point từ Phase 1.
- Toàn bộ hợp đồng lõi dùng chung: `SkillBuilderError`, `SkillBuilderConfigSchema` + `loadConfig`, các schema artifact & LLM output có `schema_version: "1.0"`, toàn bộ Hexagonal Ports (`SourceConnector`, `LlmProvider`, `AgentRunnerAdapter`, `SecretScanner`, `ImpactConfirmer`, `EvalEngine`, `SkillAuthor`, `SkillRegistry`), `PipelineEvent`, `PrngUtility`, và `PromptRegistry` (hằng chuỗi TypeScript).
- Quản lý trạng thái và ngân sách lõi: `StateStore` (atomic write, `.lock`, `.skillbuilder/.gitignore`, `run-id`, baseline cache theo run) và `BudgetTracker` (giữ chỗ ngân sách, dự phòng `holdout`, ghi tập trung `metrics.json`).
- Dịch vụ làm sạch bí mật: `SecretRedactor` trong lõi kết hợp adapter `SecretlintScanner` (`@secretlint/core`).
- Hạ tầng chạy tiến trình & Claude CLI: `ProcessRunner` (`execa` với `extendEnv: false` + `ENV_ALLOWLIST` + stdin + tree-kill), `CleanRoomWorkspace`, `TriggerTraceParser`, `ClaudeCliAdapter`, `CliLlmProvider`, và `Phase0Harness`.
- Bộ máy đánh giá định lượng: `UnifiedScorer`, `PromptfooEvalEngine` (matrix runner + single pairwise judge qua `CliLlmProvider`), `TestGenStage`, và `EvalStage` (bao gồm 5 quy tắc CUJ 5).

### Out of Boundary
- Không sở hữu `src/core/utils/chunker.ts`, `src/core/stages/ingest.ts`, `design.ts`, `optimize.ts`, `package.ts`, `src/core/pipeline/orchestrator.ts`, `src/core/package/*`, `src/adapters/ingest/*`, `src/adapters/authoring/*` (`build-and-mcp`).
- Không sở hữu `src/adapters/registry/*`, `src/cli/commands/*`, `src/cli/dashboard/*` và logic ánh xạ mã thoát CLI thực tế (`registry-and-cli`).
- Không hấp thụ `ExecutionRuntime` / `HostExecGuard` (đã loại bỏ theo T49/T50), `AnalysisIRSchema` / `SkillDesignSpecSchema` / `03-design.spec.json` / `07-package.manifest.json` (đã loại bỏ theo T48).

### Allowed Dependencies
- **Upstream specs**: Không có (`Dependencies: none`).
- **Runtime & thư viện cho `src/core/`**: Chỉ Node.js built-in (`node:fs/promises`, `node:path`, `node:crypto`, `node:os`), `zod`, `yaml`. Cấm tuyệt đối import từ `src/adapters/`, `src/cli/`, `@secretlint/*`, `secretlint`, `execa`, `promptfoo`, `@octokit/rest`, `commander`, `ink`, `react`, `globby`, `isbinaryfile`, `mammoth`, `turndown`, `unpdf`.
- **Runtime & thư viện cho `src/adapters/`**: Được phép import từ `src/core/` (chỉ qua types/ports/errors/schemas), Node.js built-in, `execa`, `@secretlint/core`, `@secretlint/secretlint-rule-preset-recommend`, `promptfoo`, `zod`.
- **Hướng phụ thuộc bắt buộc**: `CoreErrors / ArtifactSchemas / ConfigLoader / CorePorts` → `Core Utilities / Security / Pipeline / Scoring / Stages` ← `Adapters` ← `CLI` (một chiều, không vòng lặp).

### Revalidation Triggers
Bất kỳ thay đổi nào sau đây buộc hai spec downstream (`build-and-mcp`, `registry-and-cli`) phải kiểm tra lại tích hợp:
- Thay đổi chữ ký bất kỳ port nào trong `src/core/ports/interfaces.ts` (`SourceConnector`, `LlmProvider`, `AgentRunnerAdapter`, `SecretScanner`, `ImpactConfirmer`, `EvalEngine`, `SkillAuthor`, `SkillRegistry`).
- Thay đổi trường bắt buộc hoặc giá trị `schema_version` trong `src/core/schemas/artifacts.ts` hay `SkillBuilderConfigSchema`.
- Thay đổi tập giá trị `ErrorKind` trong `src/core/errors.ts` hoặc `RunState` trong `RunManifestSchema`.
- Thay đổi định dạng lưu trữ trong `.skillbuilder/runs/<run-id>/` hoặc quy ước `TriggerTrace` sau kết quả thực nghiệm Phase 0.

---

## Architecture

### Architecture Pattern & Boundary Map

```mermaid
graph TB
    subgraph CoreLayer
        CoreErrors[CoreErrors]
        ConfigLoader[ConfigLoader]
        ArtifactSchemas[ArtifactSchemas]
        CorePorts[CorePorts]
        PrngUtility[PrngUtility]
        PromptRegistry[PromptRegistry]
        SecretRedactor[SecretRedactor]
        StateStore[StateStore]
        BudgetTracker[BudgetTracker]
        UnifiedScorer[UnifiedScorer]
        TestGenStage[TestGenStage]
        EvalStage[EvalStage]
        CoreBarrel[CoreBarrel]
    end

    subgraph AdaptersLayer
        SecretlintScanner[SecretlintScanner]
        ProcessRunner[ProcessRunner]
        CleanRoomWorkspace[CleanRoomWorkspace]
        TriggerTraceParser[TriggerTraceParser]
        ClaudeCliAdapter[ClaudeCliAdapter]
        CliLlmProvider[CliLlmProvider]
        PromptfooEvalEngine[PromptfooEvalEngine]
        AdaptersBarrel[AdaptersBarrel]
    end

    subgraph ExternalRuntime
        ClaudeCli[Claude CLI]
        PromptfooLib[Promptfoo Runner]
        SecretlintLib[Secretlint Engine]
        LocalFs[Local Filesystem]
    end

    StateStore --> ArtifactSchemas
    StateStore --> CoreErrors
    StateStore --> LocalFs
    BudgetTracker --> StateStore
    BudgetTracker --> CoreErrors
    SecretRedactor --> CorePorts
    TestGenStage --> CorePorts
    TestGenStage --> StateStore
    TestGenStage --> PrngUtility
    TestGenStage --> PromptRegistry
    EvalStage --> CorePorts
    EvalStage --> StateStore
    EvalStage --> UnifiedScorer
    EvalStage --> SecretRedactor
    EvalStage --> BudgetTracker

    SecretlintScanner --> CorePorts
    SecretlintScanner --> SecretlintLib
    ClaudeCliAdapter --> ProcessRunner
    ClaudeCliAdapter --> CleanRoomWorkspace
    ClaudeCliAdapter --> TriggerTraceParser
    ClaudeCliAdapter --> CorePorts
    CliLlmProvider --> ProcessRunner
    CliLlmProvider --> PromptRegistry
    CliLlmProvider --> CorePorts
    PromptfooEvalEngine --> CorePorts
    PromptfooEvalEngine --> UnifiedScorer
    PromptfooEvalEngine --> PrngUtility
    PromptfooEvalEngine --> PromptfooLib
    ProcessRunner --> ClaudeCli
```

**Architecture Integration**:
- **Selected pattern**: Hexagonal (Ports & Adapters) trong một Single TypeScript Package. Toàn bộ tầng lõi giao tiếp với thế giới bên ngoài thông qua interfaces ở `src/core/ports/interfaces.ts`.
- **Dependency direction**: `Types/Errors/Schemas/Ports` → `Core Services & Stages` ← `Adapters` ← `CLI`. ESLint `no-restricted-imports` cưỡng chế tự động ranh giới cho `src/core/**`.
- **Single grading path (T44)**: `PromptfooEvalEngine` chỉ dùng `promptfoo` làm bộ chạy ma trận (`with-skill` / `no-skill`, `concurrency`, `repeats`), tắt hoàn toàn grader mặc định của `promptfoo`, và chạy pairwise judge duy nhất qua `LlmProvider.generateStructured`.
- **Steering compliance**: Tuân thủ 100% quyết định Review 2 đã chốt trong `roadmap.md` và `brief.md`.

### Technology Stack

| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| Runtime & Language | Node.js ≥ 22, TypeScript 5.x (ESM, `NodeNext`) | Nền tảng thực thi và kiểm kiểu tĩnh nghiêm ngặt (`strict`, `noUncheckedIndexedAccess`) | Bắt buộc đuôi `.js` cho import tương đối |
| Build & Lint | `tsup` 8.x, `eslint` 9.x + `typescript-eslint` 8.x | Biên dịch 4 entry points kèm `.d.ts`; cưỡng chế `no-restricted-imports` cho `src/core/**` | Dùng `patterns` cho `@secretlint/*`, `**/adapters/**`, `**/cli/**` |
| Testing | `vitest` 3.x + `@vitest/coverage-v8` | Unit test (`tests/unit/**`) và Integration test (`tests/integration/**`) | Mục tiêu ≥ 85% branch coverage cho `src/core/**` |
| Schema & Serialization | `zod` 4.x, `yaml` 2.x | Kiểm định runtime artifact (`schema_version: "1.0"`), config và đọc/ghi `04-eval.suite.yaml` | Hỗ trợ `z.toJSONSchema` cho `CliLlmProvider` |
| Process Execution | `execa` 9.x | Thực thi `claude -p` ổn định trên Windows & POSIX với `extendEnv: false`, `stdin`, tree-kill | Không kế thừa `process.env` |
| Secret Scanning | `@secretlint/core` + `@secretlint/secretlint-rule-preset-recommend` | Adapter `SecretlintScanner` quét bí mật trong `src/adapters/security/` | Cô lập khỏi `src/core/` qua port `SecretScanner` |
| Eval Matrix Runner | `promptfoo` (ghim phiên bản) | Chạy ma trận `with-skill` / `no-skill` với custom providers, `concurrency`, `repeats` | Tắt telemetry và cache nội bộ trước khi dynamic import |

---

## File Structure Plan

Bảng sở hữu tệp sau ánh xạ trực tiếp từng thành phần thiết kế sang đường dẫn vật lý, làm cơ sở biên dịch `_Boundary:_` và `Mandate` trong quá trình hiện thực.

### File Ownership Table

| Component | File Paths | Single Responsibility |
|-----------|------------|----------------------|
| `PackageScaffold` | `package.json`, `tsconfig.json`, `tsup.config.ts`, `vitest.config.ts`, `eslint.config.mjs`, `.gitignore`, `skillbuilder.config.example.json`, `src/cli/index.ts`, `src/cli/bin.ts` | Cấu hình gói ESM, subpath exports, build/test/lint hexagonal và stub entry CLI cho build Phase 1 |
| `CoreErrors` | `src/core/errors.ts` | Định nghĩa `ErrorKind`, `SkillBuilderError` và hàm helper tạo lỗi chuẩn hóa không gọi `process.exit` |
| `ConfigLoader` | `src/core/config/schema.ts`, `src/core/config/loader.ts` | Zod schema cấu hình `SkillBuilderConfigSchema`, hằng số cố định và hàm `loadConfig` (CLI > file > default, không `SKILLBUILDER_*`) |
| `ArtifactSchemas` | `src/core/schemas/artifacts.ts`, `src/core/schemas/llm-outputs.ts` | Toàn bộ Zod schema có `schema_version: "1.0"` cho run artifacts, manifest, baseline cache, metrics và đầu ra LLM (`test-gen`, `judge-pairwise`) |
| `CorePorts` | `src/core/ports/interfaces.ts` | Khai báo các Hexagonal Ports (`SourceConnector`, `LlmProvider`, `AgentRunnerAdapter`, `SecretScanner`, `ImpactConfirmer`, `EvalEngine`, `SkillAuthor`, `SkillRegistry`) và `PipelineEvent` |
| `PrngUtility` | `src/core/utils/prng.ts` | Bộ sinh số ngẫu nhiên có seed cố định (`mulberry32`) và hàm `shuffleWithSeed` tái lập được |
| `PromptRegistry` | `src/core/prompts/registry.ts` | Lưu trữ toàn bộ mẫu prompt hệ thống dưới dạng hằng số TS và hàm `renderPrompt(name, vars)` an toàn |
| `SecretRedactor` | `src/core/security/secret-redactor.ts` | Dịch vụ làm sạch bí mật kết hợp `SecretScanner` port và luật regex riêng (Notion, Atlassian, Backlog, Anthropic), kèm `assertNoSecrets` |
| `StateStore` | `src/core/pipeline/state-store.ts` | Quản lý `.skillbuilder/runs/<run-id>/`, ghi nguyên tử (temp+rename), `.lock` kiểm tra PID, `.skillbuilder/.gitignore`, `baseline-cache.json` theo run và kiểm định khi `resume` |
| `BudgetTracker` | `src/core/pipeline/budget-tracker.ts` | Kiểm soát trần `maxAgentCalls`/`maxCostUsd`/`maxTokens`/`maxMinutes`, dự phòng ngân sách `holdout`, và ghi tập trung `metrics.json` an toàn song song |
| `UnifiedScorer` | `src/core/scoring/scorer.ts` | Tính `triggerPrecision` (xử lý 0/0), `triggerRecall`, `triggerF1`, `qualityWinRate`, `score`, `passed`, thống kê case `origin: "user"` và `onlyGeneratedTests` |
| `TestGenStage` | `src/core/stages/test-gen.ts` | Sinh `04-eval.suite.yaml` từ `01-sources/*.md` (luồng `build`) hoặc `runs/<run-id>/skill/` (luồng `eval`), chia tập opt/holdout (~10/22) bằng `PrngUtility` |
| `EvalStage` | `src/core/stages/eval.ts` | Điều phối chạy `EvalEngine`, kiểm tra đủ loại case và ngưỡng lỗi hạ tầng, che bí mật và lưu `eval.report.json`, `trigger-trace.json`, `transcripts/*.jsonl`, hiện thực đủ 5 quy tắc CUJ 5 |
| `CoreBarrel` | `src/core/index.ts` | Điểm xuất công khai `skillbuilder/core` |
| `SecretlintScanner` | `src/adapters/security/secretlint-scanner.ts` | Hiện thực `SecretScanner` bọc `@secretlint/core` + `@secretlint/secretlint-rule-preset-recommend` |
| `ProcessRunner` | `src/adapters/runtime/process-runner.ts` | Hiện thực `runProcess` qua `execa` với `extendEnv: false`, `ENV_ALLOWLIST`, `stdin`, `maxBufferBytes` và tree-kill đa nền tảng |
| `CleanRoomWorkspace` | `src/adapters/runners/clean-room.ts` | Khởi tạo và dọn dẹp `os.tmpdir()/sba-eval-<id>`, sao chép skill vào `.claude/skills/<name>/` cho nhánh `with-skill` |
| `TriggerTraceParser` | `src/adapters/runners/trigger-trace.ts` | Phân tích luồng `stream-json` JSONL của `claude -p` thành `TriggerTrace`, `toolResults`, `usage` và chuẩn hóa đường dẫn |
| `ClaudeCliAdapter` | `src/adapters/runners/claude-cli-adapter.ts` | Hiện thực `AgentRunnerAdapter` gọi `claude -p` qua `ProcessRunner`, `CleanRoomWorkspace`, `TriggerTraceParser`, xử lý retry lỗi tạm thời và phân loại lỗi quota |
| `CliLlmProvider` | `src/adapters/llm/cli-llm-provider.ts` | Hiện thực `LlmProvider` gọi `claude -p` không cấp tool (`--tools ""`) trong thư mục tạm rỗng, hỗ trợ `opts.model`, kiểm định Zod và thử lại tối đa 2 lần |
| `PromptfooEvalEngine` | `src/adapters/eval/promptfoo-adapter.ts` | Hiện thực `EvalEngine` bọc `promptfoo` matrix runner (`with-skill` vs `no-skill`), run-scoped baseline cache, bỏ qua `no-skill` cho `trigger-*`, và chấm pairwise judge duy nhất qua `LlmProvider` |
| `AdaptersBarrel` | `src/adapters/index.ts` | Điểm xuất công khai `skillbuilder/adapters` |
| `Phase0Harness` | `scripts/phase0-verify.ts`, `tests/fixtures/runner-events/claude/.gitkeep` | Script kiểm chứng thực nghiệm độc lập với `claude -p` thật và thư mục lưu fixture JSONL đã che bí mật |
| `UnitTests` | `tests/unit/import-boundary.test.ts`, `tests/unit/config.test.ts`, `tests/unit/schemas.test.ts`, `tests/unit/secret-redactor.test.ts`, `tests/unit/state-store.test.ts`, `tests/unit/budget-tracker.test.ts`, `tests/unit/prng-and-prompts.test.ts`, `tests/unit/scorer.test.ts`, `tests/unit/process-runner.test.ts`, `tests/unit/trigger-trace.test.ts`, `tests/unit/claude-cli-adapter.test.ts`, `tests/unit/cli-llm-provider.test.ts`, `tests/unit/test-gen.test.ts`, `tests/unit/eval-stage.test.ts` | Bộ kiểm thử đơn vị phủ ≥ 85% nhánh của `src/core/**` và kiểm chứng toàn bộ adapter |
| `IntegrationTests` | `tests/integration/eval-e2e.test.ts` | Kiểm thử tích hợp đầu-cuối cho luồng `test-gen` + `eval` (CUJ 5) với adapter giả, baseline cache, pairwise judge và `resume` |

### Directory Structure
```text
.
├── package.json
├── tsconfig.json
├── tsup.config.ts
├── vitest.config.ts
├── eslint.config.mjs
├── .gitignore
├── skillbuilder.config.example.json
├── scripts/
│   └── phase0-verify.ts
├── src/
│   ├── core/
│   │   ├── index.ts
│   │   ├── errors.ts
│   │   ├── config/
│   │   │   ├── schema.ts
│   │   │   └── loader.ts
│   │   ├── schemas/
│   │   │   ├── artifacts.ts
│   │   │   └── llm-outputs.ts
│   │   ├── ports/
│   │   │   └── interfaces.ts
│   │   ├── utils/
│   │   │   └── prng.ts
│   │   ├── prompts/
│   │   │   └── registry.ts
│   │   ├── security/
│   │   │   └── secret-redactor.ts
│   │   ├── pipeline/
│   │   │   ├── state-store.ts
│   │   │   └── budget-tracker.ts
│   │   ├── scoring/
│   │   │   └── scorer.ts
│   │   └── stages/
│   │       ├── test-gen.ts
│   │       └── eval.ts
│   ├── adapters/
│   │   ├── index.ts
│   │   ├── security/
│   │   │   └── secretlint-scanner.ts
│   │   ├── runtime/
│   │   │   └── process-runner.ts
│   │   ├── runners/
│   │   │   ├── clean-room.ts
│   │   │   ├── trigger-trace.ts
│   │   │   └── claude-cli-adapter.ts
│   │   ├── llm/
│   │   │   └── cli-llm-provider.ts
│   │   └── eval/
│   │       └── promptfoo-adapter.ts
│   └── cli/
│       ├── index.ts
│       └── bin.ts
└── tests/
    ├── fixtures/
    │   └── runner-events/
    │       └── claude/
    │           └── .gitkeep
    ├── unit/
    │   └── *.test.ts
    └── integration/
        └── eval-e2e.test.ts
```

---

## System Flows

### Flow 1: Luồng Đánh Giá Ma Trận `promptfoo` + Pairwise Judge Duy Nhất (CUJ 5 & Build Eval)

```mermaid
sequenceDiagram
    participant Stage as EvalStage
    participant Budget as BudgetTracker
    participant Engine as PromptfooEvalEngine
    participant Cache as StateStore
    participant Runner as ClaudeCliAdapter
    participant Judge as CliLlmProvider
    participant Scorer as UnifiedScorer

    Stage->>Cache: Acquire lock and read baseline-cache
    Stage->>Engine: runSuite with skillDir and suite
    Engine->>Engine: Disable promptfoo telemetry and cache
    loop Each case in suite
        alt Trigger case
            Engine->>Budget: reserve agent call
            Engine->>Runner: runPrompt with-skill arm only
            Runner-->>Engine: RunnerOutput and TriggerTrace
            Engine->>Budget: record usage to metrics
        else Quality case
            Engine->>Budget: reserve agent call
            Engine->>Runner: runPrompt with-skill arm
            Runner-->>Engine: withSkill output
            Engine->>Budget: record usage to metrics
            Engine->>Cache: lookup no-skill baseline by caseId and model
            alt Cache miss
                Engine->>Budget: reserve agent call
                Engine->>Runner: runPrompt no-skill arm
                Runner-->>Engine: noSkill output
                Engine->>Cache: save baseline-cache atomically
                Engine->>Budget: record usage to metrics
            end
            Engine->>Budget: reserve judge call
            Engine->>Judge: generateStructured judge-pairwise with seeded AB order
            Judge-->>Engine: winner A B or tie and reason
            Engine->>Budget: record judge usage
        end
    end
    Engine->>Scorer: score case results
    Scorer-->>Engine: EvalReport
    Stage->>Cache: redact transcripts and write reports atomically
```

**Flow Decisions**:
- Case `trigger-positive` / `trigger-negative` bỏ qua nhánh `no-skill` để giảm ~40% số lượt gọi agent (N7).
- Mỗi case lặp `repeats` lần (số lẻ ≥ 1); trạng thái kích hoạt quyết định theo đa số.
- Nếu nhánh `with-skill` của case `quality` bị `timedOut`, không gọi bộ chấm và tính thua (`0`) ngay lập tức (T54).
- Nếu số case lỗi hạ tầng vượt đồng thời `> 10%` và `≥ 2` (`max(2, ceil(0.1 * totalCases))`), `EvalStage` ném `SkillBuilderError("INFRA_ERROR")`.

### Flow 2: Vòng Đời Trạng Thái & Khóa Phiên Chạy

```mermaid
stateDiagram-v2
    [*] --> RUNNING
    RUNNING --> PAUSED_HITL
    RUNNING --> PASSED
    RUNNING --> FAILED
    RUNNING --> BUDGET_EXCEEDED
    RUNNING --> ABORTED
    PAUSED_HITL --> RUNNING
    FAILED --> RUNNING
    BUDGET_EXCEEDED --> RUNNING
    ABORTED --> RUNNING
```

**Flow Decisions**:
- `PAUSED_HITL`, `FAILED`, `BUDGET_EXCEEDED`, và `ABORTED` (khi artifact bước tiền đề hợp lệ) đều có thể chuyển về `RUNNING` thông qua `resume` (T58).
- Khi tiến trình thứ hai gặp `.lock` đang còn sống, `StateStore` ném `SkillBuilderError("LOCK_CONFLICT")` và tuyệt đối không ghi đè `manifest.json` của tiến trình đang chạy (N9).

---

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1 | Node ≥ 22 ESM, 3 subpath exports | `PackageScaffold`, `CoreBarrel`, `AdaptersBarrel` | Package exports (`./core`, `./adapters`, `./cli`) | — |
| 1.2 | Cưỡng chế ranh giới import `src/core/**` bằng ESLint | `PackageScaffold`, `UnitTests` | ESLint `no-restricted-imports` | — |
| 1.3 | Tự tạo `.skillbuilder/.gitignore` chứa `*` | `StateStore` | `StateStore.ensureRoot()` | — |
| 2.1 | Thứ tự ưu tiên cấu hình (CLI > file > default, không `SKILLBUILDER_*`) | `ConfigLoader` | `loadConfig(cwd, cliOverrides)` | — |
| 2.2 | Báo lỗi rõ khóa khi cấu hình sai kiểu/khoảng | `ConfigLoader`, `CoreErrors` | `SkillBuilderConfigSchema`, `SkillBuilderError` | — |
| 2.3 | Tắt mặc định `allowScriptGeneration` & `allowScripts`, cấm vô hạn | `ConfigLoader` | `SkillBuilderConfigSchema` | — |
| 2.4 | Không lưu secret trong config và `manifest.json` | `ConfigLoader`, `StateStore` | `sanitizeConfigSnapshot()` | — |
| 2.5 | `SkillBuilderError { kind }`, core không gọi `process.exit` | `CoreErrors` | `SkillBuilderError`, `ErrorKind` | Flow 2 |
| 3.1 | `schema_version: "1.0"` cho mọi artifact | `ArtifactSchemas`, `StateStore` | Zod artifact schemas | — |
| 3.2 | `run-id` sắp xếp thời gian, `RunManifestSchema` đầy đủ (`kind`, `seed`, `model`...) | `StateStore`, `ArtifactSchemas` | `StateStore.createRun()`, `RunManifest` | Flow 2 |
| 3.3 | Ghi nguyên tử (temp + rename) cho mọi artifact | `StateStore` | `writeAtomicJson()`, `writeAtomicText()` | Flow 1, 2 |
| 3.4 | Khóa `.lock` độc quyền bảo vệ run đang chạy | `StateStore`, `CoreErrors` | `acquireLock()`, `releaseLock()` | Flow 2 |
| 3.5 | Thu hồi khóa `.lock` khi PID chủ khóa đã chết | `StateStore` | `acquireLock()` | Flow 2 |
| 3.6 | Kiểm tra `schema_version` & artifact bắt buộc khi `resume` | `StateStore`, `CoreErrors` | `validateForResume()` | Flow 2 |
| 4.1 | Giữ chỗ ngân sách tập trung & chừa phần dự phòng `holdout` | `BudgetTracker` | `BudgetTracker.reserve()`, `setHoldoutReserve()` | Flow 1 |
| 4.2 | Dừng `BUDGET_EXCEEDED` khi chạm trần hoặc hết quota thuê bao | `BudgetTracker`, `ClaudeCliAdapter` | `SkillBuilderError("BUDGET_EXCEEDED")` | Flow 1, 2 |
| 4.3 | Ghi tập trung `metrics.json` nguyên tử, an toàn song song | `BudgetTracker`, `StateStore` | `BudgetTracker.record(usage)` | Flow 1 |
| 5.1 | Che bí mật (GitHub/AWS/private key + Notion/Atlassian/Backlog/Anthropic) | `SecretRedactor`, `SecretlintScanner` | `SecretScanner`, `redactSecrets()` | Flow 1 |
| 5.2 | Không che nhầm SHA-256, UUID, base64 thông thường | `SecretRedactor`, `SecretlintScanner` | `redactSecrets()` | — |
| 5.3 | Gọi redaction tại các điểm lõi và cung cấp hàm chặn `publish` | `SecretRedactor`, `EvalStage`, `CliLlmProvider` | `redactSecrets()`, `assertNoSecrets()` | Flow 1 |
| 5.4 | `stdin`, `maxBufferBytes`, `extendEnv: false` + `ENV_ALLOWLIST` | `ProcessRunner` | `runProcess()`, `ENV_ALLOWLIST` | Flow 1 |
| 5.5 | Tree-kill đa nền tảng (Windows `taskkill /T /F`, POSIX process group) | `ProcessRunner` | `runProcess()`, `ProcessResult.timedOut` | Flow 1 |
| 6.1 | Bộ kiểm chứng thực nghiệm Phase 0 cho `claude -p` | `Phase0Harness` | `scripts/phase0-verify.ts` | — |
| 6.2 | Clean-room workspace `os.tmpdir()/sba-eval-<id>`, allowlist tool theo loại lượt | `CleanRoomWorkspace`, `ClaudeCliAdapter` | `prepareCleanRoom()`, `TOOL_ALLOWLISTS` | Flow 1 |
| 6.3 | Phân tích `stream-json` JSONL thành `TriggerTrace`, `toolResults`, `usage` | `TriggerTraceParser` | `parseClaudeStreamJsonl()` | Flow 1 |
| 6.4 | Retry lỗi hạ tầng tạm thời và phân biệt lỗi quota thuê bao | `ClaudeCliAdapter` | `AgentRunnerAdapter.runPrompt()` | Flow 1 |
| 6.5 | `CliLlmProvider` không tool, hỗ trợ `opts.model`, retry sai schema tối đa 2 lần | `CliLlmProvider` | `LlmProvider.generateStructured()` | Flow 1 |
| 6.6 | Đóng gói prompt dưới dạng hằng số TS kèm nội suy biến an toàn | `PromptRegistry` | `renderPrompt(name, vars)` | Flow 1 |
| 7.1 | `test-gen` luồng `build` đọc trực tiếp `01-sources/*.md` | `TestGenStage` | `runTestGenStage()` | — |
| 7.2 | `test-gen` luồng `eval` đọc từ `runs/<run-id>/skill/` | `TestGenStage` | `runTestGenStage()` | — |
| 7.3 | Sinh đủ 3 loại case (`trigger-positive`, `trigger-negative`, `quality` có `rubric`) | `TestGenStage`, `ArtifactSchemas` | `EvalSuiteSchema`, `TestGenOutputSchema` | — |
| 7.4 | Chia tập opt/holdout (~10/22) bằng PRNG seed, user test luôn vào `holdout` | `TestGenStage`, `PrngUtility` | `splitSuiteCases()` | — |
| 8.1 | Ma trận `promptfoo`, `concurrency`, `repeats` lẻ, bỏ `no-skill` cho `trigger-*` | `PromptfooEvalEngine` | `EvalEngine.runSuite()` | Flow 1 |
| 8.2 | Run-scoped baseline cache trong `runs/<run-id>/`, vô hiệu khi đổi model | `PromptfooEvalEngine`, `StateStore` | `BaselineCacheSchema` | Flow 1 |
| 8.3 | Duy nhất 1 đường pairwise judge qua `LlmProvider`, seeded A/B, timeout tính thua | `PromptfooEvalEngine`, `CliLlmProvider` | `JudgePairwiseOutputSchema` | Flow 1 |
| 8.4 | Tính `TriggerF1` (0/0→0), `QualityWinRate`, `Score`, `passed`, `userCasesSummary`, `cases[]` | `UnifiedScorer`, `EvalStage` | `computeEvalReport()` | Flow 1 |
| 8.5 | Lỗi cấu hình khi thiếu loại case; dừng lỗi hạ tầng khi vượt ngưỡng lỗi | `UnifiedScorer`, `EvalStage` | `SkillBuilderError` | Flow 1 |
| 8.6 | 5 quy tắc CUJ 5 (`kind: "eval"`, copy skill, chấm 1 lần, không optimize/package) | `EvalStage`, `StateStore` | `runEvalStage()` | Flow 1 |

---

## Components and Interfaces

### Summary Table

| Component | Layer | Intent | Req Coverage | Key Dependencies (P0/P1) | Contracts |
|-----------|-------|--------|--------------|--------------------------|-----------|
| `CoreErrors` | Core | Chuẩn hóa lỗi miền/hạ tầng theo `ErrorKind` | 2.2, 2.5, 3.4, 3.6, 4.2, 8.5 | — | Service |
| `ConfigLoader` | Core | Schema cấu hình và nạp ưu tiên CLI > file > default | 2.1, 2.2, 2.3, 2.4 | `CoreErrors` (P0), `zod` (P0) | Service |
| `ArtifactSchemas` | Core | Định nghĩa toàn bộ Zod schema `schema_version: "1.0"` | 3.1, 3.2, 7.3, 8.2, 8.4 | `zod` (P0) | State |
| `CorePorts` | Core | Hợp đồng giao tiếp Hexagonal cho toàn hệ thống | 1.1, 5.1, 6.4, 6.5, 8.1 | `ArtifactSchemas` (P0) | Service, Event |
| `PrngUtility` | Core | PRNG `mulberry32` có seed cố định | 7.4, 8.3 | — | Service |
| `PromptRegistry` | Core | Hằng số prompt TS và hàm nội suy biến | 6.6 | `CoreErrors` (P1) | Service |
| `SecretRedactor` | Core | Che bí mật kết hợp `SecretScanner` + custom regex | 5.1, 5.2, 5.3 | `CorePorts` (P0), `CoreErrors` (P0) | Service |
| `StateStore` | Core | Quản lý `.skillbuilder/runs/<run-id>/`, atomic write, `.lock`, baseline cache | 1.3, 3.1–3.6, 8.2, 8.6 | `ArtifactSchemas` (P0), `CoreErrors` (P0) | State |
| `BudgetTracker` | Core | Kiểm soát ngân sách tập trung và ghi `metrics.json` | 4.1, 4.2, 4.3 | `StateStore` (P0), `CoreErrors` (P0) | State, Service |
| `UnifiedScorer` | Core | Tính điểm `TriggerF1`, `QualityWinRate`, `Score`, `passed` | 8.4, 8.5 | `ArtifactSchemas` (P0), `CoreErrors` (P0) | Service |
| `TestGenStage` | Core | Sinh `04-eval.suite.yaml` độc lập và chia tập opt/holdout | 7.1, 7.2, 7.3, 7.4 | `CorePorts` (P0), `StateStore` (P0), `PrngUtility` (P0), `PromptRegistry` (P0) | Service |
| `EvalStage` | Core | Điều phối `eval`, áp 5 quy tắc CUJ 5, kiểm ngưỡng lỗi hạ tầng | 5.3, 8.4, 8.5, 8.6 | `CorePorts` (P0), `StateStore` (P0), `UnifiedScorer` (P0), `SecretRedactor` (P0), `BudgetTracker` (P0) | Service |
| `SecretlintScanner` | Adapter | Bọc `@secretlint/core` cho port `SecretScanner` | 5.1, 5.2 | `CorePorts` (P0), `@secretlint/core` (P0) | Service |
| `ProcessRunner` | Adapter | Thực thi tiến trình an toàn (`extendEnv: false`, stdin, tree-kill) | 5.4, 5.5 | `execa` (P0), `CoreErrors` (P0) | Service |
| `CleanRoomWorkspace` | Adapter | Quản lý thư mục tạm cô lập `os.tmpdir()/sba-eval-<id>` | 6.2 | `node:fs/promises` (P0) | Service |
| `TriggerTraceParser` | Adapter | Parse `stream-json` JSONL thành `TriggerTrace`, `toolResults`, `usage` | 6.3 | `ArtifactSchemas` (P0) | Service |
| `ClaudeCliAdapter` | Adapter | Hiện thực `AgentRunnerAdapter` chạy `claude -p` kèm retry & quota detection | 4.2, 6.2, 6.3, 6.4 | `ProcessRunner` (P0), `CleanRoomWorkspace` (P0), `TriggerTraceParser` (P0), `CorePorts` (P0) | Service |
| `CliLlmProvider` | Adapter | Hiện thực `LlmProvider` chạy `claude -p` không tool, retry schema ≤ 2 lần | 5.3, 6.5, 6.6 | `ProcessRunner` (P0), `PromptRegistry` (P0), `SecretRedactor` (P0), `CorePorts` (P0) | Service |
| `PromptfooEvalEngine` | Adapter | Hiện thực `EvalEngine` bọc `promptfoo` matrix + single pairwise judge | 8.1, 8.2, 8.3 | `promptfoo` (P0), `CorePorts` (P0), `UnifiedScorer` (P0), `PrngUtility` (P0), `StateStore` (P0) | Service |
| `Phase0Harness` | Script | Kịch bản kiểm chứng thực nghiệm `claude -p` độc lập | 6.1 | `execa` (P1) | Batch |

---

### Core Layer

#### `CoreErrors` (`src/core/errors.ts`)
| Field | Detail |
|-------|--------|
| Intent | Chuẩn hóa toàn bộ lỗi trong lõi để tách biệt khỏi mã thoát tiến trình của tầng CLI |
| Requirements | 2.2, 2.5, 3.4, 3.6, 4.2, 8.5 |

**Contracts**: Service [x] / State [ ]

```typescript
export type ErrorKind =
  | "CONFIG_INVALID"
  | "LOCK_CONFLICT"
  | "SCHEMA_MISMATCH"
  | "BUDGET_EXCEEDED"
  | "INFRA_ERROR"
  | "AUTH_ERROR"
  | "SECRET_DETECTED"
  | "VALIDATION_ERROR"
  | "USER_DECLINED"
  | "ABORTED";

export interface SkillBuilderErrorDetails {
  readonly filePath?: string;
  readonly configKey?: string;
  readonly cause?: unknown;
  readonly context?: Readonly<Record<string, unknown>>;
}

export class SkillBuilderError extends Error {
  readonly kind: ErrorKind;
  readonly details: SkillBuilderErrorDetails;
  constructor(kind: ErrorKind, message: string, details?: SkillBuilderErrorDetails);
}
```
- **Invariants**: Mọi hàm trong `src/core/` không bao giờ gọi `process.exit()`. Tầng `registry-and-cli` ánh xạ `BUDGET_EXCEEDED` → mã `3`, các lỗi `CONFIG_INVALID`/`LOCK_CONFLICT`/`SCHEMA_MISMATCH`/`INFRA_ERROR`/`AUTH_ERROR`/`SECRET_DETECTED`/`VALIDATION_ERROR`/`USER_DECLINED`/`ABORTED` → mã `2`.

#### `ConfigLoader` (`src/core/config/schema.ts`, `src/core/config/loader.ts`)
| Field | Detail |
|-------|--------|
| Intent | Định nghĩa cấu hình mặc định an toàn và nạp cấu hình theo thứ tự CLI > file > mặc định |
| Requirements | 2.1, 2.2, 2.3, 2.4 |

**Contracts**: Service [x]

```typescript
export const FIXED_SCORING_WEIGHTS = {
  triggerF1: 0.5,
  qualityWinRate: 0.5,
} as const;

export const FIXED_OPTIMIZE_CONSTANTS = {
  plateauWindow: 2,
  minDelta: 0.02,
} as const;

export const FIXED_QUALITY_FLOOR = 0.6 as const;

export interface LoadConfigOptions {
  readonly cwd: string;
  readonly cliOverrides?: PartialDeep<SkillBuilderConfig>;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export function loadConfig(options: LoadConfigOptions): Promise<SkillBuilderConfig>;
export function sanitizeConfigSnapshot(config: SkillBuilderConfig): SkillBuilderConfig;
```
- **Decisions**:
  - `design.allowScriptGeneration` mặc định `false`, `skillCreator.allowScripts` mặc định `false` (T45).
  - `eval.repeats` dùng `.int().min(1).refine(n => n % 2 === 1, "repeats must be odd")`, mặc định `1` (T54).
  - `eval.positiveCases` = `12`, `eval.negativeCases` = `12`, `eval.qualityCases` = `8`, `eval.holdoutRatio` = `0.7` (T54 → ~10 `optimization` / ~22 `holdout`).
  - `mcp.allowedReadTools`: `Record<string, string[]>` mặc định `{}` (chuẩn bị cho T41 ở `build-and-mcp`).
  - Không đọc bất kỳ biến `SKILLBUILDER_*` nào; biến môi trường `env` chỉ đọc `GITHUB_API_URL` cho `github.apiUrl` (T68).

#### `CorePorts` (`src/core/ports/interfaces.ts`)
| Field | Detail |
|-------|--------|
| Intent | Định nghĩa toàn bộ cổng giao tiếp Hexagonal giữa `core` và `adapters` cho cả V1 |
| Requirements | 1.1, 5.1, 6.4, 6.5, 8.1 |

**Contracts**: Service [x] / Event [x]

```typescript
export interface PreflightStatus {
  readonly ok: boolean;
  readonly problems: readonly string[];
}

export interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly costUsd: number | null;
}

export interface SecretFinding {
  readonly ruleId: string;
  readonly startIndex: number;
  readonly endIndex: number;
}

export interface SecretScanner {
  scan(text: string): Promise<readonly SecretFinding[]>;
}

export interface LlmGenerateOptions {
  readonly model?: string;
  readonly timeoutMs?: number;
}

export interface LlmStructuredResult<T> {
  readonly data: T;
  readonly usage: TokenUsage;
  readonly modelUsed: string;
}

export interface LlmProvider {
  generateStructured<T>(
    promptName: PromptName,
    vars: Readonly<Record<string, string>>,
    schema: ZodType<T>,
    opts?: LlmGenerateOptions
  ): Promise<LlmStructuredResult<T>>;
}

export type PromptName =
  | "test-gen"
  | "judge-pairwise"
  | "design"
  | "optimize"
  | "author-fallback"
  | "mcp-ingest";

export interface RunnerInput {
  readonly caseId: string;
  readonly arm: "with-skill" | "no-skill";
  readonly prompt: string;
  readonly skillDir: string | null;
  readonly allowedTools: readonly string[];
  readonly timeoutMs: number;
  readonly model?: string;
  /** Thư mục làm việc do caller quản lý (vd: SkillCreatorAuthor). Khi có, không tạo/xóa CleanRoomWorkspace tạm. */
  readonly workspaceDir?: string;
  /** Tham số CLI bổ sung (vd: cờ chặn truy cập `.skillbuilder/**` từ Phase 0). */
  readonly extraArgs?: readonly string[];
}

export interface ToolCallResult {
  readonly tool: string;
  readonly input: Readonly<Record<string, unknown>>;
  readonly output: string;
}

export interface RunnerOutput {
  readonly finalText: string;
  readonly trace: TriggerTrace;
  readonly toolResults: readonly ToolCallResult[];
  readonly usage: TokenUsage;
  readonly transcriptJsonl: string;
  readonly timedOut: boolean;
  readonly modelUsed: string | null;
}

export interface AgentRunnerAdapter {
  readonly name: string;
  preflight(): Promise<PreflightStatus>;
  runPrompt(input: RunnerInput): Promise<RunnerOutput>;
}

export interface EvalRunOptions {
  readonly runId: string;
  readonly set: "optimization" | "holdout" | "all";
  readonly repeats: number;
  readonly concurrency: number;
  readonly seed: number;
  readonly model?: string;
  readonly judgeModel?: string;
  readonly passThreshold: number;
  readonly allowedToolsWithSkill: readonly string[];
  readonly allowedToolsNoSkill: readonly string[];
  readonly timeoutMs: number;
}

export interface EvalRunOutput {
  readonly report: EvalReport;
  readonly traces: readonly TriggerTrace[];
  readonly transcripts: Readonly<Record<string, string>>;
  readonly infraErrorCount: number;
  readonly totalCaseCount: number;
}

export interface EvalEngine {
  runSuite(
    skillDir: string,
    suite: EvalSuite,
    runner: AgentRunnerAdapter,
    llm: LlmProvider,
    opts: EvalRunOptions
  ): Promise<EvalRunOutput>;
}

// Downstream ports stabilized for build-and-mcp & registry-and-cli
export interface IngestResult {
  readonly items: readonly NormalizedSourceItem[];
  readonly droppedItems: readonly DroppedSourceItem[];
}

export interface SourceConnector {
  canHandle(uri: string): boolean;
  ingest(uri: string, options: { readonly maxInputTokens: number }): Promise<IngestResult>;
  preflight(): Promise<PreflightStatus>;
}

export interface ImpactSummary {
  readonly allowedTools: readonly string[];
  readonly scriptFiles: readonly { readonly path: string; readonly aiGenerated: boolean }[];
  readonly workspaceRoot: string;
  readonly estimatedAgentCalls: number;
  readonly estimatedCostUsd: number | null;
}

export interface ImpactConfirmer {
  confirm(summary: ImpactSummary): Promise<boolean>;
}

export interface SkillAuthor {
  readonly skillCreatorVersion?: string | null;
  draft(input: {
    readonly workspaceDir: string;
    readonly targetSkillDir: string;
    readonly skillName?: string;
  }): Promise<{ readonly skillDir: string; readonly usage: TokenUsage }>;
  revise(input: {
    readonly workspaceDir: string;
    readonly skillDir: string;
    readonly failureTracesDir: string;
  }): Promise<{ readonly skillDir: string; readonly diff: string; readonly usage: TokenUsage }>;
}

export interface SkillRegistry {
  fetchIndex(cache: RegistryCache | null): Promise<RegistryCache>;
  publishViaPr(input: {
    readonly skillDir: string;
    readonly manifest: SkillManifest;
    readonly evalReport: EvalReport;
    readonly designDocMarkdown: string;
    readonly bump: "patch" | "minor" | "major";
    readonly holdoutEvalCount?: number;
    readonly previousHoldoutScores?: ReadonlyArray<{ readonly version: string; readonly score: number }>;
    readonly scriptFiles?: readonly string[];
    readonly provenanceSources?: readonly string[];
  }): Promise<{ readonly prUrl: string; readonly version: string }>;
  rollbackViaPr(skillName: string, targetVersion: string): Promise<{
    readonly prUrl: string;
    readonly newVersion: string;
  }>;
}

export type PipelineEventType =
  | "stage-started"
  | "stage-finished"
  | "case-finished"
  | "iteration-finished"
  | "confirm-required"
  | "paused-hitl";

export interface PipelineEvent {
  readonly type: PipelineEventType;
  readonly runId: string;
  readonly stage?: string;
  readonly caseId?: string;
  readonly iteration?: number;
  readonly score?: number;
  readonly timestamp: string;
}
```

#### `SecretRedactor` (`src/core/security/secret-redactor.ts`)
| Field | Detail |
|-------|--------|
| Intent | Kết hợp `SecretScanner` port và luật regex riêng để che bí mật không che nhầm hash/UUID |
| Requirements | 5.1, 5.2, 5.3 |

**Contracts**: Service [x]

```typescript
export interface RedactResult {
  readonly sanitized: string;
  readonly redactedCount: number;
  readonly rules: readonly string[];
}

export interface SecretRedactor {
  redact(text: string): Promise<RedactResult>;
  assertNoSecrets(dirPath: string): Promise<void>;
}
```
- **Custom Rules**:
  - `notion-token`: `/\b(?:secret_[A-Za-z0-9]{43}|ntn_[A-Za-z0-9]{40,})\b/g`
  - `anthropic-api-key`: `/\bsk-ant-[A-Za-z0-9_-]{20,}\b/g`
  - `atlassian-api-token`: `/\bATATT3xFfGF0[A-Za-z0-9_=-]{20,}\b/g`
  - `backlog-api-key`: `/\b(?:backlog[_-]?api[_-]?key\s*[:=]\s*["']?)([A-Za-z0-9]{32,64})\b/gi` (chỉ khớp kèm ngữ cảnh khóa Backlog để tránh che nhầm chuỗi chữ số/hash chung).
- **Invariants**: Thay thế mọi khoảng khớp bằng `[REDACTED:<ruleId>]`, gộp các khoảng chồng lấn trước khi thay để không sai lệch vị trí. `assertNoSecrets(dirPath)` ném `SkillBuilderError("SECRET_DETECTED")` kèm đường dẫn tệp vi phạm.

#### `StateStore` (`src/core/pipeline/state-store.ts`)
| Field | Detail |
|-------|--------|
| Intent | Lưu trữ nguyên tử artifact phiên chạy, quản lý khóa `.lock`, `.gitignore` và run-scoped baseline cache |
| Requirements | 1.3, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 8.2, 8.6 |

**Contracts**: State [x]

```typescript
export interface CreateRunInput {
  readonly kind: "build" | "eval";
  readonly config: SkillBuilderConfig;
  readonly cliVersions: Readonly<Record<string, string>>;
  readonly gitSha: string | null;
  readonly seed: number;
  readonly model: string | null;
}

export class StateStore {
  constructor(projectRoot: string);
  ensureRoot(): Promise<void>;
  createRun(input: CreateRunInput): Promise<RunManifest>;
  getRunDir(runId: string): string;
  readManifest(runId: string): Promise<RunManifest>;
  updateManifest(runId: string, patch: Partial<RunManifest>): Promise<RunManifest>;
  acquireLock(runId: string): Promise<void>;
  releaseLock(runId: string): Promise<void>;
  validateForResume(runId: string, requiredArtifacts: readonly string[]): Promise<RunManifest>;
  writeArtifactJson<T>(runId: string, relativePath: string, schema: ZodType<T>, data: T): Promise<void>;
  readArtifactJson<T>(runId: string, relativePath: string, schema: ZodType<T>): Promise<T>;
  writeArtifactText(runId: string, relativePath: string, content: string): Promise<void>;
  readArtifactText(runId: string, relativePath: string): Promise<string>;
  readBaselineCache(runId: string, expectedModel: string | null): Promise<BaselineCache>;
  writeBaselineCache(runId: string, cache: BaselineCache): Promise<void>;
}
```
- **Persistence & Concurrency**:
  - Ghi nguyên tử: ghi vào `<target>.<pid>.<random>.tmp` trong cùng thư mục rồi `fs.rename(tmp, target)`.
  - `.lock` được tạo bằng cờ `wx` (exclusive create) chứa `{ pid, hostname, createdAt }`. Nếu tệp đã tồn tại, đọc PID và kiểm tra `process.kill(pid, 0)`: nếu tiến trình còn sống (hoặc `EPERM`) ném `SkillBuilderError("LOCK_CONFLICT")` mà không sửa `manifest.json`; nếu `ESRCH` (PID đã chết) xóa khóa cũ và tạo lại khóa mới.
  - `readBaselineCache(runId, expectedModel)`: nếu `cache.modelId !== expectedModel`, trả về cache rỗng để tự động vô hiệu hóa baseline cũ khi `resume` đổi model (T47).

#### `BudgetTracker` (`src/core/pipeline/budget-tracker.ts`)
| Field | Detail |
|-------|--------|
| Intent | Giám sát ngân sách tập trung trước mỗi lượt gọi và cập nhật nguyên tử `metrics.json` |
| Requirements | 4.1, 4.2, 4.3 |

**Contracts**: Service [x] / State [x]

```typescript
export interface BudgetLimits {
  readonly maxAgentCalls: number;
  readonly maxCostUsd: number | null;
  readonly maxTokens: number | null;
  readonly maxMinutes: number;
}

export class BudgetTracker {
  constructor(stateStore: StateStore, runId: string, limits: BudgetLimits);
  setHoldoutReserve(reservedCalls: number): void;
  reserve(callType: "agent" | "llm", isHoldout?: boolean): void;
  record(callType: "agent" | "llm", usage: TokenUsage, durationMs: number): Promise<MetricsArtifact>;
  getSnapshot(): MetricsArtifact;
}
```
- **Concurrency strategy**: `reserve()` chạy đồng bộ trên bộ đếm trong bộ nhớ (đơn luồng event-loop của Node.js, an toàn tuyệt đối với `concurrency > 1`); `record()` xếp hàng qua một promise chain tuần tự để ghi `metrics.json` nguyên tử qua `StateStore`, ngăn mất số liệu.

#### `UnifiedScorer` (`src/core/scoring/scorer.ts`)
| Field | Detail |
|-------|--------|
| Intent | Tính toán các chỉ số định lượng và quyết định đạt/không đạt từ kết quả từng case |
| Requirements | 8.4, 8.5 |

**Contracts**: Service [x]

```typescript
export interface ScoreInput {
  readonly set: "optimization" | "holdout" | "all";
  readonly harnessVersion: string;
  readonly repeats: number;
  readonly passThreshold: number;
  readonly cases: readonly EvalCaseResult[];
  readonly tokenUsage: { readonly input: number; readonly output: number };
  readonly costUsd: number | null;
}

export function computeEvalReport(input: ScoreInput): EvalReport;
```
- **Invariants**:
  - Thiếu case `trigger-positive` hoặc `trigger-negative` → ném `SkillBuilderError("CONFIG_INVALID")`.
  - `totalActivations === 0` → `triggerPrecision = 0` (tránh `0/0`).
  - `score = 0.5 * triggerF1 + 0.5 * qualityWinRate`.
  - `passed = score >= passThreshold && qualityWinRate >= FIXED_QUALITY_FLOOR (0.6)`.
  - `onlyGeneratedTests = cases.every(c => c.origin === "generated")`.
  - `userCasesSummary`: tính riêng `count`, `triggerF1`, `qualityWinRate` trên tập con `origin === "user"` (hoặc `null` nếu không có case nào do người viết).

#### `TestGenStage` (`src/core/stages/test-gen.ts`) & `EvalStage` (`src/core/stages/eval.ts`)
| Field | Detail |
|-------|--------|
| Intent | Hiện thực hai bước lõi `test-gen` (đọc nguồn thô / bản sao skill) và `eval` (bao gồm 5 quy tắc CUJ 5) |
| Requirements | 5.3, 7.1, 7.2, 7.3, 7.4, 8.4, 8.5, 8.6 |

**Contracts**: Service [x]

```typescript
export interface TestGenInput {
  readonly runId: string;
  readonly kind: "build" | "eval";
  readonly config: SkillBuilderConfig;
  readonly seed: number;
  readonly userCases?: readonly EvalCase[];
}

export function runTestGenStage(
  input: TestGenInput,
  deps: {
    readonly stateStore: StateStore;
    readonly llm: LlmProvider;
    readonly budget: BudgetTracker;
  }
): Promise<EvalSuite>;

export interface EvalStageInput {
  readonly runId: string;
  readonly skillDir: string;
  readonly suitePath?: string;
  readonly set: "optimization" | "holdout" | "all";
  readonly iterationIndex: number;
  readonly config: SkillBuilderConfig;
  readonly seed: number;
  readonly isStandaloneEval: boolean;
}

export function runEvalStage(
  input: EvalStageInput,
  deps: {
    readonly stateStore: StateStore;
    readonly evalEngine: EvalEngine;
    readonly runner: AgentRunnerAdapter;
    readonly llm: LlmProvider;
    readonly redactor: SecretRedactor;
    readonly budget: BudgetTracker;
  }
): Promise<EvalReport>;
```
- **CUJ 5 Rules (T59)**: Khi `isStandaloneEval === true`:
  1. `manifest.kind` phải là `"eval"`.
  2. Sao chép `skillDir` vào `runs/<run-id>/skill/` (không bao giờ ghi vào `skillDir` gốc).
  3. Chấm toàn bộ case với `set: "all"` (không chia tập).
  4. Lưu báo cáo vào `iterations/iter-00/eval.report.json`, `trigger-trace.json`, `transcripts/*.jsonl` (đã qua `redactor.redact`).
  5. Không bao giờ kích hoạt `optimize` hay `package`.

---

### Adapters Layer

#### `ProcessRunner` (`src/adapters/runtime/process-runner.ts`)
| Field | Detail |
|-------|--------|
| Intent | Bao bọc `execa` an toàn với `extendEnv: false`, `ENV_ALLOWLIST`, `stdin`, giới hạn buffer và tree-kill |
| Requirements | 5.4, 5.5 |

**Contracts**: Service [x]

```typescript
export const ENV_ALLOWLIST: readonly string[] = [
  "PATH", "Path", "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH",
  "APPDATA", "LOCALAPPDATA", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME",
  "TEMP", "TMP", "TMPDIR", "SystemRoot", "ComSpec", "PATHEXT",
  "LANG", "LC_ALL", "TERM", "NO_COLOR"
];

export interface RunProcessOptions {
  readonly input?: string;
  readonly cwd: string;
  readonly extraEnv?: Readonly<Record<string, string>>;
  readonly timeoutMs: number;
  readonly maxBufferBytes?: number; // mặc định 50 * 1024 * 1024
}

export interface ProcessResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly timedOut: boolean;
}

export function runProcess(
  command: string,
  args: readonly string[],
  options: RunProcessOptions
): Promise<ProcessResult>;
```

#### `ClaudeCliAdapter` (`src/adapters/runners/claude-cli-adapter.ts`) & `TriggerTraceParser` (`src/adapters/runners/trigger-trace.ts`)
| Field | Detail |
|-------|--------|
| Intent | Chạy `claude -p` trong thư mục tạm cô lập, phân tích `stream-json` và xử lý retry/quota |
| Requirements | 4.2, 6.2, 6.3, 6.4 |

**Contracts**: Service [x]

```typescript
export const DEFAULT_TOOL_ALLOWLISTS = {
  evalWithSkill: ["Skill", "Read", "Glob", "Grep"] as const,
  evalNoSkill: ["Read", "Glob", "Grep"] as const,
  llmProvider: [] as const,
};

export function parseClaudeStreamJsonl(
  jsonl: string,
  context: { readonly caseId: string; readonly arm: "with-skill" | "no-skill"; readonly skillName: string | null; readonly skillDir: string | null }
): {
  readonly finalText: string;
  readonly trace: TriggerTrace;
  readonly toolResults: readonly ToolCallResult[];
  readonly usage: TokenUsage;
  readonly modelUsed: string | null;
};
```
- **Implementation Notes**:
  - `ClaudeCliAdapter` gọi `claude -p --output-format stream-json --verbose --permission-mode dontAsk --allowedTools "<tools>"` (kèm `input.extraArgs` nếu có) với prompt truyền qua `stdin`. Khi `input.workspaceDir` được cung cấp, chạy trực tiếp trong thư mục đó và không tạo/xóa `CleanRoomWorkspace` tạm; ngược lại tạo/dọn `CleanRoomWorkspace` riêng cho từng case.
  - Lỗi tạm thời (exit code ≠ 0 kèm mẫu lỗi mạng/timeout tạm thời) được thử lại tối đa 2 lần với exponential backoff ngắn.
  - Nếu stderr/stdout khớp mẫu hết hạn mức gói thuê bao (`rate limit`, `usage limit`, `quota exceeded`), ném ngay `SkillBuilderError("BUDGET_EXCEEDED")` không thử lại (T57).

#### `CliLlmProvider` (`src/adapters/llm/cli-llm-provider.ts`)
| Field | Detail |
|-------|--------|
| Intent | Gọi `claude -p` không cấp tool (`--tools ""`) để sinh JSON theo Zod schema kèm thử lại ≤ 2 lần |
| Requirements | 5.3, 6.5, 6.6 |

**Contracts**: Service [x]

- Chạy trong thư mục tạm rỗng, truyền `--tools ""` (và `--model <model>` khi `opts.model` được chỉ định), truyền prompt đã qua `SecretRedactor.redact()` và `renderPrompt()` qua `stdin`.
- Trích xuất khối JSON từ đầu ra, kiểm định bằng `schema.safeParse()`. Nếu lỗi, gửi lại kèm chuỗi lỗi Zod tối đa 2 lần; lần thứ 3 vẫn lỗi thì ném `SkillBuilderError("SCHEMA_MISMATCH")`.

#### `PromptfooEvalEngine` (`src/adapters/eval/promptfoo-adapter.ts`)
| Field | Detail |
|-------|--------|
| Intent | Chạy ma trận kiểm thử qua `promptfoo` và chấm điểm `quality` qua duy nhất `LlmProvider` pairwise judge |
| Requirements | 8.1, 8.2, 8.3 |

**Contracts**: Service [x]

- Trước khi dynamic import `promptfoo`, gán `process.env.PROMPTFOO_DISABLE_TELEMETRY = "1"`, `process.env.PROMPTFOO_CACHE_ENABLED = "false"`, `process.env.PROMPTFOO_CONFIG_DIR = path.join(runDir, "promptfoo")`.
- Đăng ký hai custom provider bọc `AgentRunnerAdapter` (`claude-with-skill` và `claude-no-skill`). Provider `claude-no-skill` đọc/ghi `StateStore.readBaselineCache` / `writeBaselineCache` và trả kết quả rỗng ngay cho các case `trigger-*` để không tiêu tốn lượt gọi (N7).
- Sau khi `promptfoo.evaluate()` hoàn tất ma trận, với mỗi case `quality`, gọi `llm.generateStructured("judge-pairwise", ..., JudgePairwiseOutputSchema, { model: opts.judgeModel ?? opts.model })` với thứ tự A/B xáo trộn bằng `createPrng(opts.seed)` rồi chuyển về `UnifiedScorer.computeEvalReport()`.

---

## Data Models

### Artifact Schemas (`schema_version: "1.0"`)

Mọi tệp JSON/YAML trong `.skillbuilder/runs/<run-id>/` đều yêu cầu `schema_version: z.literal("1.0")`:

```typescript
// 1. RunManifestSchema (manifest.json)
export type RunState =
  | "RUNNING"
  | "PAUSED_HITL"
  | "PASSED"
  | "FAILED"
  | "BUDGET_EXCEEDED"
  | "ABORTED";

// Các trường chính:
// schema_version: "1.0", runId, kind: "build" | "eval", state: RunState,
// currentStage: string, cliVersions: Record<string, string>, gitSha: string | null,
// seed: number, model: string | null, skillCreatorVersion: string | null,
// configSnapshot: SkillBuilderConfig, reason: string | null,
// holdoutEvalCount: number, createdAt: string, updatedAt: string

// 2. EvalSuiteSchema (04-eval.suite.yaml)
// schema_version: "1.0", seed: number, cases: EvalCase[]
// EvalCase: { id, set: "optimization" | "holdout", kind: "trigger-positive" | "trigger-negative" | "quality",
//             prompt, rubric?: string (bắt buộc khi kind === "quality"), origin: "generated" | "user" }

// 3. TriggerTraceSchema (trigger-trace.json)
// schema_version: "1.0", caseId, arm: "with-skill" | "no-skill", activated: boolean,
// activationEvidence: "skill-tool" | "read-skill-md" | null,
// referencesRead: string[], scriptsRun: string[]

// 4. EvalReportSchema (iterations/iter-NN/eval.report.json & holdout.report.json)
// schema_version: "1.0", set: "optimization" | "holdout" | "all",
// harnessVersion: string, repeats: number,
// triggerPrecision: number, triggerRecall: number, triggerF1: number,
// qualityWinRate: number, score: number, passed: boolean,
// onlyGeneratedTests: boolean,
// userCasesSummary: { count: number; triggerF1: number | null; qualityWinRate: number | null } | null,
// cases: EvalCaseResult[],
// tokenUsage: { input: number; output: number }, costUsd: number | null

// 5. BaselineCacheSchema (baseline-cache.json — run-scoped)
// schema_version: "1.0", modelId: string | null, harnessVersion: string,
// entries: Record<string, { finalText: string; usage: TokenUsage; cachedAt: string }>

// 6. MetricsSchema (metrics.json)
// schema_version: "1.0", agentCalls: number, llmCalls: number,
// inputTokens: number, outputTokens: number, costUsd: number | null,
// totalDurationMs: number, startedAt: string, updatedAt: string

// 7. NormalizedSourceBundleSchema, OptimizeHistorySchema, SkillManifestSchema, RegistryCacheSchema
// Định nghĩa đầy đủ trong src/core/schemas/artifacts.ts (đồng bộ với T48, T58, T60) cho downstream.
```

### LLM Output Schemas (`src/core/schemas/llm-outputs.ts`)
- `TestGenOutputSchema`: `{ cases: { kind: "trigger-positive" | "trigger-negative" | "quality"; prompt: string; rubric?: string }[] }` (kiểm tra `rubric` bắt buộc cho `quality`).
- `JudgePairwiseOutputSchema`: `{ winner: "A" | "B" | "tie"; reason: string }`.
- Không tạo schema thừa cho `design` / `optimize` / `analyze` (T48, T55).

---

## Error Handling

### Error Strategy
- **Fail Fast trên cấu hình và schema**: Kiểm định Zod ngay khi vào ranh giới; mọi lỗi có `filePath` hoặc `configKey` rõ ràng trong `SkillBuilderError.details`.
- **Phân tách lỗi hạ tầng vs lỗi hạn mức**: `ClaudeCliAdapter` thử lại lỗi hạ tầng tạm thời (≤ 2 lần); lỗi quota thuê bao dừng ngay với `BUDGET_EXCEEDED`.
- **Ngưỡng chịu lỗi trong Eval**: Một case lỗi hạ tầng đơn lẻ không làm sập toàn bộ phiên chạy; chỉ dừng với `INFRA_ERROR` khi `infraErrorCount >= max(2, Math.ceil(totalCases * 0.1))`.

### Error Categories & State Mapping

| `ErrorKind` | Target `RunState` | Downstream CLI Exit Code | Hành vi xử lý |
|-------------|-------------------|--------------------------|---------------|
| `CONFIG_INVALID`, `SCHEMA_MISMATCH`, `VALIDATION_ERROR`, `SECRET_DETECTED`, `AUTH_ERROR`, `USER_DECLINED`, `ABORTED` | `ABORTED` | `2` | Dừng sạch, in rõ nguyên nhân và khóa/tệp lỗi |
| `LOCK_CONFLICT` | *(không sửa state run đang chạy)* | `2` | Báo PID/host đang giữ khóa, không ghi đè `manifest.json` |
| `INFRA_ERROR` | `ABORTED` | `2` | Lưu trace đã có, cho phép `resume` nếu artifact tiền đề hợp lệ |
| `BUDGET_EXCEEDED` | `BUDGET_EXCEEDED` | `3` | Lưu `metrics.json` cuối cùng, cho phép `resume` với trần mới |

---

## Testing Strategy

- **Unit Tests (`tests/unit/**`, mục tiêu ≥ 85% branch coverage cho `src/core/**`)**:
  - `import-boundary.test.ts`: Dùng `ESLint#lintText` (không tạo tệp thật vi phạm lint trong repo — T69) xác minh `src/core/` bị chặn import `../adapters/x.js`, `../cli/x.js`, `@secretlint/core`, `execa`, `promptfoo`.
  - `config.test.ts`: Kiểm tra ưu tiên CLI > file > default, không đọc `SKILLBUILDER_*`, lỗi khóa sai kiểu, tắt mặc định script, không lộ secret trong snapshot.
  - `schemas.test.ts`: Kiểm định tất cả schema hợp lệ, từ chối `schema_version: "2.0"`, từ chối case `quality` thiếu `rubric`.
  - `secret-redactor.test.ts`: Kiểm tra che GitHub PAT, AWS key, private key, Notion/Atlassian/Backlog/Anthropic; giữ nguyên SHA-256, UUID, base64; `assertNoSecrets` ném `SECRET_DETECTED`.
  - `state-store.test.ts`: Kiểm tra ghi nguyên tử, khóa `.lock` khi PID sống vs thu hồi khi PID chết, tạo `.skillbuilder/.gitignore`, `validateForResume` khi lệch `schema_version`, vô hiệu hóa baseline cache khi đổi model.
  - `budget-tracker.test.ts`: Kiểm tra trần `maxAgentCalls`/`maxCostUsd`/`maxTokens`/`maxMinutes`, dự phòng `holdout`, ghi `metrics.json` đồng thời không mất số liệu.
  - `prng-and-prompts.test.ts`: Kiểm tra tái lập theo seed của `mulberry32`, nội suy biến `renderPrompt`, báo lỗi khi thiếu biến bắt buộc.
  - `scorer.test.ts`: Kiểm tra F1, xử lý `0/0` precision = 0, `qualityWinRate`, sàn `0.6`, `userCasesSummary`, `onlyGeneratedTests`, lỗi khi thiếu `trigger-negative`.
  - `process-runner.test.ts`: Kiểm tra truyền prompt 100 KB qua stdin, timeout tree-kill, giới hạn `maxBufferBytes`, `extendEnv: false` chặn `ANTHROPIC_API_KEY`.
  - `trigger-trace.test.ts`: Kiểm tra nhận biết `skill-tool`, `read-skill-md`, không kích hoạt, `referencesRead`, `scriptsRun`, chuẩn hóa đường dẫn Windows/POSIX.
  - `claude-cli-adapter.test.ts` & `cli-llm-provider.test.ts`: Kiểm tra clean-room lifecycle, retry lỗi tạm thời, nhận diện quota → `BUDGET_EXCEEDED`, retry sai schema tối đa 2 lần, truyền `opts.model`.
  - `test-gen.test.ts` & `eval-stage.test.ts`: Kiểm tra `test-gen` đọc `01-sources/*.md` vs `runs/<run-id>/skill/`, tỷ lệ chia ~10/22 theo seed, user test luôn vào `holdout`, 5 quy tắc CUJ 5, ngưỡng lỗi hạ tầng `max(2, ceil(0.1*N))`, timeout nhánh `with-skill` tính thua.
- **Integration Tests (`tests/integration/eval-e2e.test.ts`)**:
  - Chạy trọn vẹn `test-gen` → `eval` (CUJ 5) với `AgentRunnerAdapter` và `LlmProvider` giả qua `PromptfooEvalEngine`, kiểm chứng baseline cache trúng khi chạy lại cùng model, vô hiệu hóa khi đổi model, `eval.report.json` + `trigger-trace.json` + `transcripts/*.jsonl` đã che bí mật, và thư mục skill gốc không bị thay đổi.
- **Empirical Phase 0 (`scripts/phase0-verify.ts`)**:
  - Chạy thủ công trên máy dev có `claude` CLI thật để thu thập fixture JSONL (đã che bí mật và đường dẫn máy) và xác nhận các tiêu chí 95% trigger match / 90% JSON schema / `dontAsk` + `Skill` tool / OQ4.

---

## Security Considerations
- **Cách ly biến môi trường (T52)**: `ProcessRunner` luôn đặt `extendEnv: false` và lọc theo `ENV_ALLOWLIST`; tuyệt đối không truyền `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `AWS_SECRET_ACCESS_KEY` xuống `claude -p`.
- **Chống rò rỉ dữ liệu qua Git (T61)**: `StateStore.ensureRoot()` tự động tạo `.skillbuilder/.gitignore` chứa `*` trong dự án người dùng.
- **Giới hạn phạm vi làm sạch bí mật (T51)**: `SecretRedactor` bảo vệ mọi tệp ghi xuống đĩa (`01-sources/*.md`, `transcripts/*.jsonl`, `eval.report.json`), mọi lượt gửi qua `CliLlmProvider`, và bước kiểm tra trước `publish`.
- **Tắt thực thi script mặc định (T45)**: `design.allowScriptGeneration` và `skillCreator.allowScripts` mặc định là `false`; danh sách tool mặc định khi eval không cấp shell tự do.
