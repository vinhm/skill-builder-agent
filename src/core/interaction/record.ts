import { createError } from "../errors.js";
import type { StateStore } from "../pipeline/state-store.js";
import type { SecretRedactor } from "../security/secret-redactor.js";
import {
  INTERACTION_SCHEMA_VERSION,
  InteractionRecordSchema,
  type ConfirmationKind,
  type InteractionChange,
  type InteractionDecisions,
  type InteractionPlan,
  type InteractionPostRun,
  type InteractionRecord,
  type PostRunDecision,
} from "./types.js";

const INTERACTION_FILE = "interaction.json";

type Redactor = Pick<SecretRedactor, "redact">;

/**
 * Reads and writes `runs/<run-id>/interaction.json`. Every string is redacted before it is
 * persisted, and each mutation re-reads the file so `decide` can run while a build is paused.
 */
export class InteractionStore {
  private readonly stateStore: StateStore;
  private readonly runId: string;
  private readonly redactor: Redactor | null;

  constructor(stateStore: StateStore, runId: string, redactor: Redactor | null = null) {
    this.stateStore = stateStore;
    this.runId = runId;
    this.redactor = redactor;
  }

  /** Run this record belongs to (used when emitting pipeline events). */
  get runIdValue(): string {
    return this.runId;
  }

  async read(): Promise<InteractionRecord | null> {
    let raw: string;
    try {
      raw = await this.stateStore.readArtifactText(this.runId, INTERACTION_FILE);
    } catch {
      return null;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
    const validated = InteractionRecordSchema.safeParse(parsed);
    return validated.success ? validated.data : null;
  }

  /** Seeds (or re-seeds) request/plan/decisions while preserving existing confirmations. */
  async initialize(seed: {
    readonly request: InteractionRecord["request"];
    readonly plan: InteractionPlan | null;
    readonly decisions: InteractionDecisions | null;
    readonly changes: readonly InteractionChange[];
  }): Promise<InteractionRecord> {
    const existing = await this.read();
    const now = new Date().toISOString();

    const record: InteractionRecord = {
      schema_version: INTERACTION_SCHEMA_VERSION,
      runId: this.runId,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      request: seed.request ?? existing?.request ?? null,
      plan: seed.plan ?? existing?.plan ?? null,
      decisions: seed.decisions ?? existing?.decisions ?? null,
      changes: [...(existing?.changes ?? []), ...seed.changes],
      confirmations: existing?.confirmations ?? [],
      postRun: existing?.postRun ?? null,
    };

    return this.persist(record);
  }

  async appendConfirmation(entry: {
    readonly kind: ConfirmationKind;
    readonly approved: boolean | null;
    readonly note?: string | null;
  }): Promise<InteractionRecord> {
    const existing = await this.read();
    if (existing === null) {
      throw createError(
        "VALIDATION_ERROR",
        `No interaction record for run "${this.runId}"; run build/eval/resume first`,
        { context: { runId: this.runId } },
      );
    }

    const record: InteractionRecord = {
      ...existing,
      updatedAt: new Date().toISOString(),
      confirmations: [
        ...existing.confirmations,
        {
          at: new Date().toISOString(),
          kind: entry.kind,
          approved: entry.approved,
          note: entry.note ?? null,
        },
      ],
    };
    return this.persist(record);
  }

  async setPostRun(entry: {
    readonly decision: PostRunDecision;
    readonly note?: string | null;
    readonly actor?: string;
  }): Promise<InteractionRecord> {
    const existing = await this.read();
    if (existing === null) {
      throw createError(
        "VALIDATION_ERROR",
        `No interaction record for run "${this.runId}"; run build/eval/resume first`,
        { context: { runId: this.runId } },
      );
    }

    const postRun: InteractionPostRun = {
      decision: entry.decision,
      note: entry.note ?? null,
      actor: entry.actor ?? "claude-code",
      at: new Date().toISOString(),
    };

    const record: InteractionRecord = {
      ...existing,
      updatedAt: postRun.at,
      postRun,
      confirmations: [
        ...existing.confirmations,
        { at: postRun.at, kind: "post-run", approved: entry.decision !== "reject", note: postRun.note },
      ],
    };
    return this.persist(record);
  }

  private async persist(record: InteractionRecord): Promise<InteractionRecord> {
    const redacted = await this.redactRecord(record);
    await this.stateStore.writeArtifactJson(
      this.runId,
      INTERACTION_FILE,
      InteractionRecordSchema,
      redacted,
    );
    return redacted;
  }

  private async redactRecord(record: InteractionRecord): Promise<InteractionRecord> {
    if (this.redactor === null) {
      return record;
    }

    const clean = async (value: string): Promise<string> =>
      (await this.redactor?.redact(value))?.sanitized ?? value;

    return {
      ...record,
      request:
        record.request === null
          ? null
          : { ...record.request, text: await clean(record.request.text) },
      changes: await Promise.all(
        record.changes.map(async (change) => ({
          ...change,
          ...(change.note !== undefined ? { note: await clean(change.note) } : {}),
        })),
      ),
      confirmations: await Promise.all(
        record.confirmations.map(async (entry) => ({
          ...entry,
          note: entry.note === null ? null : await clean(entry.note),
        })),
      ),
      postRun:
        record.postRun === null
          ? null
          : {
              ...record.postRun,
              note: record.postRun.note === null ? null : await clean(record.postRun.note),
            },
    };
  }
}
