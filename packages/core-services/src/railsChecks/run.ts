import { runCoverage } from "./coverage.js";
import { runMigrations } from "./migrations.js";
import { runPackwerk } from "./packwerk.js";
import { runTests } from "./tests.js";
import { runZeitwerk } from "./zeitwerk.js";
import type { RailsChecksReport } from "./types.js";
import type { RailsChecksSettings } from "./settings.js";

export interface RunRailsChecksOptions {
  repoRoot: string;
  analyzedRevision: string;
  settings: RailsChecksSettings;
  generatedAt?: string;
}

const TOOL_HINTS = {
  tests: { label: "Tests", configKey: "tests_enabled", envKey: "RFE_TESTS_ENABLED" },
  coverage: { label: "Coverage", configKey: "coverage_enabled", envKey: "RFE_COVERAGE_ENABLED" },
  zeitwerk: { label: "Zeitwerk", configKey: "zeitwerk_enabled", envKey: "RFE_ZEITWERK_ENABLED" },
  migrations: { label: "Migrations", configKey: "migrations_enabled", envKey: "RFE_MIGRATIONS_ENABLED" },
  packwerk: { label: "Packwerk", configKey: "packwerk_enabled", envKey: "RFE_PACKWERK_ENABLED" },
} as const;

export function disabledRailsCheckReport(
  check: "tests" | "coverage" | "zeitwerk" | "migrations" | "packwerk",
  analyzedRevision: string,
  generatedAt = new Date().toISOString(),
): RailsChecksReport[typeof check] {
  const hint = TOOL_HINTS[check];
  const base = {
    analyzedRevision,
    generatedAt,
    diagnostics: [],
    findings: [],
    summary: { total: 0, errors: 0, warnings: 0 },
  };
  const operatorOnly = `${hint.label} is not enabled; set ${hint.envKey} to run it (quality.${hint.configKey} alone does not).`;
  if (check === "tests") {
    return { check: "tests", status: "disabled", reason: operatorOnly, ...base };
  }
  if (check === "coverage") {
    return { check: "coverage", status: "disabled", reason: `${hint.label} is not enabled; set quality.${hint.configKey} or ${hint.envKey} to run it.`, ...base };
  }
  if (check === "zeitwerk") {
    return { check: "zeitwerk", status: "disabled", reason: operatorOnly, ...base };
  }
  if (check === "migrations") {
    return { check: "migrations", status: "disabled", reason: `${hint.label} is not enabled; set quality.${hint.configKey} or ${hint.envKey} to run it.`, ...base };
  }
  return { check: "packwerk", status: "disabled", reason: `${hint.label} is not enabled; set quality.${hint.configKey} or ${hint.envKey} to run it.`, ...base };
}

/** The report for a check that will not start: blocked until the operator turns it on, or never asked for. */
function idleReport<C extends "tests" | "zeitwerk">(
  check: C,
  blockedReason: string | undefined,
  analyzedRevision: string,
  generatedAt: string,
): RailsChecksReport[C] {
  const report = disabledRailsCheckReport(check, analyzedRevision, generatedAt) as RailsChecksReport[C];
  return blockedReason ? { ...report, status: "unavailable", reason: blockedReason } : report;
}

export async function runRailsChecks(options: RunRailsChecksOptions): Promise<RailsChecksReport> {
  const timestamp = options.generatedAt ?? new Date().toISOString();
  const base = { repoRoot: options.repoRoot, analyzedRevision: options.analyzedRevision, generatedAt: timestamp };

  const tests = options.settings.tests.enabled
    ? await runTests({
        ...base,
        stateRoot: options.settings.tests.stateRoot,
        enabled: true,
        required: options.settings.tests.required,
        runner: options.settings.tests.runner ?? "auto",
        executable: options.settings.tests.executable,
        timeoutMs: options.settings.tests.timeoutMs,
        excludedPaths: options.settings.tests.excludedPaths,
      })
    : idleReport("tests", options.settings.tests.blockedReason, options.analyzedRevision, timestamp);

  const coverage = options.settings.coverage.enabled
    ? await runCoverage({
        ...base,
        enabled: true,
        required: options.settings.coverage.required,
        coveragePath: options.settings.coverage.coveragePath ?? "coverage/.resultset.json",
        minPercent: options.settings.coverage.coverageMinPercent ?? 80,
        excludedPaths: options.settings.coverage.excludedPaths,
      })
    : disabledRailsCheckReport("coverage", options.analyzedRevision, timestamp) as import("./types.js").CoverageCheckReport;

  const zeitwerk = options.settings.zeitwerk.enabled
    ? await runZeitwerk({
        ...base,
        stateRoot: options.settings.zeitwerk.stateRoot,
        enabled: true,
        required: options.settings.zeitwerk.required,
        executable: options.settings.zeitwerk.executable,
        timeoutMs: options.settings.zeitwerk.timeoutMs,
      })
    : idleReport("zeitwerk", options.settings.zeitwerk.blockedReason, options.analyzedRevision, timestamp);

  const migrations = options.settings.migrations.enabled
    ? await runMigrations({
        repoRoot: options.repoRoot,
        analyzedRevision: options.analyzedRevision,
        enabled: true,
        generatedAt: timestamp,
        excludedPaths: options.settings.migrations.excludedPaths,
      })
    : disabledRailsCheckReport("migrations", options.analyzedRevision, timestamp) as import("./types.js").MigrationsCheckReport;

  const packwerk = options.settings.packwerk.enabled
    ? await runPackwerk({
        repoRoot: options.repoRoot,
        analyzedRevision: options.analyzedRevision,
        enabled: true,
        required: options.settings.packwerk.required,
        executable: options.settings.packwerk.executable,
        timeoutMs: options.settings.packwerk.timeoutMs,
        excludedPaths: options.settings.packwerk.excludedPaths,
        generatedAt: timestamp,
      })
    : disabledRailsCheckReport("packwerk", options.analyzedRevision, timestamp) as import("./types.js").PackwerkCheckReport;

  return { tests, coverage, zeitwerk, migrations, packwerk };
}
