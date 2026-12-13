import path from "node:path";
import { createError } from "../../core/errors.js";
import type {
  AgentRunnerAdapter,
  PreflightStatus,
  RunnerInput,
  RunnerOutput,
} from "../../core/ports/interfaces.js";
import { prepareCleanRoom, type CleanRoomWorkspace } from "./clean-room.js";
import { parseClaudeStreamJsonl } from "./trigger-trace.js";
import { runProcess, type ProcessResult, type RunProcessOptions } from "../runtime/process-runner.js";

/** Injectable process runner, so tests never need the real `claude` CLI. */
export type RunProcessFn = (
  command: string,
  args: readonly string[],
  options: RunProcessOptions,
) => Promise<ProcessResult>;

/** Tool allow-lists per call kind (design §Adapters Layer). */
export const DEFAULT_TOOL_ALLOWLISTS = {
  evalWithSkill: ["Skill", "Read", "Glob", "Grep"],
  evalNoSkill: ["Read", "Glob", "Grep"],
  llmProvider: [],
} as const;

export interface ClaudeCliAdapterOptions {
  readonly runProcessFn?: RunProcessFn;
  /** Executable name or absolute path; defaults to `claude`. */
  readonly command?: string;
  /** Total attempts for transient infrastructure failures (default 3). */
  readonly maxAttempts?: number;
  /** Base backoff for retries, doubled per attempt (default 500 ms). */
  readonly backoffMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_COMMAND = "claude";
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BACKOFF_MS = 500;

const QUOTA_PATTERNS: readonly RegExp[] = [
  /rate[\s_-]?limit/i,
  /usage[\s_-]?limit/i,
  /quota[\s_-]?exceeded/i,
  /insufficient[\s_-]?(credit|quota|balance)/i,
  /you[’']?ve hit your (?:usage|rate) limit/i,
];

const TRANSIENT_PATTERNS: readonly RegExp[] = [
  /ECONNRESET/i,
  /ECONNREFUSED/i,
  /ETIMEDOUT/i,
  /EAI_AGAIN/i,
  /socket hang up/i,
  /network error/i,
  /temporarily unavailable/i,
  /\b50[23]\b/,
  /overloaded/i,
  /rate of requests/i,
];

function matchesAny(patterns: readonly RegExp[], text: string): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * `AgentRunnerAdapter` that runs `claude -p` inside an isolated clean-room workspace,
 * parses its `stream-json` trace, retries transient infrastructure failures, and maps
 * subscription-quota exhaustion to `BUDGET_EXCEEDED` without retrying.
 */
export class ClaudeCliAdapter implements AgentRunnerAdapter {
  readonly name = "claude-cli";

  private readonly runProcessFn: RunProcessFn;
  private readonly command: string;
  private readonly maxAttempts: number;
  private readonly backoffMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: ClaudeCliAdapterOptions = {}) {
    this.runProcessFn = options.runProcessFn ?? runProcess;
    this.command = options.command ?? DEFAULT_COMMAND;
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.backoffMs = options.backoffMs ?? DEFAULT_BACKOFF_MS;
    this.sleep = options.sleep ?? defaultSleep;
  }

  async preflight(): Promise<PreflightStatus> {
    try {
      const result = await this.runProcessFn(this.command, ["--version"], {
        cwd: process.cwd(),
        timeoutMs: 15_000,
      });
      if (result.exitCode !== 0) {
        return {
          ok: false,
          problems: [
            `\`${this.command} --version\` exited with code ${result.exitCode}: ${result.stderr.trim().slice(0, 200)}`,
          ],
        };
      }
      return { ok: true, problems: [] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, problems: [`Unable to run \`${this.command} --version\`: ${message}`] };
    }
  }

  async runPrompt(input: RunnerInput): Promise<RunnerOutput> {
    const ownedWorkspace =
      input.workspaceDir === undefined
        ? await prepareCleanRoom({
            id: input.caseId,
            skillDir: input.arm === "with-skill" ? input.skillDir : null,
          })
        : null;

    try {
      const cwd = input.workspaceDir ?? ownedWorkspace?.dir;
      if (cwd === undefined) {
        throw createError("INFRA_ERROR", "Claude CLI adapter has no working directory");
      }

      const args = this.buildArgs(input);
      let lastFailure = "";

      for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
        const result = await this.runProcessFn(this.command, args, {
          cwd,
          input: input.prompt,
          timeoutMs: input.timeoutMs,
        });

        const combinedOutput = `${result.stdout}\n${result.stderr}`;
        if (matchesAny(QUOTA_PATTERNS, combinedOutput)) {
          throw createError(
            "BUDGET_EXCEEDED",
            `Claude subscription quota exhausted while running case "${input.caseId}"`,
            { context: { caseId: input.caseId, attempt } },
          );
        }

        if (result.timedOut) {
          return this.toOutput(result, input, ownedWorkspace, true);
        }

        if (result.exitCode === 0) {
          return this.toOutput(result, input, ownedWorkspace, false);
        }

        lastFailure = result.stderr.trim().length > 0 ? result.stderr.trim() : result.stdout.trim();
        const isTransient = matchesAny(TRANSIENT_PATTERNS, combinedOutput);
        if (!isTransient || attempt === this.maxAttempts) {
          break;
        }
        await this.sleep(this.backoffMs * 2 ** (attempt - 1));
      }

      throw createError(
        "INFRA_ERROR",
        `claude -p failed for case "${input.caseId}": ${lastFailure.slice(0, 500) || "unknown error"}`,
        { context: { caseId: input.caseId, attempts: this.maxAttempts } },
      );
    } finally {
      await ownedWorkspace?.dispose();
    }
  }

  private buildArgs(input: RunnerInput): string[] {
    const args = [
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      "--permission-mode",
      "dontAsk",
      "--allowedTools",
      input.allowedTools.join(","),
    ];
    if (input.model !== undefined && input.model !== null && input.model.length > 0) {
      args.push("--model", input.model);
    }
    if (input.extraArgs !== undefined) {
      args.push(...input.extraArgs);
    }
    return args;
  }

  private toOutput(
    result: ProcessResult,
    input: RunnerInput,
    workspace: CleanRoomWorkspace | null,
    timedOut: boolean,
  ): RunnerOutput {
    const skillDir = input.workspaceDir === undefined ? (workspace?.skillPath ?? input.skillDir) : input.skillDir;
    const parsed = parseClaudeStreamJsonl(result.stdout, {
      caseId: input.caseId,
      arm: input.arm,
      skillName: skillDir === null ? null : path.basename(skillDir),
      skillDir,
    });

    return {
      finalText: parsed.finalText,
      trace: parsed.trace,
      toolResults: parsed.toolResults,
      usage: parsed.usage,
      transcriptJsonl: result.stdout,
      timedOut,
      modelUsed: parsed.modelUsed,
    };
  }
}

/**
 * Factory creating a `ClaudeCliAdapter` implementing the `AgentRunnerAdapter` port.
 */
export function createClaudeCliAdapter(
  options: ClaudeCliAdapterOptions = {},
): AgentRunnerAdapter {
  return new ClaudeCliAdapter(options);
}
