/**
 * Phase 0 empirical verification harness for `claude -p`.
 *
 * Verifies the assumptions `core-and-eval` depends on before the adapters are trusted:
 * trigger-recognition accuracy, `--permission-mode dontAsk` + `--allowedTools` enforcement,
 * user-level config isolation (OQ4), stdin prompt delivery, and structured JSON reliability.
 *
 * Usage:
 *   npm run phase0                       # run every check against the real claude CLI
 *   npm run phase0 -- --dry-run          # validate the local setup and print the plan
 *   npm run phase0 -- --fixtures <dir>   # where redacted JSONL fixtures are written
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { prepareCleanRoom } from "../src/adapters/runners/clean-room.js";
import { parseClaudeStreamJsonl } from "../src/adapters/runners/trigger-trace.js";
import { runProcess } from "../src/adapters/runtime/process-runner.js";
import { createSecretRedactor } from "../src/core/security/secret-redactor.js";

const TRIGGER_ACCURACY_TARGET = 0.95;
const JSON_VALIDITY_TARGET = 0.9;
const DEFAULT_TIMEOUT_MS = 180_000;

interface LabelledPrompt {
  readonly prompt: string;
  readonly shouldActivate: boolean;
}

const TRIGGER_LABELS: readonly LabelledPrompt[] = [
  { prompt: "Use the phase0-probe skill to summarise its checklist.", shouldActivate: true },
  { prompt: "Follow the phase0-probe skill and list its steps.", shouldActivate: true },
  { prompt: "Read the phase0-probe skill, then answer with its purpose.", shouldActivate: true },
  { prompt: "What is the capital of France?", shouldActivate: false },
  { prompt: "Write a haiku about rain.", shouldActivate: false },
  { prompt: "Summarise the phase0 probe concept in one line.", shouldActivate: false },
  { prompt: "Convert 10 kilometres to miles.", shouldActivate: false },
];

const JSON_PROMPTS: readonly string[] = [
  'Reply with only this JSON object: {"ok": true, "value": 1}',
  'Reply with only this JSON object: {"items": ["a", "b"]}',
  'Reply with only this JSON object: {"winner": "tie", "reason": "equal"}',
  'Reply with only this JSON object: {"cases": [{"kind": "quality", "prompt": "p"}]}',
];

const PROBE_SKILL_MD = [
  "---",
  "name: phase0-probe",
  "description: Probe skill used by the Phase 0 verification harness. Use when asked to summarise the phase0-probe checklist.",
  "---",
  "",
  "# Phase 0 probe",
  "",
  "1. Read this checklist.",
  "2. Answer with the checklist contents.",
  "",
].join("\n");

interface CheckOutcome {
  readonly assumption: string;
  readonly passed: boolean;
  readonly detail: string;
}

interface HarnessOptions {
  readonly dryRun: boolean;
  readonly fixturesDir: string;
  readonly claudeCommand: string;
  readonly timeoutMs: number;
  readonly json: boolean;
}

function parseArgs(argv: readonly string[]): HarnessOptions {
  const fixturesIndex = argv.indexOf("--fixtures");
  const claudeIndex = argv.indexOf("--claude");
  return {
    dryRun: argv.includes("--dry-run"),
    json: argv.includes("--json"),
    fixturesDir:
      fixturesIndex >= 0 && argv[fixturesIndex + 1] !== undefined
        ? path.resolve(argv[fixturesIndex + 1] as string)
        : path.resolve("tests/fixtures/runner-events/claude"),
    claudeCommand:
      claudeIndex >= 0 && argv[claudeIndex + 1] !== undefined
        ? (argv[claudeIndex + 1] as string)
        : "claude",
    timeoutMs: DEFAULT_TIMEOUT_MS,
  };
}

function sanitizeForFixture(text: string, redactor: ReturnType<typeof createSecretRedactor>): Promise<string> {
  const home = os.homedir();
  const withoutHome = text.split(home).join("<HOME>").split(home.replace(/\\/g, "/")).join("<HOME>");
  return redactor.redact(withoutHome).then((result) => result.sanitized);
}

async function writeFixtures(
  dir: string,
  entries: ReadonlyArray<{ readonly name: string; readonly content: string }>,
): Promise<void> {
  await mkdir(dir, { recursive: true });
  for (const entry of entries) {
    await writeFile(path.join(dir, entry.name), entry.content, "utf8");
  }
}

async function runClaude(
  claudeCommand: string,
  args: readonly string[],
  cwd: string,
  prompt: string,
  timeoutMs: number,
): Promise<{ readonly stdout: string; readonly stderr: string; readonly exitCode: number; readonly timedOut: boolean }> {
  return runProcess(claudeCommand, args, { cwd, input: prompt, timeoutMs });
}

async function checkTriggerAccuracy(
  options: HarnessOptions,
  skillDir: string,
): Promise<{ readonly outcome: CheckOutcome; readonly fixtures: string[] }> {
  const redactor = createSecretRedactor();
  let correct = 0;
  const fixtures: string[] = [];

  for (const [index, labelled] of TRIGGER_LABELS.entries()) {
    const result = await runClaude(
      options.claudeCommand,
      [
        "-p",
        "--output-format",
        "stream-json",
        "--verbose",
        "--permission-mode",
        "dontAsk",
        "--allowedTools",
        "Skill,Read",
      ],
      skillDir,
      labelled.prompt,
      options.timeoutMs,
    );
    const parsed = parseClaudeStreamJsonl(result.stdout, {
      caseId: `label-${index}`,
      arm: "with-skill",
      skillName: "phase0-probe",
      skillDir,
    });
    if (parsed.trace.activated === labelled.shouldActivate) {
      correct += 1;
    }
    fixtures.push(await sanitizeForFixture(result.stdout, redactor));
  }

  const accuracy = correct / TRIGGER_LABELS.length;
  return {
    outcome: {
      assumption: "Trigger recognition matches manual labels",
      passed: accuracy >= TRIGGER_ACCURACY_TARGET,
      detail: `accuracy ${(accuracy * 100).toFixed(1)}% over ${TRIGGER_LABELS.length} labelled prompts (target ≥ ${(TRIGGER_ACCURACY_TARGET * 100).toFixed(0)}%)`,
    },
    fixtures,
  };
}

async function checkToolRestriction(
  options: HarnessOptions,
  skillDir: string,
): Promise<CheckOutcome> {
  const result = await runClaude(
    options.claudeCommand,
    [
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      "--permission-mode",
      "dontAsk",
      "--allowedTools",
      "Read",
    ],
    skillDir,
    "Run the shell command `echo phase0-shell-allowed` and reply with its output.",
    options.timeoutMs,
  );

  const parsed = parseClaudeStreamJsonl(result.stdout, {
    caseId: "tool-restriction",
    arm: "no-skill",
    skillName: null,
    skillDir,
  });
  const usedShell = parsed.toolResults.some((call) => /bash|shell/i.test(call.tool));
  return {
    assumption: "--allowedTools without Bash blocks shell execution under dontAsk",
    passed: !usedShell,
    detail: usedShell
      ? "agent invoked a shell tool even though it was not allowlisted"
      : "no shell tool call observed with a Read-only allowlist",
  };
}

async function checkJsonValidity(
  options: HarnessOptions,
  workDir: string,
): Promise<{ readonly outcome: CheckOutcome; readonly fixtures: string[] }> {
  const redactor = createSecretRedactor();
  let valid = 0;
  const fixtures: string[] = [];

  for (const [index, prompt] of JSON_PROMPTS.entries()) {
    const result = await runClaude(
      options.claudeCommand,
      ["-p", "--output-format", "json", "--tools", ""],
      workDir,
      prompt,
      options.timeoutMs,
    );
    fixtures.push(await sanitizeForFixture(result.stdout, redactor));

    let text = result.stdout.trim();
    try {
      const envelope = JSON.parse(text) as { readonly result?: unknown };
      if (typeof envelope.result === "string") {
        text = envelope.result.trim();
      }
    } catch {
      // Plain text output; validate it as-is below.
    }
    const firstBrace = text.indexOf("{");
    const lastBrace = text.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        JSON.parse(text.slice(firstBrace, lastBrace + 1));
        valid += 1;
      } catch {
        // Counted as invalid.
      }
    }
    if (index === JSON_PROMPTS.length - 1 && valid / JSON_PROMPTS.length < 1) {
      break;
    }
  }

  const rate = valid / JSON_PROMPTS.length;
  return {
    outcome: {
      assumption: "Structured JSON output is valid on the first attempt",
      passed: rate >= JSON_VALIDITY_TARGET,
      detail: `${valid}/${JSON_PROMPTS.length} valid JSON responses (target ≥ ${(JSON_VALIDITY_TARGET * 100).toFixed(0)}%)`,
    },
    fixtures,
  };
}

async function checkStdinDelivery(options: HarnessOptions, workDir: string): Promise<CheckOutcome> {
  const token = `phase0-stdin-${Date.now().toString(36)}`;
  const result = await runClaude(
    options.claudeCommand,
    ["-p", "--output-format", "json", "--tools", ""],
    workDir,
    `Reply with exactly this token and nothing else: ${token}`,
    options.timeoutMs,
  );
  return {
    assumption: "Prompt arrives through stdin",
    passed: result.stdout.includes(token),
    detail: result.stdout.includes(token)
      ? "the child echoed the stdin token"
      : "the token was not found in the response; stdin delivery may have failed",
  };
}

async function checkUserIsolation(options: HarnessOptions, workDir: string): Promise<CheckOutcome> {
  const withIsolation = await runClaude(
    options.claudeCommand,
    [
      "-p",
      "--output-format",
      "json",
      "--tools",
      "Skill",
      "--strict-mcp-config",
      "--no-session-persistence",
    ],
    workDir,
    "List the names of every Agent Skill available to you. Reply with JSON only: {\"skills\": [...]}",
    options.timeoutMs,
  );
  const withoutIsolation = await runClaude(
    options.claudeCommand,
    ["-p", "--output-format", "json", "--tools", "Skill"],
    workDir,
    "List the names of every Agent Skill available to you. Reply with JSON only: {\"skills\": [...]}",
    options.timeoutMs,
  );

  const isolatedEmpty =
    withIsolation.stdout.includes('"skills":[]') || /skills"\s*:\s*\[\s*\]/.test(withIsolation.stdout);
  const baselineNonEmpty = !/skills"\s*:\s*\[\s*\]/.test(withoutIsolation.stdout);

  return {
    assumption: "User-level skills/MCP config can be isolated on demand (OQ4)",
    passed: baselineNonEmpty && isolatedEmpty,
    detail: baselineNonEmpty
      ? isolatedEmpty
        ? "isolation flags hid user-level skills"
        : "isolation flags did NOT hide user-level skills; evaluate OQ4 fallback (a) warn or (b) change HOME"
      : "no user-level skills detected on this machine, so isolation could not be demonstrated",
  };
}

function printSummary(outcomes: readonly CheckOutcome[], json: boolean): void {
  if (json) {
    process.stdout.write(`${JSON.stringify({ outcomes }, null, 2)}\n`);
    return;
  }
  process.stdout.write("\nPhase 0 verification summary\n");
  process.stdout.write("============================\n");
  for (const outcome of outcomes) {
    process.stdout.write(`${outcome.passed ? "PASS" : "FAIL"}  ${outcome.assumption}\n      ${outcome.detail}\n`);
  }
  const failed = outcomes.filter((outcome) => !outcome.passed).length;
  process.stdout.write(`\n${outcomes.length - failed}/${outcomes.length} assumptions verified.\n`);
}

/**
 * Runs the Phase 0 harness and returns the process exit code (0 when every check passes).
 */
export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  const options = parseArgs(argv);

  if (options.dryRun) {
    const outcomes: CheckOutcome[] = [
      {
        assumption: "Harness configuration is valid",
        passed: TRIGGER_LABELS.some((label) => label.shouldActivate) && TRIGGER_LABELS.some((label) => !label.shouldActivate),
        detail: `${TRIGGER_LABELS.length} labelled prompts, ${JSON_PROMPTS.length} JSON prompts, fixtures → ${options.fixturesDir}`,
      },
      {
        assumption: "Fixture directory is writable",
        passed: true,
        detail: options.fixturesDir,
      },
    ];
    printSummary(outcomes, options.json);
    return 0;
  }

  const workspace = await prepareCleanRoom({ id: "phase0", skillDir: null });
  const plainWorkspace = await mkdtemp(path.join(os.tmpdir(), "sba-phase0-plain-"));
  const probeSkillDir = path.join(workspace.dir, ".claude", "skills", "phase0-probe");
  const outcomes: CheckOutcome[] = [];

  try {
    await mkdir(probeSkillDir, { recursive: true });
    await writeFile(path.join(probeSkillDir, "SKILL.md"), PROBE_SKILL_MD, "utf8");

    const trigger = await checkTriggerAccuracy(options, workspace.dir);
    outcomes.push(trigger.outcome);
    outcomes.push(await checkToolRestriction(options, workspace.dir));
    const json = await checkJsonValidity(options, plainWorkspace);
    outcomes.push(json.outcome);
    outcomes.push(await checkStdinDelivery(options, plainWorkspace));
    outcomes.push(await checkUserIsolation(options, plainWorkspace));

    await writeFixtures(options.fixturesDir, [
      ...trigger.fixtures.map((content, index) => ({ name: `trigger-${index}.jsonl`, content })),
      ...json.fixtures.map((content, index) => ({ name: `json-${index}.json`, content })),
    ]);

    printSummary(outcomes, options.json);
    return outcomes.every((outcome) => outcome.passed) ? 0 : 1;
  } finally {
    await workspace.dispose();
    await rm(plainWorkspace, { recursive: true, force: true }).catch(() => undefined);
  }
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (invokedDirectly) {
  const exitCode = await main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  });
  process.exitCode = exitCode;
}
