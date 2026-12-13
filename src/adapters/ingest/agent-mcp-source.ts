import { createError } from "../../core/errors.js";
import type {
  AgentRunnerAdapter,
  IngestResult,
  PreflightStatus,
  SourceConnector,
} from "../../core/ports/interfaces.js";
import type { NormalizedSourceItem } from "../../core/schemas/artifacts.js";
import { estimateTokens } from "../../core/utils/chunker.js";

const MCP_PREFIX = "mcp:";
const ID_PATTERN = /^[A-Za-z0-9._:/-]+$/;

export interface AgentMcpSourceOptions {
  /** Phase 0 gate: per-tool MCP allowlist filtering must be verified before enabling. */
  readonly phase0PerToolFilterVerified: boolean;
  readonly allowedReadTools: Readonly<Record<string, readonly string[]>>;
  readonly timeoutMs: number;
  readonly model?: string;
}

export interface ParsedMcpUri {
  readonly server: string;
  readonly ref: string;
}

/**
 * Splits `mcp:<server>:<ref>` on the first `:` after the prefix, so URLs keep their own colons.
 */
export function parseMcpUri(uri: string): ParsedMcpUri {
  if (!uri.startsWith(MCP_PREFIX)) {
    throw createError("CONFIG_INVALID", `Not an MCP source URI: "${uri}"`, {
      configKey: "sources",
      context: { uri },
    });
  }
  const rest = uri.slice(MCP_PREFIX.length);
  const separator = rest.indexOf(":");
  if (separator <= 0) {
    throw createError(
      "CONFIG_INVALID",
      `MCP source URI must be "mcp:<server>:<url-or-id>", received "${uri}"`,
      { configKey: "sources", context: { uri } },
    );
  }
  const server = rest.slice(0, separator).trim();
  const ref = rest.slice(separator + 1).trim();
  if (server.length === 0 || ref.length === 0) {
    throw createError(
      "CONFIG_INVALID",
      `MCP source URI must be "mcp:<server>:<url-or-id>", received "${uri}"`,
      { configKey: "sources", context: { uri } },
    );
  }
  return { server, ref };
}

/**
 * A reference must be an http(s) URL or a whitespace-free identifier.
 * Free-form descriptions are rejected so the agent cannot wander.
 */
export function validateMcpRef(ref: string): boolean {
  if (!/\S/.test(ref) || /\s/.test(ref)) {
    return false;
  }
  if (/^https?:\/\//i.test(ref)) {
    try {
      const url = new URL(ref);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }
  return ID_PATTERN.test(ref);
}

/**
 * `SourceConnector` that reads external sources through the user's Claude MCP servers,
 * gated by the Phase 0 per-tool filter check and a mandatory explicit read-only allowlist.
 */
export class AgentMcpSource implements SourceConnector {
  private readonly runner: AgentRunnerAdapter;
  private readonly options: AgentMcpSourceOptions;

  constructor(runner: AgentRunnerAdapter, options: AgentMcpSourceOptions) {
    this.runner = runner;
    this.options = options;
  }

  canHandle(uri: string): boolean {
    return uri.startsWith(MCP_PREFIX);
  }

  async preflight(): Promise<PreflightStatus> {
    if (!this.options.phase0PerToolFilterVerified) {
      return {
        ok: false,
        problems: ["MCP source disabled: Phase 0 per-tool allowlist filter not verified"],
      };
    }
    return { ok: true, problems: [] };
  }

  async ingest(uri: string, options: { readonly maxInputTokens: number }): Promise<IngestResult> {
    void options.maxInputTokens;
    if (!this.options.phase0PerToolFilterVerified) {
      throw createError(
        "CONFIG_INVALID",
        "MCP sources are disabled until Phase 0 verifies per-tool allowlist filtering; export the page to Markdown and pass it as a local --source instead",
        { configKey: "mcp.allowedReadTools", context: { uri } },
      );
    }

    const { server, ref } = parseMcpUri(uri);
    if (!validateMcpRef(ref)) {
      throw createError(
        "CONFIG_INVALID",
        `MCP reference "${ref}" must be an http(s) URL or a whitespace-free identifier; free-form descriptions are not allowed`,
        { configKey: "sources", context: { uri, server } },
      );
    }

    const declaredTools = this.options.allowedReadTools[server] ?? [];
    const tools = declaredTools
      .map((tool) => tool.trim())
      .filter((tool) => tool.length > 0 && tool !== `mcp__${server}` && tool !== "mcp__*");
    if (tools.length === 0) {
      throw createError(
        "CONFIG_INVALID",
        `mcp.allowedReadTools["${server}"] must list at least one explicit read-only tool (wildcards are forbidden)`,
        { configKey: `mcp.allowedReadTools.${server}`, context: { uri, server } },
      );
    }

    const output = await this.runner.runPrompt({
      caseId: `mcp:${server}`,
      arm: "no-skill",
      prompt: [
        `Read the following resource using the ${server} MCP server and return its content verbatim.`,
        "Do not summarise, translate, or add commentary.",
        `Reference: ${ref}`,
      ].join("\n"),
      skillDir: null,
      allowedTools: tools,
      timeoutMs: this.options.timeoutMs,
      ...(this.options.model !== undefined ? { model: this.options.model } : {}),
    });

    const successfulResults = output.toolResults.filter((result) => result.output.trim().length > 0);
    if (successfulResults.length === 0) {
      throw createError(
        "VALIDATION_ERROR",
        `MCP source "${uri}" returned no tool results; check that the server is authenticated and the reference is reachable`,
        { context: { uri, server, toolResults: output.toolResults.length } },
      );
    }

    const markdown = successfulResults
      .map((result, index) => {
        const body =
          typeof result.output === "string" ? result.output : JSON.stringify(result.output);
        return `## ${server} result ${index + 1} (${result.tool})\n\n${body.trim()}`;
      })
      .join("\n\n---\n\n");

    const item: NormalizedSourceItem = {
      id: `mcp-${server}-${ref.replace(/[^A-Za-z0-9]+/g, "-").slice(0, 40)}`,
      uri,
      title: `${server}: ${ref}`,
      markdown,
      tokenCount: estimateTokens(markdown),
      redactedCount: 0,
      provenance: {
        kind: "mcp",
        server,
        calls: successfulResults.map((result) => ({ tool: result.tool, input: result.input })),
      },
    };

    return { items: [item], droppedItems: [] };
  }
}

/** Convenience factory matching the other adapter factories. */
export function createAgentMcpSource(
  runner: AgentRunnerAdapter,
  options: AgentMcpSourceOptions,
): SourceConnector {
  return new AgentMcpSource(runner, options);
}
