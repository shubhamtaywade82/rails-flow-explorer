import { describe, expect, it } from "vitest";
import { parseQualityGateOptions, renderGateSummary } from "../src/qualityGateCli.js";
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

  it("parses a markdown output path", () => {
    const options = parseQualityGateOptions(
      ["--quality-gate", "--markdown-output", "reports/rfe.md"],
      RUNTIME,
      "/workspace",
    );
    expect(options.markdownOutput).toBe("/workspace/reports/rfe.md");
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

describe("renderGateSummary", () => {
  const report = {
    status: "ok" as const,
    passed: false,
    totalViolations: 2,
    errors: 1,
    warnings: 1,
    violations: [
      { rule: "cyclomatic", file: "app/models/order.rb", line: 12, message: "method too complex", severity: "warning" as const },
      { rule: "forbidden_pattern_service_object", file: "app/services/order_service.rb", message: "Forbidden | pattern", severity: "error" as const },
    ],
    summary: {
      complexityViolations: 1,
      deadCodeItems: 0,
      cycles: 0,
      solidViolations: 0,
      couplingViolations: 0,
    },
  };

  it("renders status, check counts, and located violations", () => {
    const markdown = renderGateSummary(report);
    expect(markdown).toContain("**Failed**: 1 errors, 1 warnings, 2 violations.");
    expect(markdown).toContain("| Complexity | 1 |");
    expect(markdown).toContain("| app/models/order.rb:12 | method too complex |");
    expect(markdown).toContain("Forbidden \\| pattern");
  });

  it("bounds the violation table", () => {
    const many = {
      ...report,
      violations: Array.from({ length: 25 }, (_, i) => ({
        rule: "cyclomatic",
        file: `app/models/m${i}.rb`,
        message: "too complex",
        severity: "warning" as const,
      })),
    };
    const markdown = renderGateSummary(many);
    expect(markdown).toContain("Showing the first 20 of 25 violations.");
    expect(markdown).toContain("app/models/m19.rb");
    expect(markdown).not.toContain("app/models/m20.rb");
  });
});
