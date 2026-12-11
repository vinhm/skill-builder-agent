import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import type { SkillBuilderConfig } from "../config/schema.js";
import { createError, isSkillBuilderError } from "../errors.js";
import type { BudgetTracker } from "../pipeline/budget-tracker.js";
import type { StateStore } from "../pipeline/state-store.js";
import type { LlmGenerateOptions, LlmProvider } from "../ports/interfaces.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  EvalSuiteSchema,
  NormalizedSourceBundleSchema,
  type EvalCase,
  type EvalCaseKind,
  type EvalSuite,
} from "../schemas/artifacts.js";
import { TestGenOutputSchema, type TestGenCase } from "../schemas/llm-outputs.js";
import { createPrng, shuffleWithSeed } from "../utils/prng.js";

const SOURCES_DIR_NAME = "01-sources";
const SANITIZED_BUNDLE_FILE_NAME = "01-sources.sanitized.json";
const SKILL_COPY_DIR_NAME = "skill";
const EVAL_SUITE_FILE_NAME = "04-eval.suite.yaml";
const BINARY_PROBE_BYTES = 8192;
const STRICT_UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

const CASE_KINDS: readonly EvalCaseKind[] = [
  "trigger-positive",
  "trigger-negative",
  "quality",
] as const;

const KIND_ID_PREFIX: Readonly<Record<EvalCaseKind, string>> = {
  "trigger-positive": "pos",
  "trigger-negative": "neg",
  quality: "qual",
};

/**
 * Execution inputs for the `test-gen` pipeline stage.
 */
export interface TestGenInput {
  readonly runId: string;
  readonly kind: "build" | "eval";
  readonly config: SkillBuilderConfig;
  readonly seed: number;
  readonly userCases?: readonly EvalCase[];
}

/**
 * Hexagonal dependencies injected into `runTestGenStage`.
 */
export interface TestGenDeps {
  readonly stateStore: StateStore;
  readonly llm: LlmProvider;
  readonly budget: BudgetTracker;
}

/**
 * Parameters for deterministic stratified splitting of generated and user evaluation cases.
 */
export interface SplitSuiteCasesOptions {
  readonly generatedCases: readonly TestGenCase[];
  readonly userCases?: readonly EvalCase[];
  readonly seed: number;
  readonly holdoutRatio: number;
  readonly splitSets?: boolean;
}

interface TextDocument {
  readonly label: string;
  readonly content: string;
}

function getErrnoCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { readonly code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

function toPosixRelative(rootDir: string, fullPath: string): string {
  return path.relative(rootDir, fullPath).split(path.sep).join("/");
}

function decodeUtf8IfText(buffer: Buffer): string | null {
  if (buffer.length === 0) {
    return null;
  }
  const sample = buffer.subarray(0, Math.min(buffer.length, BINARY_PROBE_BYTES));
  if (sample.includes(0)) {
    return null;
  }
  try {
    return STRICT_UTF8_DECODER.decode(buffer);
  } catch {
    return null;
  }
}

async function collectFilesSorted(dirPath: string): Promise<string[]> {
  const entries = await readdir(dirPath, { withFileTypes: true });
  const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const results: string[] = [];

  for (const entry of sorted) {
    if (entry.name === ".git" || entry.isSymbolicLink()) {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectFilesSorted(fullPath)));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }

  return results;
}

function formatSourceDocuments(docs: readonly TextDocument[]): string {
  return docs
    .map((doc) => `## Source: ${doc.label}\n\n${doc.content.trim()}`)
    .join("\n\n---\n\n");
}

async function readMarkdownSourcesDir(sourcesDir: string): Promise<TextDocument[]> {
  let dirStat;
  try {
    dirStat = await stat(sourcesDir);
  } catch (error) {
    if (getErrnoCode(error) === "ENOENT") {
      return [];
    }
    throw createError("INFRA_ERROR", `Failed to inspect sources directory: ${sourcesDir}`, {
      filePath: sourcesDir,
      cause: error,
    });
  }

  if (!dirStat.isDirectory()) {
    throw createError("SCHEMA_MISMATCH", `Expected directory at ${sourcesDir}`, {
      filePath: sourcesDir,
    });
  }

  const allFiles = await collectFilesSorted(sourcesDir);
  const mdFiles = allFiles.filter((filePath) => path.extname(filePath).toLowerCase() === ".md");
  const docs: TextDocument[] = [];

  for (const filePath of mdFiles) {
    const content = await readFile(filePath, "utf8");
    if (/\S/.test(content)) {
      docs.push({
        label: toPosixRelative(sourcesDir, filePath),
        content,
      });
    }
  }

  return docs;
}

async function readBuildSources(stateStore: StateStore, runId: string): Promise<string> {
  const runDir = stateStore.getRunDir(runId);
  const sourcesDir = path.join(runDir, SOURCES_DIR_NAME);
  const markdownDocs = await readMarkdownSourcesDir(sourcesDir);
  if (markdownDocs.length > 0) {
    return formatSourceDocuments(markdownDocs);
  }

  const bundlePath = path.join(runDir, SANITIZED_BUNDLE_FILE_NAME);
  let bundleStatExists = true;
  try {
    await stat(bundlePath);
  } catch (error) {
    if (getErrnoCode(error) === "ENOENT") {
      bundleStatExists = false;
    } else {
      throw createError("INFRA_ERROR", `Failed to inspect sanitized bundle: ${bundlePath}`, {
        filePath: bundlePath,
        cause: error,
      });
    }
  }

  if (bundleStatExists) {
    const bundle = await stateStore.readArtifactJson(
      runId,
      SANITIZED_BUNDLE_FILE_NAME,
      NormalizedSourceBundleSchema,
    );
    const docs: TextDocument[] = bundle.items
      .filter((item) => /\S/.test(item.markdown))
      .map((item) => ({
        label: `${item.title} (${item.uri})`,
        content: item.markdown,
      }));
    if (docs.length > 0) {
      return formatSourceDocuments(docs);
    }
  }

  throw createError(
    "SCHEMA_MISMATCH",
    `Missing sanitized raw sources for build test-gen (expected ${SOURCES_DIR_NAME}/*.md or ${SANITIZED_BUNDLE_FILE_NAME})`,
    { filePath: sourcesDir },
  );
}

async function readEvalSkillCopy(stateStore: StateStore, runId: string): Promise<string> {
  const runDir = stateStore.getRunDir(runId);
  const skillDir = path.join(runDir, SKILL_COPY_DIR_NAME);

  let dirStat;
  try {
    dirStat = await stat(skillDir);
  } catch (error) {
    throw createError(
      "SCHEMA_MISMATCH",
      `Missing run-scoped skill copy directory at ${skillDir}`,
      { filePath: skillDir, cause: error },
    );
  }

  if (!dirStat.isDirectory()) {
    throw createError(
      "SCHEMA_MISMATCH",
      `Run-scoped skill copy path is not a directory: ${skillDir}`,
      { filePath: skillDir },
    );
  }

  const files = await collectFilesSorted(skillDir);
  const docs: TextDocument[] = [];
  for (const filePath of files) {
    const buffer = await readFile(filePath);
    const text = decodeUtf8IfText(buffer);
    if (text !== null && /\S/.test(text)) {
      docs.push({
        label: toPosixRelative(skillDir, filePath),
        content: text,
      });
    }
  }

  if (docs.length === 0) {
    throw createError(
      "SCHEMA_MISMATCH",
      `Run-scoped skill copy directory contains no readable text files: ${skillDir}`,
      { filePath: skillDir },
    );
  }

  docs.sort((a, b) => {
    if (a.label === "SKILL.md" && b.label !== "SKILL.md") {
      return -1;
    }
    if (b.label === "SKILL.md" && a.label !== "SKILL.md") {
      return 1;
    }
    return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
  });

  return formatSourceDocuments(docs);
}

function buildEvalCase(
  id: string,
  set: "optimization" | "holdout",
  origin: "generated" | "user",
  raw: TestGenCase,
): EvalCase {
  if (raw.kind === "quality") {
    return {
      id,
      set,
      kind: "quality",
      prompt: raw.prompt,
      rubric: raw.rubric,
      origin,
    };
  }
  return raw.rubric !== undefined
    ? {
        id,
        set,
        kind: raw.kind,
        prompt: raw.prompt,
        rubric: raw.rubric,
        origin,
      }
    : {
        id,
        set,
        kind: raw.kind,
        prompt: raw.prompt,
        origin,
      };
}

function normalizeUserCases(userCases: readonly EvalCase[]): EvalCase[] {
  const seenIds = new Set<string>();
  return userCases.map((item) => {
    if (seenIds.has(item.id)) {
      throw createError("VALIDATION_ERROR", `Duplicate user test case ID: "${item.id}"`, {
        context: { caseId: item.id },
      });
    }
    seenIds.add(item.id);
    // Anti-overfit rule: every user-supplied case must reside in the holdout set.
    return buildEvalCase(item.id, "holdout", "user", item);
  });
}

function allocateGeneratedId(
  kind: EvalCaseKind,
  counters: Record<EvalCaseKind, number>,
  usedIds: Set<string>,
): string {
  const prefix = KIND_ID_PREFIX[kind];
  let nextNum = counters[kind] + 1;
  while (true) {
    const candidate = `${prefix}-${String(nextNum).padStart(2, "0")}`;
    if (!usedIds.has(candidate)) {
      counters[kind] = nextNum;
      usedIds.add(candidate);
      return candidate;
    }
    nextNum += 1;
  }
}

function computeHoldoutCount(groupSize: number, holdoutRatio: number): number {
  if (groupSize <= 0) {
    return 0;
  }
  if (groupSize === 1) {
    return 1;
  }
  const raw = Math.max(1, Math.floor(groupSize * holdoutRatio));
  return Math.min(groupSize - 1, raw);
}

/**
 * Splits generated evaluation cases into stratified `optimization` and `holdout` sets
 * using a seeded PRNG (`~10/22` skewed toward holdout by default), guaranteeing at least
 * one case per category in each split when `count >= 2` and forcing all `origin: "user"`
 * cases into `holdout`.
 */
export function splitSuiteCases(options: SplitSuiteCasesOptions): EvalCase[] {
  if (!Number.isInteger(options.seed)) {
    throw createError("VALIDATION_ERROR", `Seed must be an integer, received: ${String(options.seed)}`, {
      context: { seed: options.seed },
    });
  }

  if (
    !Number.isFinite(options.holdoutRatio) ||
    options.holdoutRatio <= 0 ||
    options.holdoutRatio >= 1
  ) {
    throw createError(
      "CONFIG_INVALID",
      `eval.holdoutRatio must be strictly between 0 and 1, received: ${String(options.holdoutRatio)}`,
      {
        configKey: "eval.holdoutRatio",
        context: { holdoutRatio: options.holdoutRatio },
      },
    );
  }

  const splitSets = options.splitSets ?? true;
  const normalizedUsers = normalizeUserCases(options.userCases ?? []);
  const usedIds = new Set<string>(normalizedUsers.map((c) => c.id));
  const counters: Record<EvalCaseKind, number> = {
    "trigger-positive": 0,
    "trigger-negative": 0,
    quality: 0,
  };

  const taggedGenerated = options.generatedCases.map((rawCase) => ({
    id: allocateGeneratedId(rawCase.kind, counters, usedIds),
    rawCase,
  }));

  const optimizationCases: EvalCase[] = [];
  const holdoutCases: EvalCase[] = [];

  if (!splitSets) {
    for (const entry of taggedGenerated) {
      holdoutCases.push(buildEvalCase(entry.id, "holdout", "generated", entry.rawCase));
    }
  } else {
    const rng = createPrng(options.seed);
    for (const kind of CASE_KINDS) {
      const group = taggedGenerated.filter((entry) => entry.rawCase.kind === kind);
      if (group.length === 0) {
        continue;
      }

      const shuffled = shuffleWithSeed(group, rng);
      const holdoutCount = computeHoldoutCount(shuffled.length, options.holdoutRatio);

      shuffled.forEach((entry, index) => {
        if (index < holdoutCount) {
          holdoutCases.push(buildEvalCase(entry.id, "holdout", "generated", entry.rawCase));
        } else {
          optimizationCases.push(
            buildEvalCase(entry.id, "optimization", "generated", entry.rawCase),
          );
        }
      });
    }
  }

  holdoutCases.push(...normalizedUsers);
  return [...optimizationCases, ...holdoutCases];
}

function assertAllCategoriesPresent(cases: readonly TestGenCase[]): void {
  const present = new Set<EvalCaseKind>(cases.map((c) => c.kind));
  const missing = CASE_KINDS.filter((kind) => !present.has(kind));
  if (missing.length > 0) {
    throw createError(
      "SCHEMA_MISMATCH",
      `Generated test suite is missing required category/categories: ${missing.join(", ")}`,
      { context: { missingCategories: missing } },
    );
  }
}

/**
 * Executes the `test-gen` stage: reads sanitized raw sources (`build`) or the run-scoped
 * skill copy (`eval`), reserves & records LLM budget via `BudgetTracker`, generates all three
 * case categories via `LlmProvider`, performs seeded anti-overfit splitting, and atomically
 * persists `04-eval.suite.yaml` via `StateStore`.
 */
export async function runTestGenStage(
  input: TestGenInput,
  deps: TestGenDeps,
): Promise<EvalSuite> {
  if (input.kind !== "build" && input.kind !== "eval") {
    throw createError("VALIDATION_ERROR", `Unsupported run kind for test-gen: ${String(input.kind)}`, {
      context: { kind: input.kind },
    });
  }

  if (!Number.isInteger(input.seed)) {
    throw createError("VALIDATION_ERROR", `Seed must be an integer, received: ${String(input.seed)}`, {
      context: { seed: input.seed },
    });
  }

  const sourcesText =
    input.kind === "build"
      ? await readBuildSources(deps.stateStore, input.runId)
      : await readEvalSkillCopy(deps.stateStore, input.runId);

  deps.budget.reserve("llm");
  const startedAt = Date.now();

  const llmOpts: LlmGenerateOptions =
    input.config.runner.model !== null
      ? {
          model: input.config.runner.model,
          timeoutMs: input.config.execution.timeoutMs,
        }
      : {
          timeoutMs: input.config.execution.timeoutMs,
        };

  let llmResult;
  try {
    llmResult = await deps.llm.generateStructured(
      "test-gen",
      {
        positiveCount: String(input.config.eval.positiveCases),
        negativeCount: String(input.config.eval.negativeCases),
        qualityCount: String(input.config.eval.qualityCases),
        sources: sourcesText,
      },
      TestGenOutputSchema,
      llmOpts,
    );
  } catch (error) {
    if (isSkillBuilderError(error)) {
      throw error;
    }
    const message = error instanceof Error ? error.message : String(error);
    throw createError("INFRA_ERROR", `test-gen LLM generation failed: ${message}`, {
      cause: error,
    });
  }

  const durationMs = Math.max(0, Date.now() - startedAt);
  await deps.budget.record("llm", llmResult.usage, durationMs);

  const parsedOutput = TestGenOutputSchema.safeParse(llmResult.data);
  if (!parsedOutput.success) {
    throw createError(
      "SCHEMA_MISMATCH",
      `Invalid test-gen LLM output: ${parsedOutput.error.message}`,
      { context: { issues: parsedOutput.error.issues } },
    );
  }

  assertAllCategoriesPresent(parsedOutput.data.cases);

  const cases = splitSuiteCases({
    generatedCases: parsedOutput.data.cases,
    ...(input.userCases !== undefined ? { userCases: input.userCases } : {}),
    seed: input.seed,
    holdoutRatio: input.config.eval.holdoutRatio,
    splitSets: input.kind === "build",
  });

  const candidateSuite: EvalSuite = {
    schema_version: ARTIFACT_SCHEMA_VERSION,
    seed: input.seed,
    cases,
  };

  const validatedSuite = EvalSuiteSchema.safeParse(candidateSuite);
  if (!validatedSuite.success) {
    throw createError(
      "SCHEMA_MISMATCH",
      `Invalid EvalSuite output: ${validatedSuite.error.message}`,
      { context: { issues: validatedSuite.error.issues } },
    );
  }

  const yamlContent = stringifyYaml(validatedSuite.data);
  await deps.stateStore.writeArtifactText(input.runId, EVAL_SUITE_FILE_NAME, yamlContent);

  return validatedSuite.data;
}
