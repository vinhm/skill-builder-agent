# Stage 9: Implementation Readiness Report — `SkillBuilderAgent`

*   **Target Document:** `docs/designs/skill-builder-agent.md` (`DetailedRange`: lines 296–462)
*   **Reviewers:** `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`
*   **Date:** 2026-12-11
*   **Verdict:** **Not Ready for Implementation** (6 deduplicated Blockers, 9 Majors, 8 Nits)

---

## 🔴 Blockers (Must Resolve Before Implementation)

### B1. Missing Concrete `LlmProvider` Adapter & Dependencies
*   **Sources:** `egm-implementation-readiness` (#1), `egm-codebase-details` (#5)
*   **Affected Scope:** Lines 224, 306, 339, 380–420
*   **Finding:** `src/core/ports/interfaces.ts` defines `LlmProvider.generateStructured<T>(prompt, schema)` (used by `analyze.ts`, `design.ts`, `test-gen.ts`, `optimize.ts`), and NFR L224 requires custom LLM base URLs (Azure OpenAI / Bedrock / Vertex / private gateway), yet **no file in `src/adapters/` implements `LlmProvider`** and `package.json` lists no LLM client/structured-output dependency. Local dev machines running `skillbuilder build` without `ANTHROPIC_API_KEY` also lack a defined path.
*   **Required Fix:** Add `src/adapters/llm/llm-provider.ts` (API-key Anthropic/OpenAI-compatible `fetch` + Zod validation/retry loop supporting custom `baseUrl`, plus optional local CLI-backed structured provider fallback) and declare any required dependencies in `package.json`.

### B2. TypeScript `NodeNext` + JSX (`tui.tsx`) + Missing `@types/*` Will Fail `tsc --noEmit`
*   **Sources:** `egm-codebase-details` (#1), `egm-implementation-readiness` (#8)
*   **Affected Scope:** Lines 306–308, 422, 430, 452
*   **Finding:**
    1. `tsconfig.json` specifies `moduleResolution: "NodeNext"` without `"module": "NodeNext"` (TS5110) and omits `"jsx": "react-jsx"` needed for `src/cli/dashboard/tui.tsx` (TS17004).
    2. `devDependencies` omits `@types/node`, `@types/react`, and `@types/turndown` (TS7016 under `strict: true`).
    3. `package.json` `exports` lacks `"types"`-before-`"import"` ordering for `NodeNext`, and `dist/cli/index.js` needs a `#!/usr/bin/env node` banner in `tsup.config.ts`.
*   **Required Fix:** Specify `"module": "NodeNext"`, `"jsx": "react-jsx"`, `@types/node`, `@types/react`, `@types/turndown`, subpath `exports` with `types` first, and CLI shebang banner in Item 1.

### B3. Clean-Room `HOME` Isolation Breaks Local OAuth Auth & `--permission-mode dontAsk` Denies Scripted Tools
*   **Sources:** `egm-codebase-details` (#2), `egm-implementation-readiness` (#3)
*   **Affected Scope:** Lines 186–190, 392–399
*   **Finding:**
    1. Pointing `HOME`/`XDG_CONFIG_HOME` to a blank temp dir wipes local OAuth credentials (`~/.claude/.credentials.json`, `~/.copilot`, `gh` auth), causing `401`/interactive login hangs on local dev machines without API keys; on Windows, Node/CLIs also read `USERPROFILE`, `APPDATA`, and `LOCALAPPDATA`.
    2. `claude -p ... --permission-mode dontAsk` automatically **denies** non-allowlisted tool calls, breaking `scripted` skills and test execution.
    3. Passing prompts via shell strings (`-p "<prompt>"`) instead of stdin / argument arrays (`shell: false`) breaks on quotes/newlines and Windows `.cmd` shims.
*   **Required Fix:** Use Claude's native isolation flags (`--setting-sources project` + `--strict-mcp-config` pointing to an empty MCP config) inside a clean temp `cwd` containing only `.claude/skills/<name>/` (preserving OAuth) and pass scoped `--allowedTools`; for Copilot CLI, preserve auth via `GITHUB_TOKEN`/`gh auth token` in an isolated workspace `cwd`; document Windows env handling (`USERPROFILE`/`APPDATA`/`LOCALAPPDATA`) and shell-free `spawn` via stdin/arg arrays.

### B4. Docker `--read-only` Without `--tmpfs /tmp` & Writable Workspace Mount Crashes Execution
*   **Sources:** `egm-codebase-details` (#3), `egm-implementation-readiness` (#3)
*   **Affected Scope:** Lines 193, 316, 405
*   **Finding:** `docker run --network=none --read-only --cap-drop=ALL` lacks `--tmpfs /tmp:rw,nosuid,size=256m` and an explicit writable workspace mount (`-v <hostTempDir>:/workspace:rw -w /workspace`), causing Node.js/`vitest`/scripts to fail immediately with `EROFS`. It also omits `--security-opt=no-new-privileges`, `--pids-limit`, default `dockerImage` (e.g., `node:20-slim`), Windows bind-mount path normalization, and container kill on `timeoutMs`.
*   **Required Fix:** Specify the complete `docker run` flag set, default `dockerImage`, Windows path normalization, and timeout kill contract in Item 13.

### B5. Unspecified MCP URI Scheme & Dynamic Tool/Resource Resolution in `mcp-cli-connector.ts`
*   **Sources:** `egm-implementation-readiness` (#2)
*   **Affected Scope:** Lines 59, 338, 390
*   **Finding:** CUJ 1 passes `--source mcp://notion/page-123`, but MCP servers do not share standard tool names or schemas across Notion/Backlog/Confluence/GitHub. The plan omits the exact supported URI grammar (`mcp://...`, `gh://...`, local paths) and the invocation strategy (MCP `resources/read` vs. configurable tool-mapping table vs. LLM-assisted read-only tool selection over `listTools()`).
*   **Required Fix:** Define the exact URI grammar for `SourceConnector.canHandle(uri)` and the deterministic MCP resolution contract (e.g., attempt `resources/read`, then resolve via `skillbuilder.config.json` tool map or read-only `listTools()` selection).

### B6. `fast-glob` Does Not Respect `.gitignore` + Missing Core Stage Modules & `import` Contract
*   **Sources:** `egm-codebase-details` (#4), `egm-implementation-readiness` (#4)
*   **Affected Scope:** Lines 161, 234, 306, 358, 360–374, 383, 428
*   **Finding:**
    1. `fast-glob` has no `.gitignore` support and will ingest `node_modules/` and ignored files.
    2. Only 4 of 8 pipeline stages (`analyze`, `design`, `test-gen`, `optimize`) have files in `src/core/stages/`; `ingest`, `eval`, `package`, and `registry` are omitted.
    3. `skillbuilder import <path>` (L234, L428) has zero specification (artifacts created, entry stage, non-destructive preservation of manual edits, exit codes).
*   **Required Fix:** Replace `fast-glob` with `globby` (`{ gitignore: true }`) or `fast-glob` + `ignore`; enumerate all 8 stage files under `src/core/stages/`; specify the end-to-end contract for `skillbuilder import <path>`.

---

## 🟡 Major Findings

### M1. Missing Dependencies (`@vitest/coverage-v8`, `diff`, ESLint v9 `typescript-eslint`) & Inaccurate "Pure TypeScript" Label
*   **Sources:** `egm-codebase-details` (#5), `egm-implementation-readiness` (#10), `egm-style` (#2)
*   **Affected Scope:** Lines 306, 357, 455
*   **Fix:** Add `@vitest/coverage-v8`, `typescript-eslint`, `@eslint/js` to `devDependencies`; add `diff` + `@types/diff` to `dependencies`; add `scripts` block (`build`, `test`, `test:integration`, `lint`, `typecheck`); rephrase "dependencies thuần TypeScript" to "runtime dependencies thuần Node.js/ESM" and lazy-load `ink`/`react` via dynamic `import()` only in `dashboard` when `process.stdout.isTTY`.

### M2. Host MCP Discovery Schema & Config Path Mismatches (`servers` vs `mcpServers`, Claude Desktop Path)
*   **Sources:** `egm-codebase-details` (#6)
*   **Affected Scope:** Lines 166–170, 389–390
*   **Fix:** Normalize both root keys (`mcpServers` for Claude vs. `servers` for VS Code/Copilot, warning/skipping unresolved `${input:...}` placeholders), correct Claude Desktop path (`%APPDATA%/Claude/claude_desktop_config.json` / `~/Library/Application Support/Claude/claude_desktop_config.json`), and note `@modelcontextprotocol/sdk` `.js` ESM subpath imports under `NodeNext`.

### M3. Undefined `QualityDeltaVsBaseline` Normalization & Missing `ExecutionRuntime` on `EvalEngine`
*   **Sources:** `egm-implementation-readiness` (#5), `egm-codebase-details` (#8)
*   **Affected Scope:** Lines 197–198, 342, 372, 406
*   **Fix:** Define normalized bounds for `QualityDeltaVsBaseline` in `[0, 1]` (e.g., pairwise win-rate or clamped linear rescale), add `runtime: ExecutionRuntime` to `EvalEngine.runSuite(...)`, configure `promptfoo.evaluate()` with `writeLatestResults: false` and `cache: false`, and pass `TriggerTrace` via `ProviderResponse.metadata`.

### M4. GitHub Registry Layout (`gh skill`), Atomic Git Data API Commits, `304` Handling & Post-Merge SemVer Tagging
*   **Sources:** `egm-codebase-details` (#7), `egm-implementation-readiness` (#6)
*   **Affected Scope:** Lines 208–212, 413, 419, 436
*   **Fix:** Clarify that the registry repo stores canonical skills under `skills/<name>/SKILL.md` (for `gh skill` compatibility) while local `package` outputs `.claude/skills/<name>/` and `.github/skills/<name>/`; specify atomic commits via Octokit Git Data API (`createBlob` → `createTree` → `createCommit` → `createRef` → `pulls.create`), explicit `status === 304` catch for ETag cache, Git tag format (`<skill-name>@<semver>`), and a post-merge tag workflow (`.github/workflows/skill-release-tag.yml`).

### M5. Holdout Rollback Snapshot Storage & Read-Only `EvalSuite` Enforcement
*   **Sources:** `egm-implementation-readiness` (#7)
*   **Affected Scope:** Lines 136–154, 357, 373
*   **Fix:** Store `iterations/iter-NN/bundle/` snapshots for clean holdout rollback, enforce read-only `04-eval.suite.yaml` via SHA-256 verification before each iteration, and reconcile paths for `metrics.json`, `optimize.history.json`, and `SKILL_DESIGN.md` (confirming `packager` excludes `SKILL_DESIGN.md`).

### M6. CLI Contract Inconsistencies (`resume`, `eval --ci`, `dashboard.ts`, Flag Grouping)
*   **Sources:** `egm-implementation-readiness` (#8), `egm-style` (#5)
*   **Affected Scope:** Lines 34, 73, 80, 422–430, 436, 448
*   **Fix:** Standardize on subcommand `skillbuilder resume <run-id> [--from <stage>]` (remove `--resume` inconsistency), define `skillbuilder eval --ci` input flags (`--skill`, `--suite`, or git-diff detection), add `src/cli/commands/dashboard.ts`, and separate global flags (`--ci`, `--json`) from build/eval flags.

### M7. Missing Automated Test Coverage for Security-Critical Adapters
*   **Sources:** `egm-implementation-readiness` (#9)
*   **Affected Scope:** Lines 439–456
*   **Fix:** Add unit/contract tests in Item 18 for `tiered-sandbox.test.ts` (fail-closed without Docker, `--ci` rejecting `--allow-host-exec`), `clean-room.test.ts` (Windows + POSIX isolation), `github-registry.test.ts` (ETag `304`, GHES `baseUrl`, PR & rollback), `scorer.test.ts`, and `dashboard-tty.test.ts`.

### M8. Hardcoded Machine-Specific Windows Path & Incomplete Env Var List
*   **Sources:** `egm-style` (#1, #3)
*   **Affected Scope:** Lines 298, 317
*   **Fix:** Replace `e:\Workspaces\Workspaces\SkillBuilderAgent` with repository root (`./`); enumerate all env vars explicitly (`GITHUB_API_URL`, `GITHUB_TOKEN`, `SKILLBUILDER_MCP_CONFIG`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) instead of `...`.

### M9. Schema Count/Casing Mismatch, Uncalibrated Claims & Vague E2E Smoke Test Criterion
*   **Sources:** `egm-style` (#4, #6, #7)
*   **Affected Scope:** Lines 323–331, 364, 456
*   **Fix:** Reconcile schema count (10 schemas) and `schema_version` vs. `camelCase` convention; clarify `analyze.ts` performs no direct external source I/O (only calls `LlmProvider`) and uses rule-based classification; replace vague "chạy thử 1 bài kiểm chứng thực tế" on L456 with verifiable smoke test pass criteria (exit code `0`, valid Zod `EvalReport`, non-empty `TriggerTrace`).

---

## 🟢 Nits

1. **`agentskills.io` validator invariants (L412):** Explicitly validate kebab-case regex `^[a-z0-9]+(?:-[a-z0-9]+)*$`, `name === parentFolderName`, and `description` length `1..1024`.
2. **`unpdf` cleanup (L383):** Call `await pdf.loadingTask.destroy()` in `finally` to prevent memory leaks across multi-PDF ingests.
3. **ESLint `no-restricted-imports` completeness (L309):** Also block `turndown`, `globby`, `commander`, `ink`, `react`, `node:child_process`, and `../adapters/**` / `../cli/**` in `src/core/**`.
4. **Entropy threshold (L350):** Specify concrete Shannon entropy heuristic (e.g., ≥ 4.5 bits/char, length ≥ 20).
5. **Artifact filename prefix consistency (L357, L366, L419):** Standardize numbered prefixes (`04-eval.suite.yaml`, `05-eval.report.json`, etc.) or state prefix convention explicitly.
6. **File path & class name consistency (L392–439):** Use consistent repo-relative paths across headings/bullets, introduce `ClaudeCliAdapter` / `CopilotCliAdapter` / `HeadlessApiAdapter` names in Item 12, and replace `...` with `<prompt>` in CLI templates.
7. **Precision tweaks (L358, L365, L366, L419, L455):** Standardize "V1 CLI và V2 Web UI"; clarify `SKILL.md` > 500 lines overflow behavior; replace `O(1)` API call with "tối đa 1 conditional GET request"; remove vague parenthetical in coverage requirement.
