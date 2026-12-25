import { describe, expect, it } from "vitest";
import { parseQualityGateOptions } from "../src/qualityGateCli.js";
import type { RuntimeConfig } from "../src/config.js";

const RUNTIME: RuntimeConfig = {
  dbPath: "/tmp/rfe.db",
  repo: "/repo/shop",
  repoSource: "flag",
  uiBaseUrl: "http://127.0.0.1:5173",
  mcpTimeoutMs: 60000,
};

describe("parseQualityGateOptions", () => {
  it("defaults to JSON output on stdout for the configured repository", () => {
    const options = parseQualityGateOptions(["--quality-gate"], RUNTIME, "/workspace");
    expect(options).toEqual({
      repoPath: "/repo/shop",
      format: "json",
      allowFailures: false,
      dbPath: "/tmp/rfe.db",
      timeoutMs: 60000,
    });
  });

  it("parses SARIF output, config path, and allow-failures", () => {
    const options = parseQualityGateOptions(
      [
        "--quality-gate",
        "--format", "sarif",
        "--output", "reports/rfe.sarif",
        "--config-path", ".rfe.yml",
        "--allow-failures",
      ],
      RUNTIME,
      "/workspace",
    );
    expect(options).toEqual({
      repoPath: "/repo/shop",
      configPath: ".rfe.yml",
      format: "sarif",
      outputPath: "/workspace/reports/rfe.sarif",
      allowFailures: true,
      dbPath: "/tmp/rfe.db",
      timeoutMs: 60000,
    });
  });

  it("falls back to the current directory when no repository is configured", () => {
    const options = parseQualityGateOptions(["--quality-gate"], { ...RUNTIME, repo: undefined, repoSource: "none" }, "/workspace");
    expect(options.repoPath).toBe("/workspace");
  });

  it("rejects unsupported output formats", () => {
    expect(() => parseQualityGateOptions(["--quality-gate", "--format", "xml"], RUNTIME, "/workspace"))
      .toThrow(/Unsupported --format/);
  });
});
