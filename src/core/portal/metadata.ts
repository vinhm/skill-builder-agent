import { randomBytes } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, unlink } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { createError } from "../errors.js";
import type { SecretRedactor } from "../security/secret-redactor.js";

/** Version of the portal metadata artifact. */
export const PORTAL_SCHEMA_VERSION = "1.0" as const;

const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const PortalSkillMetadataSchema = z.object({
  schema_version: z.literal(PORTAL_SCHEMA_VERSION),
  name: z.string().regex(SKILL_NAME_PATTERN, "Tên skill phải là kebab-case"),
  description: z.string().min(1).max(500),
  functions: z.array(z.string().min(1).max(200)).max(20),
  structure: z.string().max(4000),
  usage: z.string().max(4000),
  audience: z.string().max(200),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  updatedBy: z.string().min(1),
});
export type PortalSkillMetadata = z.infer<typeof PortalSkillMetadataSchema>;

export type PortalSkillMetadataInput = {
  readonly name: string;
  readonly description: string;
  readonly functions?: readonly string[];
  readonly structure?: string;
  readonly usage?: string;
  readonly audience?: string;
  readonly updatedBy?: string;
};

type Redactor = Pick<SecretRedactor, "redact">;

function getErrnoCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { readonly code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

function assertSafeName(name: string): void {
  if (!SKILL_NAME_PATTERN.test(name) || name.length > 64) {
    throw createError(
      "VALIDATION_ERROR",
      `Tên skill phải là kebab-case (a-z, 0-9, dấu -), tối đa 64 ký tự: "${name}"`,
      { configKey: "portal.skill.name" },
    );
  }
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
 * Stores business-facing skill metadata at `.skillbuilder/portal/skills/<name>.json`.
 * Strings are redacted before they reach disk, and writes are atomic.
 */
export class PortalMetadataStore {
  private readonly dir: string;
  private readonly redactor: Redactor | null;

  constructor(projectRoot: string, redactor: Redactor | null = null) {
    this.dir = path.join(path.resolve(projectRoot), ".skillbuilder", "portal", "skills");
    this.redactor = redactor;
  }

  get directory(): string {
    return this.dir;
  }

  async list(): Promise<PortalSkillMetadata[]> {
    const entries = await readdir(this.dir, { withFileTypes: true }).catch(() => []);
    const items: PortalSkillMetadata[] = [];
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) {
        continue;
      }
      const parsed = await this.readFile(path.join(this.dir, entry.name));
      if (parsed !== null) {
        items.push(parsed);
      }
    }
    return items.sort((a, b) => a.name.localeCompare(b.name));
  }

  async get(name: string): Promise<PortalSkillMetadata | null> {
    if (!SKILL_NAME_PATTERN.test(name)) {
      return null;
    }
    return this.readFile(path.join(this.dir, `${name}.json`));
  }

  async save(input: PortalSkillMetadataInput): Promise<PortalSkillMetadata> {
    assertSafeName(input.name);
    const existing = await this.get(input.name);
    const now = new Date().toISOString();

    const candidate = {
      schema_version: PORTAL_SCHEMA_VERSION,
      name: input.name,
      description: await this.clean(input.description),
      functions: await Promise.all((input.functions ?? []).map((item) => this.clean(item))),
      structure: await this.clean(input.structure ?? ""),
      usage: await this.clean(input.usage ?? ""),
      audience: await this.clean(input.audience ?? ""),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      updatedBy: input.updatedBy ?? "portal",
    };

    const validated = PortalSkillMetadataSchema.safeParse(candidate);
    if (!validated.success) {
      throw createError(
        "VALIDATION_ERROR",
        `Metadata không hợp lệ: ${validated.error.issues
          .map((issue) => `${issue.path.map(String).join(".") || "<root>"} (${issue.message})`)
          .join("; ")}`,
        { context: { issues: validated.error.issues } },
      );
    }

    await writeAtomicFile(
      path.join(this.dir, `${input.name}.json`),
      `${JSON.stringify(validated.data, null, 2)}\n`,
    );
    return validated.data;
  }

  private async clean(value: string): Promise<string> {
    if (this.redactor === null) {
      return value;
    }
    return (await this.redactor.redact(value)).sanitized;
  }

  private async readFile(filePath: string): Promise<PortalSkillMetadata | null> {
    let raw: string;
    try {
      raw = await readFile(filePath, "utf8");
    } catch (error) {
      if (getErrnoCode(error) === "ENOENT") {
        return null;
      }
      throw createError("INFRA_ERROR", `Không đọc được metadata tại ${filePath}`, {
        filePath,
        cause: error,
      });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
    const validated = PortalSkillMetadataSchema.safeParse(parsed);
    return validated.success ? validated.data : null;
  }
}
