import { randomBytes } from "node:crypto";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  ARTIFACT_SCHEMA_VERSION,
  RegistryCacheSchema,
  type RegistryCache,
} from "../../core/schemas/artifacts.js";

const SKILLBUILDER_DIR = ".skillbuilder";
const CACHE_FILE_NAME = "registry-cache.json";

const CacheFileSchema = z.object({
  schema_version: z.literal(ARTIFACT_SCHEMA_VERSION),
  repos: z.record(z.string(), RegistryCacheSchema),
});

type CacheFile = z.infer<typeof CacheFileSchema>;

function getErrnoCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { readonly code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

async function writeAtomicFile(targetPath: string, content: string): Promise<void> {
  await mkdir(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(tmpPath, "w", 0o666);
    await handle.writeFile(content, "utf8");
    await handle.sync();
    await handle.close();
    handle = undefined;
    await rename(tmpPath, targetPath);
  } catch (error) {
    if (handle !== undefined) {
      await handle.close().catch(() => undefined);
    }
    await unlink(tmpPath).catch(() => undefined);
    throw error;
  }
}

/**
 * Atomic, schema-versioned store for the registry index cache at
 * `.skillbuilder/registry-cache.json`, keyed by `<hostname>/<owner>/<repo>`.
 * A missing or version-mismatched file yields `null` so the next call reloads cleanly.
 */
export class RegistryCacheStore {
  private readonly cacheFilePath: string;

  constructor(projectRoot: string) {
    this.cacheFilePath = path.join(path.resolve(projectRoot), SKILLBUILDER_DIR, CACHE_FILE_NAME);
  }

  get filePath(): string {
    return this.cacheFilePath;
  }

  async read(repoKey: string): Promise<RegistryCache | null> {
    const file = await this.readFile();
    return file?.repos[repoKey] ?? null;
  }

  async write(repoKey: string, cache: RegistryCache): Promise<void> {
    const existing = await this.readFile();
    const next: CacheFile = {
      schema_version: ARTIFACT_SCHEMA_VERSION,
      repos: { ...(existing?.repos ?? {}), [repoKey]: cache },
    };
    await writeAtomicFile(this.cacheFilePath, `${JSON.stringify(next, null, 2)}\n`);
  }

  private async readFile(): Promise<CacheFile | null> {
    let raw: string;
    try {
      raw = await readFile(this.cacheFilePath, "utf8");
    } catch (error) {
      if (getErrnoCode(error) === "ENOENT") {
        return null;
      }
      throw error;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
    const validated = CacheFileSchema.safeParse(parsed);
    return validated.success ? validated.data : null;
  }
}
