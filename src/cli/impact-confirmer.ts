import type { ImpactConfirmer, ImpactSummary } from "../core/ports/interfaces.js";

export interface CliImpactConfirmerOptions {
  /** The `--yes` flag. Never bypasses AI-generated-script confirmation (T45). */
  readonly autoApprove: boolean;
  readonly stdin: NodeJS.ReadableStream & { readonly isTTY?: boolean };
  readonly stdout: NodeJS.WritableStream & { readonly isTTY?: boolean };
  readonly promptFn?: (question: string) => Promise<string>;
}

function defaultPrompt(
  stdin: NodeJS.ReadableStream,
  stdout: NodeJS.WritableStream,
): (question: string) => Promise<string> {
  return async (question: string): Promise<string> => {
    const readline = await import("node:readline/promises");
    const rl = readline.createInterface({ input: stdin, output: stdout });
    try {
      return await rl.question(question);
    } finally {
      rl.close();
    }
  };
}

function isYes(answer: string): boolean {
  return /^y(es)?$/i.test(answer.trim());
}

/**
 * TTY impact confirmation with a mandatory gate for AI-generated scripts:
 * those always require an interactive yes, even when `--yes` was passed.
 */
export class CliImpactConfirmer implements ImpactConfirmer {
  private readonly options: CliImpactConfirmerOptions;

  constructor(options: CliImpactConfirmerOptions) {
    this.options = options;
  }

  async confirm(summary: ImpactSummary): Promise<boolean> {
    this.render(summary);

    const hasAiScripts = summary.scriptFiles.some((file) => file.aiGenerated);
    const isTty = Boolean(this.options.stdin.isTTY && this.options.stdout.isTTY);

    if (hasAiScripts && !isTty) {
      this.options.stdout.write(
        "Refusing to run AI-generated scripts without an interactive terminal. Re-run in a TTY and confirm explicitly.\n",
      );
      return false;
    }

    if (!hasAiScripts && this.options.autoApprove) {
      return true;
    }

    if (!isTty) {
      this.options.stdout.write(
        "No interactive terminal available; re-run with --yes to approve non-script work.\n",
      );
      return false;
    }

    const prompt = this.options.promptFn ?? defaultPrompt(this.options.stdin, this.options.stdout);
    const answer = await prompt(hasAiScripts ? "Run these AI-generated scripts? [y/N] " : "Proceed? [y/N] ");
    return isYes(answer);
  }

  private render(summary: ImpactSummary): void {
    const lines = [
      "",
      "Impact summary",
      "==============",
      `Working directory: ${summary.workspaceRoot}`,
      `Allowed tools: ${summary.allowedTools.length > 0 ? summary.allowedTools.join(", ") : "(none)"}`,
      `Estimated agent calls: ${summary.estimatedAgentCalls}`,
      `Estimated cost: ${summary.estimatedCostUsd === null ? "not estimated" : `$${summary.estimatedCostUsd.toFixed(4)}`}`,
      "Scripts:",
      summary.scriptFiles.length === 0
        ? "  (none)"
        : summary.scriptFiles
            .map((file) => `  - ${file.path}${file.aiGenerated ? " (AI-generated)" : ""}`)
            .join("\n"),
      "",
    ];
    this.options.stdout.write(`${lines.join("\n")}`);
  }
}
