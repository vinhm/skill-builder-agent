import { createHash, randomBytes } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { createError, isSkillBuilderError } from "../../core/errors.js";
import type { SkillRegistry } from "../../core/ports/interfaces.js";
import {
  ARTIFACT_SCHEMA_VERSION,
  SkillManifestSchema,
  type EvalReport,
  type RegistryCache,
  type SkillManifest,
} from "../../core/schemas/artifacts.js";
import { formatPublishPrBody, formatRollbackPrBody } from "./pr-formatter.js";
import type { RegistryCacheStore } from "./registry-cache-store.js";
import type { ResolvedGitHubAuth } from "./github-auth.js";

interface TreeEntry {
  readonly path: string;
  readonly mode: string;
  readonly type: string;
  readonly sha: string;
}

interface CreateTreeEntry {
  readonly path: string;
  readonly mode: "100644";
  readonly type: "blob";
  readonly sha: string | null;
}

interface OctokitResponse<T> {
  readonly data: T;
}

/** Minimal structural typing for the Octokit endpoints this adapter uses. */
export interface OctokitLike {
  repos: {
    get(params: { owner: string; repo: string }): Promise<OctokitResponse<{ default_branch: string }>>;
    listCommits(params: {
      owner: string;
      repo: string;
      path?: string;
      per_page?: number;
    }): Promise<OctokitResponse<readonly { sha: string }[]>>;
  };
  git: {
    getRef(params: {
      owner: string;
      repo: string;
      ref: string;
    }): Promise<OctokitResponse<{ object: { sha: string } }>>;
    getTree(params: {
      owner: string;
      repo: string;
      tree_sha: string;
      recursive?: "true";
    }): Promise<OctokitResponse<{ sha: string; tree: readonly TreeEntry[] }>>;
    getBlob(params: {
      owner: string;
      repo: string;
      file_sha: string;
    }): Promise<OctokitResponse<{ content: string; encoding?: string }>>;
    createBlob(params: {
      owner: string;
      repo: string;
      content: string;
      encoding: "base64";
    }): Promise<OctokitResponse<{ sha: string }>>;
    createTree(params: {
      owner: string;
      repo: string;
      base_tree?: string;
      tree: readonly CreateTreeEntry[];
    }): Promise<OctokitResponse<{ sha: string }>>;
    createCommit(params: {
      owner: string;
      repo: string;
      message: string;
      tree: string;
      parents: readonly string[];
    }): Promise<OctokitResponse<{ sha: string }>>;
    createRef(params: {
      owner: string;
      repo: string;
      ref: string;
      sha: string;
    }): Promise<OctokitResponse<{ ref: string }>>;
  };
  pulls: {
    create(params: {
      owner: string;
      repo: string;
      head: string;
      base: string;
      title: string;
      body: string;
    }): Promise<OctokitResponse<{ html_url: string; number: number }>>;
  };
}

export interface GitHubRegistryAdapterOptions {
  readonly owner: string;
  readonly repo: string;
  readonly auth: ResolvedGitHubAuth;
  readonly defaultBranch?: string;
  readonly cacheStore?: RegistryCacheStore;
  readonly octokit?: OctokitLike;
  readonly now?: () => Date;
}

export interface PublishViaPrExtendedInput {
  readonly skillDir: string;
  readonly manifest: SkillManifest;
  readonly evalReport: EvalReport;
  readonly designDocMarkdown: string;
  readonly bump: "patch" | "minor" | "major";
  readonly holdoutEvalCount?: number;
  readonly previousHoldoutScores?: readonly {
    readonly version: string;
    readonly score: number;
  }[];
  readonly scriptFiles?: readonly string[];
  readonly provenanceSources?: readonly string[];
  readonly docsMarkdown?: string;
}

type Bump = "patch" | "minor" | "major";

/** Bumps a SemVer string; a never-published skill starts at `0.1.0`. */
export function bumpSemver(current: string | null, bump: Bump): string {
  if (current === null || current.trim().length === 0) {
    return "0.1.0";
  }
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(current.trim());
  if (match === null) {
    return "0.1.0";
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (bump === "major") {
    return `${major + 1}.0.0`;
  }
  if (bump === "minor") {
    return `${major}.${minor + 1}.0`;
  }
  return `${major}.${minor}.${patch + 1}`;
}

async function listSkillFiles(dir: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(path.join(dir, prefix), { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isSymbolicLink()) {
      continue;
    }
    const relative = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      files.push(...(await listSkillFiles(dir, relative)));
    } else if (entry.isFile()) {
      files.push(relative);
    }
  }
  return files;
}

/** Computes a `sha256:<hex>` checksum for every file in the skill directory. */
export async function computeSkillChecksums(
  skillDir: string,
): Promise<Readonly<Record<string, string>>> {
  const resolved = path.resolve(skillDir);
  const files = await listSkillFiles(resolved);
  const checksums: Record<string, string> = {};
  for (const relative of files) {
    const content = await readFile(path.join(resolved, relative));
    checksums[relative] = `sha256:${createHash("sha256").update(content).digest("hex")}`;
  }
  return checksums;
}

function mapOctokitError(error: unknown): never {
  if (isSkillBuilderError(error)) {
    throw error;
  }
  const status =
    typeof error === "object" && error !== null && "status" in error
      ? (error as { readonly status?: unknown }).status
      : undefined;
  const message = error instanceof Error ? error.message : String(error);

  if (status === 401 || status === 403) {
    throw createError("AUTH_ERROR", `GitHub authentication failed: ${message}`, { cause: error });
  }
  if (status === 404) {
    throw createError("VALIDATION_ERROR", `GitHub resource not found: ${message}`, { cause: error });
  }
  throw createError("INFRA_ERROR", `GitHub request failed: ${message}`, { cause: error });
}

function decodeBase64(content: string): string {
  return Buffer.from(content.replace(/\s/g, ""), "base64").toString("utf8");
}

function encodeBase64(content: string | Buffer): string {
  return Buffer.from(content).toString("base64");
}

/**
 * `SkillRegistry` backed by the GitHub/GHES Git Data API: index reads reuse a branch-SHA cache,
 * and publish/rollback are single atomic branch + commit + PR flows.
 */
export class GitHubRegistryAdapter implements SkillRegistry {
  private readonly options: GitHubRegistryAdapterOptions;
  private readonly octokit: OctokitLike;
  private cachedDefaultBranch: string | null;

  constructor(options: GitHubRegistryAdapterOptions) {
    if (options.octokit === undefined) {
      throw createError(
        "CONFIG_INVALID",
        "GitHubRegistryAdapter requires an Octokit instance; pass one explicitly from the CLI composition root",
      );
    }
    this.options = options;
    this.octokit = options.octokit;
    this.cachedDefaultBranch = options.defaultBranch ?? null;
  }

  get repoKey(): string {
    return `${this.options.auth.hostname}/${this.options.owner}/${this.options.repo}`;
  }

  private get owner(): string {
    return this.options.owner;
  }

  private get repo(): string {
    return this.options.repo;
  }

  private nowIso(): string {
    return (this.options.now?.() ?? new Date()).toISOString();
  }

  async fetchIndex(cache: RegistryCache | null): Promise<RegistryCache> {
    const branch = await this.getDefaultBranch();
    // Callers may pass the cache explicitly; otherwise reuse the on-disk entry so an unchanged
    // repository still costs only one API call.
    const effectiveCache =
      cache ?? (this.options.cacheStore !== undefined ? await this.options.cacheStore.read(this.repoKey) : null);
    try {
      const head = await this.octokit.git.getRef({
        owner: this.owner,
        repo: this.repo,
        ref: `heads/${branch}`,
      });
      const headSha = head.data.object.sha;
      if (effectiveCache !== null && effectiveCache.branchSha === headSha) {
        return effectiveCache;
      }

      const tree = await this.octokit.git.getTree({
        owner: this.owner,
        repo: this.repo,
        tree_sha: headSha,
        recursive: "true",
      });

      const manifests: RegistryCache["manifests"] = {};
      for (const entry of tree.data.tree) {
        const match = /^skills\/([^/]+)\/skill\.manifest\.json$/.exec(entry.path);
        if (match === null) {
          continue;
        }
        const skillName = match[1] as string;
        const cachedEntry = effectiveCache?.manifests[skillName];
        if (cachedEntry !== undefined && cachedEntry.blobSha === entry.sha) {
          manifests[skillName] = cachedEntry;
          continue;
        }
        const blob = await this.octokit.git.getBlob({
          owner: this.owner,
          repo: this.repo,
          file_sha: entry.sha,
        });
        const parsed = SkillManifestSchema.safeParse(JSON.parse(decodeBase64(blob.data.content)));
        if (!parsed.success) {
          throw createError(
            "SCHEMA_MISMATCH",
            `Invalid skill manifest at ${entry.path}: ${parsed.error.message}`,
          );
        }
        manifests[skillName] = { blobSha: entry.sha, manifest: parsed.data };
      }

      const next: RegistryCache = {
        schema_version: ARTIFACT_SCHEMA_VERSION,
        repo: `${this.owner}/${this.repo}`,
        branchSha: headSha,
        manifests,
      };
      await this.options.cacheStore?.write(this.repoKey, next);
      return next;
    } catch (error) {
      return mapOctokitError(error);
    }
  }

  async publishViaPr(
    input: PublishViaPrExtendedInput,
  ): Promise<{ readonly prUrl: string; readonly version: string }> {
    const branch = await this.getDefaultBranch();
    const skillName = input.manifest.skillName;

    try {
      const head = await this.octokit.git.getRef({
        owner: this.owner,
        repo: this.repo,
        ref: `heads/${branch}`,
      });
      const headSha = head.data.object.sha;
      const headTree = await this.octokit.git.getTree({
        owner: this.owner,
        repo: this.repo,
        tree_sha: headSha,
        recursive: "true",
      });

      const existingManifest = await this.readManifestFromTree(headTree.data.tree, skillName);
      const version = bumpSemver(existingManifest?.version ?? null, input.bump);
      const checksums = await computeSkillChecksums(input.skillDir);

      const history = [
        ...(existingManifest?.history ?? []),
        {
          version,
          date: this.nowIso(),
          score: input.evalReport.score,
          triggerF1: input.evalReport.triggerF1,
          qualityWinRate: input.evalReport.qualityWinRate,
          passed: input.evalReport.passed,
          prNumber: null,
          note: undefined,
        },
      ];

      const manifest: SkillManifest = {
        schema_version: ARTIFACT_SCHEMA_VERSION,
        skillName,
        version,
        checksums,
        evalSummary: {
          score: input.evalReport.score,
          triggerF1: input.evalReport.triggerF1,
          qualityWinRate: input.evalReport.qualityWinRate,
          passed: input.evalReport.passed,
          onlyGeneratedTests: input.evalReport.onlyGeneratedTests,
        },
        history,
      };

      const files = await listSkillFiles(path.resolve(input.skillDir));
      const entries: CreateTreeEntry[] = [];
      for (const relative of files) {
        const content = await readFile(path.join(path.resolve(input.skillDir), relative));
        const blob = await this.octokit.git.createBlob({
          owner: this.owner,
          repo: this.repo,
          content: encodeBase64(content),
          encoding: "base64",
        });
        entries.push({
          path: `skills/${skillName}/${relative}`,
          mode: "100644",
          type: "blob",
          sha: blob.data.sha,
        });
      }

      const manifestBlob = await this.octokit.git.createBlob({
        owner: this.owner,
        repo: this.repo,
        content: encodeBase64(`${JSON.stringify(manifest, null, 2)}\n`),
        encoding: "base64",
      });
      entries.push({
        path: `skills/${skillName}/skill.manifest.json`,
        mode: "100644",
        type: "blob",
        sha: manifestBlob.data.sha,
      });

      const newPaths = new Set(entries.map((entry) => entry.path));
      for (const existing of headTree.data.tree) {
        if (existing.path.startsWith(`skills/${skillName}/`) && !newPaths.has(existing.path)) {
          entries.push({ path: existing.path, mode: "100644", type: "blob", sha: null });
        }
      }

      const newTree = await this.octokit.git.createTree({
        owner: this.owner,
        repo: this.repo,
        base_tree: headTree.data.sha,
        tree: entries,
      });
      const commit = await this.octokit.git.createCommit({
        owner: this.owner,
        repo: this.repo,
        message: `feat(skills): publish ${skillName} v${version}`,
        tree: newTree.data.sha,
        parents: [headSha],
      });

      const branchName = `skillbuilder/publish-${skillName}-v${version}-${randomBytes(3).toString("hex")}`;
      await this.octokit.git.createRef({
        owner: this.owner,
        repo: this.repo,
        ref: `refs/heads/${branchName}`,
        sha: commit.data.sha,
      });

      const pr = await this.octokit.pulls.create({
        owner: this.owner,
        repo: this.repo,
        head: branchName,
        base: branch,
        title: `Publish ${skillName} v${version}`,
        body: formatPublishPrBody({
          skillName,
          version,
          evalReport: input.evalReport,
          designDocMarkdown: input.designDocMarkdown,
          ...(input.holdoutEvalCount !== undefined
            ? { holdoutEvalCount: input.holdoutEvalCount }
            : {}),
          ...(input.previousHoldoutScores !== undefined
            ? { previousHoldoutScores: input.previousHoldoutScores.map((item) => item.score) }
            : {}),
          ...(input.scriptFiles !== undefined ? { scriptFiles: input.scriptFiles } : {}),
          ...(input.provenanceSources !== undefined
            ? { provenanceSources: input.provenanceSources }
            : {}),
          ...(input.docsMarkdown !== undefined ? { docsMarkdown: input.docsMarkdown } : {}),
        }),
      });

      return { prUrl: pr.data.html_url, version };
    } catch (error) {
      return mapOctokitError(error);
    }
  }

  async rollbackViaPr(
    skillName: string,
    targetVersion: string,
  ): Promise<{ readonly prUrl: string; readonly newVersion: string }> {
    const branch = await this.getDefaultBranch();

    try {
      const head = await this.octokit.git.getRef({
        owner: this.owner,
        repo: this.repo,
        ref: `heads/${branch}`,
      });
      const headSha = head.data.object.sha;
      const headTree = await this.octokit.git.getTree({
        owner: this.owner,
        repo: this.repo,
        tree_sha: headSha,
        recursive: "true",
      });

      const currentManifest = await this.readManifestFromTree(headTree.data.tree, skillName);
      if (currentManifest === null) {
        throw createError(
          "VALIDATION_ERROR",
          `Skill "${skillName}" is not published in ${this.owner}/${this.repo}`,
        );
      }

      const commits = await this.octokit.repos.listCommits({
        owner: this.owner,
        repo: this.repo,
        path: `skills/${skillName}/skill.manifest.json`,
        per_page: 100,
      });

      let targetTree: readonly TreeEntry[] | null = null;
      let targetManifest: SkillManifest | null = null;
      for (const item of commits.data) {
        const tree = await this.octokit.git.getTree({
          owner: this.owner,
          repo: this.repo,
          tree_sha: item.sha,
          recursive: "true",
        });
        const manifest = await this.readManifestFromTree(tree.data.tree, skillName);
        if (manifest !== null && manifest.version === targetVersion) {
          targetTree = tree.data.tree;
          targetManifest = manifest;
          break;
        }
      }

      if (targetTree === null || targetManifest === null) {
        throw createError(
          "VALIDATION_ERROR",
          `Version "${targetVersion}" of skill "${skillName}" was not found in the commit history`,
        );
      }

      const newVersion = bumpSemver(currentManifest.version, "patch");
      const entries: CreateTreeEntry[] = [];
      const checksums: Record<string, string> = {};
      const skillPrefix = `skills/${skillName}/`;

      for (const entry of targetTree) {
        if (!entry.path.startsWith(skillPrefix) || entry.path.endsWith("/skill.manifest.json")) {
          continue;
        }
        const blob = await this.octokit.git.getBlob({
          owner: this.owner,
          repo: this.repo,
          file_sha: entry.sha,
        });
        const content = Buffer.from(blob.data.content.replace(/\s/g, ""), "base64");
        checksums[entry.path.slice(skillPrefix.length)] = `sha256:${createHash("sha256")
          .update(content)
          .digest("hex")}`;
        const created = await this.octokit.git.createBlob({
          owner: this.owner,
          repo: this.repo,
          content: content.toString("base64"),
          encoding: "base64",
        });
        entries.push({ path: entry.path, mode: "100644", type: "blob", sha: created.data.sha });
      }

      const manifest: SkillManifest = {
        schema_version: ARTIFACT_SCHEMA_VERSION,
        skillName,
        version: newVersion,
        checksums,
        evalSummary: targetManifest.evalSummary,
        history: [
          ...currentManifest.history,
          {
            version: newVersion,
            date: this.nowIso(),
            score: targetManifest.evalSummary?.score ?? null,
            triggerF1: targetManifest.evalSummary?.triggerF1 ?? null,
            qualityWinRate: targetManifest.evalSummary?.qualityWinRate ?? null,
            passed: targetManifest.evalSummary?.passed ?? null,
            prNumber: null,
            note: `rollback về \`${targetVersion}\``,
          },
        ],
      };

      const manifestBlob = await this.octokit.git.createBlob({
        owner: this.owner,
        repo: this.repo,
        content: encodeBase64(`${JSON.stringify(manifest, null, 2)}\n`),
        encoding: "base64",
      });
      entries.push({
        path: `${skillPrefix}skill.manifest.json`,
        mode: "100644",
        type: "blob",
        sha: manifestBlob.data.sha,
      });

      const newPaths = new Set(entries.map((entry) => entry.path));
      for (const existing of headTree.data.tree) {
        if (existing.path.startsWith(skillPrefix) && !newPaths.has(existing.path)) {
          entries.push({ path: existing.path, mode: "100644", type: "blob", sha: null });
        }
      }

      const newTree = await this.octokit.git.createTree({
        owner: this.owner,
        repo: this.repo,
        base_tree: headTree.data.sha,
        tree: entries,
      });
      const commit = await this.octokit.git.createCommit({
        owner: this.owner,
        repo: this.repo,
        message: `feat(skills): roll back ${skillName} to v${targetVersion} as v${newVersion}`,
        tree: newTree.data.sha,
        parents: [headSha],
      });

      const branchName = `skillbuilder/rollback-${skillName}-to-v${targetVersion}-${randomBytes(3).toString("hex")}`;
      await this.octokit.git.createRef({
        owner: this.owner,
        repo: this.repo,
        ref: `refs/heads/${branchName}`,
        sha: commit.data.sha,
      });

      const pr = await this.octokit.pulls.create({
        owner: this.owner,
        repo: this.repo,
        head: branchName,
        base: branch,
        title: `Rollback ${skillName} to v${targetVersion}`,
        body: formatRollbackPrBody({
          skillName,
          newVersion,
          targetVersion,
          historicalEvalSummary: targetManifest.evalSummary,
        }),
      });

      return { prUrl: pr.data.html_url, newVersion };
    } catch (error) {
      return mapOctokitError(error);
    }
  }

  async checkCodeowners(): Promise<{ readonly exists: boolean; readonly protectsScripts: boolean }> {
    const branch = await this.getDefaultBranch();
    try {
      const head = await this.octokit.git.getRef({
        owner: this.owner,
        repo: this.repo,
        ref: `heads/${branch}`,
      });
      const tree = await this.octokit.git.getTree({
        owner: this.owner,
        repo: this.repo,
        tree_sha: head.data.object.sha,
        recursive: "true",
      });
      const codeowners = tree.data.tree.find((entry) =>
        /(?:^|\/)(?:\.github\/)?CODEOWNERS$/.test(entry.path),
      );
      if (codeowners === undefined) {
        return { exists: false, protectsScripts: false };
      }
      const blob = await this.octokit.git.getBlob({
        owner: this.owner,
        repo: this.repo,
        file_sha: codeowners.sha,
      });
      const content = decodeBase64(blob.data.content);
      return {
        exists: true,
        protectsScripts: /skills\/.*scripts/.test(content) || /skills\/\*\/scripts/.test(content),
      };
    } catch (error) {
      return mapOctokitError(error);
    }
  }

  private async readManifestFromTree(
    tree: readonly TreeEntry[],
    skillName: string,
  ): Promise<SkillManifest | null> {
    const targetPath = `skills/${skillName}/skill.manifest.json`;
    const entry = tree.find((candidate) => candidate.path === targetPath);
    if (entry === undefined) {
      return null;
    }
    const blob = await this.octokit.git.getBlob({
      owner: this.owner,
      repo: this.repo,
      file_sha: entry.sha,
    });
    const parsed = SkillManifestSchema.safeParse(JSON.parse(decodeBase64(blob.data.content)));
    if (!parsed.success) {
      throw createError(
        "SCHEMA_MISMATCH",
        `Invalid skill manifest at ${targetPath}: ${parsed.error.message}`,
      );
    }
    return parsed.data;
  }

  private async getDefaultBranch(): Promise<string> {
    if (this.cachedDefaultBranch !== null) {
      return this.cachedDefaultBranch;
    }
    try {
      const response = await this.octokit.repos.get({ owner: this.owner, repo: this.repo });
      this.cachedDefaultBranch = response.data.default_branch;
      return this.cachedDefaultBranch;
    } catch (error) {
      return mapOctokitError(error);
    }
  }

  /** Resolves the repository default branch (`main` is used only when the API omits it). */
  async resolveDefaultBranch(): Promise<string> {
    return this.getDefaultBranch();
  }

  async getFileText(filePath: string): Promise<string | null> {
    const branch = await this.getDefaultBranch();
    try {
      const head = await this.octokit.git.getRef({
        owner: this.owner,
        repo: this.repo,
        ref: `heads/${branch}`,
      });
      const tree = await this.octokit.git.getTree({
        owner: this.owner,
        repo: this.repo,
        tree_sha: head.data.object.sha,
        recursive: "true",
      });
      const entry = tree.data.tree.find((candidate) => candidate.path === filePath);
      if (entry === undefined) {
        return null;
      }
      const blob = await this.octokit.git.getBlob({
        owner: this.owner,
        repo: this.repo,
        file_sha: entry.sha,
      });
      return decodeBase64(blob.data.content);
    } catch (error) {
      return mapOctokitError(error);
    }
  }
}

/** Verifies the skill directory exists before any registry call wastes API quota. */
export async function assertSkillDir(skillDir: string): Promise<void> {
  const stats = await stat(skillDir).catch(() => null);
  if (stats === null || !stats.isDirectory()) {
    throw createError("VALIDATION_ERROR", `Skill directory does not exist: ${skillDir}`, {
      filePath: skillDir,
    });
  }
}
