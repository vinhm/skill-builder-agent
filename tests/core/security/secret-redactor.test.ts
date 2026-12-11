import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isSkillBuilderError, SkillBuilderError } from "../../../src/core/errors.js";
import type { SecretFinding, SecretScanner } from "../../../src/core/ports/interfaces.js";
import {
  assertNoSecrets,
  createSecretRedactor,
  DefaultSecretRedactor,
  redactSecrets,
} from "../../../src/core/security/secret-redactor.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "sba-secret-redactor-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe("SecretRedactor", () => {
  describe("custom provider rules", () => {
    it("redacts Notion secret_ and ntn_ tokens", async () => {
      const redactor = createSecretRedactor();
      const legacyToken = `secret_${"aB12cD34eF56gH78iJ90kL12mN34oP56qR78sT90uVw"}`;
      const modernToken = `ntn_${"1234567890abcdefGHIJKLMNOPQRSTUVWXYZ12345"}`;
      const input = `NOTION_TOKEN=${legacyToken}\nNOTION_V2="${modernToken}"`;

      const result = await redactor.redact(input);

      expect(result.sanitized).toBe(
        'NOTION_TOKEN=[REDACTED:notion-token]\nNOTION_V2="[REDACTED:notion-token]"',
      );
      expect(result.redactedCount).toBe(2);
      expect(result.rules).toEqual(["notion-token"]);
    });

    it("redacts Anthropic API keys", async () => {
      const redactor = createSecretRedactor();
      const anthropicKey = "sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_abc";
      const result = await redactor.redact(`Authorization: Bearer ${anthropicKey}`);

      expect(result.sanitized).toBe("Authorization: Bearer [REDACTED:anthropic-api-key]");
      expect(result.redactedCount).toBe(1);
      expect(result.rules).toEqual(["anthropic-api-key"]);
    });

    it("redacts Atlassian API tokens", async () => {
      const redactor = createSecretRedactor();
      const atlassianToken = "ATATT3xFfGF0AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_=-AaBb";
      const result = await redactor.redact(`ATLASSIAN_API_TOKEN=${atlassianToken}`);

      expect(result.sanitized).toBe("ATLASSIAN_API_TOKEN=[REDACTED:atlassian-api-token]");
      expect(result.redactedCount).toBe(1);
      expect(result.rules).toEqual(["atlassian-api-token"]);
    });

    it("redacts Backlog API keys only when paired with Backlog key context", async () => {
      const redactor = createSecretRedactor();
      const key1 = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
      const key2 = "0123456789abcdef0123456789abcdef01234567";
      const input = [
        `backlog_api_key="${key1}"`,
        `BACKLOG-API-KEY: ${key2}`,
      ].join("\n");

      const result = await redactor.redact(input);

      expect(result.sanitized).toBe(
        'backlog_api_key="[REDACTED:backlog-api-key]"\nBACKLOG-API-KEY: [REDACTED:backlog-api-key]',
      );
      expect(result.redactedCount).toBe(2);
      expect(result.rules).toEqual(["backlog-api-key"]);
    });
  });

  describe("SecretScanner port integration and span merging", () => {
    it("combines async SecretScanner findings with custom rules", async () => {
      const githubPat = "ghp_1234567890abcdef1234567890abcdef1234";
      const awsKey = "AKIAIOSFODNN7EXAMPLE";
      const privateKey = "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----";
      const notionToken = `ntn_${"A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0"}`;

      const scanner: SecretScanner = {
        async scan(text: string): Promise<readonly SecretFinding[]> {
          const findings: SecretFinding[] = [];
          const ghIdx = text.indexOf(githubPat);
          if (ghIdx !== -1) {
            findings.push({
              ruleId: "github-pat",
              startIndex: ghIdx,
              endIndex: ghIdx + githubPat.length,
            });
          }
          const awsIdx = text.indexOf(awsKey);
          if (awsIdx !== -1) {
            findings.push({
              ruleId: "aws-access-key",
              startIndex: awsIdx,
              endIndex: awsIdx + awsKey.length,
            });
          }
          const pkIdx = text.indexOf(privateKey);
          if (pkIdx !== -1) {
            findings.push({
              ruleId: "private-key",
              startIndex: pkIdx,
              endIndex: pkIdx + privateKey.length,
            });
          }
          return findings;
        },
      };

      const redactor = new DefaultSecretRedactor(scanner);
      const input = `gh=${githubPat}\naws=${awsKey}\nnotion=${notionToken}\n${privateKey}`;
      const result = await redactor.redact(input);

      expect(result.sanitized).toBe(
        "gh=[REDACTED:github-pat]\naws=[REDACTED:aws-access-key]\nnotion=[REDACTED:notion-token]\n[REDACTED:private-key]",
      );
      expect(result.redactedCount).toBe(4);
      expect(result.rules).toContain("github-pat");
      expect(result.rules).toContain("aws-access-key");
      expect(result.rules).toContain("notion-token");
      expect(result.rules).toContain("private-key");
    });

    it("merges overlapping findings without corrupting character offsets", async () => {
      const anthropicKey = "sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
      const prefix = "prefix ";
      const suffix = " suffix";
      const input = `${prefix}${anthropicKey}${suffix}`;
      const keyStart = prefix.length;
      const keyEnd = keyStart + anthropicKey.length;

      const scanner: SecretScanner = {
        async scan(): Promise<readonly SecretFinding[]> {
          return [
            { ruleId: "scanner-partial-left", startIndex: keyStart, endIndex: keyStart + 18 },
            { ruleId: "scanner-partial-right", startIndex: keyStart + 10, endIndex: keyEnd },
          ];
        },
      };

      const redactor = createSecretRedactor(scanner);
      const result = await redactor.redact(input);

      expect(result.sanitized).toBe("prefix [REDACTED:anthropic-api-key] suffix");
      expect(result.redactedCount).toBe(1);
      expect(result.rules).toContain("anthropic-api-key");
      expect(result.rules).toContain("scanner-partial-left");
      expect(result.rules).toContain("scanner-partial-right");
    });

    it("keeps adjacent non-overlapping findings separate", async () => {
      const input = "SECRET_ONE_SECRET_TWO";
      const scanner: SecretScanner = {
        async scan(): Promise<readonly SecretFinding[]> {
          return [
            { ruleId: "rule-a", startIndex: 0, endIndex: 10 },
            { ruleId: "rule-b", startIndex: 10, endIndex: 21 },
          ];
        },
      };

      const result = await redactSecrets(input, scanner);
      expect(result.sanitized).toBe("[REDACTED:rule-a][REDACTED:rule-b]");
      expect(result.redactedCount).toBe(2);
      expect(result.rules).toEqual(["rule-a", "rule-b"]);
    });

    it("safely ignores invalid or out-of-bounds spans from SecretScanner", async () => {
      const scanner: SecretScanner = {
        async scan(text: string): Promise<readonly SecretFinding[]> {
          return [
            { ruleId: "empty-span", startIndex: 3, endIndex: 3 },
            { ruleId: "reversed-span", startIndex: 5, endIndex: 2 },
            { ruleId: "nan-span", startIndex: Number.NaN, endIndex: 4 },
            { ruleId: "clamped-span", startIndex: -5, endIndex: text.length + 100 },
          ];
        },
      };

      const result = await redactSecrets("hello", scanner);
      expect(result.sanitized).toBe("[REDACTED:clamped-span]");
      expect(result.redactedCount).toBe(1);
      expect(result.rules).toEqual(["clamped-span"]);
    });

    it("wraps unexpected SecretScanner errors as SkillBuilderError INFRA_ERROR", async () => {
      const failingScanner: SecretScanner = {
        async scan(): Promise<readonly SecretFinding[]> {
          throw new Error("scanner crashed");
        },
      };

      const redactor = createSecretRedactor(failingScanner);
      await expect(redactor.redact("some non-empty text")).rejects.toMatchObject({
        kind: "INFRA_ERROR",
      });
    });

    it("returns empty result immediately for empty input", async () => {
      let called = false;
      const scanner: SecretScanner = {
        async scan(): Promise<readonly SecretFinding[]> {
          called = true;
          return [];
        },
      };

      const result = await redactSecrets("", scanner);
      expect(result).toEqual({ sanitized: "", redactedCount: 0, rules: [] });
      expect(called).toBe(false);
    });
  });

  describe("false-positive protection", () => {
    it("does not redact SHA-256 hashes, UUIDs, or ordinary base64 strings", async () => {
      const redactor = createSecretRedactor();
      const sha256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
      const uuid = "550e8400-e29b-41d4-a716-446655440000";
      const base64 = "SGVsbG8sIHdvcmxkISBUaGlzIGlzIGEgYmFzZTY0IHN0cmluZyBmb3IgdGVzdGluZy4=";
      const standaloneAlnum = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
      const input = [
        `digest=sha256:${sha256}`,
        `id=${uuid}`,
        `payload=${base64}`,
        `commit=${standaloneAlnum}`,
      ].join("\n");

      const result = await redactor.redact(input);

      expect(result.sanitized).toBe(input);
      expect(result.redactedCount).toBe(0);
      expect(result.rules).toEqual([]);
    });
  });

  describe("assertNoSecrets", () => {
    it("resolves cleanly for directories with text files and binary assets", async () => {
      const dir = await makeTempDir();
      await mkdir(path.join(dir, "references"), { recursive: true });
      await writeFile(path.join(dir, "SKILL.md"), "# My Skill\n\nSafe instructions with Vietnamese: Tiếng Việt.\n");
      await writeFile(
        path.join(dir, "references", "checksums.txt"),
        "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855\nuuid:550e8400-e29b-41d4-a716-446655440000\n",
      );
      // Binary file with null bytes and invalid UTF-8 sequences
      await writeFile(
        path.join(dir, "icon.png"),
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe]),
      );

      await expect(assertNoSecrets(dir)).resolves.toBeUndefined();
    });

    it("throws SkillBuilderError(SECRET_DETECTED) with violating filePath and without leaking secret value", async () => {
      const dir = await makeTempDir();
      await mkdir(path.join(dir, "scripts"), { recursive: true });
      const secretToken = "sk-ant-api03-SecretValueThatMustNotLeakInErrors12345";
      const secretFile = path.join(dir, "scripts", "helper.sh");

      await writeFile(path.join(dir, "SKILL.md"), "# Safe skill\n");
      await writeFile(secretFile, `export ANTHROPIC_API_KEY="${secretToken}"\n`);

      const redactor = createSecretRedactor();
      let caught: unknown;
      try {
        await redactor.assertNoSecrets(dir);
      } catch (err) {
        caught = err;
      }

      expect(isSkillBuilderError(caught)).toBe(true);
      const err = caught as SkillBuilderError;
      expect(err.kind).toBe("SECRET_DETECTED");
      expect(err.details.filePath).toBe(secretFile);
      expect(err.message).toContain("helper.sh");
      expect(err.message).toContain("anthropic-api-key");
      expect(err.message).not.toContain(secretToken);
      expect(JSON.stringify(err.details)).not.toContain(secretToken);
    });

    it("detects secrets found by injected SecretScanner in nested files and dotfiles", async () => {
      const dir = await makeTempDir();
      const envFile = path.join(dir, ".env");
      await writeFile(envFile, "GITHUB_TOKEN=ghp_1234567890abcdef1234567890abcdef1234\n");

      const scanner: SecretScanner = {
        async scan(text: string): Promise<readonly SecretFinding[]> {
          const idx = text.indexOf("ghp_");
          if (idx === -1) {
            return [];
          }
          return [{ ruleId: "github-pat", startIndex: idx, endIndex: idx + 40 }];
        },
      };

      await expect(assertNoSecrets(dir, scanner)).rejects.toMatchObject({
        kind: "SECRET_DETECTED",
        details: {
          filePath: envFile,
        },
      });
    });

    it("skips .git metadata and symlinks when scanning a skill directory", async () => {
      const dir = await makeTempDir();
      const gitDir = path.join(dir, ".git");
      await mkdir(gitDir, { recursive: true });
      await writeFile(
        path.join(gitDir, "config"),
        "token = sk-ant-api03-InsideGitDirIgnoredByScan1234567890\n",
      );
      await writeFile(path.join(dir, "SKILL.md"), "# Clean skill\n");

      const outsideFile = path.join(await makeTempDir(), "outside.txt");
      await writeFile(outsideFile, "sk-ant-api03-OutsideTargetIgnoredViaSymlink1234567\n");
      try {
        await symlink(outsideFile, path.join(dir, "link.txt"));
      } catch {
        // Symlink creation may require elevated privileges on some Windows setups.
      }

      await expect(assertNoSecrets(dir)).resolves.toBeUndefined();
    });

    it("throws VALIDATION_ERROR when dirPath does not exist or is not a directory", async () => {
      const dir = await makeTempDir();
      const missingDir = path.join(dir, "missing");
      const filePath = path.join(dir, "file.txt");
      await writeFile(filePath, "hello");

      await expect(assertNoSecrets(missingDir)).rejects.toMatchObject({
        kind: "VALIDATION_ERROR",
        details: { filePath: missingDir },
      });
      await expect(assertNoSecrets(filePath)).rejects.toMatchObject({
        kind: "VALIDATION_ERROR",
        details: { filePath },
      });
    });
  });
});
