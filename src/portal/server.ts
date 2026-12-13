import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { timingSafeEqual } from "node:crypto";
import { isSkillBuilderError } from "../core/errors.js";
import type { PipelineEvent } from "../core/ports/interfaces.js";
import type {
  InteractionPlan,
  PostRunDecision,
} from "../core/interaction/types.js";
import type { PortalMetadataStore, PortalSkillMetadata } from "../core/portal/metadata.js";
import type { StateStore } from "../core/pipeline/state-store.js";
import type { RunState } from "../core/schemas/artifacts.js";

const MAX_BODY_BYTES = 1024 * 1024;
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

export interface RunSummary {
  readonly runId: string;
  readonly kind: "build" | "eval";
  readonly state: RunState;
  readonly currentStage: string;
  readonly updatedAt: string;
  readonly score: number | null;
}

/** One scored evaluation, produced by the promptfoo matrix + pairwise judge pipeline. */
export interface EvaluationView {
  /** `holdout.report.json` or `iterations/iter-NN/eval.report.json`. */
  readonly source: string;
  readonly iteration: number | null;
  readonly set: "optimization" | "holdout" | "all";
  readonly score: number;
  readonly triggerF1: number;
  readonly triggerPrecision: number;
  readonly triggerRecall: number;
  readonly qualityWinRate: number;
  readonly passed: boolean;
  readonly onlyGeneratedTests: boolean;
  readonly repeats: number;
  readonly harnessVersion: string;
  readonly cases: readonly {
    readonly caseId: string;
    readonly kind: "trigger-positive" | "trigger-negative" | "quality";
    readonly activated: boolean;
    readonly qualityScore: number | null;
    readonly judgeReason: string | null;
    readonly timedOut: boolean;
  }[];
}

/** Optimisation loop progress, read from `optimize.history.json`. */
export interface OptimizeView {
  readonly iterations: readonly {
    readonly iteration: number;
    readonly score: number;
    readonly triggerF1: number;
    readonly qualityWinRate: number;
  }[];
  readonly bestIteration: number;
  readonly stoppedReason: string;
  readonly holdoutScores: readonly {
    readonly iteration: number;
    readonly score: number;
    readonly passed: boolean;
  }[];
}

export interface BaselineView {
  readonly modelId: string | null;
  readonly entries: number;
}

export interface RunDetail extends RunSummary {
  readonly manifest: unknown;
  readonly metrics: unknown;
  readonly report: unknown;
  readonly interaction: unknown;
  readonly docs: Readonly<Record<string, string>>;
  readonly stages: readonly { readonly id: string; readonly status: "done" | "active" | "pending" }[];
  /** Every scored evaluation found in the run (iterations first, holdout last). */
  readonly evaluations: readonly EvaluationView[];
  /** Run-scoped `baseline-cache.json` summary (no-skill arm reused by promptfoo). */
  readonly baseline: BaselineView | null;
  /** Per-iteration optimisation scores, when the run reached the optimize stage. */
  readonly optimize: OptimizeView | null;
}

export interface BuildRequest {
  readonly sources: readonly string[];
  readonly skillName?: string;
  readonly hitlReview: boolean;
  readonly autoApprove: boolean;
}

export interface PortalDeps {
  readonly projectRoot: string;
  readonly stateStore: StateStore;
  readonly metadata: PortalMetadataStore;
  readonly version?: string;
  /** Generates the USAGE/FUNCTIONS/STRUCTURE markdown for a metadata record. */
  readonly docs: (metadata: PortalSkillMetadata) => Promise<Record<string, string>>;
  readonly plan: (input: {
    sources: readonly string[];
    skillName?: string;
    hitlReview: boolean;
  }) => Promise<InteractionPlan>;
  readonly startBuild: (input: BuildRequest) => Promise<{ runId: string }>;
  readonly resumeBuild: (runId: string) => Promise<{ state: RunState }>;
  readonly decide: (
    runId: string,
    decision: PostRunDecision,
    note?: string,
  ) => Promise<unknown>;
  readonly publish: (
    runId: string,
    repo?: string,
    bump?: "patch" | "minor" | "major",
  ) => Promise<{ prUrl: string; version: string }>;
  readonly listRuns: () => Promise<readonly RunSummary[]>;
  readonly readRun: (runId: string) => Promise<RunDetail>;
  readonly subscribe: (listener: (event: PipelineEvent) => void) => () => void;
}

export interface PortalServerOptions {
  readonly token: string;
  readonly assetsDir: string;
  readonly host?: string;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function json(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

function tokenFromRequest(req: IncomingMessage, url: URL): string | null {
  const header = req.headers.authorization;
  if (typeof header === "string" && header.startsWith("Bearer ")) {
    return header.slice("Bearer ".length).trim();
  }
  const query = url.searchParams.get("token");
  return query !== null && query.length > 0 ? query : null;
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const contentType = req.headers["content-type"] ?? "";
  if (!String(contentType).startsWith("application/json")) {
    throw new HttpError(400, "Content-Type phải là application/json");
  }

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > MAX_BODY_BYTES) {
      throw new HttpError(413, "Body vượt quá 1 MiB");
    }
    chunks.push(buffer);
  }

  if (total === 0) {
    return {};
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("not an object");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "Body JSON không hợp lệ");
  }
}

function readString(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function readBoolean(body: Record<string, unknown>, key: string): boolean {
  return body[key] === true;
}

function readStringArray(body: Record<string, unknown>, key: string): string[] {
  const value = body[key];
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

async function serveStatic(
  res: ServerResponse,
  assetsDir: string,
  pathname: string,
): Promise<void> {
  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const target = path.resolve(assetsDir, relative);
  const root = path.resolve(assetsDir);
  if (!target.startsWith(`${root}${path.sep}`) && target !== path.join(root, "index.html")) {
    throw new HttpError(403, "Đường dẫn không hợp lệ");
  }

  const stats = await stat(target).catch(() => null);
  const filePath = stats?.isFile() ? target : path.join(root, "index.html");
  const content = await readFile(filePath).catch(() => null);
  if (content === null) {
    throw new HttpError(404, "Không tìm thấy tài nguyên");
  }

  res.writeHead(200, {
    "content-type": CONTENT_TYPES[path.extname(filePath)] ?? "application/octet-stream",
    "cache-control": "no-store",
  });
  res.end(content);
}

function errorStatus(error: unknown): number {
  if (error instanceof HttpError) {
    return error.status;
  }
  if (isSkillBuilderError(error)) {
    switch (error.kind) {
      case "AUTH_ERROR":
        return 401;
      case "LOCK_CONFLICT":
        return 409;
      case "CONFIG_INVALID":
      case "VALIDATION_ERROR":
      case "SCHEMA_MISMATCH":
      case "SECRET_DETECTED":
      case "USER_DECLINED":
        return 400;
      default:
        return 500;
    }
  }
  return 500;
}

/**
 * Builds the portal HTTP server: JSON API, SSE pipeline events, and the static SPA.
 * Every route except `/api/health` and static assets requires the session token.
 */
export function createPortalServer(deps: PortalDeps, options: PortalServerOptions): Server {
  const clients = new Set<ServerResponse>();
  const unsubscribe = deps.subscribe((event) => {
    const payload = `event: pipeline\ndata: ${JSON.stringify(event)}\n\n`;
    for (const client of clients) {
      client.write(payload);
    }
  });
  const heartbeat = setInterval(() => {
    for (const client of clients) {
      client.write(": ping\n\n");
    }
  }, 15_000);
  heartbeat.unref?.();

  const server = createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      json(res, errorStatus(error), { error: { kind: "PORTAL_ERROR", message } });
    });
  });

  server.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
    for (const client of clients) {
      client.end();
    }
    clients.clear();
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = url.pathname;
    const method = req.method ?? "GET";

    if (pathname === "/api/health") {
      json(res, 200, {
        ok: true,
        version: deps.version ?? "0.1.0",
        projectRoot: deps.projectRoot,
      });
      return;
    }

    if (!pathname.startsWith("/api/")) {
      if (method !== "GET") {
        throw new HttpError(405, "Chỉ hỗ trợ GET cho tài nguyên tĩnh");
      }
      await serveStatic(res, options.assetsDir, pathname);
      return;
    }

    const token = tokenFromRequest(req, url);
    if (token === null || !safeEqual(token, options.token)) {
      throw new HttpError(401, "Token không hợp lệ");
    }

    if (pathname === "/api/events" && method === "GET") {
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-store",
        connection: "keep-alive",
      });
      res.write(`event: ready\ndata: ${JSON.stringify({ runId: url.searchParams.get("runId") })}\n\n`);
      clients.add(res);
      req.on("close", () => {
        clients.delete(res);
      });
      return;
    }

    if (pathname === "/api/skills" && method === "GET") {
      const items = await deps.metadata.list();
      const skills = await Promise.all(
        items.map(async (metadata) => ({
          metadata,
          installed: await stat(
            path.join(deps.projectRoot, ".claude", "skills", metadata.name),
          )
            .then((stats) => stats.isDirectory())
            .catch(() => false),
        })),
      );
      json(res, 200, { skills });
      return;
    }

    const skillMatch = /^\/api\/skills\/([^/]+)(\/docs)?$/.exec(pathname);
    if (skillMatch !== null) {
      const name = decodeURIComponent(skillMatch[1] as string);
      const docsRequested = skillMatch[2] === "/docs";

      if (method === "PUT" && !docsRequested) {
        const body = await readJsonBody(req);
        const saved = await deps.metadata.save({
          name,
          description: readString(body, "description") ?? "",
          functions: readStringArray(body, "functions"),
          structure: readString(body, "structure") ?? "",
          usage: readString(body, "usage") ?? "",
          audience: readString(body, "audience") ?? "",
          updatedBy: readString(body, "updatedBy") ?? "portal",
        });
        json(res, 200, { metadata: saved });
        return;
      }

      if (method === "GET") {
        const metadata = await deps.metadata.get(name);
        if (metadata === null) {
          throw new HttpError(404, `Chưa có metadata cho skill "${name}"`);
        }
        const docs = await deps.docs(metadata);
        if (docsRequested) {
          json(res, 200, { files: docs });
          return;
        }
        const installed = await stat(path.join(deps.projectRoot, ".claude", "skills", name))
          .then((stats) => stats.isDirectory())
          .catch(() => false);
        json(res, 200, { metadata, docs, installed });
        return;
      }

      throw new HttpError(405, "Phương thức không được hỗ trợ");
    }

    if (pathname === "/api/plan" && method === "POST") {
      const body = await readJsonBody(req);
      const plan = await deps.plan({
        sources: readStringArray(body, "sources"),
        ...(readString(body, "skillName") !== undefined
          ? { skillName: readString(body, "skillName") as string }
          : {}),
        hitlReview: readBoolean(body, "hitlReview"),
      });
      json(res, 200, { plan });
      return;
    }

    if (pathname === "/api/builds" && method === "POST") {
      const body = await readJsonBody(req);
      const started = await deps.startBuild({
        sources: readStringArray(body, "sources"),
        ...(readString(body, "skillName") !== undefined
          ? { skillName: readString(body, "skillName") as string }
          : {}),
        hitlReview: readBoolean(body, "hitlReview"),
        autoApprove: readBoolean(body, "autoApprove"),
      });
      json(res, 202, started);
      return;
    }

    if (pathname === "/api/builds" && method === "GET") {
      json(res, 200, { runs: await deps.listRuns() });
      return;
    }

    const buildMatch = /^\/api\/builds\/([^/]+)(?:\/(resume|decide|publish))?$/.exec(pathname);
    if (buildMatch !== null) {
      const runId = decodeURIComponent(buildMatch[1] as string);
      const action = buildMatch[2];

      if (action === undefined && method === "GET") {
        json(res, 200, await deps.readRun(runId));
        return;
      }
      if (action === "resume" && method === "POST") {
        json(res, 200, await deps.resumeBuild(runId));
        return;
      }
      if (action === "decide" && method === "POST") {
        const body = await readJsonBody(req);
        const decision = readString(body, "decision");
        if (decision === undefined) {
          throw new HttpError(400, "Thiếu trường decision");
        }
        const result = await deps.decide(runId, decision as PostRunDecision, readString(body, "note"));
        json(res, 200, { postRun: result });
        return;
      }
      if (action === "publish" && method === "POST") {
        const body = await readJsonBody(req);
        const bump = readString(body, "bump");
        const result = await deps.publish(
          runId,
          readString(body, "repo"),
          bump === "minor" || bump === "major" ? bump : "patch",
        );
        json(res, 200, result);
        return;
      }
      throw new HttpError(405, "Phương thức không được hỗ trợ");
    }

    throw new HttpError(404, "Không tìm thấy API");
  }

  return server;
}

export interface PortalHandle {
  readonly url: string;
  readonly port: number;
  readonly token: string;
  readonly server: Server;
  close(): Promise<void>;
}

/** Starts the portal on `127.0.0.1` (or the requested host) and resolves once listening. */
export async function startPortalServer(
  deps: PortalDeps,
  options: PortalServerOptions & { readonly port: number },
): Promise<PortalHandle> {
  const host = options.host ?? "127.0.0.1";
  const server = createPortalServer(deps, options);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, host, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : options.port;
  const displayHost = host === "0.0.0.0" ? "127.0.0.1" : host;

  return {
    url: `http://${displayHost}:${port}/?token=${encodeURIComponent(options.token)}`,
    port,
    token: options.token,
    server,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** Convenience for the SPA: generate the three docs for one metadata record. */
export type DocsLookup = (metadata: PortalSkillMetadata) => Promise<Record<string, string>>;
