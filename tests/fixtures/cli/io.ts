import { Readable, Writable } from "node:stream";
import type { CliIo } from "../../../src/cli/composition.js";

export interface TestIo extends CliIo {
  readonly output: () => string;
  readonly errorOutput: () => string;
}

/** In-memory stdio pair with configurable TTY flags, used by CLI tests. */
export function createTestIo(options: {
  readonly stdinTty?: boolean;
  readonly stdoutTty?: boolean;
  readonly answers?: readonly string[];
} = {}): TestIo {
  const out: string[] = [];
  const err: string[] = [];
  const answers = [...(options.answers ?? [])];

  const stdin = new Readable({
    read() {
      const next = answers.shift();
      this.push(next === undefined ? null : `${next}\n`);
    },
  }) as Readable & { isTTY?: boolean };
  if (options.stdinTty === true) {
    stdin.isTTY = true;
  }

  const stdout = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      out.push(chunk.toString());
      callback();
    },
  }) as Writable & { isTTY?: boolean };
  if (options.stdoutTty === true) {
    stdout.isTTY = true;
  }

  const stderr = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      err.push(chunk.toString());
      callback();
    },
  }) as Writable & { isTTY?: boolean };

  return {
    stdin,
    stdout,
    stderr,
    output: () => out.join(""),
    errorOutput: () => err.join(""),
  };
}
