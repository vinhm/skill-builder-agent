import type { OctokitLike } from "../../../src/adapters/registry/github-registry.js";

interface TreeEntry {
  readonly path: string;
  readonly mode: string;
  readonly type: string;
  readonly sha: string;
}

interface CommitRecord {
  readonly tree: string;
  readonly parents: readonly string[];
  readonly message: string;
}

export interface FakePullRequest {
  readonly head: string;
  readonly base: string;
  readonly title: string;
  readonly body: string;
  readonly url: string;
  readonly commitSha: string;
}

/**
 * In-memory Octokit double implementing only the Git Data API surface the registry adapter
 * uses. It models branch snapshots so publish/rollback flows can be exercised offline.
 */
export class FakeOctokit implements OctokitLike {
  private counter = 0;
  private readonly blobs = new Map<string, string>();
  private readonly trees = new Map<string, readonly TreeEntry[]>();
  private readonly commits = new Map<string, CommitRecord>();
  private readonly refs = new Map<string, string>();
  private readonly commitOrder: string[] = [];
  readonly prs: FakePullRequest[] = [];
  readonly calls: string[] = [];

  constructor(initialFiles: Readonly<Record<string, string>> = {}) {
    const entries: TreeEntry[] = [];
    let snapshot: Record<string, string> = {};
    for (const [filePath, content] of Object.entries(initialFiles)) {
      const sha = this.storeBlob(content);
      entries.push({ path: filePath, mode: "100644", type: "blob", sha });
      snapshot = { ...snapshot, [filePath]: sha };
    }
    const treeSha = this.snapshotTree(entries, snapshot);
    const commitSha = this.commit(treeSha, [], "chore: initial");
    this.refs.set("heads/main", commitSha);
  }

  private nextId(prefix: string): string {
    this.counter += 1;
    return `${prefix}-${this.counter}`;
  }

  private readonly blobContents = new Map<string, string>();
  private readonly treeContents = new Map<string, Record<string, string>>();

  private storeBlob(content: string | Buffer): string {
    const sha = this.nextId("blob");
    const encoded = Buffer.from(content).toString("base64");
    this.blobs.set(sha, encoded);
    this.blobContents.set(sha, Buffer.from(content).toString("utf8"));
    return sha;
  }

  private snapshotTree(entries: readonly TreeEntry[], contents: Record<string, string>): string {
    const sha = this.nextId("tree");
    this.trees.set(sha, entries);
    this.treeContents.set(sha, contents);
    return sha;
  }

  private commit(tree: string, parents: readonly string[], message: string): string {
    const sha = this.nextId("commit");
    this.commits.set(sha, { tree, parents, message });
    this.commitOrder.push(sha);
    return sha;
  }

  private entriesFor(treeSha: string): readonly TreeEntry[] {
    const direct = this.trees.get(treeSha);
    if (direct !== undefined) {
      return direct;
    }
    const commit = this.commits.get(treeSha);
    if (commit !== undefined) {
      return this.trees.get(commit.tree) ?? [];
    }
    throw Object.assign(new Error("Not Found"), { status: 404 });
  }

  private contentsFor(treeSha: string): Record<string, string> {
    const direct = this.treeContents.get(treeSha);
    if (direct !== undefined) {
      return direct;
    }
    const commit = this.commits.get(treeSha);
    if (commit !== undefined) {
      return this.treeContents.get(commit.tree) ?? {};
    }
    throw Object.assign(new Error("Not Found"), { status: 404 });
  }

  /** Applies a PR branch onto `main`, simulating a merge. */
  mergePull(pullIndex: number): void {
    const pull = this.prs[pullIndex];
    if (pull === undefined) {
      throw new Error(`No pull request at index ${pullIndex}`);
    }
    this.refs.set("heads/main", pull.commitSha);
  }

  readonly repos: OctokitLike["repos"] = {
    get: async () => {
      this.calls.push("repos.get");
      return { data: { default_branch: "main" } };
    },
    listCommits: async ({ path: filterPath }) => {
      this.calls.push("repos.listCommits");
      const matches = [...this.commitOrder].reverse().filter((sha) => {
        const commit = this.commits.get(sha);
        if (commit === undefined || filterPath === undefined) {
          return true;
        }
        return this.entriesFor(commit.tree).some((entry) => entry.path === filterPath);
      });
      return { data: matches.map((sha) => ({ sha })) };
    },
  };

  readonly git: OctokitLike["git"] = {
    getRef: async ({ ref }) => {
      this.calls.push("git.getRef");
      const sha = this.refs.get(ref.replace(/^refs\//, ""));
      if (sha === undefined) {
        throw Object.assign(new Error("Not Found"), { status: 404 });
      }
      return { data: { object: { sha } } };
    },
    getTree: async ({ tree_sha }) => {
      this.calls.push("git.getTree");
      const entries = this.entriesFor(tree_sha);
      const sha = this.commits.get(tree_sha)?.tree ?? tree_sha;
      return { data: { sha, tree: entries } };
    },
    getBlob: async ({ file_sha }) => {
      this.calls.push("git.getBlob");
      const content = this.blobs.get(file_sha);
      if (content === undefined) {
        throw Object.assign(new Error("Not Found"), { status: 404 });
      }
      return { data: { content, encoding: "base64" } };
    },
    createBlob: async ({ content }) => {
      this.calls.push("git.createBlob");
      const decoded = Buffer.from(content, "base64").toString("utf8");
      return { data: { sha: this.storeBlob(decoded) } };
    },
    createTree: async ({ base_tree, tree }) => {
      this.calls.push("git.createTree");
      const baseContents = base_tree === undefined ? {} : { ...this.contentsFor(base_tree) };
      const baseEntries = base_tree === undefined ? [] : [...this.entriesFor(base_tree)];
      const byPath = new Map(baseEntries.map((entry) => [entry.path, entry]));

      for (const entry of tree) {
        if (entry.sha === null) {
          byPath.delete(entry.path);
          delete baseContents[entry.path];
          continue;
        }
        byPath.set(entry.path, {
          path: entry.path,
          mode: entry.mode,
          type: entry.type,
          sha: entry.sha,
        });
        baseContents[entry.path] = this.blobContents.get(entry.sha) ?? "";
      }

      const entries = [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
      return { data: { sha: this.snapshotTree(entries, baseContents) } };
    },
    createCommit: async ({ tree, parents, message }) => {
      this.calls.push("git.createCommit");
      return { data: { sha: this.commit(tree, parents, message) } };
    },
    createRef: async ({ ref, sha }) => {
      this.calls.push("git.createRef");
      this.refs.set(ref.replace(/^refs\//, ""), sha);
      return { data: { ref } };
    },
  };

  readonly pulls: OctokitLike["pulls"] = {
    create: async ({ head, base, title, body }) => {
      this.calls.push("pulls.create");
      const commitSha = this.refs.get(`heads/${head}`) ?? "";
      const url = `https://github.example/${head}/pull/${this.prs.length + 1}`;
      this.prs.push({ head, base, title, body, url, commitSha });
      return { data: { html_url: url, number: this.prs.length } };
    },
  };
}
