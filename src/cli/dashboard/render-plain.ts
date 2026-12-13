import type { SkillManifest } from "../../core/schemas/artifacts.js";
import { EXIT_CODES, type ExitCode } from "../exit-codes.js";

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

function formatMetric(value: number | null): string {
  return value === null ? "n/a" : value.toFixed(3);
}

/** Static table used whenever the dashboard runs without a TTY. */
export function renderPlainDashboardTable(rows: readonly DashboardSkillRow[]): string {
  if (rows.length === 0) {
    return "No skills published yet.\n";
  }

  const header = ["NAME", "VERSION", "SCORE", "TRIGGER F1", "QUALITY", "PASSED", "HISTORY", "NOTES"];
  const body = rows.map((row) => [
    row.name,
    row.version,
    formatMetric(row.score),
    formatMetric(row.triggerF1),
    formatMetric(row.qualityWinRate),
    row.passed === null ? "n/a" : String(row.passed),
    String(row.historyCount),
    row.onlyGeneratedTests ? "onlyGeneratedTests" : "",
  ]);

  const widths = header.map((title, index) =>
    Math.max(title.length, ...body.map((line) => (line[index] ?? "").length)),
  );
  const formatRow = (cells: readonly string[]): string =>
    cells.map((cell, index) => cell.padEnd(widths[index] ?? cell.length)).join("  ").trimEnd();

  return [formatRow(header), formatRow(widths.map((width) => "-".repeat(width))), ...body.map(formatRow)].join("\n") + "\n";
}

export interface RunDashboardOptions {
  readonly loadRows: () => Promise<readonly DashboardSkillRow[]>;
  readonly stdin: NodeJS.ReadableStream & { readonly isTTY?: boolean };
  readonly stdout: NodeJS.WritableStream & { readonly isTTY?: boolean };
  /** Injectable TUI renderer; defaults to the Ink app. */
  readonly renderTui?: (
    rows: readonly DashboardSkillRow[],
    options: RunDashboardOptions,
  ) => Promise<ExitCode>;
}

/**
 * TTY-guarded dashboard: prints a static table when either stdio stream is not a TTY,
 * otherwise hands control to the interactive Ink app.
 */
export async function runDashboard(options: RunDashboardOptions): Promise<ExitCode> {
  const isTty = Boolean(options.stdin.isTTY && options.stdout.isTTY);

  if (!isTty) {
    const rows = await options.loadRows();
    options.stdout.write(renderPlainDashboardTable(rows));
    return EXIT_CODES.PASSED;
  }

  const renderTui =
    options.renderTui ??
    (async (rows, renderOptions) => {
      const module = await import("./tui.js");
      return module.renderInkDashboard(rows, renderOptions);
    });

  const rows = await options.loadRows();
  return renderTui(rows, options);
}
