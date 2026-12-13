---
depends_on: [requirements.md, research.md]
id: registry-and-cli
type: module-design
title: "registry-and-cli — GitHub/GHES registry and CLI"
status: active
parent: skillbuilder-architecture
depends-on: [core-and-eval, build-and-mcp]
---
# Tài liệu Thiết kế Kỹ thuật: `registry-and-cli`

## Implementation status (import)

> **Đã hiện thực đầy đủ.** Có sẵn: `GitHubAuthResolver` (`github-auth.ts`), `RegistryCacheStore`, `PrBodyFormatter`, `GitHubRegistryAdapter` (fetchIndex/publish/rollback/checkCodeowners), `ExitCodeMapper` (`cli/exit-codes.ts`), `CliImpactConfirmer`, `CliComposition` (`cli/composition.ts`), 11 lệnh CLI (`doctor`, `build`, `eval`, `resume`, `publish`, `rollback`, `list`, `inspect`, `status`, `clean`, `dashboard`), dashboard văn bản + Ink TUI (TTY-guarded), và `commander` router với `exitOverride()`.
>
> Sai lệch có chủ đích:
> - `GitHubRegistryAdapter` bắt buộc tiêm `octokit` (không tự `new Octokit` trong adapter); composition root tạo client thật qua dynamic import `@octokit/rest`, test tiêm bản giả.
> - `fetchIndex(null)` tự đọc lại cache trên đĩa để vẫn đạt mục tiêu 1 lời gọi API khi kho không đổi.
> - `runCli` lưu/khôi phục `process.exitCode` quanh mỗi lần chạy để không rò mã thoát giữa các lần gọi trong cùng tiến trình.
> - Test đặt tại `tests/cli/**`, `tests/adapters/registry/**`, `tests/integration/**` (không dùng `tests/unit/**`).

## Overview
**Purpose**: `registry-and-cli` hoàn thiện lớp tích hợp kho lưu trữ GitHub / GitHub Enterprise Server (`GitHubRegistryAdapter`) và giao diện dòng lệnh `skillbuilder` (đầy đủ 11 lệnh V1, bảng mã thoát chuẩn `0`–`4`, trình xác nhận tác động tương tác và bảng điều khiển TUI Ink có bảo vệ TTY) cho **SkillBuilderAgent**.

**Users**: Đội ngũ kỹ thuật (Dev, QC/QA, BrSE) sử dụng trực tiếp CLI `skillbuilder` cho toàn bộ 5 hành trình người dùng cốt lõi (CUJ 1–5), đặc biệt **CUJ 3 (`publish`)**, **CUJ 4 (`list`, `inspect`, `dashboard`, `rollback`)** và các lệnh vận hành cục bộ (`doctor`, `status`, `clean`).

### Goals
- Hiện thực cổng `SkillRegistry` bằng `@octokit/rest` hỗ trợ GitHub.com và GHES (`GITHUB_API_URL`, `GITHUB_TOKEN` > `gh auth token --hostname`), bố cục `skills/<name>/skill.manifest.json` tương thích `gh skill`, không tệp chỉ mục toàn cục, và cache cục bộ theo SHA nhánh chính + blob SHA (1 API call khi kho không đổi).
- Hiện thực đầy đủ luồng PR nguyên tử qua Git Data API cho `publish` (bắt buộc `evalSummary !== null`, gắn nhãn cảnh báo không chặn khi `onlyGeneratedTests === true`, tự tính SemVer/checksum, xóa tệp thừa bằng `sha: null`) và `rollback <skill>@<version>` (lấy lại cây tệp cũ trừ manifest, giữ nguyên `history[]` hiện hành, tạo bản `patch` mới).
- Thay thế stub `src/cli/index.ts` và `src/cli/bin.ts` bằng ứng dụng CLI `commander` dùng `.exitOverride()` ánh xạ chính xác mã thoát `0`–`4` (T62), cung cấp đúng 11 lệnh V1 (không có lệnh `package` rời — T48), trình `CliImpactConfirmer` bảo vệ script AI sinh (T50), và `dashboard` Ink/React có bảo vệ TTY trên cả `stdin` và `stdout` (N11).

### Non-Goals
- Không chỉnh sửa logic lõi của `core-and-eval` hoặc `build-and-mcp` (`StateStore`, `BudgetTracker`, `EvalStage`, `OptimizeController`, `PipelineOrchestrator`, `AgentSkillsValidator`, `SkillDesignDocGenerator`, `AgentMcpSource`).
- Không hiện thực lệnh `package` rời, `import`, `install`/`sync`, tự tạo Git tag, GitHub Actions CI eval gate, lớp biến môi trường `SKILLBUILDER_*`, hay Web UI / Portal (V2).

---

## Boundary Commitments

### This Spec Owns
- **GitHub / GHES Registry Adapter**: `GitHubAuthResolver` (`src/adapters/registry/github-auth.ts`), `RegistryCacheStore` (`src/adapters/registry/registry-cache-store.ts`), `PrBodyFormatter` (`src/adapters/registry/pr-formatter.ts`), và `GitHubRegistryAdapter` (`src/adapters/registry/github-registry.ts`).
- **Adapters Barrel Update**: Bổ sung re-export các biểu tượng registry mới vào `src/adapters/index.ts` (bảo toàn mọi export đã có của `core-and-eval` và `build-and-mcp`).
- **CLI Foundation & Presentation**: `ExitCodeMapper` (`src/cli/exit-codes.ts`), `CliImpactConfirmer` (`src/cli/impact-confirmer.ts`), `CliComposition` (`src/cli/composition.ts`), và thay thế hoàn chỉnh 2 stub entry `src/cli/index.ts` và `src/cli/bin.ts`.
- **CLI Commands**: `DoctorCommand` (`src/cli/commands/doctor.ts`), `PipelineCommands` (`src/cli/commands/pipeline-commands.ts` cho `build`, `eval`, `resume`), `RegistryCommands` (`src/cli/commands/registry-commands.ts` cho `publish`, `rollback`, `list`, `inspect`), và `LocalCommands` (`src/cli/commands/local-commands.ts` cho `status`, `clean`).
- **CLI Dashboard**: `PlainDashboardRenderer` (`src/cli/dashboard/render-plain.ts`) và `InkDashboard` (`src/cli/dashboard/tui.tsx`).

### Out of Boundary
- Toàn bộ tệp trong `src/core/**` (sở hữu bởi `core-and-eval` và `build-and-mcp`).
- Toàn bộ adapter không thuộc registry trong `src/adapters/{security,runtime,runners,llm,eval,ingest,authoring}/` (sở hữu bởi `core-and-eval` và `build-and-mcp`).
- Không tạo hay duy trì bất kỳ tệp chỉ mục toàn cục nào trên repo GitHub/GHES.

### Allowed Dependencies
- **Upstream specs**: `core-and-eval` (`CoreErrors`, `ConfigLoader`, `ArtifactSchemas`, `CorePorts`, `StateStore`, `SecretRedactor`, `SecretlintScanner`, `ProcessRunner`, `ClaudeCliAdapter`, `CliLlmProvider`, `PromptfooEvalEngine`) và `build-and-mcp` (`PipelineOrchestrator`, `AgentSkillsValidator`, `SkillDesignDocGenerator`, `LocalFileConnector`, `SkillCreatorAuthor`, `AgentMcpSource`).
- **Thư viện cho `src/adapters/registry/`**: `@octokit/rest`, `zod`, Node.js built-in (`node:fs/promises`, `node:path`, `node:crypto`), và import từ `src/core/` cùng `ProcessRunner` (`src/adapters/runtime/process-runner.ts`).
- **Thư viện cho `src/cli/`**: `commander`, `ink`, `react`, Node.js built-in (`node:readline/promises`, `node:fs/promises`, `node:path`, `node:os`), và import công khai từ `src/core/index.ts`, `src/adapters/index.ts`.
- **Hướng phụ thuộc bắt buộc**: `Core (core-and-eval, build-and-mcp)` ← `Adapters (GitHubRegistryAdapter)` ← `CLI (Commands, Dashboard, Composition, Index, Bin)`. Tầng CLI không bao giờ chứa nghiệp vụ đánh giá/tối ưu và không sửa đổi tầng lõi.

### Revalidation Triggers
- Thay đổi chữ ký `SkillRegistry` hoặc `SkillManifestSchema` / `RegistryCacheSchema` tại `core-and-eval`.
- Thay đổi chữ ký `PipelineOrchestrator`, `AgentSkillsValidator`, `SkillDesignDocGenerator` hoặc `AgentMcpSource.preflight()` tại `build-and-mcp`.
- Thay đổi danh sách lệnh V1, bảng mã thoát `0`–`4`, hoặc quy tắc governance `onlyGeneratedTests`.

---

## Architecture

### Architecture Pattern & Boundary Map

```mermaid
graph TB
    subgraph CliLayer
        CliBin[CliBin]
        CliProgram[CliProgram]
        ExitCodeMapper[ExitCodeMapper]
        CliComposition[CliComposition]
        CliImpactConfirmer[CliImpactConfirmer]
        DoctorCommand[DoctorCommand]
        PipelineCommands[PipelineCommands]
        RegistryCommands[RegistryCommands]
        LocalCommands[LocalCommands]
        InkDashboard[InkDashboard]
        PlainDashboardRenderer[PlainDashboardRenderer]
    end

    subgraph RegistryAdapterLayer
        GitHubRegistryAdapter[GitHubRegistryAdapter]
        GitHubAuthResolver[GitHubAuthResolver]
        RegistryCacheStore[RegistryCacheStore]
        PrBodyFormatter[PrBodyFormatter]
    end

    subgraph UpstreamCoreAndAdapters
        PipelineOrchestrator[PipelineOrchestrator]
        StateStore[StateStore]
        AgentSkillsValidator[AgentSkillsValidator]
        SkillDesignDocGenerator[SkillDesignDocGenerator]
        SecretRedactor[SecretRedactor]
        ProcessRunner[ProcessRunner]
        AgentMcpSource[AgentMcpSource]
    end

    subgraph ExternalSystems
        GitHubApi[GitHub or GHES API]
        GhCli[gh CLI]
        LocalFs[Local Filesystem]
    end

    CliBin --> CliProgram
    CliProgram --> ExitCodeMapper
    CliProgram --> CliComposition
    CliProgram --> DoctorCommand
    CliProgram --> PipelineCommands
    CliProgram --> RegistryCommands
    CliProgram --> LocalCommands
    CliProgram --> InkDashboard

    CliComposition --> CliImpactConfirmer
    CliComposition --> PipelineOrchestrator
    CliComposition --> GitHubRegistryAdapter
    CliComposition --> StateStore
    CliComposition --> AgentMcpSource

    PipelineCommands --> PipelineOrchestrator
    RegistryCommands --> GitHubRegistryAdapter
    RegistryCommands --> StateStore
    RegistryCommands --> AgentSkillsValidator
    RegistryCommands --> SkillDesignDocGenerator
    RegistryCommands --> SecretRedactor
    LocalCommands --> StateStore
    DoctorCommand --> ProcessRunner
    DoctorCommand --> GitHubAuthResolver
    DoctorCommand --> GitHubRegistryAdapter
    DoctorCommand --> AgentMcpSource
    InkDashboard --> GitHubRegistryAdapter
    InkDashboard --> PlainDashboardRenderer

    GitHubRegistryAdapter --> GitHubAuthResolver
    GitHubRegistryAdapter --> RegistryCacheStore
    GitHubRegistryAdapter --> PrBodyFormatter
    GitHubRegistryAdapter --> GitHubApi
    GitHubAuthResolver --> GhCli
    GitHubAuthResolver --> ProcessRunner
    RegistryCacheStore --> LocalFs
```

**Architecture Integration**:
- **Selected pattern**: Hexagonal Presentation + Outbound Adapter. `GitHubRegistryAdapter` hiện thực cổng `SkillRegistry` từ `core-and-eval`; toàn bộ `src/cli/` là lớp trình bày mỏng dùng Dependency Injection qua `CliComposition` để kiểm thử độc lập không gọi `process.exit()`.
- **CLI Entrypoint Split**: `src/cli/index.ts` xuất `createProgram()` và `runCli(argv, deps)` trả về `Promise<number>`; `src/cli/bin.ts` chỉ gán `process.exitCode = await runCli(process.argv)`.
- **No Global Index (T60)**: Mọi thao tác đọc/ghi kho chỉ làm việc trên `skills/<name>/skill.manifest.json` và cây thư mục `skills/<name>/`, loại bỏ hoàn toàn xung đột merge giữa các PR.

### Technology Stack

| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| GitHub / GHES Client | `@octokit/rest` 21.x | Gọi Git Data API, Pull Requests API, Repositories API cho GitHub.com và GHES | Cấu hình `baseUrl` từ `GITHUB_API_URL` / `config.github.apiUrl` |
| CLI Router | `commander` 12.x | Phân tích lệnh, cờ, tham số, `--help`, `--version` với `.exitOverride()` | Trả mã `0` cho help/version, mã `2` cho lỗi cú pháp (T62) |
| Interactive TUI | `ink` 5.x + `react` 18.x | Bảng điều khiển tương tác `dashboard` trên TTY | Chỉ mount khi `stdin.isTTY && stdout.isTTY`; fallback sang `render-plain.ts` |
| Validation & Runtime | `zod` 4.x, Node.js ≥ 22 (`node:readline/promises`, `node:crypto`) | Kiểm định `SkillManifestSchema`, `RegistryCacheSchema`, tính SHA-256 checksum và prompt xác nhận TTY | Dùng chung schema từ `src/core/schemas/artifacts.ts` |

---

## File Structure Plan

### File Ownership Table

| Component | File Paths | Single Responsibility |
|-----------|------------|----------------------|
| `GitHubAuthResolver` | `src/adapters/registry/github-auth.ts` | Trích hostname từ `GITHUB_API_URL`/`config.github.apiUrl`, giải quyết token ưu tiên `GITHUB_TOKEN` > `gh auth token --hostname <host>` qua `ProcessRunner`, không đọc `SKILLBUILDER_*` |
| `RegistryCacheStore` | `src/adapters/registry/registry-cache-store.ts` | Đọc/ghi nguyên tử `.skillbuilder/registry-cache.json` (temp + rename) kiểm định theo `RegistryCacheSchema` |
| `PrBodyFormatter` | `src/adapters/registry/pr-formatter.ts` | Dựng mô tả Pull Request chuẩn hóa cho `publish` (eval summary, `holdoutEvalCount`, cảnh báo `onlyGeneratedTests`, `scripts/`, `provenance`, `SKILL_DESIGN.md`) và `rollback` (eval lịch sử, ``rollback về `<version>` ``, ghi chú phạm vi kho) |
| `GitHubRegistryAdapter` | `src/adapters/registry/github-registry.ts` | Hiện thực `SkillRegistry` bằng `@octokit/rest`: `fetchIndex` (1-call SHA + blob diff cache), `publishViaPr` & `rollbackViaPr` qua Git Data API (`sha: null` cho tệp xóa), và `checkCodeowners` |
| `AdaptersBarrelRegistry` | `src/adapters/index.ts` | *(Modified)* Bổ sung re-export các module registry mới vào `skillbuilder/adapters` |
| `ExitCodeMapper` | `src/cli/exit-codes.ts` | Hằng số mã thoát `0`–`4` và hàm ánh xạ `RunState`, `SkillBuilderError`, `CommanderError` sang mã thoát chuẩn (T62) |
| `CliImpactConfirmer` | `src/cli/impact-confirmer.ts` | Hiện thực `ImpactConfirmer`: hiển thị bảng tác động, prompt TTY tương tác, hỗ trợ `--yes` nhưng chặn tự động duyệt khi có tệp `scripts/` do AI sinh (T45, T50) |
| `CliComposition` | `src/cli/composition.ts` | Composition root tạo `CliDeps` (wire `StateStore`, `SecretRedactor`, `PipelineOrchestrator`, `GitHubRegistryAdapter`, `AgentMcpSource`, streams) cho phép ghi đè trong test |
| `DoctorCommand` | `src/cli/commands/doctor.ts` | Lệnh `doctor [--json]`: kiểm tra bắt buộc (Node ≥ 22, `claude`, config, GitHub auth) và cảnh báo (MCP/Phase 0, `skill-creator`, Python, `CODEOWNERS`, `~/.claude/skills/`) |
| `PipelineCommands` | `src/cli/commands/pipeline-commands.ts` | Các lệnh `build`, `eval`, `resume` với đầy đủ cờ chung/riêng, ủy quyền `PipelineOrchestrator` |
| `RegistryCommands` | `src/cli/commands/registry-commands.ts` | Các lệnh `publish`, `rollback`, `list`, `inspect` với kiểm tra S1 (`evalSummary`), OQ5 (`onlyGeneratedTests`), `AgentSkillsValidator`, `SkillDesignDocGenerator`, `--json` |
| `LocalCommands` | `src/cli/commands/local-commands.ts` | Các lệnh `status [<run-id>] [--json]` và `clean --older-than <days> [--yes]` (bỏ qua phiên đang giữ `.lock` sống) |
| `PlainDashboardRenderer` | `src/cli/dashboard/render-plain.ts` | Hàm thuần định dạng bảng văn bản tĩnh cho `dashboard` khi non-TTY |
| `InkDashboard` | `src/cli/dashboard/tui.tsx` | Giao diện TUI Ink/React tương tác cho `dashboard` kèm TTY guard (`stdin.isTTY && stdout.isTTY`) và fallback sang `PlainDashboardRenderer` |
| `CliProgram` | `src/cli/index.ts`, `src/cli/bin.ts` | *(Modified — thay stub Phase 1)* `createProgram()` + `runCli()` đăng ký đúng 11 lệnh V1 với `commander.exitOverride()` (không có `package`) và binary entrypoint `bin.ts` |
| `RegistryCliUnitTests` | `tests/unit/github-auth.test.ts`, `tests/unit/github-registry.test.ts`, `tests/unit/pr-formatter.test.ts`, `tests/unit/exit-codes-and-confirmer.test.ts`, `tests/unit/cli-commands.test.ts`, `tests/unit/doctor.test.ts`, `tests/unit/dashboard.test.ts` | Bộ kiểm thử đơn vị phủ toàn bộ adapter registry, PR formatter, mã thoát, xác nhận tác động, 11 lệnh CLI và dashboard TTY/non-TTY |
| `RegistryCliIntegrationTests` | `tests/integration/registry-cli-e2e.test.ts` | Kiểm thử tích hợp đầu-cuối cho luồng `publish`, `list`, `inspect`, `rollback`, `status`, `clean`, `dashboard` với Octokit/HTTP giả lập và phiên chạy cục bộ thật |

### Directory Structure
```text
.
├── src/
│   ├── adapters/
│   │   ├── index.ts                       # (Modified) thêm re-export registry
│   │   └── registry/
│   │       ├── github-auth.ts
│   │       ├── registry-cache-store.ts
│   │       ├── pr-formatter.ts
│   │       └── github-registry.ts
│   └── cli/
│       ├── index.ts                       # (Modified) thay stub bằng createProgram/runCli
│       ├── bin.ts                         # (Modified) thay stub bằng thin entrypoint
│       ├── exit-codes.ts
│       ├── impact-confirmer.ts
│       ├── composition.ts
│       ├── commands/
│       │   ├── doctor.ts
│       │   ├── pipeline-commands.ts
│       │   ├── registry-commands.ts
│       │   └── local-commands.ts
│       └── dashboard/
│           ├── render-plain.ts
│           └── tui.tsx
└── tests/
    ├── unit/
    │   ├── github-auth.test.ts
    │   ├── github-registry.test.ts
    │   ├── pr-formatter.test.ts
    │   ├── exit-codes-and-confirmer.test.ts
    │   ├── cli-commands.test.ts
    │   ├── doctor.test.ts
    │   └── dashboard.test.ts
    └── integration/
        └── registry-cli-e2e.test.ts
```

### Modified Files
- `src/adapters/index.ts` — Bổ sung re-export `GitHubRegistryAdapter`, `resolveGitHubAuth`, `RegistryCacheStore`, `formatPublishPrBody`, `formatRollbackPrBody` (giữ nguyên toàn bộ export của `core-and-eval` và `build-and-mcp`).
- `src/cli/index.ts` — Thay thế stub rỗng từ `core-and-eval` bằng bộ định tuyến CLI `commander` đầy đủ (`createProgram`, `runCli`) không gọi `process.exit()`.
- `src/cli/bin.ts` — Thay thế stub từ `core-and-eval` bằng tệp thực thi mỏng có shebang `#!/usr/bin/env node` gán `process.exitCode = await runCli(process.argv)`.

---

## System Flows

### Flow 1: Luồng `publish` Nguyên Tử qua Git Data API & Governance OQ5

```mermaid
sequenceDiagram
    participant User as Developer CLI
    participant Cmd as RegistryCommands
    participant Store as StateStore
    participant Val as AgentSkillsValidator
    participant Doc as SkillDesignDocGenerator
    participant Reg as GitHubRegistryAdapter
    participant GH as GitHub or GHES API

    User->>Cmd: publish runId repo bump
    Cmd->>Store: readManifest and evalReport
    alt Run not PASSED or missing evalReport
        Cmd-->>User: Error and exit code 2
    else Valid PASSED run
        Cmd->>Val: validateSkillDir runs skill
        Val-->>Cmd: ValidationResult ok and no secrets
        opt Missing SKILL_DESIGN.md
            Cmd->>Doc: generateSkillDesignDoc runs skill
            Doc-->>Cmd: designDocMarkdown
        end
        Cmd->>Reg: publishViaPr with manifest and evalReport
        Reg->>GH: getRef defaultBranch and getCommit baseTree
        Reg->>GH: getTree recursive for existing skill files
        Reg->>Reg: compute next SemVer and sha256 checksums and merge history
        Reg->>GH: createBlob for skill files and updated skill.manifest.json
        Reg->>GH: createTree with base_tree and sha null for removed files
        Reg->>GH: createCommit and createRef new PR branch
        Reg->>GH: pulls.create with eval summary and onlyGeneratedTests warning
        GH-->>Reg: prUrl
        Reg-->>Cmd: prUrl and version
        Cmd-->>User: Print prUrl and exit code 0
    end
```

**Flow Decisions**:
- Chấp nhận cả `kind: "build"` (đọc `holdout.report.json`) và `kind: "eval"` (đọc `iterations/iter-00/eval.report.json`); tự sinh `SKILL_DESIGN.md` nếu chưa có (T59).
- Khi `evalReport.onlyGeneratedTests === true`, không chặn phát hành (OQ5) mà đặt `onlyGeneratedTests: true` trong `skill.manifest.json` và chèn khối cảnh báo nổi bật ở đầu mô tả PR.

### Flow 2: Luồng `rollback <skill>@<version>` Bảo Toàn Lịch Sử

```mermaid
sequenceDiagram
    participant User as Developer CLI
    participant Cmd as RegistryCommands
    participant Reg as GitHubRegistryAdapter
    participant GH as GitHub or GHES API

    User->>Cmd: rollback skill at version
    Cmd->>Reg: rollbackViaPr skillName targetVersion
    Reg->>GH: listCommits for skills name skill.manifest.json
    loop Commits on default branch
        Reg->>GH: getContent manifest at commit sha
        Reg->>Reg: check manifest.version equals targetVersion
    end
    alt Target version not found
        Reg-->>Cmd: Throw SkillBuilderError VALIDATION_ERROR
        Cmd-->>User: Error message and exit code 2
    else Found target commit
        Reg->>GH: getTree recursive at target commit for skills name
        Reg->>GH: getTree recursive at current head for skills name
        Reg->>Reg: exclude old manifest and bump patch from current version
        Reg->>Reg: append history entry rollback ve targetVersion
        Reg->>GH: createTree restoring old blobs and sha null for extra files
        Reg->>GH: createCommit and createRef and pulls.create
        GH-->>Reg: prUrl
        Reg-->>Cmd: prUrl and newVersion
        Cmd-->>User: Print prUrl and local project copy notice
    end
```

### Flow 3: Luồng Tra Cứu Kho 1-API-Call Cache (`list`, `inspect`, `dashboard`)

```mermaid
flowchart TD
    Start[Call fetchIndex with cached RegistryCache] --> GetRef[API Call 1: getRef defaultBranch]
    GetRef --> SameSha{headSha equals cache.branchSha}
    SameSha -- Yes --> ReturnCache[Return cached index immediately]
    SameSha -- No --> GetTree[API Call 2: getTree recursive]
    GetTree --> FilterManifests[Find all skills name skill.manifest.json]
    FilterManifests --> DiffBlobs[Keep unchanged entries by blobSha]
    DiffBlobs --> FetchChanged[getBlob only for new or changed manifests]
    FetchChanged --> SaveCache[Write .skillbuilder registry-cache.json atomically]
    SaveCache --> ReturnFresh[Return updated RegistryCache]
```

---

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1 | Ưu tiên `GITHUB_TOKEN` > `gh auth token --hostname`, không đọc `SKILLBUILDER_*` | `GitHubAuthResolver` | `resolveGitHubAuth()` | — |
| 1.2 | Báo lỗi xác thực rõ ràng, không lộ token trong log/URL | `GitHubAuthResolver`, `GitHubRegistryAdapter` | `SkillBuilderError("AUTH_ERROR")` | — |
| 1.3 | Hỗ trợ GHES qua `GITHUB_API_URL` / `config.github.apiUrl` | `GitHubAuthResolver`, `GitHubRegistryAdapter` | `Octokit({ baseUrl })` | — |
| 1.4 | Bố cục `skills/<name>/skill.manifest.json` tương thích `gh skill`, không file index toàn cục | `GitHubRegistryAdapter` | `SkillRegistry` | Flow 1, 3 |
| 1.5 | 1 lời gọi API kiểm tra SHA nhánh chính khi kho không đổi | `GitHubRegistryAdapter`, `RegistryCacheStore` | `fetchIndex()` | Flow 3 |
| 1.6 | Chỉ tải lại `skill.manifest.json` có blob SHA đổi và cập nhật cache nguyên tử | `GitHubRegistryAdapter`, `RegistryCacheStore` | `fetchIndex()`, `RegistryCacheStore` | Flow 3 |
| 2.1 | `publish <run-id>` xác minh `PASSED`, lấy `runs/<run-id>/skill/` (build/eval), kiểm định + quét secret | `RegistryCommands` | `validateSkillDir()`, `runPublishCommand()` | Flow 1 |
| 2.2 | Từ chối mã `2` nếu chưa `PASSED`, `evalSummary` null (S1), sai chuẩn hoặc còn secret | `RegistryCommands`, `ExitCodeMapper` | `SkillBuilderError` | Flow 1 |
| 2.3 | `onlyGeneratedTests === true` không chặn mà gắn nhãn cảnh báo trong PR và manifest (OQ5) | `RegistryCommands`, `PrBodyFormatter`, `GitHubRegistryAdapter` | `formatPublishPrBody()` | Flow 1 |
| 2.4 | Tự tính SemVer + checksum, commit nguyên tử qua Git Data API (`sha: null` cho tệp xóa), không tag | `GitHubRegistryAdapter` | `publishViaPr()` | Flow 1 |
| 2.5 | Mô tả PR đủ eval summary, `holdoutEvalCount`, `scripts/`, `provenance`, `SKILL_DESIGN.md` | `PrBodyFormatter`, `RegistryCommands` | `formatPublishPrBody()`, `generateSkillDesignDoc()` | Flow 1 |
| 3.1 | `rollback <skill>@<version>` duyệt lịch sử commit của `skill.manifest.json` tìm phiên bản mục tiêu | `GitHubRegistryAdapter`, `RegistryCommands` | `rollbackViaPr()` | Flow 2 |
| 3.2 | Lỗi cú pháp hoặc không tìm thấy phiên bản → báo lỗi và mã `2` | `RegistryCommands`, `GitHubRegistryAdapter`, `ExitCodeMapper` | `parseSkillVersionSpec()` | Flow 2 |
| 3.3 | Khôi phục tệp trừ manifest cũ, tăng `patch` mới, giữ `history[]` và nối ``rollback về `<version>` `` | `GitHubRegistryAdapter` | `rollbackViaPr()` | Flow 2 |
| 3.4 | Mở PR nguyên tử không chạy lại eval, kèm eval lịch sử và ghi chú chỉ cập nhật kho | `GitHubRegistryAdapter`, `PrBodyFormatter` | `formatRollbackPrBody()` | Flow 2 |
| 4.1 | `list [--repo] [--json]` hiển thị danh sách skill, phiên bản, điểm và `onlyGeneratedTests` | `RegistryCommands` | `runListCommand()` | Flow 3 |
| 4.2 | `inspect <skill> [--repo] [--json]` hiển thị manifest & lịch sử; không thấy → mã `2` | `RegistryCommands` | `runInspectCommand()` | Flow 3 |
| 4.3 | `status [<run-id>] [--json]` đọc phiên chỉ định hoặc gần nhất; không thấy → mã `2` | `LocalCommands` | `runStatusCommand()` | — |
| 4.4 | `clean --older-than <days> [--yes]` bỏ qua `.lock` sống, chờ xác nhận, từ chối → mã `2` | `LocalCommands` | `runCleanCommand()` | — |
| 5.1 | Đúng 11 lệnh V1 (`doctor`, `eval`, `build`, `resume`, `publish`, `rollback`, `list`, `inspect`, `status`, `clean`, `dashboard`), không có `package` | `CliProgram` | `createProgram()` | — |
| 5.2 | `build`, `eval`, `resume` nhận đủ cờ và ủy quyền trực tiếp `PipelineOrchestrator` | `PipelineCommands` | `registerPipelineCommands()` | — |
| 5.3 | `CliImpactConfirmer` tương tác TTY + `--yes`, không bỏ qua xác nhận với `scripts/` do AI sinh | `CliImpactConfirmer` | `ImpactConfirmer.confirm()` | — |
| 5.4 | Ánh xạ mã thoát nhất quán `0`–`4` qua `commander.exitOverride()` | `ExitCodeMapper`, `CliProgram` | `mapRunStateToExitCode()`, `mapErrorToExitCode()` | — |
| 5.5 | Tách `src/cli/index.ts` (không `process.exit`) khỏi `src/cli/bin.ts` | `CliProgram` | `runCli()` | — |
| 6.1 | `doctor` kiểm tra bắt buộc: Node ≥ 22, `claude` CLI, config, GitHub/GHES auth | `DoctorCommand` | `runDoctorCommand()` | — |
| 6.2 | `doctor` kiểm tra cảnh báo: MCP/Phase 0, `skill-creator`, Python, `CODEOWNERS`, `~/.claude/skills/` | `DoctorCommand`, `GitHubRegistryAdapter` | `checkCodeowners()`, `preflight()` | — |
| 6.3 | `doctor` trả `0` khi mọi mục bắt buộc đạt, `2` khi có mục bắt buộc lỗi, hỗ trợ `--json` | `DoctorCommand`, `ExitCodeMapper` | `DoctorReport` | — |
| 7.1 | `dashboard` TUI tương tác Ink khi cả `stdout.isTTY` và `stdin.isTTY` đều `true` | `InkDashboard` | `runDashboard()` | Flow 3 |
| 7.2 | `dashboard` fallback bảng văn bản thuần tĩnh khi thiếu TTY ở `stdout` hoặc `stdin` | `InkDashboard`, `PlainDashboardRenderer` | `renderPlainDashboardTable()` | Flow 3 |
| 7.3 | `dashboard` báo lỗi rõ và trả mã `2` khi lỗi xác thực hoặc không tìm thấy repo | `InkDashboard`, `ExitCodeMapper` | `runDashboard()` | Flow 3 |

---

## Components and Interfaces

### Summary Table

| Component | Layer | Intent | Req Coverage | Key Dependencies (P0/P1) | Contracts |
|-----------|-------|--------|--------------|--------------------------|-----------|
| `GitHubAuthResolver` | Adapter | Giải quyết token & hostname GitHub/GHES | 1.1, 1.2, 1.3 | `ProcessRunner` (P0), `CoreErrors` (P0) | Service |
| `RegistryCacheStore` | Adapter | Đọc/ghi nguyên tử `.skillbuilder/registry-cache.json` | 1.5, 1.6 | `ArtifactSchemas` (P0) | State |
| `PrBodyFormatter` | Adapter | Dựng nội dung PR chuẩn hóa cho `publish` và `rollback` | 2.3, 2.5, 3.3, 3.4 | `ArtifactSchemas` (P0) | Service |
| `GitHubRegistryAdapter` | Adapter | Hiện thực `SkillRegistry` qua `@octokit/rest` Git Data API | 1.3–1.6, 2.3–2.5, 3.1–3.4, 6.2 | `@octokit/rest` (P0), `GitHubAuthResolver` (P0), `RegistryCacheStore` (P0), `PrBodyFormatter` (P0) | Service |
| `ExitCodeMapper` | CLI | Ánh xạ `RunState`, `SkillBuilderError`, `CommanderError` sang mã `0`–`4` | 2.2, 3.2, 5.4, 6.3, 7.3 | `CoreErrors` (P0), `commander` (P0) | Service |
| `CliImpactConfirmer` | CLI | Hiện thực `ImpactConfirmer` TTY + `--yes` (bảo vệ `scripts/` AI sinh) | 5.3 | `CorePorts` (P0) | Service |
| `CliComposition` | CLI | Composition root dựng dependency graph và hỗ trợ DI trong test | 5.2, 5.5 | Core & Adapters barrels (P0) | Service |
| `DoctorCommand` | CLI | Chẩn đoán môi trường bắt buộc và cảnh báo (`--json`) | 6.1, 6.2, 6.3 | `ProcessRunner` (P0), `GitHubAuthResolver` (P1), `AgentMcpSource` (P1) | Service |
| `PipelineCommands` | CLI | Đăng ký lệnh `build`, `eval`, `resume` gọi `PipelineOrchestrator` | 5.2 | `PipelineOrchestrator` (P0), `ConfigLoader` (P0) | Service |
| `RegistryCommands` | CLI | Đăng ký lệnh `publish`, `rollback`, `list`, `inspect` | 2.1–2.5, 3.1–3.4, 4.1, 4.2 | `GitHubRegistryAdapter` (P0), `StateStore` (P0), `AgentSkillsValidator` (P0), `SkillDesignDocGenerator` (P0) | Service |
| `LocalCommands` | CLI | Đăng ký lệnh `status` và `clean` | 4.3, 4.4 | `StateStore` (P0) | Service |
| `PlainDashboardRenderer` | CLI | Kết xuất bảng văn bản tĩnh cho `dashboard` non-TTY | 7.2 | `ArtifactSchemas` (P0) | Service |
| `InkDashboard` | CLI | Giao diện Ink/React tương tác cho `dashboard` có TTY guard | 7.1, 7.2, 7.3 | `ink` (P0), `react` (P0), `GitHubRegistryAdapter` (P0), `PlainDashboardRenderer` (P0) | Service |
| `CliProgram` | CLI | Bộ định tuyến `commander` 11 lệnh (`index.ts`) và binary (`bin.ts`) | 5.1, 5.4, 5.5 | `commander` (P0), All Commands (P0), `ExitCodeMapper` (P0) | Service |

---

### Registry Adapter Layer

#### `GitHubAuthResolver` (`src/adapters/registry/github-auth.ts`)
| Field | Detail |
|-------|--------|
| Intent | Xác định hostname/baseUrl GitHub hoặc GHES và lấy token an toàn theo thứ tự `GITHUB_TOKEN` > `gh auth token --hostname` |
| Requirements | 1.1, 1.2, 1.3 |

**Contracts**: Service [x]

```typescript
export interface ResolvedGitHubAuth {
  readonly token: string;
  readonly source: "env" | "gh-cli";
  readonly hostname: string;
  readonly apiBaseUrl: string; // mặc định "https://api.github.com"
}

export interface ResolveGitHubAuthOptions {
  readonly apiUrl?: string | null;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly runGhToken?: (hostname: string, cwd: string) => Promise<string | null>;
}

export function extractGitHubHostname(apiUrl: string | null | undefined): string;
export function resolveGitHubAuth(options: ResolveGitHubAuthOptions): Promise<ResolvedGitHubAuth>;
```
- **Invariants**:
  - Ưu tiên `env.GITHUB_TOKEN` (sau `.trim()` không rỗng); chỉ gọi `gh auth token --hostname <hostname>` qua `ProcessRunner` khi `GITHUB_TOKEN` trống.
  - Không bao giờ đọc bất kỳ biến `SKILLBUILDER_*` nào (T68).
  - Nếu cả hai đều không có token, ném `SkillBuilderError("AUTH_ERROR", ...)` kèm hướng dẫn thiết lập `GITHUB_TOKEN` hoặc chạy `gh auth login --hostname <hostname>`, không bao giờ chứa giá trị token trong thông điệp lỗi.

#### `RegistryCacheStore` (`src/adapters/registry/registry-cache-store.ts`)
| Field | Detail |
|-------|--------|
| Intent | Lưu trữ và đọc bộ nhớ đệm chỉ mục kho tại `.skillbuilder/registry-cache.json` một cách nguyên tử |
| Requirements | 1.5, 1.6 |

**Contracts**: State [x]

```typescript
export class RegistryCacheStore {
  constructor(projectRoot: string);
  read(repoKey: string): Promise<RegistryCache | null>;
  write(repoKey: string, cache: RegistryCache): Promise<void>;
}
```
- **Persistence**: Lưu theo `repoKey` (`<hostname>/<owner>/<repo>`) bằng kỹ thuật temp file + `fs.rename` trong `.skillbuilder/`. Nếu tệp chưa tồn tại hoặc lệch `schema_version`, trả `null` để buộc tải lại sạch.

#### `PrBodyFormatter` (`src/adapters/registry/pr-formatter.ts`)
| Field | Detail |
|-------|--------|
| Intent | Tạo nội dung mô tả Pull Request chuẩn hóa và an toàn Markdown cho `publish` và `rollback` |
| Requirements | 2.3, 2.5, 3.3, 3.4 |

**Contracts**: Service [x]

```typescript
export interface PublishPrBodyInput {
  readonly skillName: string;
  readonly version: string;
  readonly evalReport: EvalReport;
  readonly designDocMarkdown: string;
  readonly holdoutEvalCount?: number;
  readonly previousHoldoutScores?: readonly number[];
  readonly scriptFiles?: readonly string[];
  readonly provenanceSources?: readonly string[];
}

export interface RollbackPrBodyInput {
  readonly skillName: string;
  readonly newVersion: string;
  readonly targetVersion: string;
  readonly historicalEvalSummary: SkillManifest["evalSummary"] | null;
}

export function formatPublishPrBody(input: PublishPrBodyInput): string;
export function formatRollbackPrBody(input: RollbackPrBodyInput): string;
```
- **Invariants**:
  - `formatPublishPrBody`: Khi `evalReport.onlyGeneratedTests === true`, đặt khối cảnh báo nổi bật (`> [!WARNING]` / `WARNING: onlyGeneratedTests`) ở đầu PR body (OQ5). Liệt kê đầy đủ `score`, `triggerF1`, `qualityWinRate`, `holdoutEvalCount`, `previousHoldoutScores`, `scriptFiles`, `provenanceSources` và nhúng `designDocMarkdown`.
  - `formatRollbackPrBody`: Đặt phiên bản mục tiêu trong backtick (``rollback về `<targetVersion>` `` — N4), hiển thị điểm đánh giá lịch sử, và chèn ghi chú rõ rằng `rollback` chỉ cập nhật kho lưu trữ còn các dự án đã sao chép skill cần tự cập nhật lại (T60).

#### `GitHubRegistryAdapter` (`src/adapters/registry/github-registry.ts`)
| Field | Detail |
|-------|--------|
| Intent | Hiện thực cổng `SkillRegistry` bằng `@octokit/rest` và Git Data API cho GitHub.com và GHES |
| Requirements | 1.3, 1.4, 1.5, 1.6, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 6.2 |

**Contracts**: Service [x]

```typescript
export interface GitHubRegistryAdapterOptions {
  readonly owner: string;
  readonly repo: string;
  readonly auth: ResolvedGitHubAuth;
  readonly defaultBranch?: string; // mặc định lấy từ repos.get hoặc "main"
  readonly cacheStore?: RegistryCacheStore;
  readonly octokit?: OctokitLike; // tiêm Octokit giả trong unit/integration test
}

export interface PublishViaPrExtendedInput {
  readonly skillDir: string;
  readonly manifest: SkillManifest;
  readonly evalReport: EvalReport;
  readonly designDocMarkdown: string;
  readonly bump: "patch" | "minor" | "major";
  readonly holdoutEvalCount?: number;
  readonly previousHoldoutScores?: readonly number[];
  readonly scriptFiles?: readonly string[];
  readonly provenanceSources?: readonly string[];
}

export function bumpSemver(current: string | null, bump: "patch" | "minor" | "major"): string;
export function computeSkillChecksums(skillDir: string): Promise<Readonly<Record<string, string>>>;

export class GitHubRegistryAdapter implements SkillRegistry {
  constructor(options: GitHubRegistryAdapterOptions);
  fetchIndex(cache: RegistryCache | null): Promise<RegistryCache>;
  publishViaPr(input: PublishViaPrExtendedInput): Promise<{ readonly prUrl: string; readonly version: string }>;
  rollbackViaPr(skillName: string, targetVersion: string): Promise<{ readonly prUrl: string; readonly newVersion: string }>;
  checkCodeowners(): Promise<{ readonly exists: boolean; readonly protectsScripts: boolean }>;
}
```
- **Invariants**:
  - `fetchIndex(cache)`: Gọi `git.getRef("heads/<defaultBranch>")` (1 API call). Nếu `headSha === cache?.branchSha`, trả ngay `cache`. Nếu khác, gọi `git.getTree({ tree_sha: headSha, recursive: "true" })`, lọc các blob khớp `/^skills\/([^/]+)\/skill\.manifest\.json$/`, tái sử dụng entry có `blobSha` trùng và chỉ gọi `git.getBlob` cho những manifest mới/đổi; ghi cache nguyên tử qua `cacheStore`.
  - `publishViaPr`: Đọc manifest hiện có tại `skills/<name>/skill.manifest.json` trên nhánh chính (nếu có) để lấy phiên bản hiện tại và mảng `history[]`; tính `version = bumpSemver(existingVersion, input.bump)` (`0.1.0` nếu chưa từng phát hành); tạo `blobs` cho mọi tệp trong `skillDir` + `skill.manifest.json` mới (chứa `evalSummary` đầy đủ `score`, `triggerF1`, `qualityWinRate`, `passed`, `onlyGeneratedTests`, `checksums`, và `history` đã nối thêm mục mới); xóa tệp cũ không còn bằng `{ path, mode: "100644", type: "blob", sha: null }`; tạo nhánh `skillbuilder/publish-<name>-v<version>-<shortId>`, commit và mở PR. Tuyệt đối không ghi tệp ngoài `skills/<name>/` và không tạo Git tag.
  - `rollbackViaPr`: Duyệt `repos.listCommits({ path: "skills/<name>/skill.manifest.json" })` tìm commit có `manifest.version === targetVersion`; nếu không thấy ném `SkillBuilderError("VALIDATION_ERROR")`. Lấy toàn bộ cây `skills/<name>/` tại commit mục tiêu ngoại trừ `skill.manifest.json`, giữ nguyên `history[]` từ manifest hiện tại trên nhánh chính, tăng `newVersion = bumpSemver(currentVersion, "patch")`, nối mục lịch sử mới ghi rõ ``rollback về `<targetVersion>` ``, xóa tệp thừa bằng `sha: null`, tạo nhánh `skillbuilder/rollback-<name>-to-v<targetVersion>-<shortId>` và mở PR.
  - Ánh xạ lỗi HTTP `401`/`403` từ Octokit → `SkillBuilderError("AUTH_ERROR")`, `404` repo/branch → `SkillBuilderError("VALIDATION_ERROR")`, lỗi mạng/5xx → `SkillBuilderError("INFRA_ERROR")`.

---

### CLI Layer

#### `ExitCodeMapper` (`src/cli/exit-codes.ts`)
| Field | Detail |
|-------|--------|
| Intent | Ánh xạ thống nhất trạng thái phiên chạy và mọi loại lỗi sang bảng mã thoát chuẩn `0`–`4` |
| Requirements | 2.2, 3.2, 5.4, 6.3, 7.3 |

**Contracts**: Service [x]

```typescript
export const EXIT_CODES = {
  PASSED: 0,
  FAILED: 1,
  ABORTED: 2,
  BUDGET_EXCEEDED: 3,
  PAUSED_HITL: 4,
} as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

export function mapRunStateToExitCode(state: RunState): ExitCode;
export function mapErrorToExitCode(error: unknown): ExitCode;
```
- **Mapping Rules (T62)**:
  - `RunState`: `PASSED` → `0`, `FAILED` → `1`, `ABORTED` → `2`, `BUDGET_EXCEEDED` → `3`, `PAUSED_HITL` → `4`.
  - `CommanderError`: `code === "commander.helpDisplayed" || code === "commander.version"` → `0`; mọi `CommanderError` khác → `2`.
  - `SkillBuilderError`: `kind === "BUDGET_EXCEEDED"` → `3`; mọi `ErrorKind` còn lại → `2`.
  - Lỗi không xác định khác → `2`.

#### `CliImpactConfirmer` (`src/cli/impact-confirmer.ts`)
| Field | Detail |
|-------|--------|
| Intent | Hiện thực cổng `ImpactConfirmer` với prompt TTY tương tác và bảo vệ bắt buộc cho script do AI sinh |
| Requirements | 5.3 |

**Contracts**: Service [x]

```typescript
export interface CliImpactConfirmerOptions {
  readonly autoApprove: boolean; // cờ --yes
  readonly stdin: NodeJS.ReadableStream & { readonly isTTY?: boolean };
  readonly stdout: NodeJS.WritableStream & { readonly isTTY?: boolean };
  readonly promptFn?: (question: string) => Promise<string>;
}

export class CliImpactConfirmer implements ImpactConfirmer {
  constructor(options: CliImpactConfirmerOptions);
  confirm(summary: ImpactSummary): Promise<boolean>;
}
```
- **Invariants (T45, T50)**:
  - Luôn in bảng tóm tắt `allowedTools`, `scriptFiles`, `workspaceRoot`, `estimatedAgentCalls`, `estimatedCostUsd`.
  - Nếu `summary.scriptFiles.some(f => f.aiGenerated)` là `true`: **bỏ qua `autoApprove`**; yêu cầu xác nhận tương tác TTY. Nếu `!(stdin.isTTY && stdout.isTTY)` thì in thông báo từ chối rõ ràng và trả `false`.
  - Nếu không có script AI sinh và `autoApprove === true`: trả `true` ngay.

#### `DoctorCommand`, `PipelineCommands`, `RegistryCommands`, `LocalCommands` (`src/cli/commands/*.ts`)
| Field | Detail |
|-------|--------|
| Intent | Hiện thực 10 lệnh CLI chuẩn (ngoài `dashboard`) với định dạng văn bản & `--json` |
| Requirements | 2.1–2.5, 3.1–3.4, 4.1–4.4, 5.2, 6.1–6.3 |

**Contracts**: Service [x]

- **`DoctorCommand` (`src/cli/commands/doctor.ts`)**:
  - Trả `DoctorReport = { ok: boolean; checks: readonly { id: string; level: "required" | "warning"; status: "pass" | "fail" | "warn"; message: string; hint?: string }[] }`.
  - Mục `required`: `node-version` (≥ 22), `claude-cli` (tồn tại + phiên bản tối thiểu), `config-valid` (`loadConfig`), `github-auth` (chỉ kiểm tra bắt buộc khi `config.github.repo` được khai báo hoặc truyền `--repo`).
  - Mục `warning`: `mcp-servers` (chạy `claude mcp list` + `mcpSource.preflight()` báo trạng thái cổng Phase 0), `skill-creator` (tồn tại `assets/skill-creator`), `python-optional`, `codeowners` (`registry.checkCodeowners()` khi có cấu hình kho), `user-level-skills` (kiểm tra `~/.claude/skills/` có tệp skill làm nhiễu eval OQ4).
  - Exit code: `report.ok ? 0 : 2`.
- **`PipelineCommands` (`src/cli/commands/pipeline-commands.ts`)**:
  - `build`: `--source <uri...>` (bắt buộc, lặp lại được), `--name <skillName>`, `--hitl-review`, `--no-scripts`, `--force`, cùng cờ chung (`--yes`, `--max-iterations`, `--max-agent-calls`, `--max-cost-usd`, `--repeats`, `--seed`, `--model`, `--json`).
  - `eval <skill-dir>`: `--suite <file>`, `--hitl-review`, cùng cờ chung.
  - `resume <run-id>`: `--force`, cùng cờ chung.
  - Không bao giờ đăng ký lệnh `package` rời (T48).
- **`RegistryCommands` (`src/cli/commands/registry-commands.ts`)**:
  - `publish <run-id> [--repo <owner/repo>] [--bump patch|minor|major] [--json]`:
    - Đọc `manifest.json` của `run-id`, kiểm tra `state === "PASSED"`.
    - Đọc `evalReport`: với `kind === "build"` đọc `holdout.report.json`; với `kind === "eval"` đọc `iterations/iter-00/eval.report.json`. Nếu thiếu hoặc không hợp lệ → `SkillBuilderError("VALIDATION_ERROR")` (S1).
    - Kiểm định `runs/<run-id>/skill/` qua `validateSkillDir(runSkillDir, redactor, { forbidAllowedTools: manifest.kind === "build" })` (cả hai trường hợp đều chạy `no-secrets` bắt buộc).
    - Đọc `runs/<run-id>/SKILL_DESIGN.md`; nếu chưa tồn tại (ví dụ phiên `eval`), gọi `generateSkillDesignDoc(runSkillDir)`.
    - Đọc tùy chọn `optimize.history.json` (`holdoutEvalCount`, `holdoutHistory`) và `01-sources.bundle.json` (`provenance`) để làm giàu mô tả PR.
    - Gọi `registry.publishViaPr(...)`, in `prUrl` + `version` (và cảnh báo trên stdout nếu `onlyGeneratedTests === true`).
  - `rollback <skill>@<version> [--repo <owner/repo>] [--json]`:
    - `parseSkillVersionSpec(spec)` tách chính xác `<skill>@<version>` (từ chối định dạng sai bằng `VALIDATION_ERROR`).
    - Gọi `registry.rollbackViaPr(skillName, targetVersion)` và in `prUrl`, `newVersion`, cùng lưu ý cập nhật lại dự án cục bộ.
  - `list [--repo <owner/repo>] [--json]` và `inspect <skill-name> [--repo <owner/repo>] [--json]`:
    - Gọi `registry.fetchIndex(cached)` và in bảng văn bản hoặc JSON chuẩn.
- **`LocalCommands` (`src/cli/commands/local-commands.ts`)**:
  - `status [run-id] [--json]`: liệt kê `.skillbuilder/runs/` sắp xếp giảm dần theo `run-id` để chọn phiên gần nhất khi bỏ trống `run-id`; đọc `manifest.json`, `metrics.json` (nếu có), và `holdout.report.json` hoặc `iterations/iter-00/eval.report.json` (nếu có).
  - `clean --older-than <days> [--yes] [--json]`: kiểm tra `days` là số nguyên không âm; duyệt `.skillbuilder/runs/`, lọc thư mục có `updatedAt` (hoặc mtime) cũ hơn `days` ngày và bỏ qua thư mục đang có `.lock` mang PID còn sống; yêu cầu xác nhận TTY (hoặc `--yes`), nếu từ chối hoặc non-TTY thiếu `--yes` trả mã `2` mà không xóa tệp nào.

#### `InkDashboard` (`src/cli/dashboard/tui.tsx`) & `PlainDashboardRenderer` (`src/cli/dashboard/render-plain.ts`)
| Field | Detail |
|-------|--------|
| Intent | Hiển thị bảng điều khiển kho skill tương tác bằng Ink khi có TTY và bảng tĩnh khi non-TTY |
| Requirements | 7.1, 7.2, 7.3 |

**Contracts**: Service [x]

```typescript
export interface DashboardSkillRow {
  readonly name: string;
  readonly version: string;
  readonly triggerF1: number | null;
  readonly qualityWinRate: number | null;
  readonly score: number | null;
  readonly passed: boolean | null;
  readonly onlyGeneratedTests: boolean;
  readonly historyCount: number;
  readonly manifest: SkillManifest;
}

export function renderPlainDashboardTable(rows: readonly DashboardSkillRow[]): string;

export interface RunDashboardOptions {
  readonly loadRows: () => Promise<readonly DashboardSkillRow[]>;
  readonly stdin: NodeJS.ReadableStream & { readonly isTTY?: boolean };
  readonly stdout: NodeJS.WritableStream & { readonly isTTY?: boolean };
}

export function runDashboard(options: RunDashboardOptions): Promise<ExitCode>;
```
- **Implementation Notes (N11)**:
  - Kiểm tra TTY guard: `const isTty = Boolean(options.stdin.isTTY && options.stdout.isTTY)`.
  - Khi `!isTty`: gọi `loadRows()`, ghi `renderPlainDashboardTable(rows)` ra `options.stdout`, trả `0`.
  - Khi `isTty`: mount component Ink `<DashboardApp />` hỗ trợ phím mũi tên lên/xuống (`useInput`), `Enter` xem chi tiết lịch sử `manifest.history`, `r` gọi lại `loadRows()`, và `q` hoặc `Ctrl+C` thoát sạch trả `0`.

#### `CliProgram` (`src/cli/index.ts`, `src/cli/bin.ts`) & `CliComposition` (`src/cli/composition.ts`)
| Field | Detail |
|-------|--------|
| Intent | Điểm vào CLI 11 lệnh dùng `commander.exitOverride()` và composition root có thể tiêm phụ thuộc |
| Requirements | 5.1, 5.4, 5.5 |

**Contracts**: Service [x]

```typescript
export interface CliIo {
  readonly stdin: NodeJS.ReadableStream & { readonly isTTY?: boolean };
  readonly stdout: NodeJS.WritableStream & { readonly isTTY?: boolean };
  readonly stderr: NodeJS.WritableStream & { readonly isTTY?: boolean };
}

export interface CliRuntimeDeps {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly io: CliIo;
  readonly createOrchestrator?: (config: SkillBuilderConfig, autoApprove: boolean) => PipelineOrchestrator;
  readonly createRegistry?: (config: SkillBuilderConfig, repoOverride?: string) => Promise<GitHubRegistryAdapter>;
  readonly stateStore?: StateStore;
  readonly redactor?: SecretRedactor;
}

export function createProgram(deps: CliRuntimeDeps): Command;
export function runCli(argv: readonly string[], deps?: Partial<CliRuntimeDeps>): Promise<ExitCode>;
```
- **Invariants**:
  - `createProgram` gọi `program.exitOverride()` và `program.configureOutput(...)` điều hướng đầu ra vào `deps.io.stdout`/`deps.io.stderr`.
  - `runCli` không bao giờ gọi `process.exit()`; bắt mọi ngoại lệ và chuyển qua `mapErrorToExitCode(err)` để trả về `ExitCode`.
  - `src/cli/bin.ts` chỉ thực hiện: `process.exitCode = await runCli(process.argv);`.

---

## Data Models

Toàn bộ cấu trúc `SkillManifestSchema`, `RegistryCacheSchema`, `RunManifestSchema`, `EvalReportSchema`, `MetricsSchema` và `OptimizeHistorySchema` (`schema_version: "1.0"`) được định nghĩa trong `src/core/schemas/artifacts.ts` của `core-and-eval`. `registry-and-cli` tiêu thụ trực tiếp các schema này và áp dụng các quy tắc nhất quán sau:

- **`skills/<name>/skill.manifest.json` (`SkillManifest`)**:
  - `evalSummary`: bắt buộc khác `null` khi `publish` (S1), gồm `{ score, triggerF1, qualityWinRate, passed, onlyGeneratedTests }`.
  - `checksums`: bản đồ `<relativePosixPath> -> sha256Hex` của mọi tệp trong `skills/<name>/` (không tính chính `skill.manifest.json`).
  - `history`: mảng chỉ nối thêm (append-only) các phiên bản đã phát hành; `rollback` bắt buộc giữ nguyên mảng `history` từ bản mới nhất trên nhánh chính và nối thêm bản ghi mới ghi rõ ``rollback về `<targetVersion>` ``.
- **`.skillbuilder/registry-cache.json` (`RegistryCache`)**:
  - Lưu `schema_version: "1.0"`, `branchSha`, và bản đồ `skills: Record<skillName, { blobSha, manifest }>` theo khóa kho (`<hostname>/<owner>/<repo>`).
- **Định dạng đầu ra `--json` (N11)**:
  - Mọi lệnh hỗ trợ `--json` (`doctor`, `list`, `inspect`, `status`, `clean`, `publish`, `rollback`, `build`, `eval`, `resume`) xuất duy nhất 1 đối tượng JSON hợp lệ kết thúc bằng `\n` ra `stdout`; mọi thông điệp tiến trình hoặc lỗi đều ghi ra `stderr`.

---

## Error Handling

| Tình huống lỗi | Nguồn lỗi | `ErrorKind` / Cơ chế | Mã thoát CLI | Thông điệp / Khắc phục |
|----------------|-----------|----------------------|--------------|------------------------|
| Thiếu `GITHUB_TOKEN` và `gh auth token` lỗi | `GitHubAuthResolver` | `AUTH_ERROR` | `2` | Hướng dẫn đặt `GITHUB_TOKEN` hoặc chạy `gh auth login --hostname <host>` |
| Octokit trả `401` / `403` | `GitHubRegistryAdapter` | `AUTH_ERROR` | `2` | Nêu rõ quyền cần thiết (`contents: write`, `pull_requests: write`) |
| `publish` phiên chưa `PASSED` hoặc thiếu `evalSummary` | `RegistryCommands` | `VALIDATION_ERROR` | `2` | Chỉ rõ trạng thái hiện tại và yêu cầu chạy `eval`/`build` đạt trước |
| Phát hiện bí mật trong thư mục skill trước `publish` | `AgentSkillsValidator` | `SECRET_DETECTED` | `2` | Liệt kê tệp chứa bí mật; chặn tuyệt đối không tạo commit/PR |
| `rollback` sai cú pháp hoặc không tìm thấy phiên bản | `RegistryCommands` / `GitHubRegistryAdapter` | `VALIDATION_ERROR` | `2` | Nêu cú pháp `<skill>@<version>` và danh sách phiên bản hiện có nếu đọc được |
| Lỗi cú pháp CLI / cờ không hợp lệ | `commander.exitOverride()` | `CommanderError` | `2` | In gợi ý sử dụng lệnh ra `stderr` |
| Người dùng từ chối xác nhận tác động / `clean` | `CliImpactConfirmer` / `LocalCommands` | `USER_DECLINED` / `ABORTED` | `2` | Kết thúc sạch không thực hiện thao tác ghi/xóa |
| Vượt ngân sách trong `build`/`eval`/`resume` | `PipelineOrchestrator` | `BUDGET_EXCEEDED` | `3` | In tóm tắt `metrics.json` và hướng dẫn `resume` |
| Dừng duyệt bộ test HITL | `PipelineOrchestrator` | `RunState = PAUSED_HITL` | `4` | In đường dẫn `04-eval.suite.yaml` và lệnh `skillbuilder resume <run-id>` |
| Đánh giá không đạt ngưỡng | `PipelineOrchestrator` | `RunState = FAILED` | `1` | In điểm `triggerF1`, `qualityWinRate`, `score` và đường dẫn báo cáo |

---

## Testing Strategy

- **Unit Tests (`tests/unit/**`)**:
  - `github-auth.test.ts`: Kiểm tra ưu tiên `GITHUB_TOKEN` > `gh auth token --hostname`, trích hostname GHES từ `GITHUB_API_URL`, không đọc `SKILLBUILDER_*`, lỗi `AUTH_ERROR` không lộ token.
  - `github-registry.test.ts`: Với `OctokitLike` giả lập, kiểm tra: cache trúng chỉ gọi đúng 1 API (`getRef`); 1 trong 3 manifest đổi `blobSha` chỉ gọi `getBlob` 1 lần; `publishViaPr` chỉ tạo cây dưới `skills/<name>/`, gắn `sha: null` cho tệp đã xóa, tính đúng SemVer (`0.1.0`, `patch`, `minor`, `major`), không tạo Git tag; `rollbackViaPr` tìm đúng commit phiên bản cũ, giữ nguyên `history[]` của bản mới nhất, tăng `patch` mới, báo lỗi khi không tìm thấy phiên bản; `checkCodeowners`.
  - `pr-formatter.test.ts`: Kiểm tra khối cảnh báo nổi bật khi `onlyGeneratedTests === true`, đủ `evalSummary` / `holdoutEvalCount` / `scripts/` / `provenance` / `SKILL_DESIGN.md`, và định dạng ``rollback về `<version>` `` kèm ghi chú phạm vi kho.
  - `exit-codes-and-confirmer.test.ts`: Kiểm tra toàn bộ bảng ánh xạ mã thoát `0`–`4` (`RunState`, `SkillBuilderError`, `CommanderError` gồm `--help`/`--version` → `0` và lỗi cú pháp → `2`); kiểm tra `CliImpactConfirmer` với `--yes` cho trường hợp thường vs chặn `--yes` khi có `scripts/` do AI sinh.
  - `cli-commands.test.ts`: Import `src/cli/index.ts` không gây `process.exit()`; xác nhận đúng 11 lệnh V1 và không tồn tại lệnh `package`; kiểm tra `build`/`eval`/`resume`, `publish` (chặn `evalSummary` null, cho phép `onlyGeneratedTests` kèm cảnh báo), `rollback`, `list --json`, `inspect`, `status` (chỉ định và mặc định gần nhất), `clean --older-than` (bỏ qua `.lock` sống, từ chối → mã `2`).
  - `doctor.test.ts`: Kiểm tra đủ mục `required` (Node, `claude`, config, GitHub auth → `0` hoặc `2`) và `warning` (MCP Phase 0, `skill-creator`, Python, `CODEOWNERS`, `~/.claude/skills/` không đổi mã `0`), xuất `--json`.
  - `dashboard.test.ts`: Kiểm tra TTY guard (non-TTY khi `stdout.isTTY=false` hoặc `stdin.isTTY=false` in bảng phẳng và trả `0`), điều hướng/thoát `q` trên TTY giả, và xử lý lỗi kho trả mã `2`.
- **Integration Tests (`tests/integration/registry-cli-e2e.test.ts`)**:
  - Chạy đầu-cuối các lệnh CLI qua `runCli()` trên thư mục `.skillbuilder/runs/` thật (tạo sẵn phiên `build` `PASSED` và phiên `eval` `PASSED` chỉ có generated tests) kết hợp mock `OctokitLike` giữ trạng thái repo trong bộ nhớ: `publish` → `list` (kiểm chứng 1 API call ở lần gọi thứ 2) → `inspect` → `publish` bản 2 xóa 1 tệp cũ → `rollback <skill>@0.1.0` (kiểm chứng khôi phục tệp cũ, tăng bản `0.1.2`, giữ nguyên `history[]`) → `status --json` → `dashboard` non-TTY → `clean --older-than 0 --yes`.

---

## Security Considerations
- **Không rò rỉ token xác thực (T60, T68)**: `GitHubAuthResolver` chỉ truyền token qua `Octokit({ auth })` trong bộ nhớ; tuyệt đối không ghi token vào log, thông điệp lỗi, URL Git hay `manifest.json`; không tồn tại lớp biến môi trường `SKILLBUILDER_*`.
- **Chặn rò rỉ bí mật trước phát hành**: `RegistryCommands` bắt buộc chạy `AgentSkillsValidator` (kèm `SecretRedactor`) trên `runs/<run-id>/skill/` trước mọi lời gọi tạo blob/PR; bất kỳ phát hiện bí mật nào dừng ngay với mã `2`.
- **Bảo vệ thực thi script AI sinh ở lớp CLI (T45, T50)**: `CliImpactConfirmer` không cho phép `--yes` bỏ qua xác nhận đối với tệp trong `scripts/` có `aiGenerated: true`, và `doctor` cảnh báo khi kho thiếu `CODEOWNERS` bảo vệ `skills/*/scripts/**`.
- **An toàn xóa dữ liệu cục bộ**: `clean` không bao giờ xóa phiên chạy đang có tệp `.lock` với PID sống và luôn yêu cầu xác nhận tường minh (hoặc `--yes`).
