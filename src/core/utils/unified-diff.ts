import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

/** Snapshot of every text file under a directory, keyed by POSIX-relative path. */
export type DirectorySnapshot = ReadonlyMap<string, string>;

const BINARY_PROBE_BYTES = 8192;
const MAX_DIFF_LINES = 2000;

async function pathExists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

/**
 * Reads every non-binary file under `dir` into memory as a snapshot.
 * Symlinks are skipped so a snapshot can never escape the directory.
 */
export async function snapshotDirectory(dir: string): Promise<DirectorySnapshot> {
  const files = new Map<string, string>();

  const walk = async (current: string): Promise<void> => {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymbolicLink()) {
        continue;
      }
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      const buffer = await readFile(fullPath);
      if (buffer.subarray(0, BINARY_PROBE_BYTES).includes(0)) {
        continue;
      }
      files.set(path.relative(dir, fullPath).split(path.sep).join("/"), buffer.toString("utf8"));
    }
  };

  if (await pathExists(dir)) {
    await walk(dir);
  }
  return files;
}

function diffLineSequences(beforeLines: readonly string[], afterLines: readonly string[]): string[] {
  const rows = beforeLines.length;
  const cols = afterLines.length;
  const table: number[][] = Array.from({ length: rows + 1 }, () => new Array<number>(cols + 1).fill(0));

  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      const current = table[i] as number[];
      current[j] =
        beforeLines[i] === afterLines[j]
          ? ((table[i + 1] as number[])[j + 1] as number) + 1
          : Math.max((table[i + 1] as number[])[j] as number, current[j + 1] as number);
    }
  }

  const output: string[] = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (beforeLines[i] === afterLines[j]) {
      output.push(` ${beforeLines[i]}`);
      i += 1;
      j += 1;
      continue;
    }
    const down = (table[i + 1] as number[])[j] as number;
    const right = (table[i] as number[])[j + 1] as number;
    if (down >= right) {
      output.push(`-${beforeLines[i]}`);
      i += 1;
    } else {
      output.push(`+${afterLines[j]}`);
      j += 1;
    }
  }
  while (i < rows) {
    output.push(`-${beforeLines[i]}`);
    i += 1;
  }
  while (j < cols) {
    output.push(`+${afterLines[j]}`);
    j += 1;
  }
  return output;
}

/**
 * Deterministic unified diff between two directory snapshots,
 * ordered by path so repeated runs produce identical output.
 */
export function unifiedDirectoryDiff(
  before: DirectorySnapshot,
  after: DirectorySnapshot,
): string {
  const paths = [...new Set([...before.keys(), ...after.keys()])].sort((a, b) => a.localeCompare(b));
  const chunks: string[] = [];

  for (const relativePath of paths) {
    const beforeText = before.get(relativePath);
    const afterText = after.get(relativePath);
    if (beforeText === afterText) {
      continue;
    }

    const beforeLines = beforeText === undefined ? [] : beforeText.split("\n");
    const afterLines = afterText === undefined ? [] : afterText.split("\n");
    const header = [`--- a/${relativePath}`, `+++ b/${relativePath}`];

    const body =
      beforeLines.length + afterLines.length > MAX_DIFF_LINES
        ? [`-<truncated ${beforeLines.length} lines>`, `+<truncated ${afterLines.length} lines>`]
        : diffLineSequences(beforeLines, afterLines);

    chunks.push([...header, ...body].join("\n"));
  }

  return chunks.join("\n");
}
