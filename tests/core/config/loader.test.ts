import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, sanitizeConfigSnapshot } from "../../../src/core/config/loader.js";
import {
  FIXED_OPTIMIZE_CONSTANTS,
  FIXED_QUALITY_FLOOR,
  FIXED_SCORING_WEIGHTS,
  SkillBuilderConfigSchema,
} from "../../../src/core/config/schema.js";
import { isSkillBuilderError } from "../../../src/core/errors.js";

describe("ConfigLoader & SkillBuilderConfigSchema", () => {
  const tempDirs: string[] = [];

  async function createTempDir(): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), "sba-config-test-"));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it("exports fixed scoring weights, optimize constants, and quality floor", () => {
    expect(FIXED_SCORING_WEIGHTS).toEqual({ triggerF1: 0.5, qualityWinRate: 0.5 });
    expect(FIXED_OPTIMIZE_CONSTANTS).toEqual({ plateauWindow: 2, minDelta: 0.02 });
    expect(FIXED_QUALITY_FLOOR).toBe(0.6);
  });

  it("returns safe defaults when skillbuilder.config.json is absent", async () => {
    const cwd = await createTempDir();
    const config = await loadConfig({ cwd, env: {} });

    expect(config.design.allowScriptGeneration).toBe(false);
    expect(config.skillCreator.allowScripts).toBe(false);
    expect(config.optimize.maxIterations).toBe(5);
    expect(config.eval.positiveCases).toBe(12);
    expect(config.eval.negativeCases).toBe(12);
    expect(config.eval.qualityCases).toBe(8);
    expect(config.eval.holdoutRatio).toBe(0.7);
    expect(config.eval.repeats).toBe(1);
    expect(config.eval.concurrency).toBe(2);
    expect(config.eval.seed).toBe(42);
    expect(config.budget.maxAgentCalls).toBe(100);
    expect(config.budget.maxCostUsd).toBeNull();
    expect(config.budget.maxTokens).toBeNull();
    expect(config.budget.maxMinutes).toBe(30);
    expect(config.mcp.allowedReadTools).toEqual({});
    expect(config.github.apiUrl).toBe("https://api.github.com");
  });

  it("parses skillbuilder.config.example.json cleanly", async () => {
    const examplePath = path.resolve(process.cwd(), "skillbuilder.config.example.json");
    const raw = JSON.parse(await readFile(examplePath, "utf8")) as unknown;
    const parsed = SkillBuilderConfigSchema.parse(raw);

    expect(parsed.design.allowScriptGeneration).toBe(false);
    expect(parsed.skillCreator.allowScripts).toBe(false);
    expect(parsed.eval.holdoutRatio).toBe(0.7);
  });

  it("merges cliOverrides > env.GITHUB_API_URL > file > defaults and ignores SKILLBUILDER_* env vars", async () => {
    const cwd = await createTempDir();
    await writeFile(
      path.join(cwd, "skillbuilder.config.json"),
      JSON.stringify({
        optimize: { maxIterations: 3 },
        github: { apiUrl: "https://file.example.com/api/v3", registryRepo: "org/skills" },
        mcp: { allowedReadTools: { notion: ["get_page"] } },
      }),
      "utf8",
    );

    const fromEnvAndFile = await loadConfig({
      cwd,
      env: {
        GITHUB_API_URL: "https://env.example.com/api/v3",
        SKILLBUILDER_MAX_ITERATIONS: "99",
        SKILLBUILDER_DESIGN_ALLOW_SCRIPT_GENERATION: "true",
        SKILLBUILDER_BUDGET_MAX_AGENT_CALLS: "9999",
      },
    });

    expect(fromEnvAndFile.optimize.maxIterations).toBe(3);
    expect(fromEnvAndFile.design.allowScriptGeneration).toBe(false);
    expect(fromEnvAndFile.budget.maxAgentCalls).toBe(100);
    expect(fromEnvAndFile.github.apiUrl).toBe("https://env.example.com/api/v3");
    expect(fromEnvAndFile.github.registryRepo).toBe("org/skills");
    expect(fromEnvAndFile.mcp.allowedReadTools).toEqual({ notion: ["get_page"] });

    const withCli = await loadConfig({
      cwd,
      env: { GITHUB_API_URL: "https://env.example.com/api/v3" },
      cliOverrides: {
        optimize: { maxIterations: 7 },
        github: { apiUrl: "https://cli.example.com/api/v3" },
      },
    });

    expect(withCli.optimize.maxIterations).toBe(7);
    expect(withCli.github.apiUrl).toBe("https://cli.example.com/api/v3");
    expect(withCli.github.registryRepo).toBe("org/skills");
  });

  it("throws CONFIG_INVALID with configKey on out-of-range, even repeats, or negative iterations", async () => {
    const cwd = await createTempDir();

    await writeFile(
      path.join(cwd, "skillbuilder.config.json"),
      JSON.stringify({ eval: { holdoutRatio: 1.5 } }),
      "utf8",
    );
    await expect(loadConfig({ cwd, env: {} })).rejects.toSatisfy((err: unknown) => {
      return (
        isSkillBuilderError(err) &&
        err.kind === "CONFIG_INVALID" &&
        err.details.configKey === "eval.holdoutRatio"
      );
    });

    await writeFile(
      path.join(cwd, "skillbuilder.config.json"),
      JSON.stringify({ eval: { repeats: 2 } }),
      "utf8",
    );
    await expect(loadConfig({ cwd, env: {} })).rejects.toSatisfy((err: unknown) => {
      return (
        isSkillBuilderError(err) &&
        err.kind === "CONFIG_INVALID" &&
        err.details.configKey === "eval.repeats"
      );
    });

    await writeFile(
      path.join(cwd, "skillbuilder.config.json"),
      JSON.stringify({ optimize: { maxIterations: -1 } }),
      "utf8",
    );
    await expect(loadConfig({ cwd, env: {} })).rejects.toSatisfy((err: unknown) => {
      return (
        isSkillBuilderError(err) &&
        err.kind === "CONFIG_INVALID" &&
        err.details.configKey === "optimize.maxIterations"
      );
    });
  });

  it("rejects unknown or secret-bearing keys in config file and invalid cliOverrides", async () => {
    const cwd = await createTempDir();

    await writeFile(
      path.join(cwd, "skillbuilder.config.json"),
      JSON.stringify({ github: { token: "ghp_1234567890abcdef" } }),
      "utf8",
    );
    await expect(loadConfig({ cwd, env: {} })).rejects.toSatisfy((err: unknown) => {
      return (
        isSkillBuilderError(err) &&
        err.kind === "CONFIG_INVALID" &&
        err.details.configKey === "github.token"
      );
    });

    await writeFile(
      path.join(cwd, "skillbuilder.config.json"),
      JSON.stringify({ optimize: { unlimited: true } }),
      "utf8",
    );
    await expect(loadConfig({ cwd, env: {} })).rejects.toSatisfy((err: unknown) => {
      return (
        isSkillBuilderError(err) &&
        err.kind === "CONFIG_INVALID" &&
        err.details.configKey === "optimize.unlimited"
      );
    });

    await writeFile(path.join(cwd, "skillbuilder.config.json"), JSON.stringify({}), "utf8");
    await expect(
      loadConfig({
        cwd,
        env: {},
        cliOverrides: { eval: { repeats: 4 } },
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        isSkillBuilderError(err) &&
        err.kind === "CONFIG_INVALID" &&
        err.details.configKey === "eval.repeats"
      );
    });
  });

  it("rejects malformed JSON or non-object config files with CONFIG_INVALID and filePath", async () => {
    const cwd = await createTempDir();
    const configPath = path.join(cwd, "skillbuilder.config.json");

    await writeFile(configPath, "{ invalid json", "utf8");
    await expect(loadConfig({ cwd, env: {} })).rejects.toSatisfy((err: unknown) => {
      return (
        isSkillBuilderError(err) &&
        err.kind === "CONFIG_INVALID" &&
        err.details.filePath === configPath
      );
    });

    await writeFile(configPath, "[]", "utf8");
    await expect(loadConfig({ cwd, env: {} })).rejects.toSatisfy((err: unknown) => {
      return (
        isSkillBuilderError(err) &&
        err.kind === "CONFIG_INVALID" &&
        err.details.filePath === configPath
      );
    });
  });

  it("sanitizes config snapshots by stripping URL credentials, token strings, and unexpected secret keys", () => {
    const base = SkillBuilderConfigSchema.parse({
      github: { apiUrl: "https://x-access-token:ghp_secret123@github.example.com/api/v3" },
      runner: { model: "sk-ant-api03-verysecretkey1234567890" },
    });
    const dirty = {
      ...base,
      anthropicApiKey: "sk-ant-should-be-stripped",
      github: {
        ...base.github,
        token: "ghp_should_be_stripped",
      },
    } as typeof base;

    const sanitized = sanitizeConfigSnapshot(dirty);
    const serialized = JSON.stringify(sanitized);

    expect(sanitized.github.apiUrl).toBe("https://github.example.com/api/v3");
    expect(serialized).not.toContain("ghp_secret123");
    expect(serialized).not.toContain("ghp_should_be_stripped");
    expect(serialized).not.toContain("sk-ant-");
    expect(serialized).not.toContain("anthropicApiKey");
    expect((sanitized.github as Record<string, unknown>)["token"]).toBeUndefined();
    // Original input must not be mutated
    expect(base.github.apiUrl).toContain("ghp_secret123");
  });
});
