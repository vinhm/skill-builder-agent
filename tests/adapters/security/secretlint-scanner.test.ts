import { describe, expect, it } from "vitest";
import { createSecretRedactor } from "../../../src/core/security/secret-redactor.js";
import {
  createSecretlintScanner,
  SecretlintScanner,
} from "../../../src/adapters/security/secretlint-scanner.js";

describe("SecretlintScanner", () => {
  it("detects a GitHub personal access token with exact character offsets", async () => {
    const scanner = createSecretlintScanner();
    const githubPat = `ghp_${"aB12cD34eF56gH78iJ90kL12mN34oP56qR78"}`;
    const input = `Authorization: Bearer ${githubPat}\nDone.`;

    const findings = await scanner.scan(input);

    expect(findings.length).toBeGreaterThanOrEqual(1);
    const finding = findings.find(
      (item) => input.slice(item.startIndex, item.endIndex) === githubPat,
    );
    expect(finding).toBeDefined();
    expect(finding?.ruleId).toContain("github");
  });

  it("preserves exact UTF-16 string indices after multibyte Unicode characters", async () => {
    const scanner = createSecretlintScanner({ filePath: "notes.md" });
    const githubPat = `ghp_${"zY98xW76vU54tS32rQ10pO98nM76lK54jI32"}`;
    const prefix = "Khóa bí mật tiếng Việt 🔐: ";
    const input = `${prefix}${githubPat} — end`;

    const findings = await scanner.scan(input);

    expect(findings).toHaveLength(1);
    expect(findings[0]?.startIndex).toBe(prefix.length);
    expect(findings[0]?.endIndex).toBe(prefix.length + githubPat.length);
    expect(input.slice(findings[0]!.startIndex, findings[0]!.endIndex)).toBe(githubPat);
  });

  it("detects AWS secret access keys and access key IDs with exact offsets", async () => {
    const scanner = new SecretlintScanner();
    const accessKeyId = "AKIA9876543210ZYXWVU";
    const secretAccessKey = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789+/ab";
    const input = [
      `AWS_ACCESS_KEY_ID=${accessKeyId}`,
      `AWS_SECRET_ACCESS_KEY=${secretAccessKey}`,
    ].join("\n");

    const findings = await scanner.scan(input);

    const matchedTexts = findings.map((f) => input.slice(f.startIndex, f.endIndex));
    expect(matchedTexts).toContain(secretAccessKey);
    expect(matchedTexts).toContain(accessKeyId);
    for (const finding of findings) {
      expect(finding.ruleId).toContain("aws");
    }
  });

  it("detects PEM private keys across multiple lines", async () => {
    const scanner = createSecretlintScanner();
    const bodyLine1 = "MIIEowIBAAKCAQEA7V5f2Q9w8R1tY3uI5oP7aS9dF1gH3jK5lZ7xC9vB1nM3qW5e";
    const bodyLine2 = "R7tY9uI1oP3aS5dF7gH9jK1lZ3xC5vB7nM9qW1eR3tY5uI7oP9aS1dF3gH5jK7lZ";
    const privateKey = [
      "-----BEGIN RSA PRIVATE KEY-----",
      bodyLine1,
      bodyLine2,
      "-----END RSA PRIVATE KEY-----",
    ].join("\n");
    const input = `prefix\n${privateKey}\nsuffix`;

    const findings = await scanner.scan(input);

    expect(findings.length).toBeGreaterThanOrEqual(1);
    const pkFinding = findings.find((item) => item.ruleId.includes("privatekey"));
    expect(pkFinding).toBeDefined();
    expect(input.slice(pkFinding!.startIndex, pkFinding!.endIndex)).toBe(privateKey);
  });

  it("produces zero findings on SHA-256 hashes, UUIDs, and ordinary base64 strings", async () => {
    const scanner = createSecretlintScanner();
    const sha256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    const uuid = "550e8400-e29b-41d4-a716-446655440000";
    const base64 = "SGVsbG8sIHdvcmxkISBUaGlzIGlzIGEgYmFzZTY0IHN0cmluZyBmb3IgdGVzdGluZy4=";
    const randomHex = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
    const input = [
      `sha256:${sha256}`,
      `request_id=${uuid}`,
      `payload=${base64}`,
      `checksum=${randomHex}`,
    ].join("\n");

    const findings = await scanner.scan(input);

    expect(findings).toEqual([]);
  });

  it("returns empty array for empty input and integrates with DefaultSecretRedactor", async () => {
    const scanner = createSecretlintScanner();
    expect(await scanner.scan("")).toEqual([]);

    const redactor = createSecretRedactor(scanner);
    const githubPat = `ghp_${"xY98zW76vU54tS32rQ10pO98nM76lK54jI32"}`;
    const awsKeyId = "AKIA1122334455667788";
    const awsSecret = "ZzYyXxWwVvUuTtSsRrQqPpOoNnMmLlKkJjIiHhGg";
    const notionToken = `ntn_${"A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0"}`;
    const anthropicKey = "sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_abc";
    const atlassianToken = "ATATT3xFfGF0AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_=-AaBb";
    const backlogKey = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
    const sha256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    const uuid = "550e8400-e29b-41d4-a716-446655440000";

    const input = [
      `token=${githubPat}`,
      `AWS_ACCESS_KEY_ID=${awsKeyId}`,
      `AWS_SECRET_ACCESS_KEY=${awsSecret}`,
      `NOTION=${notionToken}`,
      `ANTHROPIC=${anthropicKey}`,
      `ATLASSIAN=${atlassianToken}`,
      `backlog_api_key=${backlogKey}`,
      `digest=${sha256}`,
      `id=${uuid}`,
    ].join("\n");

    const redacted = await redactor.redact(input);

    expect(redacted.redactedCount).toBe(7);
    expect(redacted.sanitized).not.toContain(githubPat);
    expect(redacted.sanitized).not.toContain(awsKeyId);
    expect(redacted.sanitized).not.toContain(awsSecret);
    expect(redacted.sanitized).not.toContain(notionToken);
    expect(redacted.sanitized).not.toContain(anthropicKey);
    expect(redacted.sanitized).not.toContain(atlassianToken);
    expect(redacted.sanitized).not.toContain(backlogKey);
    expect(redacted.sanitized).toContain(sha256);
    expect(redacted.sanitized).toContain(uuid);
  });
});
