import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/coverage/**",
      "storage/**",
      ".claude/**",
      ".remember/**",
      "spikes/s0/captures/raw/**",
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
    // Repository, package, and spike scripts are Node.js ESM programs. Only these files get Node.js globals, so browser
    // source (apps/, packages/*/src) is unaffected.
    files: ["scripts/**/*.mjs", "packages/*/scripts/**/*.mjs", "spikes/**/*.mjs"],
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
