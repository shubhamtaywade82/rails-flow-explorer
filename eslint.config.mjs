import js from "@eslint/js";
import tseslint from "typescript-eslint";
import { frozenInputPaths } from "./scripts/frozen-inputs.mjs";

export default tseslint.config(
  {
    // Frozen experiment inputs are protected from lint fixes and reformatting. Their exclusion is derived from the
    // freeze manifests (scripts/frozen-inputs.mjs) and each one is hash-verified by `pnpm verify:frozen` instead.
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/coverage/**",
      "storage/**",
      ".claude/**",
      // Generated run output, gitignored by spikes/s0/captures/.gitignore. It is not source and is absent from a clean checkout.
      "spikes/s0/captures/raw/**",
      ...frozenInputPaths(),
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "max-lines": ["warn", { max: 300, skipBlankLines: true, skipComments: true }],
      "max-lines-per-function": ["warn", { max: 35, skipBlankLines: true, skipComments: true }],
      "max-depth": ["warn", 3],
      "max-params": ["warn", 4],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // Spike experiments and repository tooling are Node.js ESM scripts. Only these files get Node.js globals, so
    // browser-facing source (apps/, packages/) is unaffected. The names declared are the ones these scripts use.
    files: ["spikes/**/*.mjs", "scripts/**/*.mjs"],
    languageOptions: {
      globals: {
        Buffer: "readonly",
        clearTimeout: "readonly",
        console: "readonly",
        performance: "readonly",
        process: "readonly",
        setTimeout: "readonly",
      },
    },
  },
  {
    files: ["**/test/**"],
    rules: {
      "max-lines-per-function": "off",
      "max-lines": "off",
    },
  }
);
