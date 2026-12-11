import { lintSource, type SecretLintSourceOptions } from "@secretlint/core";
import { presetRecommend } from "@secretlint/core/builtin";
import type { SecretFinding, SecretScanner } from "../../core/ports/interfaces.js";

type SecretlintCoreConfig = SecretLintSourceOptions["options"]["config"];

/**
 * Configuration options for `SecretlintScanner`.
 */
export interface SecretlintScannerOptions {
  /**
   * Virtual file path passed to Secretlint for rule context and extension matching.
   * Defaults to `"input.txt"`.
   */
  readonly filePath?: string;
}

const DEFAULT_VIRTUAL_FILE_PATH = "input.txt";

function createDefaultConfig(): SecretlintCoreConfig {
  // Use Secretlint v14's built-in preset-recommend ruleset (id: @secretlint/secretlint-rule-preset-recommend),
  // which fixes AWS secret range offsets compared to the deprecated v13 standalone preset package
  // and avoids generic high-entropy rules that trigger false positives on SHA-256 hashes or UUIDs.
  return {
    rules: [
      {
        id: "@secretlint/secretlint-rule-preset-recommend",
        rule: presetRecommend,
        rules: [
          {
            id: "@secretlint/secretlint-rule-aws",
            options: {
              enableIDScanRule: true,
            },
          },
        ],
      },
    ],
  };
}

/**
 * Secretlint-backed implementation of the `SecretScanner` core port.
 */
export class SecretlintScanner implements SecretScanner {
  private readonly filePath: string;
  private readonly config: SecretlintCoreConfig;

  constructor(options: SecretlintScannerOptions = {}) {
    this.filePath = options.filePath ?? DEFAULT_VIRTUAL_FILE_PATH;
    this.config = createDefaultConfig();
  }

  async scan(text: string): Promise<readonly SecretFinding[]> {
    if (text.length === 0) {
      return [];
    }

    const result = await lintSource({
      source: {
        filePath: this.filePath,
        content: text,
        contentType: "text",
      },
      options: {
        config: this.config,
        locale: "en",
        maskSecrets: false,
        noPhysicFilePath: true,
      },
    });

    return result.messages.map((message) => ({
      ruleId: message.ruleId,
      startIndex: message.range[0],
      endIndex: message.range[1],
    }));
  }
}

/**
 * Factory creating a `SecretlintScanner` implementing the `SecretScanner` port.
 */
export function createSecretlintScanner(options?: SecretlintScannerOptions): SecretScanner {
  return new SecretlintScanner(options);
}
