import type { CliCommandContext } from "../composition.js";

/** Writes one JSON document followed by a newline. */
export function writeJson(io: { readonly stdout: NodeJS.WritableStream }, value: unknown): void {
  io.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

/** Writes human-readable lines. */
export function writeLines(io: { readonly stdout: NodeJS.WritableStream }, lines: readonly string[]): void {
  io.stdout.write(`${lines.join("\n")}\n`);
}

/** Writes a warning line to stderr. */
export function writeWarning(io: { readonly stderr: NodeJS.WritableStream }, message: string): void {
  io.stderr.write(`warning: ${message}\n`);
}

export type { CliCommandContext };
