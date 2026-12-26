import { describe, expect, it } from "vitest";
import { parseQualityWorkbenchOptions } from "../src/qualityWorkbenchCli.js";
import type { RuntimeConfig } from "../src/config.js";

const RUNTIME: RuntimeConfig = {
  dbPath: "/tmp/rfe.db",
  repo: "/repo/shop",
  repoSource: "flag",
  uiBaseUrl: "http://127.0.0.1:5173",
  mcpTimeoutMs: 60000,
};

describe("parseQualityWorkbenchOptions", () => {
  it("defaults to writing rfe-quality-workbench.html in the current directory", () => {
    const options = parseQualityWorkbenchOptions(["--quality-workbench"], RUNTIME, "/workspace");
    expect(options).toEqual({
      repoPath: "/repo/shop",
      outputPath: "/workspace/rfe-quality-workbench.html",
      query: "routes",
      refresh: false,
      includeUndocumentedPatterns: false,
      dbPath: "/tmp/rfe.db",
      timeoutMs: 60000,
    });
  });

  it("parses output, query, config path, refresh, and undocumented patterns", () => {
    const options = parseQualityWorkbenchOptions(
      [
        "--quality-workbench",
        "--output", "reports/quality.html",
        "--query", "checkout",
        "--config-path", ".rfe.yml",
        "--refresh",
        "--include-undocumented-patterns",
      ],
      RUNTIME,
      "/workspace",
    );
    expect(options).toEqual({
      repoPath: "/repo/shop",
      outputPath: "/workspace/reports/quality.html",
      configPath: ".rfe.yml",
      query: "checkout",
      refresh: true,
      includeUndocumentedPatterns: true,
      dbPath: "/tmp/rfe.db",
      timeoutMs: 60000,
    });
  });

  it("falls back to cwd for repo selection and routes for a blank query", () => {
    const options = parseQualityWorkbenchOptions(
      ["--quality-workbench", "--query", "   "],
      { ...RUNTIME, repo: undefined, repoSource: "none" },
      "/workspace/app",
    );
    expect(options.repoPath).toBe("/workspace/app");
    expect(options.outputPath).toBe("/workspace/app/rfe-quality-workbench.html");
    expect(options.query).toBe("routes");
  });
});
