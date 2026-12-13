/**
 * Public entry point for infrastructure adapters: `skillbuilder/adapters`.
 * Every adapter implements a port declared in `skillbuilder/core`.
 */
export {
  DEFAULT_MAX_BUFFER_BYTES,
  ENV_ALLOWLIST,
  buildChildEnv,
  killProcessTree,
  runProcess,
} from "./runtime/process-runner.js";
export type { ProcessResult, RunProcessOptions } from "./runtime/process-runner.js";

export { prepareCleanRoom } from "./runners/clean-room.js";
export type { CleanRoomOptions, CleanRoomWorkspace } from "./runners/clean-room.js";

export { normalizePathForComparison, parseClaudeStreamJsonl } from "./runners/trigger-trace.js";
export type { ParseContext, ParsedStreamJsonl } from "./runners/trigger-trace.js";

export { ClaudeCliAdapter, DEFAULT_TOOL_ALLOWLISTS, createClaudeCliAdapter } from "./runners/claude-cli-adapter.js";
export type { ClaudeCliAdapterOptions } from "./runners/claude-cli-adapter.js";

export { CliLlmProvider, createCliLlmProvider, extractJsonObject } from "./llm/cli-llm-provider.js";
export type { CliLlmProviderOptions } from "./llm/cli-llm-provider.js";

export { SecretlintScanner, createSecretlintScanner } from "./security/secretlint-scanner.js";
export type { SecretlintScannerOptions } from "./security/secretlint-scanner.js";

export { PromptfooEvalEngine, createPromptfooEvalEngine } from "./eval/promptfoo-adapter.js";
export type { PromptfooEvalEngineOptions } from "./eval/promptfoo-adapter.js";

export {
  AgentMcpSource,
  createAgentMcpSource,
  parseMcpUri,
  validateMcpRef,
} from "./ingest/agent-mcp-source.js";
export type { AgentMcpSourceOptions, ParsedMcpUri } from "./ingest/agent-mcp-source.js";

export {
  LocalFileConnector,
  createLocalFileConnector,
  docxToMarkdown,
  normalizeDocxTables,
  pdfToText,
} from "./ingest/local-file-connector.js";

export { SkillCreatorAuthor, readPinnedSkillCreatorVersion } from "./authoring/skill-creator-author.js";
export type {
  AuthorDraftResult,
  AuthorReviseResult,
  SkillCreatorAuthorOptions,
} from "./authoring/skill-creator-author.js";

export {
  extractGitHubHostname,
  resolveApiBaseUrlForHost,
  resolveGitHubAuth,
} from "./registry/github-auth.js";
export type { ResolvedGitHubAuth, ResolveGitHubAuthOptions } from "./registry/github-auth.js";

export { RegistryCacheStore } from "./registry/registry-cache-store.js";

export { formatPublishPrBody, formatRollbackPrBody } from "./registry/pr-formatter.js";
export type { PublishPrBodyInput, RollbackPrBodyInput } from "./registry/pr-formatter.js";

export {
  GitHubRegistryAdapter,
  assertSkillDir,
  bumpSemver,
  computeSkillChecksums,
} from "./registry/github-registry.js";
export type {
  GitHubRegistryAdapterOptions,
  OctokitLike,
  PublishViaPrExtendedInput,
} from "./registry/github-registry.js";
