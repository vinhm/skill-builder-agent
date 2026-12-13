import { execa } from "execa";
import process from "node:process";

/**
 * Environment variables a child process is allowed to inherit.
 * Everything else (notably `ANTHROPIC_API_KEY` and other credentials) is dropped
 * because `execa` runs with `extendEnv: false`.
 */
export const ENV_ALLOWLIST: readonly string[] = [
  "PATH",
  "Path",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "TEMP",
  "TMP",
  "TMPDIR",
  "SystemRoot",
  "ComSpec",
  "PATHEXT",
  "LANG",
  "LC_ALL",
  "TERM",
  "NO_COLOR",
];

/** Default cap for captured stdout/stderr (50 MiB). */
export const DEFAULT_MAX_BUFFER_BYTES = 50 * 1024 * 1024;

/** Extra time execa is given before its own kill fires, as a safety net. */
const EXECA_TIMEOUT_GRACE_MS = 5_000;

const IS_WINDOWS = process.platform === "win32";

export interface RunProcessOptions {
  /** Text piped to the child's stdin. */
  readonly input?: string;
  /** Working directory for the child process. */
  readonly cwd: string;
  /** Extra environment variables layered on top of `ENV_ALLOWLIST`. */
  readonly extraEnv?: Readonly<Record<string, string>>;
  /** Hard wall-clock limit; the whole process tree is terminated when exceeded. */
  readonly timeoutMs: number;
  /** Maximum captured bytes per stream. Defaults to {@link DEFAULT_MAX_BUFFER_BYTES}. */
  readonly maxBufferBytes?: number;
}

export interface ProcessResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly timedOut: boolean;
}

/**
 * Builds the child environment from `ENV_ALLOWLIST` plus explicit `extraEnv` overrides.
 * Exported for unit testing of the filtering rule.
 */
export function buildChildEnv(
  extraEnv: Readonly<Record<string, string>> = {},
  baseEnv: Readonly<Record<string, string | undefined>> = process.env,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of ENV_ALLOWLIST) {
    const value = baseEnv[name];
    if (value !== undefined) {
      env[name] = value;
    }
  }
  for (const [name, value] of Object.entries(extraEnv)) {
    env[name] = value;
  }
  return env;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Terminates an entire process tree.
 * POSIX: the child runs detached as a process-group leader, so the group is signalled.
 * Windows: `taskkill /T /F` walks the child tree.
 */
export async function killProcessTree(pid: number): Promise<void> {
  if (!Number.isInteger(pid) || pid <= 0) {
    return;
  }

  if (IS_WINDOWS) {
    try {
      await execa("taskkill", ["/pid", String(pid), "/T", "/F"], {
        reject: false,
        extendEnv: false,
        env: buildChildEnv(),
        timeout: EXECA_TIMEOUT_GRACE_MS,
      });
    } catch {
      // The tree may already be gone; nothing left to kill.
    }
    return;
  }

  const signalGroup = (signal: NodeJS.Signals): void => {
    try {
      process.kill(-pid, signal);
    } catch {
      // ESRCH: the whole group is already gone.
    }
  };

  signalGroup("SIGTERM");
  await delay(200);
  signalGroup("SIGKILL");
}

/**
 * Runs an external command with a minimal inherited environment, stdin piping,
 * bounded output buffering, and whole-tree termination on timeout.
 */
export async function runProcess(
  command: string,
  args: readonly string[],
  options: RunProcessOptions,
): Promise<ProcessResult> {
  const startedAt = Date.now();
  let timedOutByUs = false;

  const subprocess = execa(command, [...args], {
    cwd: options.cwd,
    env: buildChildEnv(options.extraEnv),
    extendEnv: false,
    ...(options.input !== undefined ? { input: options.input } : {}),
    timeout: options.timeoutMs + EXECA_TIMEOUT_GRACE_MS,
    maxBuffer: options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES,
    reject: false,
    // Detach on POSIX so the child leads its own process group and the whole
    // tree can be signalled at once; Windows relies on `taskkill /T`.
    detached: !IS_WINDOWS,
    windowsHide: true,
    stripFinalNewline: false,
  });

  const childPid = subprocess.pid;

  const timer = setTimeout(() => {
    timedOutByUs = true;
    if (childPid !== undefined) {
      void killProcessTree(childPid);
    }
  }, options.timeoutMs);
  timer.unref?.();

  try {
    const result = await subprocess;
    const timedOut = timedOutByUs || result.timedOut === true;
    if (timedOut && childPid !== undefined) {
      await killProcessTree(childPid);
    }
    return {
      exitCode: result.exitCode ?? (timedOut ? 124 : -1),
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
      durationMs: Date.now() - startedAt,
      timedOut,
    };
  } catch (error) {
    const timedOut = timedOutByUs || isTimedOutError(error);
    if (childPid !== undefined) {
      await killProcessTree(childPid);
    }
    const message = error instanceof Error ? error.message : String(error);
    return {
      exitCode: timedOut ? 124 : readExitCode(error) ?? -1,
      stdout: readStreamField(error, "stdout"),
      stderr: readStreamField(error, "stderr") || message,
      durationMs: Date.now() - startedAt,
      timedOut,
    };
  } finally {
    clearTimeout(timer);
  }
}

function isTimedOutError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "timedOut" in error &&
    (error as { readonly timedOut?: unknown }).timedOut === true
  );
}

function readExitCode(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null && "exitCode" in error) {
    const code = (error as { readonly exitCode?: unknown }).exitCode;
    if (typeof code === "number") {
      return code;
    }
  }
  return undefined;
}

function readStreamField(error: unknown, field: "stdout" | "stderr"): string {
  if (typeof error === "object" && error !== null && field in error) {
    const value = (error as Record<string, unknown>)[field];
    if (typeof value === "string") {
      return value;
    }
  }
  return "";
}
