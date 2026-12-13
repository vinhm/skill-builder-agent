import { readdir, stat } from "node:fs/promises";
import { z } from "zod";
import { describe, expect, it } from "vitest";
import { CliLlmProvider, extractJsonObject } from "../../../src/adapters/llm/cli-llm-provider.js";
import { createSecretRedactor } from "../../../src/core/security/secret-redactor.js";
import { isSkillBuilderError } from "../../../src/core/errors.js";
import type { ProcessResult, RunProcessOptions } from "../../../src/adapters/runtime/process-runner.js";

const OutputSchema = z.object({
  cases: z.array(z.object({ kind: z.string(), prompt: z.string() })).min(1),
});

function processResult(stdout: string, exitCode = 0, stderr = ""): ProcessResult {
  return { exitCode, stdout, stderr, durationMs: 1, timedOut: false };
}

function envelope(resultText: string): string {
  return JSON.stringify({
    result: resultText,
    usage: { input_tokens: 11, output_tokens: 7 },
    total_cost_usd: 0.02,
    model: "claude-test",
  });
}

describe("extractJsonObject", () => {
  it("extracts a fenced JSON object and ignores surrounding prose", () => {
    const extracted = extractJsonObject('Here you go:\n```json\n{"a":{"b":"}"}}\n```\nDone.');
    expect(extracted?.value).toEqual({ a: { b: "}" } });
  });

  it("returns null when there is no JSON object", () => {
    expect(extractJsonObject("no json here")).toBeNull();
    expect(extractJsonObject("{broken")).toBeNull();
  });
});

describe("CliLlmProvider", () => {
  it("runs claude without tools in a throwaway directory and validates the schema", async () => {
    const calls: Array<{ args: readonly string[]; options: RunProcessOptions }> = [];
    const provider = new CliLlmProvider({
      redactor: createSecretRedactor(),
      runProcessFn: async (_command, args, options) => {
        calls.push({ args, options });
        return processResult(envelope('{"cases":[{"kind":"quality","prompt":"p"}]}'));
      },
    });

    const result = await provider.generateStructured(
      "test-gen",
      {
        positiveCount: "1",
        negativeCount: "1",
        qualityCount: "1",
        sources: "source text",
      },
      OutputSchema,
    );

    expect(result.data.cases).toHaveLength(1);
    expect(result.usage).toEqual({ inputTokens: 11, outputTokens: 7, costUsd: 0.02 });
    expect(result.modelUsed).toBe("claude-test");

    const [call] = calls;
    expect(call?.args).toContain("--tools");
    expect(call?.args[call.args.indexOf("--tools") + 1]).toBe("");
    expect(call?.options.input).toContain("source text");
    expect(call?.options.cwd).toBeTruthy();
  });

  it("passes the requested model through", async () => {
    const seenArgs: string[][] = [];
    const provider = new CliLlmProvider({
      redactor: createSecretRedactor(),
      runProcessFn: async (_command, args) => {
        seenArgs.push([...args]);
        return processResult(envelope('{"cases":[{"kind":"quality","prompt":"p"}]}'));
      },
    });

    await provider.generateStructured(
      "test-gen",
      { positiveCount: "1", negativeCount: "1", qualityCount: "1", sources: "s" },
      OutputSchema,
      { model: "claude-judge" },
    );

    expect(seenArgs[0]).toContain("--model");
    expect(seenArgs[0]?.[seenArgs[0].indexOf("--model") + 1]).toBe("claude-judge");
  });

  it("retries a schema violation once and then succeeds", async () => {
    let attempt = 0;
    const inputs: string[] = [];
    const provider = new CliLlmProvider({
      redactor: createSecretRedactor(),
      runProcessFn: async (_command, _args, options) => {
        attempt += 1;
        inputs.push(options.input ?? "");
        return attempt === 1
          ? processResult(envelope('{"cases":[]}'))
          : processResult(envelope('{"cases":[{"kind":"quality","prompt":"p"}]}'));
      },
    });

    const result = await provider.generateStructured(
      "test-gen",
      { positiveCount: "1", negativeCount: "1", qualityCount: "1", sources: "s" },
      OutputSchema,
    );

    expect(attempt).toBe(2);
    expect(result.data.cases).toHaveLength(1);
    expect(inputs[1]).toContain("previous answer was rejected");
  });

  it("throws SCHEMA_MISMATCH after the third failed attempt", async () => {
    const provider = new CliLlmProvider({
      redactor: createSecretRedactor(),
      runProcessFn: async () => processResult(envelope('{"cases":[]}')),
    });

    const error = await provider
      .generateStructured(
        "test-gen",
        { positiveCount: "1", negativeCount: "1", qualityCount: "1", sources: "s" },
        OutputSchema,
      )
      .catch((caught: unknown) => caught);

    expect(isSkillBuilderError(error)).toBe(true);
    if (isSkillBuilderError(error)) {
      expect(error.kind).toBe("SCHEMA_MISMATCH");
      expect(error.details.context?.["maxAttempts"]).toBe(3);
    }
  });

  it("redacts secrets from prompt variables before piping them to claude", async () => {
    const seenInputs: string[] = [];
    const provider = new CliLlmProvider({
      redactor: createSecretRedactor(),
      runProcessFn: async (_command, _args, options) => {
        seenInputs.push(options.input ?? "");
        return processResult(envelope('{"cases":[{"kind":"quality","prompt":"p"}]}'));
      },
    });

    await provider.generateStructured(
      "test-gen",
      {
        positiveCount: "1",
        negativeCount: "1",
        qualityCount: "1",
        sources: "token sk-ant-abcdefghijklmnopqrstuvwxyz012345",
      },
      OutputSchema,
    );

    expect(seenInputs[0]).not.toContain("sk-ant-abcdefghijklmnopqrstuvwxyz012345");
    expect(seenInputs[0]).toContain("[REDACTED:");
  });

  it("surfaces a non-zero exit with empty output as an infrastructure error", async () => {
    const provider = new CliLlmProvider({
      redactor: createSecretRedactor(),
      runProcessFn: async () => processResult("", 2, "claude crashed"),
    });

    const error = await provider
      .generateStructured(
        "test-gen",
        { positiveCount: "1", negativeCount: "1", qualityCount: "1", sources: "s" },
        OutputSchema,
      )
      .catch((caught: unknown) => caught);

    expect(isSkillBuilderError(error)).toBe(true);
    if (isSkillBuilderError(error)) {
      expect(error.kind).toBe("INFRA_ERROR");
      expect(error.message).toContain("claude crashed");
    }
  });
});

describe("CliLlmProvider workspace hygiene", () => {
  it("runs in an empty temporary directory and removes it afterwards", async () => {
    const observed: Array<{ dir: string; entries: string[] }> = [];
    const provider = new CliLlmProvider({
      redactor: createSecretRedactor(),
      runProcessFn: async (_command, _args, options) => {
        const entries = await readdir(options.cwd);
        observed.push({ dir: options.cwd, entries });
        return processResult(envelope('{"cases":[{"kind":"quality","prompt":"p"}]}'));
      },
    });

    await provider.generateStructured(
      "test-gen",
      { positiveCount: "1", negativeCount: "1", qualityCount: "1", sources: "s" },
      OutputSchema,
    );

    expect(observed).toHaveLength(1);
    expect(observed[0]?.entries).toEqual([]);
    await expect(stat(observed[0]?.dir ?? "")).rejects.toThrow();
  });
});
