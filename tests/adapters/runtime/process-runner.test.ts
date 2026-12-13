import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_MAX_BUFFER_BYTES,
  ENV_ALLOWLIST,
  buildChildEnv,
  runProcess,
} from "../../../src/adapters/runtime/process-runner.js";

let workDir: string;

beforeEach(async () => {
  workDir = await mkdtemp(path.join(os.tmpdir(), "sba-proc-test-"));
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe("buildChildEnv", () => {
  it("keeps only allowlisted variables and drops credentials", () => {
    const env = buildChildEnv(
      { SBA_TEST_VAR: "extra" },
      {
        PATH: "/usr/bin",
        HOME: "/home/dev",
        ANTHROPIC_API_KEY: "sk-ant-secret",
        GITHUB_TOKEN: "ghp_secret",
      },
    );

    expect(env["PATH"]).toBe("/usr/bin");
    expect(env["HOME"]).toBe("/home/dev");
    expect(env["SBA_TEST_VAR"]).toBe("extra");
    expect(env["ANTHROPIC_API_KEY"]).toBeUndefined();
    expect(env["GITHUB_TOKEN"]).toBeUndefined();
  });

  it("exposes a non-empty allowlist without credential names", () => {
    expect(ENV_ALLOWLIST.length).toBeGreaterThan(10);
    expect(ENV_ALLOWLIST).not.toContain("ANTHROPIC_API_KEY");
    expect(ENV_ALLOWLIST).not.toContain("GITHUB_TOKEN");
  });
});

describe("runProcess", () => {
  it("isolates the child environment from the parent process", async () => {
    process.env["ANTHROPIC_API_KEY"] = "sk-ant-should-not-leak";
    try {
      const result = await runProcess(
        process.execPath,
        [
          "-e",
          "console.log(JSON.stringify({api:process.env.ANTHROPIC_API_KEY??null,extra:process.env.SBA_EXTRA??null}))",
        ],
        { cwd: workDir, timeoutMs: 30_000, extraEnv: { SBA_EXTRA: "ok" } },
      );

      expect(result.exitCode).toBe(0);
      const printed = JSON.parse(result.stdout.trim()) as {
        api: string | null;
        extra: string | null;
      };
      expect(printed.api).toBeNull();
      expect(printed.extra).toBe("ok");
    } finally {
      delete process.env["ANTHROPIC_API_KEY"];
    }
  });

  it("pipes large input through stdin", async () => {
    const payload = "x".repeat(1024 * 1024);
    const result = await runProcess(
      process.execPath,
      ["-e", "let d='';process.stdin.on('data',(c)=>d+=c).on('end',()=>console.log(d.length))"],
      { cwd: workDir, input: payload, timeoutMs: 30_000 },
    );

    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toBe(String(payload.length));
  });

  it("captures the exit code and stderr of a failing child", async () => {
    const result = await runProcess(
      process.execPath,
      ["-e", "console.error('boom');process.exit(7)"],
      { cwd: workDir, timeoutMs: 30_000 },
    );

    expect(result.exitCode).toBe(7);
    expect(result.stderr).toContain("boom");
    expect(result.timedOut).toBe(false);
  });

  it("reports timedOut when the child exceeds the timeout", async () => {
    const result = await runProcess(process.execPath, ["-e", "setInterval(()=>{},1000)"], {
      cwd: workDir,
      timeoutMs: 400,
    });

    expect(result.timedOut).toBe(true);
    expect(result.exitCode).not.toBe(0);
  }, 20_000);

  it("kills the whole process tree, leaving no grandchild behind", async () => {
    const marker = path.join(workDir, "grandchild-survived.txt");
    const childScript = path.join(workDir, "child.cjs");
    const parentScript = path.join(workDir, "parent.cjs");
    await writeFile(
      childScript,
      "setTimeout(() => require('node:fs').writeFileSync(process.argv[2], 'x'), 1500);\n",
      "utf8",
    );
    await writeFile(
      parentScript,
      [
        "const { spawn } = require('node:child_process');",
        `spawn(process.execPath, [${JSON.stringify(childScript)}, process.argv[2]], { stdio: 'ignore' });`,
        "setInterval(() => {}, 1000);",
      ].join("\n"),
      "utf8",
    );

    const result = await runProcess(process.execPath, [parentScript, marker], {
      cwd: workDir,
      timeoutMs: 400,
    });
    expect(result.timedOut).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 2200));
    const markerExists = await stat(marker).then(
      () => true,
      () => false,
    );
    expect(markerExists).toBe(false);
  }, 25_000);

  it("caps captured output at maxBufferBytes instead of buffering without bound", async () => {
    const result = await runProcess(
      process.execPath,
      ["-e", "process.stdout.write('y'.repeat(200000))"],
      { cwd: workDir, timeoutMs: 30_000, maxBufferBytes: 1024 },
    );

    expect(result.timedOut).toBe(false);
    expect(result.stdout.length).toBeLessThanOrEqual(1024);
    expect(DEFAULT_MAX_BUFFER_BYTES).toBe(50 * 1024 * 1024);
  });
});
