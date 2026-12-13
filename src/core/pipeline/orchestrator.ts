import { cp, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import type { SkillBuilderConfig } from "../config/schema.js";
import { createError, isSkillBuilderError } from "../errors.js";
import { InteractionStore } from "../interaction/record.js";
import { generatePortalDocs, listSkillFilesSafely, writePortalDocsToRun } from "../portal/docs.js";
import type { PortalMetadataStore } from "../portal/metadata.js";
import type {
  InteractionChange,
  InteractionDecisions,
  InteractionPlan,
} from "../interaction/types.js";
import type { BudgetTracker } from "./budget-tracker.js";
import { BudgetTracker as BudgetTrackerClass } from "./budget-tracker.js";
import type { StateStore } from "./state-store.js";
import type {
  AgentRunnerAdapter,
  EvalEngine,
  ImpactConfirmer,
  ImpactSummary,
  LlmProvider,
  PipelineEvent,
  SecretScanner,
  SkillAuthor,
  SourceConnector,
} from "../ports/interfaces.js";
import type { EvalReport, RunState } from "../schemas/artifacts.js";
import type { SecretRedactor } from "../security/secret-redactor.js";
import { runDesignStage } from "../stages/design.js";
import { runEvalStage } from "../stages/eval.js";
import { runIngestStage } from "../stages/ingest.js";
import { runOptimizeStage } from "../stages/optimize.js";
import { runPackageStage } from "../stages/package.js";
import { runTestGenStage } from "../stages/test-gen.js";

const RUN_SKILL_DIR_NAME = "skill";
const ITERATIONS_DIR_NAME = "iterations";
const EVAL_SUITE_FILE_NAME = "04-eval.suite.yaml";
const SKILL_MD_FILE_NAME = "SKILL.md";
const SCRIPTS_DIR_NAME = "scripts";

/** Filters secrets during ingestion/validation; defaults to the custom-rule redactor. */
export type RedactorFactory = (scanner?: SecretScanner) => SecretRedactor;

export type PipelineEventListener = (event: PipelineEvent) => void | Promise<void>;

/** Everything the interactive gateway hands to a run so the conversation is auditable. */
export interface InteractionInput {
  readonly requestText: string | null;
  readonly requestSource: "cli" | "agent";
  readonly plan: InteractionPlan | null;
  readonly decisions: InteractionDecisions | null;
  readonly changes: readonly InteractionChange[];
}

export interface BuildRunOptions {
  readonly sources: readonly string[];
  readonly skillName?: string;
  readonly hitlReview?: boolean;
  readonly forceOverwrite?: boolean;
  /** Equivalent to the CLI `--yes` flag. Never skips the AI-generated-scripts confirmation (T45). */
  readonly autoApprove?: boolean;
  readonly config: SkillBuilderConfig;
  readonly seed?: number;
  readonly interaction?: InteractionInput;
  /** Called as soon as the run directory exists, so callers (portal) can stream progress. */
  readonly onRunCreated?: (runId: string) => void;
}

export interface EvalCommandOptions {
  readonly skillDir: string;
  readonly suitePath?: string;
  readonly hitlReview?: boolean;
  readonly autoApprove?: boolean;
  readonly config: SkillBuilderConfig;
  readonly seed?: number;
  readonly interaction?: InteractionInput;
}

export interface ResumeRunOptions {
  readonly runId: string;
  readonly forceOverwrite?: boolean;
  readonly autoApprove?: boolean;
  readonly config: SkillBuilderConfig;
  readonly interaction?: InteractionInput;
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
  /** When set, a build writes business-facing docs for skills that have portal metadata. */
  readonly portalMetadata?: PortalMetadataStore;
}

const RESUMABLE_STATES: readonly RunState[] = ["PAUSED_HITL", "FAILED", "BUDGET_EXCEEDED", "ABORTED"];

function errorState(kind: string): RunState {
  return kind === "BUDGET_EXCEEDED" ? "BUDGET_EXCEEDED" : "ABORTED";
}

/**
 * Single pipeline entry point for `build`, `eval` and `resume`: owns the run manifest state
 * machine, the single `ImpactConfirmer` call per command, HITL pauses and lock discipline.
 */
export class PipelineOrchestrator {
  private readonly deps: OrchestratorDeps;

  constructor(deps: OrchestratorDeps) {
    this.deps = deps;
  }

  async runBuild(options: BuildRunOptions): Promise<RunResult> {
    const seed = options.seed ?? options.config.eval.seed;
    const manifest = await this.deps.stateStore.createRun({
      kind: "build",
      config: options.config,
      cliVersions: this.deps.cliVersions,
      gitSha: this.deps.gitSha,
      seed,
      model: options.config.runner.model,
    });
    const runId = manifest.runId;
    options.onRunCreated?.(runId);

    return this.withLock(runId, async () => {
      const budget = this.createBudget(runId, options.config);
      const interactions = await this.initInteraction(runId, options.interaction);

      const summary = this.buildImpactSummary(options.sources, options.config, []);
      const impactApproved = await this.deps.confirmer.confirm(summary);
      await this.recordConfirmation(interactions, "impact", impactApproved, null);
      if (!impactApproved) {
        return this.abort(runId, "User declined impact confirmation");
      }

      await runIngestStage(
        { runId, sources: options.sources, config: options.config },
        {
          connectors: this.deps.sourceConnectors,
          redactor: this.deps.redactor,
          stateStore: this.deps.stateStore,
        },
      );

      const design = await runDesignStage(
        {
          runId,
          ...(options.skillName !== undefined ? { skillName: options.skillName } : {}),
          config: options.config,
        },
        {
          stateStore: this.deps.stateStore,
          author: this.deps.author,
          redactor: this.deps.redactor,
          budget,
        },
      );

      if (this.deps.portalMetadata !== undefined) {
        const metadata = await this.deps.portalMetadata.get(design.skillName);
        if (metadata !== null) {
          const docs = generatePortalDocs(metadata, {
            skillDir: design.skillDir,
            skillFiles: await listSkillFilesSafely(design.skillDir),
          });
          await writePortalDocsToRun(this.deps.stateStore, runId, docs);
        }
      }

      await runTestGenStage(
        { runId, kind: "build", config: options.config, seed },
        { stateStore: this.deps.stateStore, llm: this.deps.llm, budget },
      );

      if (options.hitlReview === true) {
        await this.recordConfirmation(interactions, "hitl", null, null);
        return this.pauseForHitl(runId, design.skillDir);
      }

      const scripts = await this.listScriptFiles(design.skillDir);
      if (scripts.length > 0) {
        // AI-authored scripts always need an explicit confirmation; `--yes` cannot skip it.
        const confirmed = await this.deps.confirmer.confirm({
          ...this.buildImpactSummary(options.sources, options.config, scripts),
          scriptFiles: scripts.map((file) => ({ path: file, aiGenerated: true })),
        });
        await this.recordConfirmation(interactions, "scripts", confirmed, null);
        if (!confirmed) {
          return this.abort(runId, "User declined confirmation for AI-generated scripts");
        }
      }

      await runEvalStage(
        {
          runId,
          skillDir: design.skillDir,
          set: "optimization",
          iterationIndex: 0,
          config: options.config,
          seed,
          isStandaloneEval: false,
        },
        {
          stateStore: this.deps.stateStore,
          evalEngine: this.deps.evalEngine,
          runner: this.deps.runner,
          llm: this.deps.llm,
          redactor: this.deps.redactor,
          budget,
          ...(this.deps.onEvent !== undefined ? { onEvent: this.deps.onEvent } : {}),
        },
      );

      const optimize = await runOptimizeStage(
        {
          runId,
          config: options.config,
          seed,
          ...(this.deps.onEvent !== undefined ? { onEvent: this.deps.onEvent } : {}),
        },
        {
          stateStore: this.deps.stateStore,
          evalEngine: this.deps.evalEngine,
          runner: this.deps.runner,
          llm: this.deps.llm,
          author: this.deps.author,
          redactor: this.deps.redactor,
          budget,
        },
      );

      if (optimize.state !== "PASSED") {
        return this.result(runId, "build", null, null, design.skillDir, optimize.holdoutReport);
      }

      const packaged = await runPackageStage(
        { runId, projectRoot: this.deps.projectRoot, force: options.forceOverwrite === true },
        { stateStore: this.deps.stateStore, redactor: this.deps.redactor },
      );

      return this.result(
        runId,
        "build",
        packaged.installedSkillDir,
        packaged.designDocPath,
        design.skillDir,
        optimize.holdoutReport,
      );
    });
  }

  async runEval(options: EvalCommandOptions): Promise<RunResult> {
    const seed = options.seed ?? options.config.eval.seed;
    const manifest = await this.deps.stateStore.createRun({
      kind: "eval",
      config: options.config,
      cliVersions: this.deps.cliVersions,
      gitSha: this.deps.gitSha,
      seed,
      model: options.config.runner.model,
    });
    const runId = manifest.runId;

    return this.withLock(runId, async () => {
      const budget = this.createBudget(runId, options.config);
      const interactions = await this.initInteraction(runId, options.interaction);
      const impactApproved = await this.deps.confirmer.confirm(
        this.buildImpactSummary([], options.config, []),
      );
      await this.recordConfirmation(interactions, "impact", impactApproved, null);
      if (!impactApproved) {
        return this.abort(runId, "User declined impact confirmation");
      }

      const runSkillDir = await this.copySkillIntoRun(runId, options.skillDir);

      if (options.suitePath === undefined) {
        await runTestGenStage(
          { runId, kind: "eval", config: options.config, seed },
          { stateStore: this.deps.stateStore, llm: this.deps.llm, budget },
        );
      }

      if (options.hitlReview === true) {
        return this.pauseForHitl(runId, runSkillDir);
      }

      const report = await runEvalStage(
        {
          runId,
          skillDir: runSkillDir,
          ...(options.suitePath !== undefined ? { suitePath: options.suitePath } : {}),
          set: "all",
          iterationIndex: 0,
          config: options.config,
          seed,
          isStandaloneEval: true,
        },
        {
          stateStore: this.deps.stateStore,
          evalEngine: this.deps.evalEngine,
          runner: this.deps.runner,
          llm: this.deps.llm,
          redactor: this.deps.redactor,
          budget,
          ...(this.deps.onEvent !== undefined ? { onEvent: this.deps.onEvent } : {}),
        },
      );

      const finalManifest = await this.deps.stateStore.readManifest(runId);
      return {
        runId,
        kind: "eval",
        state: finalManifest.state,
        reason: finalManifest.reason,
        skillDir: runSkillDir,
        installedSkillDir: null,
        designDocPath: null,
        report,
      };
    });
  }

  async runResume(options: ResumeRunOptions): Promise<RunResult> {
    const runId = options.runId;
    const manifest = await this.deps.stateStore.readManifest(runId);

    if (!RESUMABLE_STATES.includes(manifest.state)) {
      throw createError(
        "VALIDATION_ERROR",
        `Run "${runId}" is ${manifest.state}; only ${RESUMABLE_STATES.join(", ")} can be resumed`,
        { context: { runId, state: manifest.state } },
      );
    }

    const config = options.config;
    const seed = manifest.seed;

    return this.withLock(runId, async () => {
      await this.deps.stateStore.validateForResume(runId, [
        `${RUN_SKILL_DIR_NAME}/${SKILL_MD_FILE_NAME}`,
        EVAL_SUITE_FILE_NAME,
      ]);

      const budget = this.createBudget(runId, config);
      const interactions = await this.initInteraction(runId, options.interaction);
      const impactApproved = await this.deps.confirmer.confirm(
        this.buildImpactSummary([], config, []),
      );
      await this.recordConfirmation(interactions, "impact", impactApproved, null);
      if (!impactApproved) {
        return this.abort(runId, "User declined impact confirmation");
      }

      const runSkillDir = path.join(this.deps.stateStore.getRunDir(runId), RUN_SKILL_DIR_NAME);
      await this.rotateIterations(runId);

      if (manifest.kind === "eval") {
        const report = await runEvalStage(
          {
            runId,
            skillDir: runSkillDir,
            set: "all",
            iterationIndex: 0,
            config,
            seed,
            isStandaloneEval: true,
          },
          {
            stateStore: this.deps.stateStore,
            evalEngine: this.deps.evalEngine,
            runner: this.deps.runner,
            llm: this.deps.llm,
            redactor: this.deps.redactor,
            budget,
            ...(this.deps.onEvent !== undefined ? { onEvent: this.deps.onEvent } : {}),
          },
        );
        const finalManifest = await this.deps.stateStore.readManifest(runId);
        return {
          runId,
          kind: "eval" as const,
          state: finalManifest.state,
          reason: finalManifest.reason,
          skillDir: runSkillDir,
          installedSkillDir: null,
          designDocPath: null,
          report,
        };
      }

      await this.deps.stateStore.updateManifest(runId, {
        state: "RUNNING",
        currentStage: "eval",
        reason: null,
      });

      await runEvalStage(
        {
          runId,
          skillDir: runSkillDir,
          set: "optimization",
          iterationIndex: 0,
          config,
          seed,
          isStandaloneEval: false,
        },
        {
          stateStore: this.deps.stateStore,
          evalEngine: this.deps.evalEngine,
          runner: this.deps.runner,
          llm: this.deps.llm,
          redactor: this.deps.redactor,
          budget,
          ...(this.deps.onEvent !== undefined ? { onEvent: this.deps.onEvent } : {}),
        },
      );

      const optimize = await runOptimizeStage(
        {
          runId,
          config,
          seed,
          ...(this.deps.onEvent !== undefined ? { onEvent: this.deps.onEvent } : {}),
        },
        {
          stateStore: this.deps.stateStore,
          evalEngine: this.deps.evalEngine,
          runner: this.deps.runner,
          llm: this.deps.llm,
          author: this.deps.author,
          redactor: this.deps.redactor,
          budget,
        },
      );

      if (optimize.state !== "PASSED") {
        return this.result(runId, "build", null, null, runSkillDir, optimize.holdoutReport);
      }

      const packaged = await runPackageStage(
        { runId, projectRoot: this.deps.projectRoot, force: options.forceOverwrite === true },
        { stateStore: this.deps.stateStore, redactor: this.deps.redactor },
      );

      return this.result(
        runId,
        "build",
        packaged.installedSkillDir,
        packaged.designDocPath,
        runSkillDir,
        optimize.holdoutReport,
      );
    });
  }

  private async withLock(runId: string, fn: () => Promise<RunResult>): Promise<RunResult> {
    // A live lock belongs to another process: never touch its manifest or release it.
    await this.deps.stateStore.acquireLock(runId);

    try {
      return await fn();
    } catch (error) {
      if (isSkillBuilderError(error)) {
        if (error.kind === "LOCK_CONFLICT") {
          throw error;
        }
        const state = errorState(error.kind);
        await this.deps.stateStore
          .updateManifest(runId, { state, reason: error.message })
          .catch(() => undefined);
        return {
          runId,
          kind: (await this.deps.stateStore.readManifest(runId).catch(() => null))?.kind ?? "build",
          state,
          reason: error.message,
          skillDir: null,
          installedSkillDir: null,
          designDocPath: null,
          report: null,
        };
      }
      const message = error instanceof Error ? error.message : String(error);
      await this.deps.stateStore
        .updateManifest(runId, { state: "ABORTED", reason: message })
        .catch(() => undefined);
      return {
        runId,
        kind: (await this.deps.stateStore.readManifest(runId).catch(() => null))?.kind ?? "build",
        state: "ABORTED",
        reason: message,
        skillDir: null,
        installedSkillDir: null,
        designDocPath: null,
        report: null,
      };
    } finally {
      await this.deps.stateStore.releaseLock(runId).catch(() => undefined);
    }
  }

  private async initInteraction(
    runId: string,
    input: InteractionInput | undefined,
  ): Promise<InteractionStore> {
    const store = new InteractionStore(this.deps.stateStore, runId, this.deps.redactor);
    await store.initialize({
      request:
        input?.requestText !== null && input?.requestText !== undefined
          ? {
              text: input.requestText,
              source: input.requestSource,
              at: new Date().toISOString(),
            }
          : null,
      plan: input?.plan ?? null,
      decisions: input?.decisions ?? null,
      changes: input?.changes ?? [],
    });
    await this.emit({
      type: "interaction-recorded",
      runId,
      stage: "interaction",
      timestamp: new Date().toISOString(),
    });
    return store;
  }

  private async recordConfirmation(
    store: InteractionStore,
    kind: "impact" | "scripts" | "hitl",
    approved: boolean | null,
    note: string | null,
  ): Promise<void> {
    try {
      await store.appendConfirmation({ kind, approved, note });
      await this.emit({
        type: "interaction-decided",
        runId: store.runIdValue,
        stage: "interaction",
        timestamp: new Date().toISOString(),
      });
    } catch {
      // Interaction recording must never fail the pipeline itself.
    }
  }

  private createBudget(runId: string, config: SkillBuilderConfig): BudgetTracker {
    return new BudgetTrackerClass(this.deps.stateStore, runId, {
      maxAgentCalls: config.budget.maxAgentCalls,
      maxCostUsd: config.budget.maxCostUsd,
      maxTokens: config.budget.maxTokens,
      maxMinutes: config.budget.maxMinutes,
    });
  }

  private buildImpactSummary(
    sources: readonly string[],
    config: SkillBuilderConfig,
    scripts: readonly string[],
  ): ImpactSummary {
    const mcpTools = Object.values(config.mcp.allowedReadTools).flat();
    const usesMcp = sources.some((source) => source.startsWith("mcp:"));
    const allowedTools = [...config.execution.toolAllowlist, ...(usesMcp ? mcpTools : [])];
    const perPass = config.eval.positiveCases + config.eval.negativeCases + config.eval.qualityCases * 2;
    const estimatedAgentCalls = perPass * (config.optimize.maxIterations + 2);

    return {
      allowedTools,
      scriptFiles: scripts.map((file) => ({ path: file, aiGenerated: true })),
      workspaceRoot: this.deps.projectRoot,
      estimatedAgentCalls,
      estimatedCostUsd: null,
    };
  }

  private async listScriptFiles(skillDir: string): Promise<string[]> {
    const scriptsDir = path.join(skillDir, SCRIPTS_DIR_NAME);
    const found: string[] = [];

    const walk = async (current: string, prefix: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(current, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.isSymbolicLink()) {
          continue;
        }
        const relative = `${prefix}/${entry.name}`;
        if (entry.isDirectory()) {
          await walk(path.join(current, entry.name), relative);
        } else if (entry.isFile()) {
          found.push(relative);
        }
      }
    };

    await walk(scriptsDir, SCRIPTS_DIR_NAME);
    return found;
  }

  private async copySkillIntoRun(runId: string, sourceSkillDir: string): Promise<string> {
    const resolvedSource = path.resolve(sourceSkillDir);
    const stats = await stat(resolvedSource).catch(() => null);
    if (stats === null || !stats.isDirectory()) {
      throw createError("VALIDATION_ERROR", `Skill directory does not exist: ${resolvedSource}`, {
        filePath: resolvedSource,
      });
    }

    const runSkillDir = path.join(this.deps.stateStore.getRunDir(runId), RUN_SKILL_DIR_NAME);
    await rm(runSkillDir, { recursive: true, force: true });
    await mkdir(path.dirname(runSkillDir), { recursive: true });
    await cp(resolvedSource, runSkillDir, { recursive: true });
    return runSkillDir;
  }

  private async rotateIterations(runId: string): Promise<void> {
    const runDir = this.deps.stateStore.getRunDir(runId);
    const iterationsDir = path.join(runDir, ITERATIONS_DIR_NAME);
    const exists = await stat(iterationsDir).then(
      () => true,
      () => false,
    );
    if (!exists) {
      return;
    }

    let version = 1;
    for (;;) {
      const target = path.join(runDir, `${ITERATIONS_DIR_NAME}.prev-${version}`);
      const targetExists = await stat(target).then(
        () => true,
        () => false,
      );
      if (!targetExists) {
        await rename(iterationsDir, target);
        return;
      }
      version += 1;
    }
  }

  private async pauseForHitl(runId: string, skillDir: string): Promise<RunResult> {
    await this.deps.stateStore.updateManifest(runId, {
      state: "PAUSED_HITL",
      currentStage: "test-gen",
      reason: "Paused for human review of the generated eval suite",
    });
    await this.emit({
      type: "paused-hitl",
      runId,
      stage: "test-gen",
      timestamp: new Date().toISOString(),
    });
    const manifest = await this.deps.stateStore.readManifest(runId);
    return {
      runId,
      kind: manifest.kind,
      state: "PAUSED_HITL",
      reason: manifest.reason,
      skillDir,
      installedSkillDir: null,
      designDocPath: null,
      report: null,
    };
  }

  private async abort(runId: string, reason: string): Promise<RunResult> {
    await this.deps.stateStore.updateManifest(runId, { state: "ABORTED", reason });
    const manifest = await this.deps.stateStore.readManifest(runId);
    return {
      runId,
      kind: manifest.kind,
      state: "ABORTED",
      reason,
      skillDir: null,
      installedSkillDir: null,
      designDocPath: null,
      report: null,
    };
  }

  private async result(
    runId: string,
    kind: "build" | "eval",
    installedSkillDir: string | null,
    designDocPath: string | null,
    skillDir: string | null,
    report: EvalReport | null,
  ): Promise<RunResult> {
    const manifest = await this.deps.stateStore.readManifest(runId);
    return {
      runId,
      kind,
      state: manifest.state,
      reason: manifest.reason,
      skillDir,
      installedSkillDir,
      designDocPath,
      report,
    };
  }

  private async emit(event: PipelineEvent): Promise<void> {
    if (this.deps.onEvent !== undefined) {
      await this.deps.onEvent(event);
    }
  }
}
