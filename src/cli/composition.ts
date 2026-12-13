import { StateStore } from "../core/pipeline/state-store.js";
import { PipelineOrchestrator } from "../core/pipeline/orchestrator.js";
import { loadConfig, type PartialDeep } from "../core/config/loader.js";
import type { SkillBuilderConfig } from "../core/config/schema.js";
import { createError } from "../core/errors.js";
import { createSecretRedactor, type SecretRedactor } from "../core/security/secret-redactor.js";
import { ClaudeCliAdapter } from "../adapters/runners/claude-cli-adapter.js";
import { CliLlmProvider } from "../adapters/llm/cli-llm-provider.js";
import { PromptfooEvalEngine } from "../adapters/eval/promptfoo-adapter.js";
import { SkillCreatorAuthor } from "../adapters/authoring/skill-creator-author.js";
import { LocalFileConnector } from "../adapters/ingest/local-file-connector.js";
import { AgentMcpSource } from "../adapters/ingest/agent-mcp-source.js";
import { SecretlintScanner } from "../adapters/security/secretlint-scanner.js";
import {
  GitHubRegistryAdapter,
  type OctokitLike,
} from "../adapters/registry/github-registry.js";
import { RegistryCacheStore } from "../adapters/registry/registry-cache-store.js";
import { resolveGitHubAuth } from "../adapters/registry/github-auth.js";
import { CliImpactConfirmer } from "./impact-confirmer.js";
import { PortalMetadataStore } from "../core/portal/metadata.js";
import type { PipelineEventListener } from "../core/pipeline/orchestrator.js";

export interface CliIo {
  readonly stdin: NodeJS.ReadableStream & { readonly isTTY?: boolean };
  readonly stdout: NodeJS.WritableStream & { readonly isTTY?: boolean };
  readonly stderr: NodeJS.WritableStream & { readonly isTTY?: boolean };
}

export interface CliContextOptions {
  readonly json: boolean;
  readonly autoApprove: boolean;
  readonly configOverrides?: PartialDeep<SkillBuilderConfig>;
  readonly repoOverride?: string;
}

export interface CliCommandContext {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly io: CliIo;
  readonly config: SkillBuilderConfig;
  readonly stateStore: StateStore;
  readonly redactor: SecretRedactor;
  readonly json: boolean;
  readonly autoApprove: boolean;
  readonly repoOverride?: string;
  readonly createOrchestrator: (onEvent?: PipelineEventListener) => PipelineOrchestrator;
  readonly createRegistry: (repoOverride?: string) => Promise<GitHubRegistryAdapter>;
}

export interface CliRuntimeDeps {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly io: CliIo;
  readonly createOrchestrator?: (
    config: SkillBuilderConfig,
    autoApprove: boolean,
    onEvent?: PipelineEventListener,
  ) => PipelineOrchestrator;
  readonly createRegistry?: (
    config: SkillBuilderConfig,
    repoOverride?: string,
  ) => Promise<GitHubRegistryAdapter>;
  readonly stateStore?: StateStore;
  readonly redactor?: SecretRedactor;
  /** Injected Octokit factory so tests never touch the network. */
  readonly octokitFactory?: (auth: {
    token: string;
    apiBaseUrl: string;
  }) => OctokitLike | Promise<OctokitLike>;
}

/** Parses `owner/repo` into its two parts. */
export function parseRepoSpec(spec: string): { readonly owner: string; readonly repo: string } {
  const match = /^([^/\s]+)\/([^/\s]+)$/.exec(spec.trim());
  if (match === null) {
    throw createError("CONFIG_INVALID", `Repository must be "owner/repo", received "${spec}"`, {
      configKey: "github.registryRepo",
    });
  }
  return { owner: match[1] as string, repo: match[2] as string };
}

/** Parses `<skill>@<version>` for `rollback`. */
export function parseSkillVersionSpec(spec: string): {
  readonly skillName: string;
  readonly version: string;
} {
  const atIndex = spec.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === spec.length - 1) {
    throw createError(
      "VALIDATION_ERROR",
      `Rollback target must be "<skill>@<version>", received "${spec}"`,
    );
  }
  const skillName = spec.slice(0, atIndex).trim();
  const version = spec.slice(atIndex + 1).trim();
  if (!/^[A-Za-z0-9._-]+$/.test(skillName) || !/^\d+\.\d+\.\d+/.test(version)) {
    throw createError(
      "VALIDATION_ERROR",
      `Rollback target must be "<skill>@<semver>", received "${spec}"`,
    );
  }
  return { skillName, version };
}

/**
 * Builds a real Octokit client lazily so non-registry commands never load it.
 */
function defaultOctokitFactory(): (
  auth: { token: string; apiBaseUrl: string },
) => Promise<OctokitLike> {
  return async (auth) => {
    const module = await import("@octokit/rest");
    const client = new module.Octokit({ auth: auth.token, baseUrl: auth.apiBaseUrl });
    return client as unknown as OctokitLike;
  };
}

/**
 * Composition root for the CLI: loads configuration, wires the orchestrator and the GitHub
 * registry, and lets tests inject every collaborator.
 */
export async function createCliContext(
  deps: CliRuntimeDeps,
  options: CliContextOptions,
): Promise<CliCommandContext> {
  const config = await loadConfig({
    cwd: deps.cwd,
    env: deps.env,
    ...(options.configOverrides !== undefined ? { cliOverrides: options.configOverrides } : {}),
  });

  const stateStore = deps.stateStore ?? new StateStore(deps.cwd);
  const redactor = deps.redactor ?? createSecretRedactor(new SecretlintScanner());

  const createOrchestrator = (onEvent?: PipelineEventListener): PipelineOrchestrator => {
    if (deps.createOrchestrator !== undefined) {
      return deps.createOrchestrator(config, options.autoApprove, onEvent);
    }
    const runner = new ClaudeCliAdapter();
    const llm = new CliLlmProvider({ redactor, timeoutMs: config.execution.timeoutMs });
    const mcpSource = new AgentMcpSource(runner, {
      phase0PerToolFilterVerified: false,
      allowedReadTools: config.mcp.allowedReadTools,
      timeoutMs: config.execution.timeoutMs,
    });
    return new PipelineOrchestrator({
      projectRoot: deps.cwd,
      stateStore,
      sourceConnectors: [new LocalFileConnector(), mcpSource],
      runner,
      llm,
      evalEngine: new PromptfooEvalEngine({ stateStore }),
      author: new SkillCreatorAuthor(runner, {
        pinnedSkillCreatorPath: config.skillCreator.path,
        allowScripts: config.skillCreator.allowScripts,
        allowScriptGeneration: config.design.allowScriptGeneration,
        skillCreatorCompatibleWithPrintMode: false,
        timeoutMs: config.execution.timeoutMs,
        ...(config.runner.model !== null ? { model: config.runner.model } : {}),
      }),
      redactor,
      confirmer: new CliImpactConfirmer({
        autoApprove: options.autoApprove,
        stdin: deps.io.stdin,
        stdout: deps.io.stdout,
      }),
      cliVersions: {},
      gitSha: null,
      portalMetadata: new PortalMetadataStore(deps.cwd, redactor),
      ...(onEvent !== undefined ? { onEvent } : {}),
    });
  };

  const createRegistry = async (repoOverride?: string): Promise<GitHubRegistryAdapter> => {
    const repoSpec = repoOverride ?? options.repoOverride ?? config.github.registryRepo;
    if (deps.createRegistry !== undefined) {
      return deps.createRegistry(
        config,
        repoSpec === null || repoSpec === undefined ? undefined : repoSpec,
      );
    }
    if (repoSpec === null || repoSpec === undefined) {
      throw createError(
        "CONFIG_INVALID",
        "No registry repository configured; pass --repo <owner/repo> or set github.registryRepo",
        { configKey: "github.registryRepo" },
      );
    }
    const { owner, repo } = parseRepoSpec(repoSpec);
    const auth = await resolveGitHubAuth({
      apiUrl: config.github.apiUrl,
      env: deps.env,
      cwd: deps.cwd,
    });
    const octokitFactory = deps.octokitFactory ?? defaultOctokitFactory();
    const octokit = await octokitFactory({ token: auth.token, apiBaseUrl: auth.apiBaseUrl });
    return new GitHubRegistryAdapter({
      owner,
      repo,
      auth,
      cacheStore: new RegistryCacheStore(deps.cwd),
      octokit,
      ...(config.github.defaultBranch !== null
        ? { defaultBranch: config.github.defaultBranch }
        : {}),
    });
  };

  return {
    cwd: deps.cwd,
    env: deps.env,
    io: deps.io,
    config,
    stateStore,
    redactor,
    json: options.json,
    autoApprove: options.autoApprove,
    ...(options.repoOverride !== undefined ? { repoOverride: options.repoOverride } : {}),
    createOrchestrator,
    createRegistry,
  };
}
