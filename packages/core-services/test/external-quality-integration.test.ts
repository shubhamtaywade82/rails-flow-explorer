import { execFileSync } from "node:child_process";
import { access, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import {
  CacheStore,
  DEFAULT_CONFIG,
  RepoService,
  analyzeQualityOverview,
  buildQualityGateBaseline,
  buildQualityGateReport,
  filterQualityGateReport,
  loadConfig,
  normalizeBrakemanReport,
  normalizeBundlerAuditReport,
  normalizeRuboCopReport,
  resolveBrakemanSettings,
  resolveBundlerAuditSettings,
  resolveExternalQualitySettings,
  resolveRuboCopSettings,
  runQualityGate,
  type ExternalQualityReport,
  type ExternalToolReport,
  type QualityGateInputs,
} from "../src/index.js";

const scratch: string[] = [];

async function tempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function repoTree(repo: string): Promise<string[]> {
  return (await readdir(repo, { recursive: true }))
    .map(String)
    .filter((entry) => entry !== ".git" && !entry.startsWith(`.git${path.sep}`))
    .sort();
}

function externalGraph(revision = "rev-ext"): FeatureGraph {
  return {
    repository: "test",
    revision,
    query: "routes",
    generatedAt: "2026-12-29T00:00:00.000Z",
    providers: ["test"],
    nodes: [],
    edges: [],
  };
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

function rawRuboCop(repoRoot: string): unknown {
  return {
    metadata: { rubocop_version: "1.93.0" },
    files: [
      {
        path: `${repoRoot}/app/models/user.rb`,
        offenses: [
          {
            severity: "convention",
            message: "Missing top-level documentation comment for `class User`.",
            cop_name: "Style/Documentation",
            location: { start_line: 1 },
          },
          {
            severity: "error",
            message: "Method has too many lines. [40/10]",
            cop_name: "Metrics/MethodLength",
            location: { start_line: 5 },
          },
          {
            severity: "warning",
            message: "Line is too long. [120/100]",
            cop_name: "Layout/LineLength",
            location: { start_line: 9 },
          },
        ],
      },
    ],
    summary: { inspected_file_count: 3 },
  };
}

function rawBrakeman(repoRoot: string): unknown {
  return {
    scan_info: {
      brakeman_version: "8.1.1",
      checks_performed: ["Redirect", "SQL"],
    },
    warnings: [
      {
        warning_type: "Redirect",
        warning_code: 18,
        check_name: "Redirect",
        message: "Possible unprotected redirect",
        file: `${repoRoot}/app/controllers/users_controller.rb`,
        line: 3,
        confidence: "High",
        cwe_id: [601],
      },
      {
        warning_type: "SQL Injection",
        warning_code: 0,
        check_name: "SQL",
        message: "Possible SQL injection",
        file: `${repoRoot}/app/controllers/users_controller.rb`,
        line: 5,
        confidence: "Medium",
        cwe_id: [89],
      },
    ],
    ignored_warnings: [],
    errors: [],
    obsolete: [],
  };
}

function rawBundlerAudit(): unknown {
  return {
    version: "0.9.3",
    created_at: "2026-12-29 19:25:20 +0530",
    results: [
      {
        type: "unpatched_gem",
        gem: { name: "rack", version: "2.0.1" },
        advisory: {
          id: "CVE-2018-16471",
          title: "Possible XSS vulnerability in Rack",
          criticality: "medium",
          cve: "2018-16471",
          ghsa: "5r2p-j47h-mhpg",
          url: "https://example.test/CVE-2018-16471",
          patched_versions: ["~> 1.6.11", ">= 2.0.6"],
        },
      },
      {
        type: "unpatched_gem",
        gem: { name: "rails", version: "6.0.0" },
        advisory: {
          id: "CVE-2020-0001",
          title: "Critical Rails issue",
          criticality: "critical",
          cve: "2020-0001",
          ghsa: null,
          url: "https://example.test/CVE-2020-0001",
          patched_versions: [">= 6.0.3"],
        },
      },
    ],
  };
}

function normalizedExternal(repoRoot: string): ExternalQualityReport {
  const options = {
    repoRoot,
    analyzedRevision: "rev-ext",
    generatedAt: "2026-12-29T15:00:00.000Z",
  };
  return {
    rubocop: normalizeRuboCopReport(rawRuboCop(repoRoot), options),
    brakeman: normalizeBrakemanReport(rawBrakeman(repoRoot), options),
    bundlerAudit: normalizeBundlerAuditReport(rawBundlerAudit(), options),
  };
}

function problemReport(
  tool: ExternalToolReport["tool"],
  status: "unavailable" | "failed",
  reason: string,
): ExternalToolReport {
  return {
    tool,
    status,
    reason,
    analyzedRevision: "rev-ext",
    generatedAt: "2026-12-29T15:00:00.000Z",
    diagnostics: [],
    findings: [],
    summary: { total: 0, errors: 0, warnings: 0 },
  };
}

async function writeFakeTool(
  root: string,
  name: string,
  outputFlag: string,
  fixture: string,
  exitCode: number,
): Promise<string> {
  const file = path.join(root, `fake-${name}`);
  await writeFile(
    file,
    [
      "#!/bin/sh",
      "set -eu",
      "out=''",
      "prev=''",
      'for arg in "$@"; do',
      `  if [ "$prev" = "${outputFlag}" ]; then out="$arg"; fi`,
      '  prev="$arg"',
      "done",
      `cp '${fixture}' "$out"`,
      `exit ${exitCode}`,
    ].join("\n") + "\n",
    { mode: 0o755 },
  );
  return file;
}

async function writeMarkerTool(file: string, marker: string): Promise<void> {
  await writeFile(file, `#!/bin/sh\nprintf ran > '${marker}'\nexit 0\n`, { mode: 0o755 });
}

function enabledConfig(): string {
  return [
    "quality:",
    "  rubocop_enabled: true",
    "  brakeman_enabled: true",
    "  bundler_audit_enabled: true",
  ].join("\n") + "\n";
}

/** Stand-in tools are chosen the way an operator chooses them: through the environment. */
function useOperatorTools(tools: { rubocop: string; brakeman: string; bundlerAudit: string }): void {
  vi.stubEnv("RFE_RUBOCOP_ENABLED", "true");
  vi.stubEnv("RFE_RUBOCOP_PATH", tools.rubocop);
  vi.stubEnv("RFE_BRAKEMAN_PATH", tools.brakeman);
  vi.stubEnv("RFE_BUNDLER_AUDIT_PATH", tools.bundlerAudit);
}

async function createRailsFixture(root: string): Promise<{ repo: string; cacheRoot: string }> {
  const repo = path.join(root, "repo");
  await mkdir(path.join(repo, "app/models"), { recursive: true });
  await mkdir(path.join(repo, "app/controllers"), { recursive: true });
  await mkdir(path.join(repo, "config"), { recursive: true });
  await writeFile(path.join(repo, "app/models/user.rb"), "class User\nend\n");
  await writeFile(path.join(repo, "app/controllers/users_controller.rb"), "class UsersController\nend\n");
  await writeFile(path.join(repo, "config/routes.rb"), "Rails.application.routes.draw {}\n");
  await writeFile(path.join(repo, "Gemfile.lock"), "GEM\n  specs:\n    rack (2.0.1)\n");
  return { repo, cacheRoot: path.join(root, "cache") };
}

async function setupFakeTools(root: string, repo: string): Promise<{ rubocop: string; brakeman: string; bundlerAudit: string }> {
  const absoluteRepo = await realpath(repo);
  const fixtures = {
    rubocop: path.join(root, "rubocop.json"),
    brakeman: path.join(root, "brakeman.json"),
    bundlerAudit: path.join(root, "bundler-audit.json"),
  };
  await writeFile(fixtures.rubocop, JSON.stringify(rawRuboCop(absoluteRepo)));
  await writeFile(fixtures.brakeman, JSON.stringify(rawBrakeman(absoluteRepo)));
  await writeFile(fixtures.bundlerAudit, JSON.stringify(rawBundlerAudit()));
  return {
    rubocop: await writeFakeTool(root, "rubocop", "--out", fixtures.rubocop, 1),
    brakeman: await writeFakeTool(root, "brakeman", "-o", fixtures.brakeman, 0),
    bundlerAudit: await writeFakeTool(root, "bundler-audit", "--output", fixtures.bundlerAudit, 1),
  };
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("external quality configuration and settings", () => {
  it("keeps every external provider disabled by default with documented defaults and state roots", () => {
    expect(DEFAULT_CONFIG).toMatchObject({
      rubocopEnabled: false,
      rubocopRequired: false,
      rubocopTimeoutMs: 120000,
      rubocopPath: "rubocop",
      brakemanEnabled: false,
      brakemanRequired: false,
      brakemanTimeoutMs: 120000,
      brakemanPath: "brakeman",
      bundlerAuditEnabled: false,
      bundlerAuditRequired: false,
      bundlerAuditTimeoutMs: 120000,
      bundlerAuditPath: "bundler-audit",
    });

    const settings = resolveExternalQualitySettings(DEFAULT_CONFIG, { env: {}, home: "/home/u" });
    expect(settings.rubocop).toEqual({
      enabled: false,
      required: false,
      timeoutMs: 120000,
      executable: "rubocop",
      stateRoot: path.join("/home/u", ".cache", "rails-flow-explorer", "rubocop"),
      excludedPaths: DEFAULT_CONFIG.excludedPaths,
    });
    expect(settings.brakeman).toEqual({
      enabled: false,
      required: false,
      timeoutMs: 120000,
      executable: "brakeman",
      stateRoot: path.join("/home/u", ".cache", "rails-flow-explorer", "brakeman"),
      excludedPaths: DEFAULT_CONFIG.excludedPaths,
    });
    expect(settings.bundlerAudit).toEqual({
      enabled: false,
      required: false,
      timeoutMs: 120000,
      executable: "bundler-audit",
      stateRoot: path.join("/home/u", ".cache", "rails-flow-explorer", "bundler-audit"),
      excludedPaths: DEFAULT_CONFIG.excludedPaths,
    });
  });

  it("loads per-tool options from .rfe.yml and makes required imply enabled", async () => {
    const repoRoot = await tempDir("rfe-ext-config-");
    await writeFile(
      path.join(repoRoot, ".rfe.yml"),
      [
        "quality:",
        "  rubocop_required: true",
        "  rubocop_timeout_ms: 45000",
        "  rubocop_path: /opt/rubocop",
        "  brakeman_enabled: true",
        "  brakeman_timeout_ms: 20000",
        "  brakeman_path: /opt/brakeman",
        "  bundler_audit_required: true",
        "  bundler_audit_timeout_ms: 30000",
        "  bundler_audit_path: /opt/bundler-audit",
        "  excluded_paths:",
        "    - vendor/",
      ].join("\n"),
    );
    const config = await loadConfig(repoRoot);
    expect(config).toMatchObject({
      rubocopEnabled: true,
      rubocopRequired: true,
      rubocopTimeoutMs: 45000,
      rubocopPath: "/opt/rubocop",
      brakemanEnabled: true,
      brakemanRequired: false,
      brakemanTimeoutMs: 20000,
      brakemanPath: "/opt/brakeman",
      bundlerAuditEnabled: true,
      bundlerAuditRequired: true,
      bundlerAuditTimeoutMs: 30000,
      bundlerAuditPath: "/opt/bundler-audit",
      excludedPaths: ["vendor/"],
    });
  });

  it("lets RFE_* environment variables override config and allows disabling a required provider explicitly", () => {
    const config = {
      ...DEFAULT_CONFIG,
      rubocopEnabled: false,
      rubocopRequired: false,
      rubocopTimeoutMs: 5000,
      rubocopPath: "/cfg/rubocop",
      brakemanEnabled: false,
      brakemanRequired: true,
      brakemanTimeoutMs: 5000,
      brakemanPath: "/cfg/brakeman",
      bundlerAuditEnabled: false,
      bundlerAuditRequired: false,
      bundlerAuditTimeoutMs: 5000,
      bundlerAuditPath: "/cfg/bundler-audit",
    };
    const settings = resolveExternalQualitySettings(config, {
      env: {
        RFE_RUBOCOP_ENABLED: "true",
        RFE_RUBOCOP_REQUIRED: "true",
        RFE_RUBOCOP_TIMEOUT_MS: "9000",
        RFE_RUBOCOP_PATH: "/env/rubocop",
        RFE_BRAKEMAN_REQUIRED: "false",
        RFE_BRAKEMAN_ENABLED: "1",
        RFE_BRAKEMAN_TIMEOUT_MS: "7000",
        RFE_BRAKEMAN_PATH: "/env/brakeman",
        RFE_BUNDLER_AUDIT_REQUIRED: "yes",
        RFE_BUNDLER_AUDIT_TIMEOUT_MS: "8000",
        RFE_BUNDLER_AUDIT_PATH: "/env/bundler-audit",
        XDG_CACHE_HOME: "/xdg",
      },
      home: "/home/u",
    });
    expect(settings.rubocop).toEqual({
      enabled: true,
      required: true,
      timeoutMs: 9000,
      executable: "/env/rubocop",
      stateRoot: path.join("/xdg", "rails-flow-explorer", "rubocop"),
      excludedPaths: config.excludedPaths,
    });
    expect(settings.brakeman).toEqual({
      enabled: true,
      required: false,
      timeoutMs: 7000,
      executable: "/env/brakeman",
      stateRoot: path.join("/xdg", "rails-flow-explorer", "brakeman"),
      excludedPaths: config.excludedPaths,
    });
    expect(settings.bundlerAudit).toEqual({
      enabled: true,
      required: true,
      timeoutMs: 8000,
      executable: "/env/bundler-audit",
      stateRoot: path.join("/xdg", "rails-flow-explorer", "bundler-audit"),
      excludedPaths: config.excludedPaths,
    });
  });

  it("rejects malformed provider environment values instead of silently ignoring them", () => {
    expect(() => resolveRuboCopSettings(DEFAULT_CONFIG, { env: { RFE_RUBOCOP_TIMEOUT_MS: "soon" } }))
      .toThrow(/RFE_RUBOCOP_TIMEOUT_MS/);
    expect(() => resolveBrakemanSettings(DEFAULT_CONFIG, { env: { RFE_BRAKEMAN_ENABLED: "maybe" } }))
      .toThrow(/RFE_BRAKEMAN_ENABLED/);
    expect(() => resolveBundlerAuditSettings(DEFAULT_CONFIG, { env: { RFE_BUNDLER_AUDIT_REQUIRED: "sometimes" } }))
      .toThrow(/RFE_BUNDLER_AUDIT_REQUIRED/);
  });
});

describe("external quality quality-gate integration", () => {
  it("maps normalized findings to distinct rule families, fingerprints and summary counts", () => {
    const external = normalizedExternal("/repo/shop");
    expect(external.rubocop.status).toBe("ok");
    expect(external.brakeman.status).toBe("ok");
    expect(external.bundlerAudit.status).toBe("ok");

    const report = buildQualityGateReport(
      externalGraph(),
      { ...emptyInputs(), externalQuality: external },
      { ...DEFAULT_CONFIG, rubocopEnabled: true, brakemanEnabled: true, bundlerAuditEnabled: true },
    );

    expect(report.passed).toBe(false);
    expect(report).toMatchObject({ errors: 3, warnings: 4 });
    expect(report.summary).toMatchObject({
      total: 7,
      complexityViolations: 0,
      rubyCriticViolations: 0,
      rubocopViolations: 3,
      brakemanViolations: 2,
      bundlerAuditViolations: 2,
      railsCheckViolations: 0,
    });
    expect(report.violations.map((violation) => violation.rule)).toEqual([
      "rubocop_style_documentation",
      "rubocop_metrics_method_length",
      "rubocop_layout_line_length",
      "brakeman_redirect",
      "brakeman_sql",
      "bundler_audit_cve_2018_16471",
      "bundler_audit_cve_2020_0001",
    ]);
    const methodLength = report.violations.find((violation) => violation.rule === "rubocop_metrics_method_length");
    expect(methodLength).toMatchObject({
      file: "app/models/user.rb",
      line: 5,
      severity: "error",
      message: "Method has too many lines. [40/10]",
      fingerprint: external.rubocop.findings.find((finding) => finding.rule === "rubocop_metrics_method_length")?.fingerprint,
    });
    expect(methodLength?.node).toBeUndefined();
    expect(report.violations.find((violation) => violation.rule === "brakeman_redirect")).toMatchObject({
      file: "app/controllers/users_controller.rb",
      line: 3,
      severity: "error",
      fingerprint: external.brakeman.findings.find((finding) => finding.rule === "brakeman_redirect")?.fingerprint,
    });
    expect(report.violations.find((violation) => violation.rule === "bundler_audit_cve_2020_0001")).toMatchObject({
      file: "Gemfile.lock",
      severity: "error",
      message: "Critical Rails issue (rails 6.0.0)",
      fingerprint: external.bundlerAudit.findings.find((finding) => finding.rule === "bundler_audit_cve_2020_0001")?.fingerprint,
    });
  });

  it("respects excluded paths, changed-file scope and baselines for external findings", () => {
    const external = normalizedExternal("/repo/shop");
    const config = {
      ...DEFAULT_CONFIG,
      rubocopEnabled: true,
      brakemanEnabled: true,
      bundlerAuditEnabled: true,
    };
    const report = buildQualityGateReport(
      externalGraph(),
      { ...emptyInputs(), externalQuality: external },
      config,
    );

    const excluded = buildQualityGateReport(
      externalGraph(),
      { ...emptyInputs(), externalQuality: external },
      { ...config, excludedPaths: ["app/models/user.rb"] },
    );
    expect(excluded.violations.some((violation) => violation.file === "app/models/user.rb")).toBe(false);
    expect(excluded.summary).toMatchObject({
      total: 4,
      rubocopViolations: 0,
      brakemanViolations: 2,
      bundlerAuditViolations: 2,
      railsCheckViolations: 0,
    });

    const scoped = filterQualityGateReport(report, {
      scope: { mode: "explicit", files: ["Gemfile.lock"] },
    });
    expect(scoped.violations.map((violation) => violation.rule)).toEqual([
      "bundler_audit_cve_2018_16471",
      "bundler_audit_cve_2020_0001",
    ]);
    expect(scoped.summary).toMatchObject({
      total: 2,
      rubocopViolations: 0,
      brakemanViolations: 0,
      bundlerAuditViolations: 2,
      railsCheckViolations: 0,
    });

    const baseline = buildQualityGateBaseline(report, "rev-ext");
    const suppressed = filterQualityGateReport(report, { baseline: new Set(baseline.fingerprints) });
    expect(suppressed.violations).toEqual([]);
    expect(suppressed.passed).toBe(true);
    expect(suppressed.baseline).toEqual({ suppressed: 7 });
  });

  it("emits explicit error violations when a required provider is unavailable or failed", () => {
    const external: ExternalQualityReport = {
      rubocop: problemReport("rubocop", "unavailable", "rubocop is not runnable"),
      brakeman: problemReport("brakeman", "failed", "brakeman analysis timed out"),
      bundlerAudit: problemReport("bundler-audit", "unavailable", "bundler-audit is not runnable"),
    };
    const required = buildQualityGateReport(
      externalGraph(),
      { ...emptyInputs(), externalQuality: external },
      {
        ...DEFAULT_CONFIG,
        rubocopEnabled: true,
        rubocopRequired: true,
        brakemanEnabled: true,
        brakemanRequired: true,
        bundlerAuditEnabled: true,
        bundlerAuditRequired: true,
      },
    );

    expect(required.passed).toBe(false);
    expect(required.violations.map((violation) => violation.rule)).toEqual([
      "rubocop_unavailable",
      "brakeman_failed",
      "bundler_audit_unavailable",
    ]);
    expect(required.violations.every((violation) => violation.severity === "error" && violation.file === ".rfe.yml")).toBe(true);
    expect(required.violations[0]?.message).toContain("rubocop is not runnable");
    expect(required.violations[1]?.message).toContain("brakeman analysis timed out");
    expect(required).toMatchObject({ errors: 3, warnings: 0 });
    expect(required.summary).toMatchObject({
      total: 3,
      rubocopViolations: 1,
      brakemanViolations: 1,
      bundlerAuditViolations: 1,
      railsCheckViolations: 0,
    });

    const optional = buildQualityGateReport(
      externalGraph(),
      { ...emptyInputs(), externalQuality: external },
      DEFAULT_CONFIG,
    );
    expect(optional.violations).toEqual([]);
    expect(optional.passed).toBe(true);
    expect(optional.summary).toMatchObject({
      total: 0,
      rubocopViolations: 0,
      brakemanViolations: 0,
      bundlerAuditViolations: 0,
      railsCheckViolations: 0,
    });
  });
});

describe("external quality runtime integration", () => {
  it("includes disabled externalQuality reports in the overview without spawning configured executables", async () => {
    const root = await tempDir("rfe-ext-overview-disabled-");
    const { repo, cacheRoot } = await createRailsFixture(root);
    const markers = {
      rubocop: path.join(root, "rubocop.marker"),
      brakeman: path.join(root, "brakeman.marker"),
      bundlerAudit: path.join(root, "bundler-audit.marker"),
    };
    const tools = {
      rubocop: path.join(root, "rubocop"),
      brakeman: path.join(root, "brakeman"),
      bundlerAudit: path.join(root, "bundler-audit"),
    };
    await writeMarkerTool(tools.rubocop, markers.rubocop);
    await writeMarkerTool(tools.brakeman, markers.brakeman);
    await writeMarkerTool(tools.bundlerAudit, markers.bundlerAudit);
    await writeFile(
      path.join(repo, ".rfe.yml"),
      [
        "quality:",
        `  rubocop_path: ${tools.rubocop}`,
        `  brakeman_path: ${tools.brakeman}`,
        `  bundler_audit_path: ${tools.bundlerAudit}`,
      ].join("\n") + "\n",
    );
    vi.stubEnv("XDG_CACHE_HOME", cacheRoot);

    const overview = await analyzeQualityOverview(repo, externalGraph("rev-overview"));
    expect(overview).toHaveProperty("externalQuality.rubocop.status", "disabled");
    expect(overview.externalQuality.rubocop).toMatchObject({
      tool: "rubocop",
      status: "disabled",
      analyzedRevision: "rev-overview",
      findings: [],
      summary: { total: 0, errors: 0, warnings: 0 },
    });
    expect(overview.externalQuality.rubocop.reason).toContain("quality.rubocop_enabled");
    expect(overview.externalQuality.brakeman).toMatchObject({
      tool: "brakeman",
      status: "disabled",
      analyzedRevision: "rev-overview",
    });
    expect(overview.externalQuality.brakeman.reason).toContain("quality.brakeman_enabled");
    expect(overview.externalQuality.bundlerAudit).toMatchObject({
      tool: "bundler-audit",
      status: "disabled",
      analyzedRevision: "rev-overview",
    });
    expect(overview.externalQuality.bundlerAudit.reason).toContain("quality.bundler_audit_enabled");
    expect(overview.gate.summary).toMatchObject({
      rubocopViolations: 0,
      brakemanViolations: 0,
      bundlerAuditViolations: 0,
      railsCheckViolations: 0,
    });
    expect(await exists(markers.rubocop)).toBe(false);
    expect(await exists(markers.brakeman)).toBe(false);
    expect(await exists(markers.bundlerAudit)).toBe(false);
    const stateRoot = path.join(cacheRoot, "rails-flow-explorer");
    expect(await exists(path.join(stateRoot, "rubocop"))).toBe(false);
    expect(await exists(path.join(stateRoot, "brakeman"))).toBe(false);
    expect(await exists(path.join(stateRoot, "bundler-audit"))).toBe(false);
  });

  it("runs enabled providers through gate and overview with external scratch and no repository writes", async () => {
    const root = await tempDir("rfe-ext-runtime-");
    const { repo, cacheRoot } = await createRailsFixture(root);
    const tools = await setupFakeTools(root, repo);
    await writeFile(path.join(repo, ".rfe.yml"), enabledConfig());
    useOperatorTools(tools);
    vi.stubEnv("XDG_CACHE_HOME", cacheRoot);
    const before = await repoTree(repo);

    const gate = await runQualityGate(repo, externalGraph());
    expect(gate).toMatchObject({ errors: 3, warnings: 4 });
    expect(gate.summary).toMatchObject({
      total: 7,
      rubocopViolations: 3,
      brakemanViolations: 2,
      bundlerAuditViolations: 2,
      railsCheckViolations: 0,
    });
    expect(gate.violations.map((violation) => violation.rule)).toEqual([
      "rubocop_style_documentation",
      "rubocop_metrics_method_length",
      "rubocop_layout_line_length",
      "brakeman_redirect",
      "brakeman_sql",
      "bundler_audit_cve_2018_16471",
      "bundler_audit_cve_2020_0001",
    ]);

    const overview = await analyzeQualityOverview(repo, externalGraph());
    expect(overview.externalQuality.rubocop).toMatchObject({
      status: "ok",
      version: "1.93.0",
      analyzedRevision: "rev-ext",
      summary: { total: 3, errors: 1, warnings: 2 },
    });
    expect(overview.externalQuality.brakeman).toMatchObject({
      status: "ok",
      version: "8.1.1",
      summary: { total: 2, errors: 1, warnings: 1 },
    });
    expect(overview.externalQuality.bundlerAudit).toMatchObject({
      status: "ok",
      version: "0.9.3",
      findings: expect.arrayContaining([
        expect.objectContaining({ rule: "bundler_audit_cve_2020_0001", severity: "error", file: "Gemfile.lock" }),
      ]),
      summary: { total: 2, errors: 1, warnings: 1 },
    });
    expect(overview.gate.violations.map((violation) => violation.rule)).toEqual(
      gate.violations.map((violation) => violation.rule),
    );
    expect(await repoTree(repo)).toEqual(before);

    for (const dir of ["rubocop", "brakeman", "bundler-audit"]) {
      expect(await readdir(path.join(cacheRoot, "rails-flow-explorer", dir))).toEqual([]);
    }
  });

  it("exposes RepoService.analyzeExternalQuality with disabled and enabled provider reports", async () => {
    const root = await tempDir("rfe-ext-repo-service-");
    const { repo, cacheRoot } = await createRailsFixture(root);
    vi.stubEnv("XDG_CACHE_HOME", cacheRoot);
    const git = (...args: string[]): string =>
      execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
    const markers = {
      rubocop: path.join(root, "rubocop.marker"),
      brakeman: path.join(root, "brakeman.marker"),
      bundlerAudit: path.join(root, "bundler-audit.marker"),
    };
    const markerTools = {
      rubocop: path.join(root, "marker-rubocop"),
      brakeman: path.join(root, "marker-brakeman"),
      bundlerAudit: path.join(root, "marker-bundler-audit"),
    };
    await writeMarkerTool(markerTools.rubocop, markers.rubocop);
    await writeMarkerTool(markerTools.brakeman, markers.brakeman);
    await writeMarkerTool(markerTools.bundlerAudit, markers.bundlerAudit);
    await writeFile(
      path.join(repo, ".rfe.yml"),
      [
        "quality:",
        `  rubocop_path: ${markerTools.rubocop}`,
        `  brakeman_path: ${markerTools.brakeman}`,
        `  bundler_audit_path: ${markerTools.bundlerAudit}`,
      ].join("\n") + "\n",
    );
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "initial");

    const cache = new CacheStore(path.join(root, "cache.db"));
    const service = new RepoService(cache, async ({ repository, revision, query }) => ({
      ...externalGraph(revision),
      repository,
      query,
    }));
    try {
      const registered = await service.registerRepo(repo);
      const currentRevision = async (): Promise<string> => {
        const freshness = await service.inspectFreshness();
        return freshness.find((item) => item.id === registered.id)?.currentRevision ?? "";
      };
      const initialRevision = await currentRevision();
      const disabled = await service.analyzeExternalQuality(registered.id);
      expect(disabled.rubocop).toMatchObject({
        tool: "rubocop",
        status: "disabled",
        analyzedRevision: initialRevision,
      });
      expect(disabled.rubocop.reason).toContain("quality.rubocop_enabled");
      expect(disabled.brakeman).toMatchObject({ tool: "brakeman", status: "disabled", analyzedRevision: initialRevision });
      expect(disabled.bundlerAudit).toMatchObject({ tool: "bundler-audit", status: "disabled", analyzedRevision: initialRevision });
      expect(await exists(markers.rubocop)).toBe(false);
      expect(await exists(markers.brakeman)).toBe(false);
      expect(await exists(markers.bundlerAudit)).toBe(false);

      const tools = await setupFakeTools(root, repo);
      await writeFile(path.join(repo, ".rfe.yml"), enabledConfig());
      useOperatorTools(tools);
      git("add", ".rfe.yml");
      git("commit", "-qm", "enable external quality");
      const enabledRevision = await currentRevision();
      const before = await repoTree(repo);

      const enabled = await service.analyzeExternalQuality(registered.id);
      expect(enabled.rubocop).toMatchObject({
        status: "ok",
        version: "1.93.0",
        analyzedRevision: enabledRevision,
      });
      expect(enabled.rubocop.findings.map((finding) => finding.rule)).toContain("rubocop_metrics_method_length");
      expect(enabled.brakeman).toMatchObject({ status: "ok", version: "8.1.1", analyzedRevision: enabledRevision });
      expect(enabled.brakeman.findings.map((finding) => finding.rule)).toContain("brakeman_redirect");
      expect(enabled.bundlerAudit).toMatchObject({ status: "ok", version: "0.9.3", analyzedRevision: enabledRevision });
      expect(enabled.bundlerAudit.findings.map((finding) => finding.rule)).toContain("bundler_audit_cve_2018_16471");
      expect(await repoTree(repo)).toEqual(before);
      for (const dir of ["rubocop", "brakeman", "bundler-audit"]) {
        expect(await readdir(path.join(cacheRoot, "rails-flow-explorer", dir))).toEqual([]);
      }
    } finally {
      cache.close();
    }
  }, 30000);
});
