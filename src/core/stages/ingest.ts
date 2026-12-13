import path from "node:path";
import type { SkillBuilderConfig } from "../config/schema.js";
import { createError, isSkillBuilderError } from "../errors.js";
import type { StateStore } from "../pipeline/state-store.js";
import type { SourceConnector } from "../ports/interfaces.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  NormalizedSourceBundleSchema,
  type DroppedSourceItem,
  type NormalizedSourceBundle,
  type NormalizedSourceItem,
} from "../schemas/artifacts.js";
import type { SecretRedactor } from "../security/secret-redactor.js";
import { budgetSources } from "../utils/chunker.js";

const SOURCES_DIR_NAME = "01-sources";
const BUNDLE_FILE_NAME = "01-sources.bundle.json";

export interface IngestStageInput {
  readonly runId: string;
  readonly sources: readonly string[];
  readonly config: SkillBuilderConfig;
}

export interface IngestStageDeps {
  readonly connectors: readonly SourceConnector[];
  readonly redactor: SecretRedactor;
  readonly stateStore: StateStore;
}

/** Filesystem-safe file name for a normalized source id. */
export function toSourceFileName(id: string): string {
  const cleaned = id
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[-.]+/, "")
    .slice(0, 80);
  const base = cleaned.length > 0 ? cleaned : "source";
  return base.toLowerCase().endsWith(".md") ? base : `${base}.md`;
}

/**
 * Orchestrates source ingestion: picks a connector per URI, redacts secrets, applies the
 * token budget, then persists `01-sources/*.md` and `01-sources.bundle.json` atomically.
 */
export async function runIngestStage(
  input: IngestStageInput,
  deps: IngestStageDeps,
): Promise<NormalizedSourceBundle> {
  if (input.sources.length === 0) {
    throw createError("CONFIG_INVALID", "At least one --source URI is required", {
      configKey: "sources",
    });
  }

  await deps.stateStore.updateManifest(input.runId, {
    state: "RUNNING",
    currentStage: "ingest",
    reason: null,
  });

  const collected: NormalizedSourceItem[] = [];
  const dropped: DroppedSourceItem[] = [];

  for (const uri of input.sources) {
    const connector = deps.connectors.find((candidate) => candidate.canHandle(uri));
    if (connector === undefined) {
      throw createError("CONFIG_INVALID", `No source connector can handle "${uri}"`, {
        configKey: "sources",
        context: { uri, availableConnectors: deps.connectors.length },
      });
    }

    let result;
    try {
      result = await connector.ingest(uri, {
        maxInputTokens: input.config.ingest.maxTokensPerSource,
      });
    } catch (error) {
      if (isSkillBuilderError(error)) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      throw createError("INFRA_ERROR", `Failed to ingest source "${uri}": ${message}`, {
        cause: error,
        context: { uri },
      });
    }

    dropped.push(...result.droppedItems);

    for (const item of result.items) {
      const redacted = await deps.redactor.redact(item.markdown);
      collected.push({
        ...item,
        markdown: redacted.sanitized,
        tokenCount: redacted.sanitized.length === 0 ? 0 : item.tokenCount,
        redactedCount: item.redactedCount + redacted.redactedCount,
      });
    }
  }

  const budgeted = budgetSources(collected, dropped, {
    maxTokensPerSource: input.config.ingest.maxTokensPerSource,
    maxTotalTokens: input.config.ingest.maxTotalTokens,
  });

  if (budgeted.items.length === 0) {
    throw createError(
      "VALIDATION_ERROR",
      "All sources were dropped while applying the context budget; narrow --source instead of raising the limit",
      {
        context: { droppedItems: budgeted.droppedItems },
      },
    );
  }

  const bundle: NormalizedSourceBundle = {
    schema_version: ARTIFACT_SCHEMA_VERSION,
    items: [...budgeted.items],
    droppedItems: [...budgeted.droppedItems],
  };

  const usedNames = new Set<string>();
  for (const item of bundle.items) {
    let fileName = toSourceFileName(item.id);
    if (usedNames.has(fileName)) {
      fileName = toSourceFileName(`${item.id}-${usedNames.size}`);
    }
    usedNames.add(fileName);
    await deps.stateStore.writeArtifactText(
      input.runId,
      path.posix.join(SOURCES_DIR_NAME, fileName),
      item.markdown,
    );
  }

  await deps.stateStore.writeArtifactJson(
    input.runId,
    BUNDLE_FILE_NAME,
    NormalizedSourceBundleSchema,
    bundle,
  );

  await deps.stateStore.updateManifest(input.runId, { currentStage: "ingest" });

  return bundle;
}
