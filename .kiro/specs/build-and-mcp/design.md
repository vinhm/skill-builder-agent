---
depends_on: [requirements.md, research.md]
id: build-and-mcp
type: module-design
title: "build-and-mcp — Skill build, optimize, and package pipeline"
status: active
parent: skillbuilder-architecture
depends-on: [core-and-eval]
---
# Tài liệu Thiết kế Kỹ thuật: `build-and-mcp`

## Implementation status (import)

> **Đã hiện thực đầy đủ.** Có sẵn: `ContextChunker`, `IngestStage`, `LocalFileConnector` (MD/code/DOCX/PDF), `AgentSkillsValidator`, `SkillDesignDocGenerator`, `PackageStage`, `DesignStage`, `OptimizeController`, `SkillCreatorAuthor`, `AgentMcpSource` (có cổng Phase 0), `PipelineOrchestrator` (`runBuild`/`runEval`/`runResume`), barrel `src/core`/`src/adapters`, cùng bộ test đơn vị và `tests/integration/build-pipeline-e2e.test.ts`.
>
> Sai lệch có chủ đích:
> - `ValidateSkillOptions` có thêm `expectedName` để bỏ luật `name-matches-dir` cho thư mục container `runs/<run-id>/skill`.
> - `snapshotDirectory`/`unifiedDirectoryDiff` đặt trong `core/utils/unified-diff.ts` để `SkillCreatorAuthor` và `OptimizeController` dùng chung một cách hiện thực.
> - `DesignStage` tự đổi tên thư mục skill theo `frontmatter.name` do tác nhân soạn ra, để luật `name-matches-dir` thoả trước khi kiểm định.
> - Test đặt tại `tests/core/**`, `tests/adapters/**`, `tests/integration/**` (không dùng `tests/unit/**`); `test:unit`/`test:integration` trỏ đúng cây thực tế.
> - `AgentMcpSource`/`SkillCreatorAuthor` nhánh bản ghim mới kiểm chứng bằng runner giả: Phase 0 chưa chạy trên `claude` thật.

## Overview
**Purpose**: `build-and-mcp` hiện thực trọn vẹn luồng tạo, tối ưu chống overfit và đóng gói Agent Skill chuẩn `agentskills.io` (3-level Progressive Disclosure) trên nền tảng lõi của `core-and-eval`, cùng lát cắt tích hợp nguồn ngoài qua Claude MCP (`AgentMcpSource`) có cổng kiểm chứng Phase 0.

**Users**: Đội ngũ kỹ thuật (Dev, QC/QA, BrSE) sử dụng **CUJ 1 (`build`)** và **CUJ 2 (`resume` với HITL)** thông qua giao diện của `registry-and-cli`, và tái sử dụng trực tiếp `PipelineOrchestrator` cho V2 Web UI.

### Goals
- Hoàn thiện tầng nạp tài liệu cục bộ (`LocalFileConnector`, `ContextChunker`, `IngestStage`) hỗ trợ Markdown, codebase tôn trọng `.gitignore`, DOCX giữ bảng và text PDF (bỏ scanned PDF có cảnh báo), đi qua `SecretRedactor` và cắt ngữ cảnh an toàn cho văn bản đa ngôn ngữ.
- Hiện thực giai đoạn `design` (đã gộp `analyze`), `SkillCreatorAuthor` dùng bản ghim `skill-creator` với mặc định tắt script (`allowScriptGeneration: false`, `skillCreator.allowScripts: false`) và cấm `allowed-tools`, kèm phương án dự phòng prompt nội bộ.
- Hiện thực `OptimizeController` với lưu trữ đầy đủ `iterations/iter-NN/skill/`, loại bỏ thay đổi ngoài `SKILL.md`/`references/`, các điều kiện dừng chống overfit, chấm `holdout` 1 lần duy nhất trên vòng tốt nhất, và `optimize-report.md` khi `FAILED`.
- Hiện thực `AgentSkillsValidator`, bộ sinh `SKILL_DESIGN.md` tất định bằng mã (`SkillDesignDocGenerator`), `PackageStage`, và `PipelineOrchestrator` điều phối 6 giai đoạn với một lần `ImpactConfirmer` ở đầu lệnh, HITL (`PAUSED_HITL`) và `resume` từ `runs/<run-id>/skill/` (kể cả phục hồi `ABORTED`).
- Hiện thực `AgentMcpSource` như lát cắt cuối có cổng Phase 0 với per-tool read-only allowlist (`mcp.allowedReadTools`) và chỉ nhận tham chiếu URL/ID.

### Non-Goals
- Không sửa đổi nội bộ các thành phần lõi của `core-and-eval` (`StateStore`, `BudgetTracker`, `SecretRedactor`, `ClaudeCliAdapter`, `CliLlmProvider`, `PromptfooEvalEngine`, `TestGenStage`, `EvalStage`).
- Không hiện thực `GitHubRegistryAdapter`, các lệnh CLI `commander`, ánh xạ mã thoát hay Ink `dashboard` — thuộc `registry-and-cli`.
- Không tạo `02-analysis.ir.json`, `03-design.spec.json`, `07-package.manifest.json`, lệnh `package` rời, `HostExecGuard`, `ExecutionRuntime`, OCR cho PDF ảnh scan, `userTestCommand` hay `fixtures`.

---

## Boundary Commitments

### This Spec Owns
- **Local Ingest & Budgeting**: `ContextChunker` (`src/core/utils/chunker.ts`), `IngestStage` (`src/core/stages/ingest.ts`), và `LocalFileConnector` (`src/adapters/ingest/local-file-connector.ts`, `src/adapters/ingest/turndown-plugin-gfm.d.ts`).
- **Skill Authoring**: `DesignStage` (`src/core/stages/design.ts`) và `SkillCreatorAuthor` (`src/adapters/authoring/skill-creator-author.ts`, `assets/skill-creator/.gitkeep`).
- **Optimization & Packaging**: `OptimizeController` (`src/core/stages/optimize.ts`), `AgentSkillsValidator` (`src/core/package/agentskills-validator.ts`), `SkillDesignDocGenerator` (`src/core/package/skill-design-doc.ts`), và `PackageStage` (`src/core/stages/package.ts`).
- **Pipeline Orchestration**: `PipelineOrchestrator` (`src/core/pipeline/orchestrator.ts`) quản lý 6 giai đoạn, `PipelineEvent`, dựng `ImpactSummary`, gọi `ImpactConfirmer`, HITL và `resume`.
- **Phase-0 Gated MCP Source**: `AgentMcpSource` (`src/adapters/ingest/agent-mcp-source.ts`).
- **Barrel Re-exports**: Bổ sung xuất công khai các biểu tượng mới của `build-and-mcp` trong `src/core/index.ts` và `src/adapters/index.ts` (không thay đổi hay xóa các export đã có của `core-and-eval`).

### Out of Boundary
- Toàn bộ mã nguồn sở hữu bởi `core-and-eval` (`errors.ts`, `config/*`, `schemas/*`, `ports/interfaces.ts`, `utils/prng.ts`, `prompts/registry.ts`, `security/*`, `state-store.ts`, `budget-tracker.ts`, `scorer.ts`, `test-gen.ts`, `eval.ts`, `process-runner.ts`, `runners/*`, `cli-llm-provider.ts`, `promptfoo-adapter.ts`).
- Toàn bộ mã nguồn sở hữu bởi `registry-and-cli` (`src/adapters/registry/*`, `src/cli/commands/*`, `src/cli/dashboard/*`, ánh xạ `RunResult.state` sang mã thoát tiến trình).

### Allowed Dependencies
- **Upstream spec**: `core-and-eval` (chỉ import qua các hợp đồng công khai: `CorePorts`, `ArtifactSchemas`, `CoreErrors`, `ConfigLoader`, `PromptRegistry`, `SecretRedactor`, `StateStore`, `BudgetTracker`, `TestGenStage`, `EvalStage`).
- **Thư viện cho `src/core/`**: Chỉ Node.js built-in (`node:fs/promises`, `node:path`, `node:os`, `node:crypto`), `zod`, `yaml`. Tuân thủ nghiêm ngặt luật ESLint `no-restricted-imports` từ `core-and-eval` (cấm tuyệt đối `globby`, `isbinaryfile`, `mammoth`, `turndown`, `unpdf`, `execa`, `src/adapters/**`, `src/cli/**`).
- **Thư viện cho `src/adapters/`**: `globby`, `isbinaryfile`, `mammoth`, `turndown`, `turndown-plugin-gfm`, `unpdf`, Node.js built-in, và import types/ports/errors/schemas từ `src/core/`.
- **Hướng phụ thuộc bắt buộc**: `Core Contracts (core-and-eval)` → `ContextChunker / AgentSkillsValidator / SkillDesignDocGenerator` → `IngestStage / DesignStage / OptimizeController / PackageStage` → `PipelineOrchestrator` ← `Adapters (LocalFileConnector, SkillCreatorAuthor, AgentMcpSource)` ← `CLI (registry-and-cli)`.

### Revalidation Triggers
Bất kỳ thay đổi nào sau đây buộc spec downstream (`registry-and-cli`) phải kiểm tra lại tích hợp:
- Thay đổi chữ ký đầu vào/đầu ra của `PipelineOrchestrator` (`runBuild`, `runEval`, `runResume`, `RunResult`, `PipelineEventListener`).
- Thay đổi cấu trúc kết quả `ValidationResult` của `AgentSkillsValidator` hoặc đường dẫn đầu ra `runs/<run-id>/SKILL_DESIGN.md` / `.claude/skills/<name>/`.
- Thay đổi cấu trúc `AgentMcpSourceOptions` hoặc hành vi cổng Phase 0 đối với `doctor` / `build --source mcp:*`.

---

## Architecture

### Architecture Pattern & Boundary Map

```mermaid
graph TB
    subgraph CoreBuildLayer
        ContextChunker[ContextChunker]
        AgentSkillsValidator[AgentSkillsValidator]
        SkillDesignDocGenerator[SkillDesignDocGenerator]
        IngestStage[IngestStage]
        DesignStage[DesignStage]
        OptimizeController[OptimizeController]
        PackageStage[PackageStage]
        PipelineOrchestrator[PipelineOrchestrator]
    end

    subgraph CoreEvalUpstream
        StateStore[StateStore]
        BudgetTracker[BudgetTracker]
        SecretRedactor[SecretRedactor]
        TestGenStage[TestGenStage]
        EvalStage[EvalStage]
        CorePorts[CorePorts]
    end

    subgraph AdaptersBuildLayer
        LocalFileConnector[LocalFileConnector]
        SkillCreatorAuthor[SkillCreatorAuthor]
        AgentMcpSource[AgentMcpSource]
    end

    subgraph ExternalUpstream
        ClaudeCliAdapter[ClaudeCliAdapter]
        LocalFs[Local Filesystem]
    end

    PipelineOrchestrator --> IngestStage
    PipelineOrchestrator --> DesignStage
    PipelineOrchestrator --> TestGenStage
    PipelineOrchestrator --> EvalStage
    PipelineOrchestrator --> OptimizeController
    PipelineOrchestrator --> PackageStage
    PipelineOrchestrator --> StateStore
    PipelineOrchestrator --> BudgetTracker
    PipelineOrchestrator --> CorePorts

    IngestStage --> ContextChunker
    IngestStage --> SecretRedactor
    IngestStage --> StateStore
    IngestStage --> CorePorts

    DesignStage --> AgentSkillsValidator
    DesignStage --> BudgetTracker
    DesignStage --> StateStore
    DesignStage --> CorePorts

    OptimizeController --> EvalStage
    OptimizeController --> AgentSkillsValidator
    OptimizeController --> BudgetTracker
    OptimizeController --> StateStore
    OptimizeController --> CorePorts

    PackageStage --> AgentSkillsValidator
    PackageStage --> SkillDesignDocGenerator
    PackageStage --> StateStore

    AgentSkillsValidator --> SecretRedactor

    LocalFileConnector --> CorePorts
    LocalFileConnector --> LocalFs
    SkillCreatorAuthor --> CorePorts
    SkillCreatorAuthor --> ClaudeCliAdapter
    AgentMcpSource --> CorePorts
    AgentMcpSource --> ClaudeCliAdapter
```

**Architecture Integration**:
- **Selected pattern**: Mở rộng trực tiếp kiến trúc Hexagonal của `core-and-eval`. Toàn bộ logic nghiệp vụ 6 giai đoạn nằm trong `src/core/`, chỉ phụ thuộc ngược qua các cổng `SourceConnector`, `SkillAuthor`, `ImpactConfirmer`, `EvalEngine`, `AgentRunnerAdapter`, `LlmProvider`.
- **Stage simplification (Q8, T48, T55)**: Bỏ hoàn toàn bước `analyze`, `02-analysis.ir.json`, `03-design.spec.json` và `07-package.manifest.json`; cả `DesignStage` lẫn `TestGenStage` đều đọc trực tiếp `01-sources/*.md`.
- **Gated MCP slice (T41, T63)**: `AgentMcpSource` triển khai cùng cổng `SourceConnector` như `LocalFileConnector`, được tiêm vào `PipelineOrchestrator` dưới dạng mảng `sourceConnectors: SourceConnector[]` nên việc bật/tắt theo cổng Phase 0 hoàn toàn trong suốt với tầng lõi.

### Technology Stack

| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| Core Runtime | Node.js ≥ 22, TypeScript ESM (`NodeNext`) | Thực thi toàn bộ stages, validator, generator, orchestrator | Import tương đối bắt buộc có đuôi `.js` |
| YAML Frontmatter | `yaml` 2.x | Parse YAML frontmatter `SKILL.md` trong `AgentSkillsValidator` và `SkillDesignDocGenerator` | Đã có trong `src/core/` từ `core-and-eval` |
| Local File Scan | `globby` + `isbinaryfile` | Quét tệp/thư mục tôn trọng `.gitignore`, lọc tệp nhị phân trong `LocalFileConnector` | Chỉ dùng trong `src/adapters/ingest/` |
| DOCX Parsing | `mammoth` + `turndown` + `turndown-plugin-gfm` | Chuyển DOCX sang HTML rồi Markdown GFM giữ bảng | Chuẩn hóa hàng đầu bảng thành `<thead><th>` trước `turndown`; bổ sung `.d.ts` cục bộ |
| PDF Parsing | `unpdf` | Trích xuất văn bản từ PDF có lớp chữ thuần JS | Không OCR; PDF không có chữ ghi vào `droppedItems` |
| Skill Authoring & MCP | `ClaudeCliAdapter` (từ `core-and-eval`) | Thực thi `skill-creator` và gọi tool MCP đọc trong thư mục tạm cô lập | Qua port `AgentRunnerAdapter` |

---

## File Structure Plan

### File Ownership Table

| Component | File Paths | Single Responsibility |
|-----------|------------|----------------------|
| `ContextChunker` | `src/core/utils/chunker.ts` | Ước lượng token bảo thủ cho ASCII/non-ASCII (trừ đệm system prompt), cắt ở ranh giới tiêu đề Markdown hoặc đoạn văn theo `maxTokensPerSource`/`maxTotalTokens`, trả `droppedItems` |
| `IngestStage` | `src/core/stages/ingest.ts` | Điều phối chọn `SourceConnector` theo URI, làm sạch bí mật qua `SecretRedactor`, gọi `ContextChunker`, lưu nguyên tử `01-sources/*.md` và `01-sources.bundle.json` |
| `DesignStage` | `src/core/stages/design.ts` | Gộp phân tích vào `design`, chuẩn bị thư mục tạm chứa `01-sources/*.md`, gọi `SkillAuthor.draft`, ghi nhận `usage` qua `BudgetTracker`, kiểm định qua `AgentSkillsValidator`, sao chép vào `runs/<run-id>/skill/` |
| `AgentSkillsValidator` | `src/core/package/agentskills-validator.ts` | Kiểm định thư mục skill chuẩn `agentskills.io` theo bảng luật phân mức `error`/`warning`, cấm `allowed-tools` cho skill do `build` sinh, quét bí mật qua `SecretRedactor` |
| `SkillDesignDocGenerator` | `src/core/package/skill-design-doc.ts` | Sinh `SKILL_DESIGN.md` tất định bằng mã (sơ đồ Mermaid 3 pha Discovery/Activation/Execution và bảng file/thời điểm nạp từ Markdown links lẫn tên tệp trần) |
| `PackageStage` | `src/core/stages/package.ts` | Chạy `AgentSkillsValidator`, ghi `runs/<run-id>/SKILL_DESIGN.md`, sao chép `runs/<run-id>/skill/` ra `.claude/skills/<name>/` (không ghi đè nếu đích tồn tại trừ khi `force: true`) |
| `OptimizeController` | `src/core/stages/optimize.ts` | Điều khiển vòng lặp tối ưu `iter-00`..`iter-NN`, lưu đầy đủ `iterations/iter-NN/skill/` + `skill.diff`, loại bỏ sửa đổi `scripts/`/`allowed-tools`, circuit breakers, chấm `holdout` 1 lần vào `holdout.report.json`, ghi `optimize.history.json` và `optimize-report.md` |
| `PipelineOrchestrator` | `src/core/pipeline/orchestrator.ts` | Điều phối 6 giai đoạn (`build`, `eval`, `resume`), phát `PipelineEvent`, dựng `ImpactSummary` và gọi `ImpactConfirmer` 1 lần (hỏi lại khi có `scripts/`), dừng `PAUSED_HITL`, chuyển `iterations/` sang `iterations.prev-<n>/`, ánh xạ lỗi → `RunState` |
| `LocalFileConnector` | `src/adapters/ingest/local-file-connector.ts`, `src/adapters/ingest/turndown-plugin-gfm.d.ts` | Hiện thực `SourceConnector` cho tệp/thư mục cục bộ (`globby`, `isbinaryfile`, `mammoth` + `turndown` + `turndown-plugin-gfm`, `unpdf`) |
| `SkillCreatorAuthor` | `src/adapters/authoring/skill-creator-author.ts`, `assets/skill-creator/.gitkeep` | Hiện thực `SkillAuthor` dùng bản ghim `skill-creator` chép vào `<workspaceDir>/.claude/skills/skill-creator/`, tắt script mặc định, dự phòng prompt nội bộ khi `-p` không tương thích, tính unified diff |
| `AgentMcpSource` | `src/adapters/ingest/agent-mcp-source.ts` | *(Phase-0 gated)* Hiện thực `SourceConnector` cho `mcp:<server>:<ref>` với per-tool read-only allowlist, chỉ nhận URL/ID, trích `toolResults`, ghi `provenance.calls`, tự tắt sạch khi cổng Phase 0 đóng |
| `BarrelExports` | `src/core/index.ts`, `src/adapters/index.ts` | Bổ sung re-export các module mới của `build-and-mcp` trong hai điểm xuất công khai của gói |
| `BuildUnitTests` | `tests/unit/chunker.test.ts`, `tests/unit/ingest-stage.test.ts`, `tests/unit/local-file-connector.test.ts`, `tests/unit/design-stage.test.ts`, `tests/unit/skill-creator-author.test.ts`, `tests/unit/validator.test.ts`, `tests/unit/skill-design-doc.test.ts`, `tests/unit/package-stage.test.ts`, `tests/unit/optimize.test.ts`, `tests/unit/orchestrator.test.ts`, `tests/unit/agent-mcp-source.test.ts` | Kiểm thử đơn vị cho toàn bộ thành phần lõi và adapter của `build-and-mcp` |
| `BuildIntegrationTests` | `tests/integration/build-pipeline-e2e.test.ts`, `tests/fixtures/sources/.gitkeep`, `tests/fixtures/mcp-source/.gitkeep` | Kiểm thử tích hợp đầu-cuối 6 giai đoạn `build`, HITL, `resume` (kể cả `ABORTED`) và `AgentMcpSource` với fixture và adapter giả |

### Directory Structure
```text
.
├── assets/
│   └── skill-creator/
│       └── .gitkeep
├── src/
│   ├── core/
│   │   ├── index.ts                       # (Modified) thêm re-export build-and-mcp
│   │   ├── utils/
│   │   │   └── chunker.ts
│   │   ├── package/
│   │   │   ├── agentskills-validator.ts
│   │   │   └── skill-design-doc.ts
│   │   ├── pipeline/
│   │   │   └── orchestrator.ts
│   │   └── stages/
│   │       ├── ingest.ts
│   │       ├── design.ts
│   │       ├── optimize.ts
│   │       └── package.ts
│   └── adapters/
│       ├── index.ts                       # (Modified) thêm re-export build-and-mcp
│       ├── ingest/
│       │   ├── local-file-connector.ts
│       │   ├── turndown-plugin-gfm.d.ts
│       │   └── agent-mcp-source.ts        # Phase-0 gated
│       └── authoring/
│           └── skill-creator-author.ts
└── tests/
    ├── fixtures/
    │   ├── sources/
    │   │   └── .gitkeep
    │   └── mcp-source/
    │       └── .gitkeep
    ├── unit/
    │   ├── chunker.test.ts
    │   ├── ingest-stage.test.ts
    │   ├── local-file-connector.test.ts
    │   ├── design-stage.test.ts
    │   ├── skill-creator-author.test.ts
    │   ├── validator.test.ts
    │   ├── skill-design-doc.test.ts
    │   ├── package-stage.test.ts
    │   ├── optimize.test.ts
    │   ├── orchestrator.test.ts
    │   └── agent-mcp-source.test.ts
    └── integration/
        └── build-pipeline-e2e.test.ts
```

### Modified Files
- `src/core/index.ts` — Bổ sung re-export cho `ContextChunker`, `IngestStage`, `DesignStage`, `OptimizeController`, `PackageStage`, `AgentSkillsValidator`, `SkillDesignDocGenerator`, `PipelineOrchestrator` (giữ nguyên toàn bộ export của `core-and-eval`).
- `src/adapters/index.ts` — Bổ sung re-export cho `LocalFileConnector`, `SkillCreatorAuthor`, `AgentMcpSource` (giữ nguyên toàn bộ export của `core-and-eval`).

---

## System Flows

### Flow 1: Pipeline 6 Giai Đoạn (`build`) & Xác Nhận Tác Động Thống Nhất

```mermaid
sequenceDiagram
    participant Caller as CLI or Caller
    participant Orch as PipelineOrchestrator
    participant Conf as ImpactConfirmer
    participant Ingest as IngestStage
    participant Design as DesignStage
    participant TestGen as TestGenStage
    participant Opt as OptimizeController
    participant Pkg as PackageStage

    Caller->>Orch: runBuild(options)
    Orch->>Orch: Build upfront ImpactSummary
    Orch->>Conf: confirm(summary)
    alt User declines
        Conf-->>Orch: false
        Orch-->>Caller: RunResult ABORTED
    else User confirms
        Conf-->>Orch: true
        Orch->>Ingest: runIngestStage(sources)
        Ingest-->>Orch: NormalizedSourceBundle
        Orch->>Design: runDesignStage(runId)
        Design-->>Orch: initial skillDir
        Orch->>TestGen: runTestGenStage(build)
        TestGen-->>Orch: EvalSuite
        alt hitlReview enabled
            Orch-->>Caller: RunResult PAUSED_HITL
        else Continue to eval and optimize
            opt Skill contains scripts
                Orch->>Conf: confirm(scriptSummary)
            end
            Orch->>Opt: runOptimizeStage(runId)
            Opt-->>Orch: OptimizeResult (PASSED or FAILED)
            opt state is PASSED
                Orch->>Pkg: runPackageStage(runId)
                Pkg-->>Orch: PackageResult
            end
            Orch-->>Caller: RunResult
        end
    end
```

**Flow Decisions**:
- **Single upfront confirmation (T50)**: `ImpactConfirmer.confirm()` được gọi 1 lần ở đầu lệnh với danh sách toàn bộ tool của cả phiên chạy. Chỉ hỏi lại trước `eval` nếu `DesignStage` thực sự tạo ra tệp trong `scripts/`, và khi đó cờ `--yes` không được bỏ qua xác nhận (T45).
- **Stage read/write contract (T70)**:
  - `ingest`: đọc `--source` → ghi `01-sources/*.md`, `01-sources.bundle.json`.
  - `design`: đọc `01-sources/*.md` → ghi `runs/<run-id>/skill/`.
  - `test-gen`: đọc `01-sources/*.md` (build) hoặc `runs/<run-id>/skill/` (eval) → ghi `04-eval.suite.yaml`.
  - `eval` / `optimize`: đọc `runs/<run-id>/skill/` + `04-eval.suite.yaml` → ghi `iterations/iter-NN/*`, `holdout.report.json`, `optimize.history.json`, `optimize-report.md` (nếu `FAILED`).
  - `package`: đọc `runs/<run-id>/skill/` → ghi `runs/<run-id>/SKILL_DESIGN.md` và sao chép sang `.claude/skills/<name>/`.

### Flow 2: Vòng Lặp Tối Ưu Chống Overfit & `resume`

```mermaid
flowchart TD
    Start[Start iter-00 from runs skill] --> Reserve[Reserve holdout budget in BudgetTracker]
    Reserve --> EvalOpt[Run EvalStage on optimization set]
    EvalOpt --> SaveIter[Save iterations iter-NN skill and report]
    SaveIter --> CheckStop{Pass threshold or maxIterations or plateau or budget}
    CheckStop -- No --> Revise[Call SkillAuthor revise without suite file]
    Revise --> GuardDiff[Strip edits outside SKILL.md and references and forbid allowed-tools]
    GuardDiff --> EvalOpt
    CheckStop -- Budget exceeded --> StopBudget[Return BUDGET_EXCEEDED]
    CheckStop -- Stopped normally --> PickBest[Select best optimization iteration]
    PickBest --> UpdateBest[Copy best iteration to runs skill]
    UpdateBest --> Holdout[Run EvalStage on holdout set ONCE]
    Holdout --> WriteHist[Write holdout.report.json and optimize.history.json]
    WriteHist --> CheckPass{Holdout passed}
    CheckPass -- Yes --> ReturnPassed[Return PASSED]
    CheckPass -- No --> WriteReport[Generate optimize-report.md]
    WriteReport --> ReturnFailed[Return FAILED]
```

**Flow Decisions**:
- **Anti-overfit**: `holdout` chỉ chạy 1 lần duy nhất sau khi vòng lặp kết thúc; vòng lặp không bao giờ đọc điểm `holdout`.
- **Resume (T58)**: `resume(runId)` chấp nhận `PAUSED_HITL`, `FAILED`, `BUDGET_EXCEEDED`, và `ABORTED` (khi `StateStore.validateForResume` xác nhận artifact bước 1–4 hợp lệ), chuyển `iterations/` sang `iterations.prev-<n>/`, đặt lại bộ đếm vòng và ngân sách, rồi chạy lại từ `Start` trên bản `runs/<run-id>/skill/` tốt nhất hiện có.

---

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1 | Quét tệp/thư mục tôn trọng `.gitignore`, bỏ nhị phân, tóm tắt cây thư mục | `LocalFileConnector` | `SourceConnector.ingest()` | Flow 1 |
| 1.2 | Chuyển DOCX sang Markdown giữ bảng (chuẩn hóa hàng đầu thành header) | `LocalFileConnector` | `SourceConnector.ingest()` | Flow 1 |
| 1.3 | Trích text PDF, bỏ scanned PDF vào `droppedItems` kèm lý do | `LocalFileConnector` | `SourceConnector.ingest()` | Flow 1 |
| 1.4 | `SecretRedactor` + ước lượng token an toàn non-ASCII + cắt theo tiêu đề/đoạn | `IngestStage`, `ContextChunker` | `budgetSources()`, `runIngestStage()` | Flow 1 |
| 1.5 | Lưu nguyên tử `01-sources/*.md` + `01-sources.bundle.json`; `ABORTED` nếu bỏ hết | `IngestStage` | `runIngestStage()` | Flow 1 |
| 2.1 | Gộp `analyze` vào `design`, đọc trực tiếp `01-sources/*.md`, không sinh IR/spec thừa | `DesignStage` | `runDesignStage()` | Flow 1 |
| 2.2 | Dùng 1 bản ghim `skill-creator` trong workspace tạm, ghi version vào `manifest.json` | `SkillCreatorAuthor`, `DesignStage` | `SkillAuthor.draft()` | Flow 1 |
| 2.3 | Tắt scripts mặc định (`false`), không cấp shell, cấm `allowed-tools` | `SkillCreatorAuthor`, `AgentSkillsValidator` | `SkillAuthor.draft()`, `validateSkillDir()` | Flow 1 |
| 2.4 | Dự phòng sang prompt nội bộ `PromptRegistry` khi `skill-creator` lỗi với `-p` | `SkillCreatorAuthor` | `SkillAuthor.draft()`, `SkillAuthor.revise()` | Flow 1 |
| 2.5 | Kiểm định kết quả `design`, ghi `usage` vào `BudgetTracker`, chép vào `runs/<run-id>/skill/` | `DesignStage`, `AgentSkillsValidator` | `runDesignStage()` | Flow 1 |
| 3.1 | Đánh giá `iter-00`, dự phòng ngân sách `holdout`, lưu đầy đủ `iterations/iter-NN/skill/` | `OptimizeController` | `runOptimizeStage()` | Flow 2 |
| 3.2 | `revise` trong workspace cô lập không có `04-eval.suite.yaml` (chặn `.skillbuilder/**` nếu hỗ trợ) | `OptimizeController`, `SkillCreatorAuthor` | `SkillAuthor.revise()` | Flow 2 |
| 3.3 | Loại bỏ sửa đổi ngoài `SKILL.md`/`references/` (`scripts/`, `allowed-tools`) kèm cảnh báo | `OptimizeController` | `sanitizeRevisionEdits()` | Flow 2 |
| 3.4 | Dừng khi đạt `passThreshold`, hết `maxIterations`, plateau (`2`/`0.02`), hoặc hết ngân sách | `OptimizeController` | `shouldStopOptimization()` | Flow 2 |
| 3.5 | Chọn vòng tốt nhất, cập nhật `runs/<run-id>/skill/`, chấm `holdout` 1 lần vào `holdout.report.json` | `OptimizeController` | `runOptimizeStage()` | Flow 2 |
| 3.6 | Ghi `optimize.history.json` (`holdoutEvalCount`) và sinh `optimize-report.md` khi `FAILED` | `OptimizeController` | `runOptimizeStage()` | Flow 2 |
| 4.1 | Bảng luật `agentskills-validator` phân mức `error`/`warning`, cấm `allowed-tools`, quét secret | `AgentSkillsValidator` | `validateSkillDir()` | Flow 1 |
| 4.2 | Sinh `SKILL_DESIGN.md` tất định bằng mã (Mermaid 3 pha + bảng file gồm link và tên trần) | `SkillDesignDocGenerator` | `generateSkillDesignDoc()` | Flow 1 |
| 4.3 | Lưu `runs/<run-id>/SKILL_DESIGN.md` ngoài thư mục skill, không sinh `07-package.manifest.json` | `PackageStage` | `runPackageStage()` | Flow 1 |
| 4.4 | Không ghi đè `.claude/skills/<name>/` đã tồn tại khi thiếu `force: true` | `PackageStage` | `runPackageStage()` | Flow 1 |
| 4.5 | Sao chép thư mục skill đạt chuẩn vào `.claude/skills/<name>/` theo `cwd` | `PackageStage` | `runPackageStage()` | Flow 1 |
| 5.1 | Điều phối 6 giai đoạn, cập nhật `manifest.json`, phát `PipelineEvent` | `PipelineOrchestrator` | `runBuild()`, `PipelineEventListener` | Flow 1 |
| 5.2 | Dựng `ImpactSummary` và gọi `ImpactConfirmer` 1 lần ở đầu lệnh; từ chối → `ABORTED` | `PipelineOrchestrator` | `buildImpactSummary()`, `ImpactConfirmer` | Flow 1 |
| 5.3 | Hỏi lại trước `eval` nếu có `scripts/`; `--yes` không bỏ qua script do AI sinh | `PipelineOrchestrator` | `confirmScriptsIfPresent()` | Flow 1 |
| 5.4 | Dừng sạch `PAUSED_HITL` sau `test-gen` khi bật `hitlReview`, phát `paused-hitl` | `PipelineOrchestrator` | `runBuild()`, `runEval()` | Flow 1 |
| 5.5 | `resume` từ `PAUSED_HITL`/`FAILED`/`BUDGET_EXCEEDED`/`ABORTED`, `iterations.prev-<n>/`, tôn trọng `kind: "eval"` | `PipelineOrchestrator` | `runResume()` | Flow 2 |
| 5.6 | Bắt `SkillBuilderError`, giữ `.lock` khi `LOCK_CONFLICT`, ánh xạ `RunState`, không `process.exit()` | `PipelineOrchestrator` | `RunResult` | Flow 1, 2 |
| 6.1 | Cổng Phase 0 cho `AgentMcpSource`, tách `mcp:<server>:<ref>` tại dấu `:` đầu sau `mcp:` | `AgentMcpSource` | `parseMcpUri()`, `SourceConnector` | Flow 1 |
| 6.2 | Vô hiệu hóa sạch khi cổng Phase 0 đóng, không ảnh hưởng luồng local | `AgentMcpSource` | `preflight()`, `ingest()` | Flow 1 |
| 6.3 | Bắt buộc `mcp.allowedReadTools[server]` không rỗng, cấm wildcard `mcp__<server>` | `AgentMcpSource` | `resolveAllowedReadTools()` | Flow 1 |
| 6.4 | Chỉ chấp nhận `<ref>` dạng URL (`http(s)://`) hoặc ID không khoảng trắng | `AgentMcpSource` | `validateMcpRef()` | Flow 1 |
| 6.5 | Chạy trong thư mục tạm rỗng, trích toàn bộ `toolResults`, ghi `provenance.calls`, lỗi nếu rỗng | `AgentMcpSource` | `SourceConnector.ingest()` | Flow 1 |
| 6.6 | Chạy `SecretRedactor` sau khi đọc MCP và công bố ranh giới bảo mật T51 | `AgentMcpSource`, `IngestStage` | `SourceConnector.ingest()` | Flow 1 |

---

## Components and Interfaces

### Summary Table

| Component | Layer | Intent | Req Coverage | Key Dependencies (P0/P1) | Contracts |
|-----------|-------|--------|--------------|--------------------------|-----------|
| `ContextChunker` | Core | Ước lượng token đa ngôn ngữ và cắt nguồn theo tiêu đề/đoạn | 1.4 | `ArtifactSchemas` (P0) | Service |
| `IngestStage` | Core | Điều phối connectors, redaction, chunking và lưu `01-sources/` | 1.4, 1.5, 6.6 | `CorePorts` (P0), `ContextChunker` (P0), `SecretRedactor` (P0), `StateStore` (P0) | Service |
| `DesignStage` | Core | Gộp phân tích vào `design`, gọi `SkillAuthor.draft` và kiểm định | 2.1, 2.2, 2.5 | `CorePorts` (P0), `AgentSkillsValidator` (P0), `BudgetTracker` (P0), `StateStore` (P0) | Service |
| `AgentSkillsValidator` | Core | Kiểm định chuẩn `agentskills.io` phân mức `error`/`warning` | 2.3, 4.1 | `SecretRedactor` (P0), `yaml` (P0) | Service |
| `SkillDesignDocGenerator` | Core | Sinh `SKILL_DESIGN.md` tất định từ thư mục skill | 4.2 | `yaml` (P0) | Service |
| `PackageStage` | Core | Kiểm định, ghi `SKILL_DESIGN.md` và xuất `.claude/skills/<name>/` | 4.3, 4.4, 4.5 | `AgentSkillsValidator` (P0), `SkillDesignDocGenerator` (P0), `StateStore` (P0) | Service |
| `OptimizeController` | Core | Vòng lặp tối ưu chống overfit, guard diff, chấm `holdout` 1 lần | 3.1–3.6 | `EvalStage` (P0), `CorePorts` (P0), `AgentSkillsValidator` (P0), `BudgetTracker` (P0), `StateStore` (P0) | Service, State |
| `PipelineOrchestrator` | Core | Điều phối 6 giai đoạn, `ImpactConfirmer`, HITL và `resume` | 5.1–5.6 | All stages (P0), `StateStore` (P0), `BudgetTracker` (P0), `CorePorts` (P0) | Service, Event |
| `LocalFileConnector` | Adapter | Nạp MD, codebase, DOCX, text PDF cục bộ | 1.1, 1.2, 1.3 | `CorePorts` (P0), `globby` (P0), `isbinaryfile` (P0), `mammoth` (P0), `turndown` (P0), `unpdf` (P0) | Service |
| `SkillCreatorAuthor` | Adapter | Bọc bản ghim `skill-creator` qua `AgentRunnerAdapter` + fallback | 2.2, 2.3, 2.4, 3.2 | `CorePorts` (P0), `PromptRegistry` (P0) | Service |
| `AgentMcpSource` | Adapter | *(Phase-0 gated)* Nạp nguồn ngoài qua MCP read-only allowlist | 6.1–6.6 | `CorePorts` (P0), `PromptRegistry` (P0) | Service |

---

### Core Layer

#### `ContextChunker` (`src/core/utils/chunker.ts`)
| Field | Detail |
|-------|--------|
| Intent | Ước lượng token an toàn cho văn bản đa ngôn ngữ và cắt nguồn theo ngân sách token |
| Requirements | 1.4 |

**Contracts**: Service [x]

```typescript
export const SYSTEM_PROMPT_RESERVE_TOKENS = 4000;

export interface BudgetSourcesOptions {
  readonly maxTokensPerSource: number;
  readonly maxTotalTokens: number;
  readonly systemPromptReserveTokens?: number;
}

export interface BudgetedSourcesResult {
  readonly items: readonly NormalizedSourceItem[];
  readonly droppedItems: readonly DroppedSourceItem[];
  readonly totalTokens: number;
}

export function estimateTokens(text: string): number;
export function budgetSources(
  items: readonly NormalizedSourceItem[],
  initialDropped: readonly DroppedSourceItem[],
  options: BudgetSourcesOptions
): BudgetedSourcesResult;
```
- **Invariants**:
  - `estimateTokens(text)`: đếm ký tự ASCII (`<= 0x7f`) với hệ số `0.25` và ký tự ngoài ASCII với hệ số `1.0`, làm tròn lên (`Math.ceil`).
  - Giới hạn tổng hiệu dụng = `Math.max(0, options.maxTotalTokens - (options.systemPromptReserveTokens ?? SYSTEM_PROMPT_RESERVE_TOKENS))`.
  - Khi một nguồn vượt `maxTokensPerSource` hoặc phần dư của tổng ngân sách, cắt tại ranh giới tiêu đề Markdown (`^#{1,6}\s`); nếu tệp không có tiêu đề, cắt tại ranh giới đoạn văn (`\n\n`), rồi mới cắt dòng. Phần bị cắt hoặc nguồn bị bỏ hoàn toàn được ghi vào `droppedItems` kèm lý do và giữ nguyên thứ tự nguồn đầu vào.

#### `IngestStage` (`src/core/stages/ingest.ts`)
| Field | Detail |
|-------|--------|
| Intent | Điều phối đọc nguồn, làm sạch bí mật, cắt ngân sách và ghi nguyên tử `01-sources/` |
| Requirements | 1.4, 1.5, 6.6 |

**Contracts**: Service [x]

```typescript
export interface IngestStageInput {
  readonly runId: string;
  readonly sources: readonly string[];
  readonly config: SkillBuilderConfig;
}

export function runIngestStage(
  input: IngestStageInput,
  deps: {
    readonly connectors: readonly SourceConnector[];
    readonly redactor: SecretRedactor;
    readonly stateStore: StateStore;
  }
): Promise<NormalizedSourceBundle>;
```
- **Preconditions**: `input.sources.length >= 1`. Với mỗi URI, chọn connector đầu tiên có `canHandle(uri) === true`; nếu không có connector nào xử lý được, ném `SkillBuilderError("CONFIG_INVALID")`.
- **Postconditions**: Mọi `item.markdown` đã đi qua `redactor.redact()` (cập nhật `redactedCount`), sau đó qua `budgetSources()`. Nếu sau khi cắt `items.length === 0`, ném `SkillBuilderError("VALIDATION_ERROR")` để orchestrator chuyển `ABORTED`. Lưu từng `01-sources/<id>.md` và `01-sources.bundle.json` nguyên tử qua `StateStore`.

#### `AgentSkillsValidator` (`src/core/package/agentskills-validator.ts`)
| Field | Detail |
|-------|--------|
| Intent | Kiểm định thư mục skill chuẩn `agentskills.io` theo bảng luật phân mức `error`/`warning` |
| Requirements | 2.3, 4.1 |

**Contracts**: Service [x]

```typescript
export type ValidationSeverity = "error" | "warning";

export interface ValidationIssue {
  readonly ruleId: string;
  readonly severity: ValidationSeverity;
  readonly message: string;
  readonly filePath?: string;
}

export interface ValidateSkillOptions {
  readonly forbidAllowedTools: boolean; // true cho skill do luồng build sinh ra (T45)
}

export interface ValidationResult {
  readonly ok: boolean; // true khi không có issue nào có severity === "error"
  readonly skillName: string | null;
  readonly issues: readonly ValidationIssue[];
}

export function validateSkillDir(
  skillDir: string,
  redactor: SecretRedactor,
  options: ValidateSkillOptions
): Promise<ValidationResult>;
```
- **Validation Rules Table (T67)**:
  - `skill-md-exists` (`error`): Bắt buộc có `SKILL.md` ở gốc thư mục skill.
  - `frontmatter-valid` (`error`): `SKILL.md` bắt đầu bằng khối YAML frontmatter hợp lệ phân cách bởi `---`.
  - `name-format` (`error`): `frontmatter.name` khớp `/^[a-z0-9]+(?:-[a-z0-9]+)*$/` và dài `<= 64` ký tự.
  - `name-matches-dir` (`error`): `frontmatter.name === path.basename(skillDir)`.
  - `description-required` (`error`): `frontmatter.description` là chuỗi không rỗng sau `.trim()`.
  - `allowed-tools-forbidden` (`error` khi `forbidAllowedTools === true`): Không được chứa khóa `allowed-tools` trong frontmatter.
  - `no-secrets` (`error`): Quét toàn bộ tệp văn bản trong thư mục skill qua `SecretRedactor`; bất kỳ tệp nào có `redactedCount > 0` báo lỗi kèm đường dẫn.
  - `body-line-limit` (`warning`): Phần thân `SKILL.md` (sau frontmatter) vượt quá 500 dòng.

#### `SkillDesignDocGenerator` (`src/core/package/skill-design-doc.ts`)
| Field | Detail |
|-------|--------|
| Intent | Sinh `SKILL_DESIGN.md` tất định bằng mã từ cấu trúc thư mục skill cuối cùng |
| Requirements | 4.2 |

**Contracts**: Service [x]

```typescript
export interface SkillDesignDocResult {
  readonly markdown: string;
  readonly referencedFiles: readonly string[];
  readonly unreferencedFiles: readonly string[];
}

export function generateSkillDesignDoc(skillDir: string): Promise<SkillDesignDocResult>;
```
- **Implementation Notes (N12)**:
  - Đọc `SKILL.md` (frontmatter + phần thân), liệt kê đệ quy `references/`, `scripts/`, `assets/` theo đường dẫn POSIX đã sắp xếp từ điển để đầu ra hoàn toàn tất định.
  - Phát hiện tham chiếu trong phần thân `SKILL.md` bằng cả 2 mẫu: liên kết Markdown `\[.*?\]\(([^)]+)\)` và tên tệp trần khớp đường dẫn tương đối (`(?:references|scripts|assets)/[A-Za-z0-9._/-]+`).
  - Sinh sơ đồ Mermaid 3 pha (`Discovery`, `Activation`, `Execution`) thuần văn bản (không dùng ký tự đặc biệt lỗi cú pháp trong nhãn) và bảng phân loại từng tệp theo pha nạp.

#### `DesignStage` (`src/core/stages/design.ts`) & `PackageStage` (`src/core/stages/package.ts`)
| Field | Detail |
|-------|--------|
| Intent | Điều phối bước soạn skill đầu tiên (`design`) và bước kiểm định + xuất skill (`package`) |
| Requirements | 2.1, 2.2, 2.5, 4.3, 4.4, 4.5 |

**Contracts**: Service [x]

```typescript
export interface DesignStageInput {
  readonly runId: string;
  readonly skillName?: string;
  readonly config: SkillBuilderConfig;
}

export interface DesignStageResult {
  readonly skillDir: string; // đường dẫn runs/<run-id>/skill
  readonly skillName: string;
  readonly validation: ValidationResult;
}

export function runDesignStage(
  input: DesignStageInput,
  deps: {
    readonly stateStore: StateStore;
    readonly author: SkillAuthor;
    readonly redactor: SecretRedactor;
    readonly budget: BudgetTracker;
  }
): Promise<DesignStageResult>;

export interface PackageStageInput {
  readonly runId: string;
  readonly projectRoot: string; // cwd hiện tại (T61)
  readonly force: boolean;
}

export interface PackageStageResult {
  readonly designDocPath: string; // runs/<run-id>/SKILL_DESIGN.md
  readonly runSkillDir: string;
  readonly installedSkillDir: string | null; // null nếu đích tồn tại và !force
  readonly skippedReason: string | null;
  readonly validation: ValidationResult;
}

export function runPackageStage(
  input: PackageStageInput,
  deps: {
    readonly stateStore: StateStore;
    readonly redactor: SecretRedactor;
  }
): Promise<PackageStageResult>;
```
- **Invariants**:
  - `DesignStage`: tạo thư mục tạm cô lập chỉ chép `01-sources/*.md` và thư mục đích, giữ chỗ ngân sách qua `budget.reserve("agent")`, gọi `author.draft()`, ghi nhận `budget.record("agent", usage, durationMs)`, kiểm định `validateSkillDir(..., { forbidAllowedTools: true })`, và sao chép vào `runs/<run-id>/skill/`.
  - `PackageStage`: chỉ chạy trên phiên chạy `PASSED`; kiểm định lại bằng `AgentSkillsValidator`, ghi `runs/<run-id>/SKILL_DESIGN.md` (không ghi vào thư mục skill, không tạo `07-package.manifest.json`); khi `.claude/skills/<name>/` đã tồn tại và `!force`, giữ nguyên bản cũ, trả `installedSkillDir: null` và `skippedReason` nêu rõ đường dẫn `runs/<run-id>/skill/`.

#### `OptimizeController` (`src/core/stages/optimize.ts`)
| Field | Detail |
|-------|--------|
| Intent | Vòng lặp tối ưu chống overfit trên tập `optimization` và cổng chấm `holdout` 1 lần duy nhất |
| Requirements | 3.1, 3.2, 3.3, 3.4, 3.5, 3.6 |

**Contracts**: Service [x] / State [x]

```typescript
export interface OptimizeStageInput {
  readonly runId: string;
  readonly config: SkillBuilderConfig;
  readonly seed: number;
  readonly previousHoldoutScores?: readonly number[];
  readonly onEvent?: (event: PipelineEvent) => void;
}

export interface OptimizeStageResult {
  readonly state: "PASSED" | "FAILED" | "BUDGET_EXCEEDED";
  readonly bestIteration: number;
  readonly holdoutReport: EvalReport | null;
  readonly history: OptimizeHistory;
  readonly optimizeReportPath: string | null; // chỉ có khi FAILED
}

export function runOptimizeStage(
  input: OptimizeStageInput,
  deps: {
    readonly stateStore: StateStore;
    readonly evalEngine: EvalEngine;
    readonly runner: AgentRunnerAdapter;
    readonly llm: LlmProvider;
    readonly author: SkillAuthor;
    readonly redactor: SecretRedactor;
    readonly budget: BudgetTracker;
  }
): Promise<OptimizeStageResult>;
```
- **Invariants**:
  - Tính và đặt `budget.setHoldoutReserve(estimatedHoldoutCalls)` trước khi vào vòng lặp.
  - Lưu bản sao đầy đủ `iterations/iter-NN/skill/` tại mọi vòng (`iter-00` là bản khởi đầu).
  - Sau mỗi `author.revise()`, hàm nội bộ `sanitizeRevisionEdits(prevSkillDir, nextSkillDir)` đối chiếu cây tệp: khôi phục mọi sửa đổi/thêm/xóa ngoài `SKILL.md` và `references/**` (đặc biệt `scripts/**`), xóa `allowed-tools` nếu bị chèn vào frontmatter, và ghi cảnh báo vào `OptimizeHistory`.
  - Điều kiện dừng vòng lặp: `optReport.score >= passThreshold && optReport.qualityWinRate >= FIXED_QUALITY_FLOOR`, hoặc `iteration >= config.optimize.maxIterations`, hoặc chuỗi `FIXED_OPTIMIZE_CONSTANTS.plateauWindow` (2) vòng liên tiếp có `bestScore - prevBestScore < FIXED_OPTIMIZE_CONSTANTS.minDelta` (`0.02`), hoặc `BudgetTracker` ném `BUDGET_EXCEEDED`.
  - Sau vòng lặp (trừ `BUDGET_EXCEEDED`), sao chép `iterations/iter-<best>/skill/` về `runs/<run-id>/skill/`, chạy `runEvalStage` đúng 1 lần trên `set: "holdout"`, lưu `holdout.report.json`, tăng `manifest.holdoutEvalCount`, ghi `optimize.history.json`; nếu `!holdoutReport.passed`, sinh `optimize-report.md` nhóm theo `false-positive`, `false-negative`, `quality-loss`.

#### `PipelineOrchestrator` (`src/core/pipeline/orchestrator.ts`)
| Field | Detail |
|-------|--------|
| Intent | Điểm điều phối duy nhất cho `build`, `eval` (CUJ 5) và `resume` (CUJ 2), quản lý `ImpactConfirmer`, HITL và trạng thái |
| Requirements | 5.1, 5.2, 5.3, 5.4, 5.5, 5.6 |

**Contracts**: Service [x] / Event [x]

```typescript
export type PipelineEventListener = (event: PipelineEvent) => void;

export interface BuildRunOptions {
  readonly sources: readonly string[];
  readonly skillName?: string;
  readonly hitlReview?: boolean;
  readonly forceOverwrite?: boolean;
  readonly autoApprove?: boolean; // tương ứng --yes từ CLI
  readonly config: SkillBuilderConfig;
  readonly seed?: number;
}

export interface EvalCommandOptions {
  readonly skillDir: string;
  readonly suitePath?: string;
  readonly hitlReview?: boolean;
  readonly autoApprove?: boolean;
  readonly config: SkillBuilderConfig;
  readonly seed?: number;
}

export interface ResumeRunOptions {
  readonly runId: string;
  readonly forceOverwrite?: boolean;
  readonly autoApprove?: boolean;
  readonly config: SkillBuilderConfig;
}

export interface RunResult {
  readonly runId: string;
  readonly kind: "build" | "eval";
  readonly state: RunState;
  readonly reason: string | null;
  readonly skillDir: string | null;
  readonly installedSkillDir: string | null;
  readonly designDocPath: string | null;
  readonly report: EvalReport | null;
}

export interface OrchestratorDeps {
  readonly projectRoot: string;
  readonly stateStore: StateStore;
  readonly sourceConnectors: readonly SourceConnector[];
  readonly runner: AgentRunnerAdapter;
  readonly llm: LlmProvider;
  readonly evalEngine: EvalEngine;
  readonly author: SkillAuthor;
  readonly redactor: SecretRedactor;
  readonly confirmer: ImpactConfirmer;
  readonly cliVersions: Readonly<Record<string, string>>;
  readonly gitSha: string | null;
  readonly onEvent?: PipelineEventListener;
}

export class PipelineOrchestrator {
  constructor(deps: OrchestratorDeps);
  runBuild(options: BuildRunOptions): Promise<RunResult>;
  runEval(options: EvalCommandOptions): Promise<RunResult>;
  runResume(options: ResumeRunOptions): Promise<RunResult>;
}
```
- **Invariants**:
  - Trước mọi lượt gọi agent/connector, dựng `ImpactSummary` tổng hợp toàn bộ tool của phiên chạy (gồm cả `mcp.allowedReadTools` nếu có nguồn MCP) và gọi `confirmer.confirm(summary)`. Nếu `false` → cập nhật `state: "ABORTED"`, `reason: "User declined impact confirmation"`, trả `RunResult`.
  - Nếu skill sinh ra trong `build` có tệp trong `scripts/` (`aiGenerated: true`), gọi lại `confirmer.confirm(scriptSummary)` trước `eval` và **bỏ qua `autoApprove`** (T45) — buộc xác nhận tường minh.
  - `runResume`: kiểm tra trạng thái hợp lệ (`PAUSED_HITL`, `FAILED`, `BUDGET_EXCEEDED`, `ABORTED`) và gọi `stateStore.validateForResume(runId, requiredArtifacts)`. Nếu `iterations/` tồn tại, đổi tên sang `iterations.prev-<n>/` với `n` tăng dần. Nếu `manifest.kind === "eval"`, chỉ chạy `runEvalStage(set: "all")` rồi kết thúc `PASSED`/`FAILED`, tuyệt đối không chạy `optimize`/`package`.
  - Bắt `SkillBuilderError`: nếu `err.kind === "LOCK_CONFLICT"`, không sửa `manifest.json` của tiến trình khác và không gọi `releaseLock()`; mọi lỗi khác giải phóng `.lock` trong `finally`, ánh xạ `BUDGET_EXCEEDED` → `"BUDGET_EXCEEDED"`, còn lại → `"ABORTED"`, không bao giờ gọi `process.exit()`.

---

### Adapters Layer

#### `LocalFileConnector` (`src/adapters/ingest/local-file-connector.ts`)
| Field | Detail |
|-------|--------|
| Intent | Hiện thực `SourceConnector` đọc tệp/thư mục cục bộ (MD, code, DOCX, text PDF) |
| Requirements | 1.1, 1.2, 1.3 |

**Contracts**: Service [x]

- `canHandle(uri)`: trả `true` cho mọi đường dẫn không bắt đầu bằng `mcp:`.
- Thư mục: quét bằng `globby("**/*", { cwd: dir, gitignore: true, onlyFiles: true })` sắp xếp ổn định, lọc tệp nhị phân bằng `isbinaryfile` (trừ `.docx` và `.pdf`), tạo 1 item tóm tắt cây thư mục ở đầu + 1 `NormalizedSourceItem` cho từng tệp hợp lệ.
- DOCX: chuyển HTML bằng `mammoth.convertToHtml`, chuẩn hóa `<table>` không có `<thead>`/`<th>` (đổi hàng `<tr>` đầu thành `<thead><tr><th>...</th></tr></thead>`), rồi chuyển sang GFM Markdown bằng `turndown` + `turndown-plugin-gfm`.
- PDF: trích text bằng `unpdf`; nếu chuỗi văn bản sau `.trim()` rỗng hoàn toàn, không thêm vào `items` mà ghi `{ uri, reason: "scanned-pdf-no-text-layer" }` vào `droppedItems`.

#### `SkillCreatorAuthor` (`src/adapters/authoring/skill-creator-author.ts`)
| Field | Detail |
|-------|--------|
| Intent | Hiện thực `SkillAuthor` dùng bản ghim `skill-creator` qua `AgentRunnerAdapter` kèm cơ chế dự phòng |
| Requirements | 2.2, 2.3, 2.4, 3.2 |

**Contracts**: Service [x]

```typescript
export interface SkillCreatorAuthorOptions {
  readonly pinnedSkillCreatorPath: string | null; // mặc định trỏ assets/skill-creator
  readonly allowScripts: boolean; // mặc định false (T45)
  readonly allowScriptGeneration: boolean; // mặc định false (T45)
  readonly skillCreatorCompatibleWithPrintMode: boolean; // kết quả Phase 0 (T46)
  readonly denySkillbuilderPathFlag?: readonly string[]; // nếu CLI hỗ trợ chặn .skillbuilder/** (T53)
  readonly model?: string;
  readonly timeoutMs: number;
}

export class SkillCreatorAuthor implements SkillAuthor {
  readonly skillCreatorVersion: string | null;
  constructor(runner: AgentRunnerAdapter, options: SkillCreatorAuthorOptions);
  draft(input: Parameters<SkillAuthor["draft"]>[0]): Promise<Awaited<ReturnType<SkillAuthor["draft"]>>>;
  revise(input: Parameters<SkillAuthor["revise"]>[0]): Promise<Awaited<ReturnType<SkillAuthor["revise"]>>>;
}
```
- **Implementation Notes**:
  - Khi `skillCreatorCompatibleWithPrintMode === true` và thư mục bản ghim tồn tại, sao chép bản ghim vào `<workspaceDir>/.claude/skills/skill-creator/` và dùng prompt `renderPrompt("design" | "optimize", vars)` hướng dẫn gọi `skill-creator`.
  - Khi `skillCreatorCompatibleWithPrintMode === false` (hoặc không có bản ghim), tự động chuyển sang chế độ fallback dùng prompt soạn/sửa nội bộ trực tiếp.
  - `allowedTools`: mặc định `["Read", "Write", "Edit", "Glob", "Grep", "Skill"]` (không có `Bash` khi `allowScripts === false`). Trong `revise()`, tính unified diff tất định giữa ảnh chụp trước và sau của thư mục skill để trả về `diff`.

#### `AgentMcpSource` (`src/adapters/ingest/agent-mcp-source.ts`) *(Phase-0 Gated)*
| Field | Detail |
|-------|--------|
| Intent | Hiện thực `SourceConnector` đọc nguồn ngoài qua MCP của Claude Code với per-tool read-only allowlist |
| Requirements | 6.1, 6.2, 6.3, 6.4, 6.5, 6.6 |

**Contracts**: Service [x]

```typescript
export interface AgentMcpSourceOptions {
  readonly phase0PerToolFilterVerified: boolean; // cổng Phase 0 (T41, Q7)
  readonly allowedReadTools: Readonly<Record<string, readonly string[]>>;
  readonly timeoutMs: number;
  readonly model?: string;
}

export interface ParsedMcpUri {
  readonly server: string;
  readonly ref: string;
}

export function parseMcpUri(uri: string): ParsedMcpUri;
export function validateMcpRef(ref: string): boolean;

export class AgentMcpSource implements SourceConnector {
  constructor(runner: AgentRunnerAdapter, options: AgentMcpSourceOptions);
  canHandle(uri: string): boolean;
  preflight(): Promise<PreflightStatus>;
  ingest(uri: string, options: { readonly maxInputTokens: number }): Promise<IngestResult>;
}
```
- **Invariants**:
  - `canHandle(uri)` trả `true` khi `uri.startsWith("mcp:")`.
  - Nếu `!options.phase0PerToolFilterVerified`: `preflight()` trả `{ ok: false, problems: ["MCP source disabled: Phase 0 per-tool allowlist filter not verified"] }`; `ingest()` ném `SkillBuilderError("CONFIG_INVALID")` hướng dẫn người dùng xuất Markdown cục bộ.
  - `parseMcpUri(uri)`: bỏ tiền tố `"mcp:"`, tìm dấu `:` đầu tiên → `server = rest.slice(0, idx)`, `ref = rest.slice(idx + 1)`.
  - `validateMcpRef(ref)`: chỉ chấp nhận URL hợp lệ (`new URL(ref)` với protocol `http:`/`https:`) hoặc ID khớp `/^[A-Za-z0-9._:/-]+$/` không chứa khoảng trắng.
  - Kiểm tra `options.allowedReadTools[server]`: rỗng/chưa khai báo hoặc chứa wildcard `mcp__<server>` không có tên tool cụ thể → ném `SkillBuilderError("CONFIG_INVALID")`.
  - Gọi `runner.runPrompt()` trong thư mục tạm rỗng (`skillDir: null`), chỉ cấp đúng danh sách `allowedTools` của server đó; ghép toàn bộ `RunnerOutput.toolResults` thành công (bỏ qua `finalText`), ghi `provenance: { kind: "mcp", server, calls: toolResults.map(r => ({ tool: r.tool, input: r.input })) }`; nếu `toolResults.length === 0` → ném `SkillBuilderError("VALIDATION_ERROR")`.

---

## Data Models

Toàn bộ artifact tiếp tục tuân thủ `schema_version: "1.0"` đã định nghĩa trong `src/core/schemas/artifacts.ts` của `core-and-eval`. `build-and-mcp` không thay đổi bất kỳ trường bắt buộc nào của `core-and-eval` và sử dụng các tệp trong `.skillbuilder/runs/<run-id>/` như sau:

- `01-sources.bundle.json` + `01-sources/<id>.md`: Ghi bởi `IngestStage` (`NormalizedSourceBundle`, gồm `provenance.calls` cho MCP và `droppedItems`).
- `runs/<run-id>/skill/`: Bản skill khởi đầu từ `DesignStage`, được cập nhật bằng vòng tốt nhất bởi `OptimizeController`, và là điểm bắt đầu khi `resume` (T58).
- `iterations/iter-NN/skill/`, `eval.report.json`, `trigger-trace.json`, `transcripts/*.jsonl`, `skill.diff`: Lưu đầy đủ cho từng vòng tối ưu (`iter-00`..`iter-NN`). Khi `resume`, chuyển thư mục `iterations/` cũ sang `iterations.prev-<n>/`.
- `holdout.report.json`: Ghi duy nhất 1 lần bởi `OptimizeController` trên vòng tốt nhất.
- `optimize.history.json`: Ghi điểm từng vòng, `bestIteration`, `warnings` (ví dụ loại bỏ sửa đổi `scripts/`), `holdoutEvalCount`, và `holdoutHistory`.
- `optimize-report.md`: Chỉ sinh khi `holdout` không đạt (`FAILED`), nhóm các case lỗi theo `false-positive`, `false-negative`, `quality-loss`.
- `SKILL_DESIGN.md`: Ghi bởi `PackageStage` trực tiếp trong `runs/<run-id>/SKILL_DESIGN.md` (không nằm trong thư mục skill phát hành).

---

## Error Handling

- **Fail-fast trên nguồn và cấu hình**: URI không có connector, `mcp.allowedReadTools[server]` rỗng, `<ref>` là mô tả tự do, hoặc cổng Phase 0 tắt → `SkillBuilderError("CONFIG_INVALID")`. Toàn bộ nguồn bị loại bỏ sau chunking hoặc MCP không trả `toolResults` → `SkillBuilderError("VALIDATION_ERROR")`.
- **An toàn khóa và trạng thái**: `PipelineOrchestrator` bắt mọi `SkillBuilderError`, không ghi đè `manifest.json` khi `LOCK_CONFLICT`, giải phóng `.lock` trong `finally` cho mọi trường hợp khác, ánh xạ `BUDGET_EXCEEDED` → `RunState = "BUDGET_EXCEEDED"` và các lỗi khác → `RunState = "ABORTED"`.
- **Chịu lỗi trong vòng tối ưu**: Sửa đổi ngoài `SKILL.md`/`references/` hoặc chèn `allowed-tools` không làm sập phiên chạy mà bị loại bỏ và ghi cảnh báo; `BudgetTracker` vượt trần trong vòng lặp dừng sạch với `BUDGET_EXCEEDED` thay vì chạy `holdout` vượt ngân sách.

---

## Testing Strategy

- **Unit Tests (`tests/unit/**`)**:
  - `chunker.test.ts`: Ước lượng token ASCII vs tiếng Việt/Nhật, trừ đệm system prompt, cắt theo tiêu đề Markdown và đoạn văn, trần nguồn/tổng, giữ thứ tự nguồn, `droppedItems`.
  - `ingest-stage.test.ts`: Chọn connector, chạy `SecretRedactor` trước `budgetSources`, ghi nguyên tử `01-sources/*.md` + `01-sources.bundle.json`, ném lỗi khi bỏ toàn bộ nguồn.
  - `local-file-connector.test.ts`: Tôn trọng `.gitignore`, bỏ tệp nhị phân, tóm tắt cây thư mục, chuyển DOCX giữ bảng (gồm bảng không có `<thead>`), trích text PDF và bỏ PDF scan vào `droppedItems`.
  - `design-stage.test.ts` & `skill-creator-author.test.ts`: Không tạo `02-analysis.ir.json`/`03-design.spec.json`, chép bản ghim `skill-creator`, tắt script mặc định, fallback sang prompt nội bộ khi `skillCreatorCompatibleWithPrintMode = false`, kiểm định validator và ghi `usage`.
  - `validator.test.ts`: Kiểm tra toàn bộ 8 luật (`error` vs `warning`), cấm `allowed-tools` khi `forbidAllowedTools: true`, cho phép khi `false`, phát hiện bí mật qua `SecretRedactor`, cảnh báo > 500 dòng.
  - `skill-design-doc.test.ts`: Đầu ra tất định, sơ đồ Mermaid 3 pha hợp lệ, nhận diện cả link Markdown lẫn tên tệp trần trong `SKILL.md`.
  - `package-stage.test.ts`: Ghi `runs/<run-id>/SKILL_DESIGN.md` ngoài thư mục skill, không sinh `07-package.manifest.json`, không ghi đè `.claude/skills/<name>/` khi thiếu `force: true`, ghi đè khi `force: true`.
  - `optimize.test.ts`: Dừng theo `passThreshold`, `maxIterations`, plateau (`2`/`0.02`), `BUDGET_EXCEEDED`; lưu `iterations/iter-NN/skill/`; loại bỏ sửa đổi `scripts/` và `allowed-tools`; bộ sửa không nhận `04-eval.suite.yaml`; chấm `holdout` đúng 1 lần; sinh `optimize-report.md` khi `FAILED`.
  - `orchestrator.test.ts`: Luồng 6 giai đoạn, gọi `ImpactConfirmer` 1 lần (từ chối → `ABORTED` không gọi agent), hỏi lại khi có `scripts/` và chặn `autoApprove` cho script AI sinh, `PAUSED_HITL`, `resume` từ `PAUSED_HITL`/`FAILED`/`BUDGET_EXCEEDED`/`ABORTED` với `iterations.prev-<n>/`, tôn trọng `kind: "eval"`, không sửa `manifest.json` khi `LOCK_CONFLICT`.
  - `agent-mcp-source.test.ts`: Cổng Phase 0 đóng/mở, tách `mcp:<server>:<url>`, từ chối server thiếu `allowedReadTools` hoặc chứa wildcard, từ chối `<ref>` tự do, dựng nội dung từ `toolResults` (bỏ `finalText`), ghi `provenance.calls`, lỗi khi không có `toolResults`.
- **Integration Tests (`tests/integration/build-pipeline-e2e.test.ts`)**:
  - Chạy trọn vẹn 6 giai đoạn `build` với adapter giả và fixture cục bộ (MD, DOCX, text PDF, scanned PDF), kiểm chứng HITL pause → `resume` từ `runs/<run-id>/skill/`, phục hồi từ `ABORTED`, xuất `.claude/skills/<name>/` + `SKILL_DESIGN.md`, và lát `AgentMcpSource` với fixture JSONL.

---

## Security Considerations
- **Tắt script và cấm `allowed-tools` mặc định (T45)**: Giảm tối đa bề mặt thực thi mã không kiểm soát; ngay cả khi người dùng chủ động bật sinh script, `--yes` vẫn không thể bỏ qua xác nhận đối với script do AI sinh.
- **Per-tool read-only allowlist cho MCP (T41)**: Cấm tuyệt đối `mcp__<server>` wildcard và mô tả tự do; bắt buộc người dùng khai báo tường minh từng tool đọc.
- **Minh bạch giới hạn làm sạch bí mật MCP (T51)**: Tài liệu hóa và gắn cảnh báo rõ rằng với nguồn MCP, nội dung thô đi qua lượt đọc đầu tiên của model trước khi `SecretRedactor` bảo vệ các lượt gọi sau, đĩa và `publish`.
- **Minh bạch giới hạn cô lập `holdout` (T53)**: Bộ sửa không nhận tệp bộ test trong workspace tạm (và áp luật chặn `.skillbuilder/**` nếu CLI hỗ trợ), đồng thời ghi nhận giới hạn quyền đọc hệ thống tệp cục bộ theo mô hình tin cậy V1.
