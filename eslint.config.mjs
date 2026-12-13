import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "coverage/**",
      ".skillbuilder/**",
      ".kiro/**",
      ".cc-sdd-tmp/**",
      ".thinkrail/**",
      "assets/**",
      "docs/**",
      "*.config.*",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/core/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "secretlint",
              message: "Core layer must not import secretlint directly; use SecretScanner port.",
            },
            {
              name: "execa",
              message: "Core layer must not import execa directly; use ports.",
            },
            {
              name: "promptfoo",
              message: "Core layer must not import promptfoo directly; use EvalEngine port.",
            },
            {
              name: "@octokit/rest",
              message: "Core layer must not import @octokit/rest directly; use SourceConnector port.",
            },
            {
              name: "commander",
              message: "Core layer must not import commander.",
            },
            {
              name: "ink",
              message: "Core layer must not import ink.",
            },
            {
              name: "react",
              message: "Core layer must not import react.",
            },
            {
              name: "globby",
              message: "Core layer must not import globby.",
            },
            {
              name: "isbinaryfile",
              message: "Core layer must not import isbinaryfile.",
            },
            {
              name: "mammoth",
              message: "Core layer must not import mammoth.",
            },
            {
              name: "turndown",
              message: "Core layer must not import turndown.",
            },
            {
              name: "unpdf",
              message: "Core layer must not import unpdf.",
            },
            {
              name: "skillbuilder/adapters",
              message: "Core layer must not import adapters.",
            },
            {
              name: "skillbuilder/cli",
              message: "Core layer must not import cli.",
            },
          ],
          patterns: [
            {
              group: [
                "@secretlint/*",
                "@secretlint/**",
                "secretlint/*",
                "execa/*",
                "promptfoo/*",
                "@octokit/*",
              ],
              message: "Core layer must not import infrastructure packages.",
            },
            {
              group: ["**/adapters/**", "**/adapters", "../adapters/**", "../../adapters/**", "../../../adapters/**"],
              message: "Core layer must not import from adapters.",
            },
            {
              group: ["**/cli/**", "**/cli", "../cli/**", "../../cli/**", "../../../cli/**"],
              message: "Core layer must not import from cli.",
            },
          ],
        },
      ],
    },
  },
);
