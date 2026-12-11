# Goldfish Annotated Review Report

*   **Status:** resolved (no automated edits applied — author selected `continue`)
*   **Target:** `docs/designs/skill-builder-agent.md` (`lines 422-743` + cross-referenced sections)

## Prioritized Findings & AI Suggestions

### [Issue 1] [`egm-implementation-readiness`, `egm-codebase-details`, `egm-style`] - Severity: Blocker
*   **Affected Scope:** [Lines 469, 544-548, 614](docs/designs/skill-builder-agent.md#L469-L548) (`eslint.config.mjs`, `secret-redactor.ts`, `agentskills-validator.ts`)
*   **Discrepancy Description:** `eslint.config.mjs` (line 469) forbids `secretlint` and `@secretlint/*` in `src/core/**`, while `src/core/security/secret-redactor.ts` (line 548) wraps `secretlint` inside `src/core/`.
*   **Rationale:** `npm run lint` will fail immediately in Phase 2.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Moving the `@secretlint/core` implementation to `src/adapters/security/secretlint-redactor.ts` behind a `SecretRedactor` port in `src/core/ports/interfaces.ts` keeps `src/core/` completely free of external lint/security packages while preserving the ESLint boundary rule.
*   **Proposed Edit:**
    *   Location: `Detailed Implementation Plan` — Items 1, 4, 5, 7, 8, 10/11, 14, and Phase table
    *   Change: Add `SecretRedactor` port (`redact(text: string): Promise<RedactResult>`) to `src/core/ports/interfaces.ts`; move the implementation to `src/adapters/security/secretlint-redactor.ts` (leaving `src/core/utils/chunker.ts` in Item 5); inject `SecretRedactor` into `ingest.ts`, `eval.ts`, `agentskills-validator.ts`, and `publish`. Update ESLint line 469 to list `@secretlint/core` and `@secretlint/*`.

### [Issue 2] [`egm-codebase-details`] - Severity: Blocker
*   **Affected Scope:** [Lines 209, 463, 548](docs/designs/skill-builder-agent.md#L463) (`package.json`, `secret-redactor`)
*   **Discrepancy Description:** Line 463 installs `secretlint` (CLI package) instead of `@secretlint/core` (`lintSource` programmatic API), and line 548 declares a synchronous return type instead of `Promise<...>`.
*   **Rationale:** `@secretlint/core`'s `lintSource` is asynchronous; synchronous signatures will not compile.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Valid API and package name correction.
*   **Proposed Edit:**
    *   Location: Lines 209, 463, 548
    *   Change: Replace `secretlint` with `@secretlint/core` in `package.json` `dependencies` and specify `async redact(text: string): Promise<{ sanitized: string; redactedCount: number; rules: string[] }>`.

### [Issue 3] [`egm-codebase-details`] - Severity: Blocker
*   **Affected Scope:** [Lines 146, 592, 600](docs/designs/skill-builder-agent.md#L592-L600) (`cli-llm-provider.ts`, `claude-cli-adapter.ts`)
*   **Discrepancy Description:** `claude -p` with `--allowedTools` is an additive whitelist and does not remove built-in or user MCP tools when empty; literal quotes around `"<list>"` are invalid when using `execa` argv arrays.
*   **Rationale:** `CliLlmProvider` could still expose tools to the model during structured JSON calls.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Valid Claude Code CLI behavior fix.
*   **Proposed Edit:**
    *   Location: Lines 146, 592, 600
    *   Change: Specify passing `["--tools", "", "--strict-mcp-config"]` when `allowedTools` is empty (`CliLlmProvider`), and `["--allowedTools", allowedTools.join(",")]` as separate `execa` argv elements (no literal quotes) when non-empty.

### [Issue 4] [`egm-style`, `egm-codebase-details`] - Severity: Blocker
*   **Affected Scope:** [Lines 446-449, 573, 611-614, 659, 727](docs/designs/skill-builder-agent.md#L446-L449) (`Phase table`)
*   **Discrepancy Description:** Phase 2 builds/tests `package.ts` (Item 8) and `pipeline-e2e.test.ts`, and Phase 4 tests `skill-creator-author.test.ts` (calling validator), yet Item 14 (`agentskills-validator.ts`, `skill-design-doc.ts`) is scheduled in Phase 5.
*   **Rationale:** Phase 2 and Phase 4 cannot compile or pass tests without Item 14.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Simple phase-order correction that eliminates the dependency inversion.
*   **Proposed Edit:**
    *   Location: `Phase table` (Lines 446, 449)
    *   Change: Move Item 14 (`agentskills-validator.ts`, `skill-design-doc.ts`) and its unit tests (`validator.test.ts`, `skill-design-doc.test.ts`) from Phase 5 into Phase 2.

### [Issue 5] [`egm-style`] - Severity: Blocker
*   **Affected Scope:** [Lines 447-448, 591](docs/designs/skill-builder-agent.md#L447-L448) (`Phase 3/4`, `agent-mcp-source.ts`)
*   **Discrepancy Description:** Phase 3 builds `agent-mcp-source.ts` and runs a manual real-MCP test, but line 591 references `ClaudeCliAdapter.runPrompt` directly while `claude-cli-adapter.ts` (Item 12) and `process-runner.ts` (Item 13) are not built until Phase 4.
*   **Rationale:** Phase 3 cannot compile against `ClaudeCliAdapter` or run real MCP commands before Phase 4.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Injecting the `AgentRunnerAdapter` port decouples `agent-mcp-source.ts` cleanly and aligns Phase 3 unit tests vs. Phase 4 real-CLI smoke tests.
*   **Proposed Edit:**
    *   Location: Lines 447, 448, 591
    *   Change: Inject `AgentRunnerAdapter` (port) into `agent-mcp-source.ts` instead of coupling directly to `ClaudeCliAdapter`, keep `agent-mcp-source.test.ts` (fixture-based) in Phase 3, and move the manual real-MCP `ingest` test from Phase 3 to Phase 4.

### [Issue 6] [`egm-implementation-readiness`, `egm-codebase-details`, `egm-style`] - Severity: Major
*   **Affected Scope:** [Lines 519, 523-524, 535-540, 572, 575, 592](docs/designs/skill-builder-agent.md#L535-L540) (`Item 3 & Item 4: Port & Artifact return types`)
*   **Discrepancy Description:** (a) `EvalEngine.runSuite` returns only `EvalReport`, omitting `traces`, `transcripts`, and `caseResults` needed by `eval.ts`/`optimize.ts`, and omits `concurrency` in `opts`; (b) `SourceConnector.ingest` omits `droppedItems` and `provenance` omits `args`; (c) `RunnerInput` omits `caseId`; (d) `LlmProvider.generateStructured` does not return `usage` for `StateStore` to write `metrics.json`, and `MetricsSchema` is missing from `artifacts.ts`.
*   **Rationale:** Implementers cannot wire artifact persistence without changing the port signatures.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Valid port contract alignment across Items 3, 4, 7, 8, and 11.
*   **Proposed Edit:**
    *   Location: Lines 519, 523–525, 535–540, 572, 592
    *   Change: Update `EvalEngine.runSuite` to return `Promise<{ report: EvalReport; traces: TriggerTrace[]; transcripts: Record<string, string>; caseResults: EvalCaseResult[] }>` and include `concurrency` in `opts`; update `SourceConnector.ingest` to return `Promise<{ items: NormalizedSourceItem[]; droppedItems: { uri: string; reason: string }[] }>` and add `args?: unknown` to `provenance`; add `caseId?: string` to `RunnerInput`; return `{ data: T; usage }` from `LlmProvider.generateStructured` so `StateStore` writes `metrics.json` (and add `MetricsSchema` to Item 3).

### [Issue 7] [`egm-implementation-readiness`] - Severity: Major
*   **Affected Scope:** [Lines 467, 536, 566](docs/designs/skill-builder-agent.md#L467) (`tsup.config.ts`, `src/core/prompts/`)
*   **Discrepancy Description:** `tsup` bundles the 4 TypeScript entry points into `dist/` but does not copy `.md` prompt files, causing `ENOENT` at runtime when reading `src/core/prompts/<promptName>.md`.
*   **Rationale:** Built CLI in `dist/cli/bin.js` will crash on the first LLM call.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Exporting prompts via a TS module (or copying to `dist/prompts/` with `import.meta.url`) eliminates runtime missing-file bugs.
*   **Proposed Edit:**
    *   Location: Lines 467, 536, 566
    *   Change: Specify copying `src/core/prompts/*.md` into `dist/prompts/` via `tsup.config.ts` (`publicDir` / `onSuccess` copy) with `"files": ["dist"]` in `package.json` and `import.meta.url`-relative resolution in `loadPrompt(name)` (or bundling prompts as TS string exports in `src/core/prompts/index.ts`). Use TS string exports in `src/core/prompts/index.ts` (zero filesystem path fragility across `vitest` and `dist/`).

### [Issue 8] [`egm-implementation-readiness`, `egm-codebase-details`] - Severity: Major
*   **Affected Scope:** [Lines 248, 256-258, 609](docs/designs/skill-builder-agent.md#L256-L258) (`promptfoo` assertions & env init)
*   **Discrepancy Description:** Line 256 mentions `promptfoo`'s `select-best` assertion (which defaults to `OPENAI_API_KEY` and does not support `tie = 0.5`), contradicting line 146 (no API keys) and line 609 (`judge-pairwise` via `LlmProvider`). Also `PROMPTFOO_DISABLE_TELEMETRY=1` and `PROMPTFOO_CONFIG_DIR` must be set before dynamic `import("promptfoo")`.
*   **Rationale:** Prevents missing-API-key failures, tie-scoring mismatches, and telemetry/storage leaks outside `.skillbuilder/`.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Valid alignment between Architecture §5 and Item 13.
*   **Proposed Edit:**
    *   Location: Lines 256–258, 609
    *   Change: Clarify that `promptfoo` runs the provider matrix (`claude-with-skill` vs. `claude-no-skill`) + JS trigger assertions, while `quality` pairwise judging (`win=1 / tie=0.5 / loss=0`, randomized order) runs via `LlmProvider` (`judge-pairwise`) as a post-pass over `evaluate()` results; set `PROMPTFOO_DISABLE_TELEMETRY=1` and `PROMPTFOO_CONFIG_DIR` before dynamic `import("promptfoo")`.

### [Issue 9] [`egm-codebase-details`] - Severity: Major
*   **Affected Scope:** [Lines 462-466, 585](docs/designs/skill-builder-agent.md#L463-L466) (`tsconfig.json`, `turndown-plugin-gfm`)
*   **Discrepancy Description:** `tsconfig.json` sets `rootDir: "src"` and `include: ["src"]`, excluding `tests/` from `npm run typecheck`; `turndown-plugin-gfm` lacks `.d.ts` and has ESM/CJS interop issues under `NodeNext` + `strict`.
*   **Rationale:** Test type errors go uncaught and `turndown-plugin-gfm` fails `TS7016`.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Valid TypeScript build hygiene fixes.
*   **Proposed Edit:**
    *   Location: Lines 462–466, 585
    *   Change: Add `tsconfig.typecheck.json` (extending `tsconfig.json` without `rootDir`, `include: ["src", "tests", "*.config.ts"]`, `noEmit: true`) for `npm run typecheck`; replace `turndown-plugin-gfm` with `@truto/turndown-plugin-gfm` (ESM + bundled types).

### [Issue 10] [`egm-implementation-readiness`, `egm-codebase-details`, `egm-style`] - Severity: Major
*   **Affected Scope:** [Lines 158, 268-269, 495, 511, 525, 542, 593, 620](docs/designs/skill-builder-agent.md#L525-L620) (`RunManifestSchema`, `SkillRegistry.publishViaPr`, `github-registry.ts`)
*   **Discrepancy Description:** (a) `git.createTree` on `publish`/`rollback` must emit `{ path, mode: "100644", type: "blob", sha: null }` for removed files under `skills/<name>/` so rollback does not leave orphaned scripts behind; (b) `publishViaPr` omits `bump` and `prBody` (containing `SKILL_DESIGN.md`, scripts list, provenance); (c) `RunManifestSchema` omits `configSnapshot`, `seed`, `skillDir`, `skillCreatorVersion`; (d) CUJ 5 `eval` → `publish` transition when `07-package.manifest.json` is absent is unspecified.
*   **Rationale:** Rollback correctness and PR body generation depend on these exact fields.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** High-impact correctness fix for GitHub registry operations.
*   **Proposed Edit:**
    *   Location: Lines 525, 542, 620, 630
    *   Change: Add `configSnapshot`, `seed`, `skillDir`, `skillCreatorVersion` to `RunManifestSchema`; update `publishViaPr` input to `{ skillDir, manifest, bump, prBody }`; document the Git Data API tree-diff deletion (`sha: null`) in `github-registry.ts`; state that `publish <run-id>` requires `package <run-id>` first (or auto-runs packaging if `state === "PASSED"` and `07-package.manifest.json` is missing — specify auto-running packaging in `publish` when `state === "PASSED"` so CUJ 5 `eval → publish` works directly).

### [Issue 11] [`egm-implementation-readiness`, `egm-codebase-details`, `egm-style`] - Severity: Major
*   **Affected Scope:** [Lines 505-508, 521, 528, 564](docs/designs/skill-builder-agent.md#L505-L564) (`Config schema`, `llm-outputs.ts`, `design.ts`)
*   **Discrepancy Description:** `llm-outputs.ts` lists unused `design`/`optimize` schemas; `design.ts` does not specify how `03-design.spec.json` is generated; `skillCreator.allowScripts`, `github.registryRepo`, and `github.defaultBranch` are typed non-null despite being runtime-resolved or optional.
*   **Rationale:** Eliminates dead schemas and config-parsing errors on local commands.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Valid schema precision fixes.
*   **Proposed Edit:**
    *   Location: Lines 505–508, 521, 528, 564
    *   Change: Trim `llm-outputs.ts` to `analyze`, `test-gen`, `judge-pairwise`; state `design.ts` derives `03-design.spec.json` deterministically from the drafted `skillDir` (sharing parsing logic with `skill-design-doc.ts`); type `skillCreator.allowScripts` (`boolean | null`), `github.registryRepo` (`string | null`), and `github.defaultBranch` (`string | null`) with default `null` resolved at runtime.

### [Issue 12] [`egm-implementation-readiness`, `egm-style`] - Severity: Major
*   **Affected Scope:** [Lines 433, 446, 556, 600, 607, 609, 623, 628, 646, 677](docs/designs/skill-builder-agent.md#L433-L677) (`Phase 0`, `orchestrator.ts`, `Item 16`, `secret-redactor.test.ts`)
*   **Discrepancy Description:** (a) `orchestrator.ts` omits `ImpactConfirmer` before MCP `ingest` & `design`, and omits `evalOnly(skillDir, opts)` for CUJ 5; (b) Phase 0 references `agentskills-validator` before it exists and leaves 4 "cần xác minh" checks untracked; (c) `secret-redactor.test.ts` (Phase 2) includes a Phase 5 `publish` test; (d) Item 16 omits `src/cli/bin.ts` and `src/cli/commands/dashboard.ts`.
*   **Rationale:** Aligns phase testability, confirmation gates, and file enumeration.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Concrete internal-consistency fixes.
*   **Proposed Edit:**
    *   Location: Lines 433–435, 556, 623, 646, 677
    *   Change: Update `orchestrator.ts` to invoke `ImpactConfirmer` before every `claude` CLI tool stage (MCP `ingest`, `design`, `eval`, `optimize`) and expose `evalOnly(skillDir, opts)`; replace `agentskills-validator` in Phase 0 with `agentskills.io` spec / `skills-ref-ts` and add the `claude -p` stdin, `promptfoo` API, and `skill-creator` detection checks to Phase 0; move the `publish` secret-blocking test from `secret-redactor.test.ts` to `cli.test.ts`; add `src/cli/bin.ts` and `src/cli/commands/dashboard.ts` to Item 16.

### [Issue 13] [`egm-style`] - Severity: Major
*   **Affected Scope:** [Line 737](docs/designs/skill-builder-agent.md#L737) (`Verification Plan — E2E/Integration`)
*   **Discrepancy Description:** "chạy thử 1 bài kiểm chứng thực tế trên 1 skill mẫu" lacks verifiable commands and pass criteria.
*   **Rationale:** Verification criteria must be objective and repeatable.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Valid verification tightening.
*   **Proposed Edit:**
    *   Location: Line 737
    *   Change: Specify exact commands and pass criteria: `skillbuilder doctor --json` exits `0` with valid JSON on Windows and Linux; `skillbuilder eval <sample-skill-dir> --yes` exits `0` or `1` matching `eval.report.json` and produces non-empty `trigger-trace.json` and `transcripts/*.jsonl`.

### [Issue 14] [`egm-codebase-details`, `egm-implementation-readiness`, `egm-style`] - Severity: Nit
*   **Affected Scope:** [Lines 463-469, 496-510, 522, 607](docs/designs/skill-builder-agent.md#L463-L607) (`execa v9`, `vitest >= 3.2`, `ESLint`, `config bounds`)
*   **Discrepancy Description:** Use `execa` v9 built-in `killDescendants: true` instead of manual `taskkill /T /F`; pin `vitest >= 3.2` for `test.projects`; note checking `zod` v4 vs `promptfoo` (`zod` v3) peer-dep resolution in Phase 1; add `@truto/turndown-plugin-gfm` to ESLint restrictions; add `≥ 1` bounds + `SKILLBUILDER_<SECTION>_<KEY>` env mapping + `04-eval.suite.yaml` `userTestCommand` precedence over config.
*   **Rationale:** High-value technical polish that avoids minor surprises in Phase 1–4.
*   **AI Suggestion:** PROPOSE FIX
*   **Justification:** Easy to apply in the same batch.
*   **Proposed Edit:**
    *   Location: Lines 463–469, 496–510, 522, 607
    *   Change: Apply these concise technical notes inline.

### [Issue 15] [`egm-style`] - Severity: Nit
*   **Affected Scope:** [Lines 435, 445-449, 459, 535, 602, 652](docs/designs/skill-builder-agent.md#L435-L652) (`Minor phrasing & formatting cosmetics`)
*   **Discrepancy Description:** Minor stylistic notes (Node 20 EOL parenthetical, "mục 12" phrasing, test path prefix consistency in Phase table, extra blank line at L602).
*   **Rationale:** Purely cosmetic; does not block implementation.
*   **AI Suggestion:** DECLINE
*   **Justification:** Low impact; skipping to keep edits focused on correctness.
