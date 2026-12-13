import path from "node:path";
import type {
  AgentRunnerAdapter,
  EvalEngine,
  EvalRunOptions,
  EvalRunOutput,
  LlmProvider,
  RunnerOutput,
} from "../../core/ports/interfaces.js";
import type { StateStore } from "../../core/pipeline/state-store.js";
import { createError } from "../../core/errors.js";
import { JudgePairwiseOutputSchema } from "../../core/schemas/llm-outputs.js";
import type {
  BaselineCache,
  EvalCase,
  EvalCaseResult,
  EvalSuite,
  TriggerTrace,
} from "../../core/schemas/artifacts.js";
import { computeEvalReport } from "../../core/scoring/scorer.js";
import { createPrng, shuffleWithSeed } from "../../core/utils/prng.js";

const WITH_SKILL_LABEL = "claude-with-skill";
const NO_SKILL_LABEL = "claude-no-skill";
const PROMPTFOO_DIR_NAME = "promptfoo";

/** Minimal structural typing for the parts of `promptfoo` this engine uses. */
interface PromptfooResultRow {
  readonly testCase?: { readonly vars?: Record<string, unknown> };
  readonly vars?: Record<string, unknown>;
  readonly provider?: { readonly label?: string; readonly id?: string };
  readonly response?: { readonly output?: unknown };
  readonly error?: string;
}

interface PromptfooModule {
  evaluate(
    suite: {
      readonly prompts: readonly string[];
      readonly providers: readonly unknown[];
      readonly tests: readonly unknown[];
    },
    options?: {
      readonly maxConcurrency?: number;
      readonly writeLatestResults?: boolean;
      readonly showProgressBar?: boolean;
    },
  ): Promise<{ readonly results?: readonly PromptfooResultRow[] | { [key: string]: unknown } }>;
}

export interface PromptfooEvalEngineOptions {
  readonly stateStore: StateStore;
  /** Override the promptfoo loader (tests inject a fake; default is a dynamic import). */
  readonly loadPromptfoo?: () => Promise<PromptfooModule>;
  /** Harness identifier recorded in `EvalReport.harnessVersion` (default `"claude-cli"`). */
  readonly harnessVersion?: string;
}

interface CaseRunRecord {
  readonly withSkill?: RunnerOutput;
  readonly withSkillError?: string;
  readonly noSkill?: RunnerOutput;
  readonly noSkillError?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rowList(
  results: readonly PromptfooResultRow[] | { [key: string]: unknown } | undefined,
): PromptfooResultRow[] {
  if (results === undefined) {
    return [];
  }
  if (Array.isArray(results)) {
    return [...results];
  }
  return Object.values(results).filter((value): value is PromptfooResultRow => isRecord(value));
}

function readRowVars(row: PromptfooResultRow): Record<string, unknown> {
  if (isRecord(row.testCase?.vars)) {
    return row.testCase.vars;
  }
  if (isRecord(row.vars)) {
    return row.vars;
  }
  return {};
}

function readOutput(row: PromptfooResultRow): string {
  const output = row.response?.output;
  return typeof output === "string" ? output : "";
}

function readProviderLabel(row: PromptfooResultRow): string {
  return row.provider?.label ?? row.provider?.id ?? "";
}

function isTriggerCase(evalCase: EvalCase): boolean {
  return evalCase.kind !== "quality";
}

function majority(values: readonly boolean[]): boolean {
  if (values.length === 0) {
    return false;
  }
  const activated = values.filter(Boolean).length;
  return activated * 2 > values.length;
}

/**
 * `EvalEngine` that runs the `with-skill` / `no-skill` matrix through `promptfoo`,
 * reuses a run-scoped baseline cache for the `no-skill` arm of quality cases, and grades
 * quality cases through exactly one pairwise judge path (`LlmProvider`).
 */
export class PromptfooEvalEngine implements EvalEngine {
  private readonly stateStore: StateStore;
  private readonly loadPromptfoo: () => Promise<PromptfooModule>;
  private readonly harnessVersion: string;

  constructor(options: PromptfooEvalEngineOptions) {
    this.stateStore = options.stateStore;
    this.loadPromptfoo =
      options.loadPromptfoo ??
      (async () => {
        const imported = (await import("promptfoo")) as unknown as
          | ({ readonly default?: PromptfooModule } & PromptfooModule)
          | undefined;
        const module = imported?.default ?? imported;
        if (module === undefined) {
          throw createError("INFRA_ERROR", "Unable to load promptfoo module");
        }
        return module;
      });
    this.harnessVersion = options.harnessVersion ?? "claude-cli";
  }

  async runSuite(
    skillDir: string,
    suite: EvalSuite,
    runner: AgentRunnerAdapter,
    llm: LlmProvider,
    opts: EvalRunOptions,
  ): Promise<EvalRunOutput> {
    const runDir = this.stateStore.getRunDir(opts.runId);
    process.env.PROMPTFOO_DISABLE_TELEMETRY = "1";
    process.env.PROMPTFOO_DISABLE_UPDATE = "1";
    process.env.PROMPTFOO_CACHE_ENABLED = "false";
    process.env.PROMPTFOO_DISABLE_SHARE = "1";
    process.env.PROMPTFOO_CONFIG_DIR = path.join(runDir, PROMPTFOO_DIR_NAME);

    const promptfoo = await this.loadPromptfoo();
    const caseById = new Map(suite.cases.map((c) => [c.id, c]));
    const records = new Map<string, CaseRunRecord>();
    const traces: TriggerTrace[] = [];
    const transcripts: Record<string, string> = {};

    const expectedModel = opts.model ?? null;
    const baseline: BaselineCache = await this.stateStore.readBaselineCache(
      opts.runId,
      expectedModel,
    );

    const recordKey = (caseId: string, rep: number): string => `${caseId}#${rep}`;
    const getRecord = (key: string): CaseRunRecord => {
      const existing = records.get(key);
      if (existing !== undefined) {
        return existing;
      }
      const created: CaseRunRecord = {};
      records.set(key, created);
      return created;
    };

    const withSkill = async (
      _prompt: string,
      context?: { readonly vars?: Record<string, unknown> },
    ): Promise<Record<string, unknown>> => {
      const caseId = String(context?.vars?.["caseId"] ?? "");
      const rep = Number(context?.vars?.["rep"] ?? 0);
      const evalCase = caseById.get(caseId);
      if (evalCase === undefined) {
        return { output: "", error: `Unknown case id "${caseId}"` };
      }
      const key = recordKey(caseId, rep);
      try {
        const output = await runner.runPrompt({
          caseId,
          arm: "with-skill",
          prompt: evalCase.prompt,
          skillDir,
          allowedTools: opts.allowedToolsWithSkill,
          timeoutMs: opts.timeoutMs,
          ...(opts.model !== undefined ? { model: opts.model } : {}),
        });
        records.set(key, { ...getRecord(key), withSkill: output });
        traces.push(output.trace);
        transcripts[`${caseId}-with-skill${opts.repeats > 1 ? `-${rep}` : ""}`] = output.transcriptJsonl;
        return {
          output: output.finalText,
          tokenUsage: {
            total: output.usage.inputTokens + output.usage.outputTokens,
            prompt: output.usage.inputTokens,
            completion: output.usage.outputTokens,
          },
          ...(output.usage.costUsd !== null ? { cost: output.usage.costUsd } : {}),
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        records.set(key, { ...getRecord(key), withSkillError: message });
        return { output: "", error: message };
      }
    };
    withSkill.label = WITH_SKILL_LABEL;

    const noSkill = async (
      _prompt: string,
      context?: { readonly vars?: Record<string, unknown> },
    ): Promise<Record<string, unknown>> => {
      const caseId = String(context?.vars?.["caseId"] ?? "");
      const rep = Number(context?.vars?.["rep"] ?? 0);
      const evalCase = caseById.get(caseId);
      if (evalCase === undefined) {
        return { output: "", error: `Unknown case id "${caseId}"` };
      }
      // Trigger-only cases never need a baseline run (design N7).
      if (isTriggerCase(evalCase)) {
        return { output: "" };
      }
      const key = recordKey(caseId, rep);
      const cacheKey = `${caseId}#${rep}`;
      const cached = baseline.entries[cacheKey];
      if (cached !== undefined) {
        return { output: cached.finalText };
      }
      try {
        const output = await runner.runPrompt({
          caseId,
          arm: "no-skill",
          prompt: evalCase.prompt,
          skillDir,
          allowedTools: opts.allowedToolsNoSkill,
          timeoutMs: opts.timeoutMs,
          ...(opts.model !== undefined ? { model: opts.model } : {}),
        });
        records.set(key, { ...getRecord(key), noSkill: output });
        traces.push(output.trace);
        baseline.entries[cacheKey] = {
          finalText: output.finalText,
          usage: output.usage,
          cachedAt: new Date().toISOString(),
        };
        return {
          output: output.finalText,
          tokenUsage: {
            total: output.usage.inputTokens + output.usage.outputTokens,
            prompt: output.usage.inputTokens,
            completion: output.usage.outputTokens,
          },
          ...(output.usage.costUsd !== null ? { cost: output.usage.costUsd } : {}),
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        records.set(key, { ...getRecord(key), noSkillError: message });
        return { output: "", error: message };
      }
    };
    noSkill.label = NO_SKILL_LABEL;

    const tests: Array<Record<string, unknown>> = [];
    for (const evalCase of suite.cases) {
      for (let rep = 0; rep < opts.repeats; rep += 1) {
        tests.push({
          vars: { prompt: evalCase.prompt, caseId: evalCase.id, rep: String(rep) },
          metadata: { kind: evalCase.kind, set: evalCase.set },
        });
      }
    }

    const evalResult = await promptfoo.evaluate(
      {
        prompts: ["{{prompt}}"],
        providers: [withSkill, noSkill],
        tests,
      },
      {
        maxConcurrency: opts.concurrency,
        writeLatestResults: false,
        showProgressBar: false,
      },
    );

    const rows = rowList(evalResult.results);
    for (const row of rows) {
      const label = readProviderLabel(row);
      if (label !== WITH_SKILL_LABEL || readOutput(row).length > 0) {
        continue;
      }
      const caseId = String(readRowVars(row)["caseId"] ?? "");
      const rep = Number(readRowVars(row)["rep"] ?? 0);
      if (caseId.length === 0) {
        continue;
      }
      const record = getRecord(recordKey(caseId, rep));
      if (row.error !== undefined && record.withSkillError === undefined && record.withSkill === undefined) {
        records.set(recordKey(caseId, rep), { ...record, withSkillError: row.error });
      }
    }

    const judgePrng = createPrng(opts.seed);
    const caseResults: EvalCaseResult[] = [];
    let infraErrorCount = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let costUsd: number | null = null;

    const addUsage = (output: RunnerOutput | undefined): void => {
      if (output === undefined) {
        return;
      }
      inputTokens += output.usage.inputTokens;
      outputTokens += output.usage.outputTokens;
      if (output.usage.costUsd !== null) {
        costUsd = (costUsd ?? 0) + output.usage.costUsd;
      }
    };

    for (const evalCase of suite.cases) {
      const reps = Array.from({ length: opts.repeats }, (_, rep) => getRecord(recordKey(evalCase.id, rep)));
      for (const record of reps) {
        addUsage(record.withSkill);
        if (evalCase.kind === "quality") {
          addUsage(record.noSkill);
        }
      }

      const withSkillFailures = reps.filter(
        (record) => record.withSkillError !== undefined,
      ).length;
      if (withSkillFailures > 0) {
        infraErrorCount += 1;
      }

      const activated = majority(
        reps.map((record) => record.withSkill?.trace.activated === true),
      );

      let qualityScore: number | null = null;
      let judgeReason: string | null = null;
      let timedOut = false;

      if (evalCase.kind === "quality") {
        const repScores: number[] = [];
        for (const record of reps) {
          const withOutput = record.withSkill;
          if (withOutput === undefined) {
            repScores.push(0);
            timedOut = true;
            continue;
          }
          if (withOutput.timedOut) {
            // A timed-out `with-skill` arm is a loss without spending a judge call (T54).
            repScores.push(0);
            timedOut = true;
            continue;
          }
          const noOutput = record.noSkill;
          const noText = noOutput?.finalText ?? "";
          const withText = withOutput.finalText;
          const withFirst = shuffleWithSeed([true, false], judgePrng)[0] === true;
          const responseA = withFirst ? withText : noText;
          const responseB = withFirst ? noText : withText;

          const judged = await llm.generateStructured(
            "judge-pairwise",
            {
              prompt: evalCase.prompt,
              rubric: evalCase.rubric,
              responseA,
              responseB,
            },
            JudgePairwiseOutputSchema,
            opts.judgeModel !== undefined ? { model: opts.judgeModel } : undefined,
          );

          judgeReason = judged.data.reason;
          if (judged.data.winner === "tie") {
            repScores.push(0.5);
          } else {
            const winnerIsWithSkill =
              (judged.data.winner === "A") === withFirst;
            repScores.push(winnerIsWithSkill ? 1 : 0);
          }
        }
        qualityScore =
          repScores.length === 0
            ? null
            : repScores.reduce((sum, value) => sum + value, 0) / repScores.length;
      }

      caseResults.push({
        caseId: evalCase.id,
        set: evalCase.set,
        kind: evalCase.kind,
        origin: evalCase.origin,
        activated,
        qualityScore,
        judgeReason,
        ...(evalCase.kind === "quality" ? { timedOut } : {}),
        ...(withSkillFailures > 0 ? { infraError: true } : {}),
      });
    }

    if (Object.keys(baseline.entries).length > 0) {
      await this.stateStore.writeBaselineCache(opts.runId, baseline);
    }

    const report = computeEvalReport({
      set: opts.set,
      harnessVersion: this.harnessVersion,
      repeats: opts.repeats,
      passThreshold: opts.passThreshold,
      cases: caseResults,
      tokenUsage: { input: inputTokens, output: outputTokens },
      costUsd,
    });

    return {
      report,
      traces,
      transcripts,
      infraErrorCount,
      totalCaseCount: suite.cases.length,
    };
  }
}

/**
 * Factory creating a `PromptfooEvalEngine` implementing the `EvalEngine` port.
 */
export function createPromptfooEvalEngine(options: PromptfooEvalEngineOptions): EvalEngine {
  return new PromptfooEvalEngine(options);
}
