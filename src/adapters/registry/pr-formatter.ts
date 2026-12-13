import type { EvalReport, SkillManifest } from "../../core/schemas/artifacts.js";

export interface PublishPrBodyInput {
  readonly skillName: string;
  readonly version: string;
  readonly evalReport: EvalReport;
  readonly designDocMarkdown: string;
  readonly holdoutEvalCount?: number;
  readonly previousHoldoutScores?: readonly number[];
  readonly scriptFiles?: readonly string[];
  readonly provenanceSources?: readonly string[];
  /** Combined `docs/*.md` content (USAGE/FUNCTIONS/STRUCTURE) when the run has portal docs. */
  readonly docsMarkdown?: string;
}

export interface RollbackPrBodyInput {
  readonly skillName: string;
  readonly newVersion: string;
  readonly targetVersion: string;
  readonly historicalEvalSummary: SkillManifest["evalSummary"] | null;
}

function formatScore(value: number | null): string {
  return value === null ? "n/a" : value.toFixed(4);
}

function formatList(values: readonly string[] | undefined, emptyText: string): string {
  if (values === undefined || values.length === 0) {
    return emptyText;
  }
  return values.map((value) => `- \`${value}\``).join("\n");
}

/**
 * Builds the `publish` PR body: the `onlyGeneratedTests` warning is always first, followed by
 * the eval summary, script/provenance evidence, and the generated skill design document.
 */
export function formatPublishPrBody(input: PublishPrBodyInput): string {
  const { evalReport } = input;
  const sections: string[] = [];

  if (evalReport.onlyGeneratedTests) {
    sections.push(
      [
        "> [!WARNING]",
        "> **onlyGeneratedTests: true** — this skill's evaluation suite contains no user-written cases.",
        "> Reviewers should treat the scores below as an upper bound.",
      ].join("\n"),
    );
  }

  sections.push(
    [
      `# Publish \`${input.skillName}\` v${input.version}`,
      "",
      "## Evaluation summary",
      "",
      "| Metric | Value |",
      "| --- | --- |",
      `| score | ${formatScore(evalReport.score)} |`,
      `| triggerF1 | ${formatScore(evalReport.triggerF1)} |`,
      `| qualityWinRate | ${formatScore(evalReport.qualityWinRate)} |`,
      `| passed | ${String(evalReport.passed)} |`,
      `| onlyGeneratedTests | ${String(evalReport.onlyGeneratedTests)} |`,
      `| cases | ${evalReport.cases.length} |`,
      `| holdout evaluations | ${String(input.holdoutEvalCount ?? 0)} |`,
    ].join("\n"),
  );

  if (input.previousHoldoutScores !== undefined && input.previousHoldoutScores.length > 0) {
    sections.push(
      [
        "## Previous holdout scores",
        "",
        input.previousHoldoutScores.map((score) => `- ${score.toFixed(4)}`).join("\n"),
      ].join("\n"),
    );
  }

  sections.push(
    [
      "## Scripts",
      "",
      formatList(input.scriptFiles, "_none_"),
      "",
      "## Source provenance",
      "",
      formatList(input.provenanceSources, "_none recorded_"),
    ].join("\n"),
  );

  if (input.designDocMarkdown.trim().length > 0) {
    sections.push(["## Skill design", "", input.designDocMarkdown.trim()].join("\n"));
  }

  return `${sections.join("\n\n")}\n`;
}

/**
 * Builds the `rollback` PR body. The target version is wrapped in backticks (never interpreted
 * as Markdown) and the body states that existing copies must be re-synced manually.
 */
export function formatRollbackPrBody(input: RollbackPrBodyInput): string {
  const summary = input.historicalEvalSummary;

  return [
    `# Rollback \`${input.skillName}\` to v${input.targetVersion}`,
    "",
    `This PR rolls \`${input.skillName}\` back to \`${input.targetVersion}\` and publishes the result as v${input.newVersion}.`,
    "",
    "## Historical evaluation",
    "",
    summary === null
      ? "_No recorded evaluation for the target version._"
      : [
          "| Metric | Value |",
          "| --- | --- |",
          `| score | ${formatScore(summary.score)} |`,
          `| triggerF1 | ${formatScore(summary.triggerF1)} |`,
          `| qualityWinRate | ${formatScore(summary.qualityWinRate)} |`,
          `| passed | ${String(summary.passed)} |`,
        ].join("\n"),
    "",
    "## Before you merge",
    "",
    "- This command only updates the registry repository; it does not run evaluation again.",
    "- Projects that already copied `skills/" + input.skillName + "/` must update their local copy.",
    "- No Git tag is created automatically.",
    "",
  ].join("\n");
}
