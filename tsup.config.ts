import { existsSync } from "node:fs";
import { defineConfig } from "tsup";

const candidateEntries: Record<string, string> = {
  "core/index": "src/core/index.ts",
  "adapters/index": "src/adapters/index.ts",
  "cli/index": "src/cli/index.ts",
  "cli/bin": "src/cli/bin.ts",
};

const entry = Object.fromEntries(
  Object.entries(candidateEntries).filter(([, filePath]) => existsSync(filePath)),
);

export default defineConfig({
  entry,
  format: ["esm"],
  target: "node22",
  platform: "node",
  dts: true,
  sourcemap: true,
  clean: true,
  splitting: true,
  treeshake: true,
  outDir: "dist",
});
