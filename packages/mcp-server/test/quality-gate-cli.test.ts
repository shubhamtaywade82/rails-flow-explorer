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

  it("parses changed-file scope, base, baseline, and baseline-write flags", () => {
    const options = parseQualityGateOptions(
      [
        "--quality-gate",
        "--changed",
        "--base", "origin/main",
        "--changed-file", "app/models/order.rb",
        "--changed-file", "app/services/checkout.rb",
        "--baseline", ".rfe-baseline.json",
        "--baseline-write", "reports/rfe-baseline.json",
      ],
      RUNTIME,
      "/workspace",
    );
    expect(options).toMatchObject({
      changed: true,
      base: "origin/main",
      changedFiles: ["app/models/order.rb", "app/services/checkout.rb"],
      baselinePath: "/workspace/.rfe-baseline.json",
      baselineWrite: "/workspace/reports/rfe-baseline.json",
    });
  });

  it("accepts explicit changed files without --changed and rejects --base alone", () => {
    const explicit = parseQualityGateOptions(
      ["--quality-gate", "--changed-file", "app/models/order.rb"],
      RUNTIME,
      "/workspace",
    );
    expect(explicit.changedFiles).toEqual(["app/models/order.rb"]);
    expect(explicit.changed).toBeUndefined();
    expect(() => parseQualityGateOptions(["--quality-gate", "--base", "main"], RUNTIME, "/workspace"))
      .toThrow(/--base requires --changed/);
  });

  it("parses ratchet flags and requires a baseline for them", () => {
    const options = parseQualityGateOptions(
      ["--quality-gate", "--baseline", ".rfe-baseline.json", "--ratchet", "--ratchet-strict"],
      RUNTIME,
      "/workspace",
    );
    expect(options.ratchet).toBe(true);
    expect(options.ratchetStrict).toBe(true);
    expect(() => parseQualityGateOptions(["--quality-gate", "--ratchet"], RUNTIME, "/workspace"))
      .toThrow(/--ratchet requires --baseline/);
    expect(() => parseQualityGateOptions(["--quality-gate", "--ratchet-strict"], RUNTIME, "/workspace"))
      .toThrow(/--ratchet-strict requires --baseline/);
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
      rubyCriticViolations: 0,
    },
  };

  it("renders status, check counts, and located violations", () => {
    const markdown = renderGateSummary(report);
    expect(markdown).toContain("**Failed**: 1 errors, 1 warnings, 2 violations.");
    expect(markdown).toContain("| Complexity | 1 |");
    expect(markdown).toContain("| app/models/order.rb:12 | method too complex |");
    expect(markdown).toContain("Forbidden \\| pattern");
  });

  it("notes changed-file scope and baseline suppression", () => {
    const scoped = {
      ...report,
      scope: { mode: "changed" as const, base: "main", files: ["app/models/order.rb"] },
      baseline: { suppressed: 3 },
    };
    const markdown = renderGateSummary(scoped);
    expect(markdown).toContain("_Scope: changed files (1) vs main._");
    expect(markdown).toContain("_Baseline suppressed 3 known violation(s)._");
  });

  it("notes ratchet mode and stale baseline entries", () => {
    const ratcheted = {
      ...report,
      baseline: { suppressed: 3, stale: 2, ratchet: true },
    };
    const markdown = renderGateSummary(ratcheted);
    expect(markdown).toContain("_Baseline suppressed 3 known violation(s); ratchet on, 2 stale baseline entrie(s) no longer match a finding._");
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
