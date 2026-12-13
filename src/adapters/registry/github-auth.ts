import { createError } from "../../core/errors.js";
import { runProcess, type ProcessResult, type RunProcessOptions } from "../runtime/process-runner.js";

export type RunProcessFn = (
  command: string,
  args: readonly string[],
  options: RunProcessOptions,
) => Promise<ProcessResult>;

export interface ResolvedGitHubAuth {
  readonly token: string;
  readonly source: "env" | "gh-cli";
  readonly hostname: string;
  readonly apiBaseUrl: string;
}

export interface ResolveGitHubAuthOptions {
  readonly apiUrl?: string | null;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly runGhToken?: (hostname: string, cwd: string) => Promise<string | null>;
  readonly runProcessFn?: RunProcessFn;
  readonly timeoutMs?: number;
}

const GITHUB_COM_API = "https://api.github.com";
const GITHUB_COM_HOST = "github.com";

/**
 * Derives the GitHub host from an API URL: `api.github.com` and the public API become
 * `github.com`, while GHES hosts (`https://ghe.example.com/api/v3`) keep their own host.
 */
export function extractGitHubHostname(apiUrl: string | null | undefined): string {
  const trimmed = apiUrl?.trim();
  if (trimmed === undefined || trimmed.length === 0) {
    return GITHUB_COM_HOST;
  }
  try {
    const hostname = new URL(trimmed).hostname;
    if (hostname.length === 0) {
      return GITHUB_COM_HOST;
    }
    return hostname === "api.github.com" ? GITHUB_COM_HOST : hostname;
  } catch {
    return GITHUB_COM_HOST;
  }
}

function normalizeApiBaseUrl(apiUrl: string | null | undefined): string {
  const trimmed = apiUrl?.trim();
  return trimmed === undefined || trimmed.length === 0
    ? GITHUB_COM_API
    : trimmed.replace(/\/+$/, "");
}

function defaultGhTokenRunner(runProcessFn: RunProcessFn, timeoutMs: number) {
  return async (hostname: string, cwd: string): Promise<string | null> => {
    const result = await runProcessFn("gh", ["auth", "token", "--hostname", hostname], {
      cwd,
      timeoutMs,
    });
    if (result.exitCode !== 0) {
      return null;
    }
    const token = result.stdout.trim();
    return token.length > 0 ? token : null;
  };
}

/**
 * Resolves a GitHub/GHES token from `GITHUB_TOKEN` first, then `gh auth token --hostname`.
 * `SKILLBUILDER_*` variables are never read, and the token never appears in an error message.
 */
export async function resolveGitHubAuth(
  options: ResolveGitHubAuthOptions,
): Promise<ResolvedGitHubAuth> {
  const env = options.env ?? process.env;
  const hostname = extractGitHubHostname(options.apiUrl);
  const apiBaseUrl = normalizeApiBaseUrl(options.apiUrl);

  const envToken = env["GITHUB_TOKEN"]?.trim();
  if (envToken !== undefined && envToken.length > 0) {
    return { token: envToken, source: "env", hostname, apiBaseUrl };
  }

  const runGhToken =
    options.runGhToken ??
    defaultGhTokenRunner(options.runProcessFn ?? runProcess, options.timeoutMs ?? 15_000);

  let ghToken: string | null = null;
  try {
    ghToken = (await runGhToken(hostname, options.cwd))?.trim() ?? null;
  } catch {
    ghToken = null;
  }

  if (ghToken !== null && ghToken.length > 0) {
    return { token: ghToken, source: "gh-cli", hostname, apiBaseUrl };
  }

  throw createError(
    "AUTH_ERROR",
    `No GitHub token available for ${hostname}. Set GITHUB_TOKEN or run \`gh auth login --hostname ${hostname}\`.`,
    { context: { hostname, apiBaseUrl } },
  );
}

/** Builds an Octokit base URL for GHES (`https://host/api/v3`) or the public API. */
export function resolveApiBaseUrlForHost(hostname: string): string {
  return hostname === GITHUB_COM_HOST ? GITHUB_COM_API : `https://${hostname}/api/v3`;
}
