import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    passWithNoTests: true,
    // Coverage instrumentation makes the pipeline tests CPU-heavy; keep a generous ceiling.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/core/**/*.ts"],
      exclude: ["src/core/index.ts"],
      thresholds: {
        branches: 85,
      },
    },
  },
});
