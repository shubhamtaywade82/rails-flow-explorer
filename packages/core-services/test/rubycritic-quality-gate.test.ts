import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import {
  DEFAULT_CONFIG,
  buildQualityGateBaseline,
  buildQualityGateReport,
  filterQualityGateReport,
  loadConfig,
  normalizeRubyCriticReport,
  resolveRubyCriticSettings,
  runQualityGate,
  type QualityGateInputs,
  type RubyCriticAnalysisOk,
} from "../src/index.js";

const scratch: string[] = [];

async function tempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function rawReport(repoRoot: string): unknown {
  return {
    metadata: { rubycritic: { version: "5.0.0" } },
    score: 64.5,
    analysed_modules: [
      {
        name: "Copy",
        path: path.join(repoRoot, "app/models/copy.rb"),
        smells: [
          {
            context: "Identical code",
            cost: 6,
            locations: [
              { path: path.join(repoRoot, "app/models/copy.rb"), line: 2 },
              { path: path.join(repoRoot, "app/models/order.rb"), line: 2 },
            ],
            message: "found in 2 nodes",
            score: 164,
            status: "new",
            type: "DuplicateCode",
          },
          {
            context: "Copy#total",
            cost: 0,
            locations: [{ path: path.join(repoRoot, "app/models/copy.rb"), line: 4 }],
            message: "has 5 parameters",
            score: null,
            status: "new",
            type: "LongParameterList",
          },
          {
            context: "Copy#total",
            cost: 0,
            locations: [{ path: path.join(repoRoot, "app/models/copy.rb"), line: 4 }],
            message: "has a flog score of 42",
            score: 42,
            status: "new",
            type: "HighComplexity",
          },
        ],
        churn: 4,
        committed_at: "2026-12-29 08:33:29 +0530",
        complexity: 41.2,
        duplication: 60,
        methods_count: 2,
        cost: 4.6,
        rating: "C",
      },
      {
        name: "Order",
        path: path.join(repoRoot, "app/models/order.rb"),
        smells: [
          {
            context: "Order#total",
            cost: 0,
            locations: [{ path: path.join(repoRoot, "app/models/order.rb"), line: 7 }],
            message: "performs a nil-check",
            score: null,
            status: "new",
            type: "NilCheck",
          },
        ],
        churn: 8,
        committed_at: "2026-12-29 08:30:00 +0530",
        complexity: 22,
        duplication: 60,
        methods_count: 3,
        cost: 2.1,
        rating: "B",
      },
    ],
  };
}

function okAnalysis(repoRoot: string): RubyCriticAnalysisOk {
  const analysis = normalizeRubyCriticReport(rawReport(repoRoot), {
    repoRoot,
    analyzedRevision: "rev1",
    generatedAt: "2026-12-29T00:00:00.000Z",
  });
  if (analysis.status !== "ok") throw new Error(analysis.reason);
  return analysis;
}

function emptyInputs(): QualityGateInputs {
  return {
    complexity: {
      status: "ok",
      filesScanned: 0,
      totalMethods: 0,
      totalViolations: 0,
      violations: [],
      hotspots: [],
      summary: { avgCyclomatic: 0, avgLines: 0, maxCyclomatic: 0, maxLines: 0 },
    },
    deadCode: {
      status: "ok",
      totalNodes: 0,
      deadCount: 0,
      items: [],
      summary: { unusedMethods: 0, unreferencedClasses: 0, orphanedTests: 0, unroutedControllers: 0, danglingRoutes: 0 },
    },
    cycles: {
      status: "ok",
      totalNodes: 0,
      totalEdges: 0,
      cycleCount: 0,
      cycles: [],
      summary: { largestCycleSize: 0, nodesInCycles: 0 },
    },
    solid: {
      status: "ok",
      totalClasses: 0,
      violationCount: 0,
      violations: [],
      implementedPrinciples: [],
      requestedPrinciples: [],
      summary: { avgResponsibilities: 0, maxResponsibilities: 0, classesWithMultipleResponsibilities: 0, dipViolations: 0 },
    },
    coupling: {
      nodes: [],
      summary: { totalNodes: 0, avgInstability: 0, abstractness: 0, mostCoupled: [] },
    },
    patterns: { status: "ok", totalNodes: 0, matches: [], summary: {} },
  };
}

const GRAPH: FeatureGraph = {
  repository: "test",
  revision: "rev1",
  query: "routes",
  generatedAt: "2026-12-29T00:00:00.000Z",
  providers: [],
  nodes: [],
  edges: [],
};

describe("RubyCritic configuration and environment", () => {
  it("keeps RubyCritic disabled by default with documented defaults", () => {
    expect(DEFAULT_CONFIG).toMatchObject({
      rubycriticEnabled: false,
      rubycriticRequired: false,
      rubycriticTimeoutMs: 120000,
      rubycriticPath: "rubycritic",
    });
    const settings = resolveRubyCriticSettings(DEFAULT_CONFIG, { env: {}, home: "/home/u" });
    expect(settings).toMatchObject({
      enabled: false,
      required: false,
      timeoutMs: 120000,
      executable: "rubycritic",
    });
  });

  it("loads rubycritic options from .rfe.yml and makes required imply enabled", async () => {
    const repoRoot = await tempDir("rfe-rc-config-");
    await writeFile(
      path.join(repoRoot, ".rfe.yml"),
      [
        "quality:",
        "  rubycritic_required: true",
        "  rubycritic_timeout_ms: 45000",
        "  rubycritic_path: /opt/rubycritic/bin/rubycritic",
        "  excluded_paths:",
        "    - vendor/",
      ].join("\n"),
    );
    const config = await loadConfig(repoRoot);
    expect(config).toMatchObject({
      rubycriticEnabled: true,
      rubycriticRequired: true,
      rubycriticTimeoutMs: 45000,
      rubycriticPath: "/opt/rubycritic/bin/rubycritic",
      excludedPaths: ["vendor/"],
    });
  });

  it("lets RFE_RUBYCRITIC_ environment variables override config", () => {
    const settings = resolveRubyCriticSettings(
      {
        ...DEFAULT_CONFIG,
        rubycriticEnabled: false,
        rubycriticRequired: false,
        rubycriticTimeoutMs: 5000,
        rubycriticPath: "/cfg/rubycritic",
      },
      {
        env: {
          RFE_RUBYCRITIC_ENABLED: "true",
          RFE_RUBYCRITIC_REQUIRED: "true",
          RFE_RUBYCRITIC_TIMEOUT_MS: "9000",
          RFE_RUBYCRITIC_PATH: "/env/rubycritic",
          XDG_CACHE_HOME: "/xdg",
        },
        home: "/home/u",
      },
    );
    expect(settings).toMatchObject({
      enabled: true,
      required: true,
      timeoutMs: 9000,
      executable: "/env/rubycritic",
      stateRoot: path.join("/xdg", "rails-flow-explorer", "rubycritic"),
    });
  });

  it("rejects malformed environment values instead of silently ignoring them", () => {
    expect(() => resolveRubyCriticSettings(DEFAULT_CONFIG, { env: { RFE_RUBYCRITIC_TIMEOUT_MS: "soon" } }))
      .toThrow(/RFE_RUBYCRITIC_TIMEOUT_MS/);
    expect(() => resolveRubyCriticSettings(DEFAULT_CONFIG, { env: { RFE_RUBYCRITIC_ENABLED: "maybe" } }))
      .toThrow(/RFE_RUBYCRITIC_ENABLED/);
  });
});

describe("RubyCritic quality gate integration", () => {
  it("maps normalized smells to distinct violations, fingerprints and summary counts", async () => {
    const repoRoot = await tempDir("rfe-rc-gate-");
    const analysis = okAnalysis(repoRoot);
    const report = buildQualityGateReport(
      GRAPH,
      { ...emptyInputs(), rubyCritic: analysis },
      { ...DEFAULT_CONFIG, rubycriticEnabled: true },
    );

    const rules = report.violations.map((violation) => violation.rule);
    expect(rules).toEqual(expect.arrayContaining([
      "rubycritic_flay_duplicate_code",
      "rubycritic_flog_high_complexity",
      "rubycritic_reek_long_parameter_list",
      "rubycritic_reek_nil_check",
    ]));
    expect(report.summary).toMatchObject({
      total: 4,
      complexityViolations: 0,
      rubyCriticViolations: 4,
    });
    expect(report.passed).toBe(true);

    const duplicate = report.violations.find((violation) => violation.rule === "rubycritic_flay_duplicate_code");
    expect(duplicate).toMatchObject({
      file: "app/models/copy.rb",
      line: 2,
      node: "Identical code",
      severity: "warning",
      relatedFiles: ["app/models/order.rb"],
      fingerprint: analysis.smells.find((smell) => smell.type === "DuplicateCode")?.fingerprint,
    });
    expect(duplicate?.message).toContain("Identical code");
  });

  it("keeps Prism cyclomatic complexity separate from RubyCritic Flog complexity", async () => {
    const repoRoot = await tempDir("rfe-rc-prism-");
    const inputs = emptyInputs();
    inputs.complexity.violations = [{
      file: "app/models/copy.rb",
      line: 4,
      className: "Copy",
      methodName: "total",
      metric: "cyclomatic",
      value: 12,
      threshold: 10,
      message: "Copy#total has cyclomatic complexity 12 (threshold: 10)",
    }];
    const report = buildQualityGateReport(
      GRAPH,
      { ...inputs, rubyCritic: okAnalysis(repoRoot) },
      { ...DEFAULT_CONFIG, rubycriticEnabled: true },
    );
    const rules = report.violations.map((violation) => violation.rule);
    expect(rules).toContain("cyclomatic");
    expect(rules).toContain("rubycritic_flog_high_complexity");
    expect(report.summary).toMatchObject({ complexityViolations: 1, rubyCriticViolations: 4 });
  });

  it("respects excluded paths, changed-file scope and baselines", async () => {
    const repoRoot = await tempDir("rfe-rc-scope-");
    const analysis = okAnalysis(repoRoot);
    const excluded = buildQualityGateReport(
      GRAPH,
      { ...emptyInputs(), rubyCritic: analysis },
      { ...DEFAULT_CONFIG, rubycriticEnabled: true, excludedPaths: ["app/models/copy.rb"] },
    );
    expect(excluded.violations.map((violation) => violation.rule)).toEqual(["rubycritic_reek_nil_check"]);

    const report = buildQualityGateReport(
      GRAPH,
      { ...emptyInputs(), rubyCritic: analysis },
      { ...DEFAULT_CONFIG, rubycriticEnabled: true },
    );
    const scoped = filterQualityGateReport(report, {
      scope: { mode: "changed", base: "HEAD", files: ["app/models/order.rb"] },
    });
    expect(scoped.violations.map((violation) => violation.rule).sort()).toEqual([
      "rubycritic_flay_duplicate_code",
      "rubycritic_reek_nil_check",
    ]);
    expect(scoped.summary.rubyCriticViolations).toBe(2);

    const baseline = buildQualityGateBaseline(report, "rev1");
    const suppressed = filterQualityGateReport(report, { baseline: new Set(baseline.fingerprints) });
    expect(suppressed.violations).toEqual([]);
    expect(suppressed.passed).toBe(true);
    expect(suppressed.baseline).toEqual({ suppressed: 4 });
  });

  it("fails explicitly when RubyCritic is required but unavailable or failed", () => {
    const unavailable = buildQualityGateReport(
      GRAPH,
      {
        ...emptyInputs(),
        rubyCritic: {
          status: "unavailable",
          reason: "rubycritic is not runnable",
          analyzedRevision: "rev1",
          generatedAt: "2026-12-29T00:00:00.000Z",
          diagnostics: [],
        },
      },
      { ...DEFAULT_CONFIG, rubycriticEnabled: true, rubycriticRequired: true },
    );
    expect(unavailable.passed).toBe(false);
    expect(unavailable.errors).toBe(1);
    expect(unavailable.violations[0]).toMatchObject({
      rule: "rubycritic_unavailable",
      severity: "error",
    });
    expect(unavailable.violations[0]?.message).toContain("rubycritic is not runnable");

    const optional = buildQualityGateReport(
      GRAPH,
      {
        ...emptyInputs(),
        rubyCritic: {
          status: "failed",
          reason: "rubycritic analysis timed out",
          analyzedRevision: "rev1",
          generatedAt: "2026-12-29T00:00:00.000Z",
          diagnostics: [],
        },
      },
      DEFAULT_CONFIG,
    );
    expect(optional.violations).toEqual([]);
    expect(optional.passed).toBe(true);
  });

  it("does not spawn RubyCritic when disabled, and runs configured executable when enabled", async () => {
    const repoRoot = await tempDir("rfe-rc-rungate-");
    await mkdir(path.join(repoRoot, "app/models"), { recursive: true });
    await writeFile(path.join(repoRoot, "app/models/order.rb"), "class Order\nend\n");
    await writeFile(path.join(repoRoot, ".rfe.yml"), "quality:\n  max_method_lines: 30\n");

    const disabled = await runQualityGate(repoRoot, GRAPH);
    expect(disabled.violations.some((violation) => violation.rule.startsWith("rubycritic_"))).toBe(false);

    const root = await tempDir("rfe-rc-fake-");
    const fixturePath = path.join(root, "fixture.json");
    await writeFile(fixturePath, JSON.stringify({
      metadata: { rubycritic: { version: "5.0.0" } },
      score: 80,
      analysed_modules: [{
        name: "Order",
        path: path.join(repoRoot, "app/models/order.rb"),
        smells: [{
          context: "Order",
          cost: 0,
          locations: [{ path: path.join(repoRoot, "app/models/order.rb"), line: 1 }],
          message: "is a utility function",
          score: null,
          status: "new",
          type: "UtilityFunction",
        }],
        churn: 1,
        committed_at: null,
        complexity: 2,
        duplication: 0,
        methods_count: 0,
        cost: 0.1,
        rating: "A",
      }],
    }));
    const executable = path.join(root, "fake-rubycritic");
    await writeFile(
      executable,
      [
        "#!/bin/sh",
        "set -eu",
        "out=''",
        "prev=''",
        'for arg in "$@"; do',
        '  if [ "$prev" = "--path" ]; then out="$arg"; fi',
        '  prev="$arg"',
        "done",
        'mkdir -p "$out"',
        `cp '${fixturePath}' "$out/report.json"`,
      ].join("\n") + "\n",
      { mode: 0o755 },
    );
    vi.stubEnv("XDG_CACHE_HOME", path.join(root, "cache"));
    await writeFile(
      path.join(repoRoot, ".rfe.yml"),
      ["quality:", "  rubycritic_enabled: true"].join("\n"),
    );
    vi.stubEnv("RFE_RUBYCRITIC_PATH", executable);
    const enabled = await runQualityGate(repoRoot, GRAPH);
    expect(enabled.violations.map((violation) => violation.rule)).toContain("rubycritic_reek_utility_function");

    await writeFile(
      path.join(repoRoot, ".rfe.yml"),
      ["quality:", "  rubycritic_required: true"].join("\n"),
    );
    vi.stubEnv("RFE_RUBYCRITIC_PATH", path.join(root, "missing"));
    const missing = await runQualityGate(repoRoot, GRAPH);
    expect(missing.passed).toBe(false);
    expect(missing.violations.map((violation) => violation.rule)).toContain("rubycritic_unavailable");
  });
});
