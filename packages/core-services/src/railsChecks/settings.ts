import type { RfeQualityConfig } from "../configLoader.js";
import {
  defaultTestsStateRoot,
  defaultZeitwerkStateRoot,
  parseCoverageEnabled,
  parseCoverageMinPercent,
  parseCoveragePath,
  parseCoverageRequired,
  parseMigrationsEnabled,
  parseTestsEnabled,
  parseTestsPath,
  parseTestsRequired,
  parseTestsRunner,
  parseTestsTimeoutMs,
  parseZeitwerkEnabled,
  parseZeitwerkPath,
  parseZeitwerkRequired,
  parseZeitwerkTimeoutMs,
  parsePackwerkEnabled,
  parsePackwerkRequired,
  parsePackwerkTimeoutMs,
  parsePackwerkPath,
} from "../runtime.js";
import {
  DEFAULT_COVERAGE_MIN_PERCENT,
  DEFAULT_COVERAGE_PATH,
  DEFAULT_TESTS_TIMEOUT_MS,
  DEFAULT_ZEITWERK_EXECUTABLE,
  DEFAULT_ZEITWERK_TIMEOUT_MS,
  DEFAULT_PACKWERK_TIMEOUT_MS,
} from "./constants.js";
import { operatorBlock } from "../operatorGate.js";

export interface RailsChecksProviderSettings {
  enabled: boolean;
  required: boolean;
  timeoutMs: number;
  executable: string;
  stateRoot: string;
  excludedPaths: string[];
  runner?: "auto" | "rspec" | "minitest";
  coveragePath?: string;
  coverageMinPercent?: number;
  migrationsEnabled?: boolean;
  /** Set when repository config asked for a check that only the operator may turn on. */
  blockedReason?: string;
}

export interface RailsChecksSettings {
  tests: RailsChecksProviderSettings;
  coverage: RailsChecksProviderSettings;
  zeitwerk: RailsChecksProviderSettings;
  migrations: RailsChecksProviderSettings;
  packwerk: RailsChecksProviderSettings;
}

export interface RailsChecksSettingsOptions {
  env?: NodeJS.ProcessEnv;
  home?: string;
}

function normalizeTimeout(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

export function resolveRailsChecksSettings(
  config: RfeQualityConfig,
  options: RailsChecksSettingsOptions = {},
): RailsChecksSettings {
  const env = options.env ?? process.env;
  const testsRequired = parseTestsRequired(env.RFE_TESTS_REQUIRED) ?? config.testsRequired ?? false;
  const testsRequested = testsRequired || (parseTestsEnabled(env.RFE_TESTS_ENABLED) ?? config.testsEnabled ?? false);
  const testsBlocked = operatorBlock("RFE_TESTS", testsRequested, {
    required: parseTestsRequired(env.RFE_TESTS_REQUIRED),
    enabled: parseTestsEnabled(env.RFE_TESTS_ENABLED),
  });
  const testsRunner = (parseTestsRunner(env.RFE_TESTS_RUNNER) ?? (config.testsRunner as "auto" | "rspec" | "minitest") ?? "auto");
  const testsTimeoutMs = normalizeTimeout(parseTestsTimeoutMs(env.RFE_TESTS_TIMEOUT_MS) ?? config.testsTimeoutMs, DEFAULT_TESTS_TIMEOUT_MS);
  const testsExecutable = parseTestsPath(env.RFE_TESTS_PATH) ?? "";

  const coverageRequired = parseCoverageRequired(env.RFE_COVERAGE_REQUIRED) ?? config.coverageRequired ?? false;
  const coverageEnabled = coverageRequired || (parseCoverageEnabled(env.RFE_COVERAGE_ENABLED) ?? config.coverageEnabled ?? false);
  const coveragePath = parseCoveragePath(env.RFE_COVERAGE_PATH) ?? (config.coveragePath?.trim() || DEFAULT_COVERAGE_PATH);
  const coverageMinPercent = parseCoverageMinPercent(env.RFE_COVERAGE_MIN_PERCENT) ?? config.coverageMinPercent ?? DEFAULT_COVERAGE_MIN_PERCENT;

  const zeitwerkRequired = parseZeitwerkRequired(env.RFE_ZEITWERK_REQUIRED) ?? config.zeitwerkRequired ?? false;
  const zeitwerkRequested = zeitwerkRequired || (parseZeitwerkEnabled(env.RFE_ZEITWERK_ENABLED) ?? config.zeitwerkEnabled ?? false);
  const zeitwerkBlocked = operatorBlock("RFE_ZEITWERK", zeitwerkRequested, {
    required: parseZeitwerkRequired(env.RFE_ZEITWERK_REQUIRED),
    enabled: parseZeitwerkEnabled(env.RFE_ZEITWERK_ENABLED),
  });
  const zeitwerkTimeoutMs = normalizeTimeout(parseZeitwerkTimeoutMs(env.RFE_ZEITWERK_TIMEOUT_MS) ?? config.zeitwerkTimeoutMs, DEFAULT_ZEITWERK_TIMEOUT_MS);
  const zeitwerkExecutable = parseZeitwerkPath(env.RFE_ZEITWERK_PATH) ?? DEFAULT_ZEITWERK_EXECUTABLE;

  const migrationsEnabled = parseMigrationsEnabled(env.RFE_MIGRATIONS_ENABLED) ?? config.migrationsEnabled ?? false;

  const packwerkRequired = parsePackwerkRequired(env.RFE_PACKWERK_REQUIRED) ?? config.packwerkRequired ?? false;
  const packwerkRequested = packwerkRequired || (parsePackwerkEnabled(env.RFE_PACKWERK_ENABLED) ?? config.packwerkEnabled ?? false);
  const packwerkBlocked = operatorBlock("RFE_PACKWERK", packwerkRequested, {
    required: parsePackwerkRequired(env.RFE_PACKWERK_REQUIRED),
    enabled: parsePackwerkEnabled(env.RFE_PACKWERK_ENABLED),
  });
  const packwerkTimeoutMs = normalizeTimeout(parsePackwerkTimeoutMs(env.RFE_PACKWERK_TIMEOUT_MS) ?? config.packwerkTimeoutMs, DEFAULT_PACKWERK_TIMEOUT_MS);
  const packwerkExecutable = parsePackwerkPath(env.RFE_PACKWERK_PATH) ?? "";

  return {
    tests: {
      enabled: testsRequested && !testsBlocked,
      ...(testsBlocked ? { blockedReason: testsBlocked } : {}),
      required: testsRequired,
      timeoutMs: testsTimeoutMs,
      executable: testsExecutable,
      stateRoot: defaultTestsStateRoot(env, options.home),
      excludedPaths: config.excludedPaths,
      runner: testsRunner,
    },
    coverage: {
      enabled: coverageEnabled,
      required: coverageRequired,
      timeoutMs: 0,
      executable: "",
      stateRoot: "",
      excludedPaths: config.excludedPaths,
      coveragePath,
      coverageMinPercent,
    },
    zeitwerk: {
      enabled: zeitwerkRequested && !zeitwerkBlocked,
      ...(zeitwerkBlocked ? { blockedReason: zeitwerkBlocked } : {}),
      required: zeitwerkRequired,
      timeoutMs: zeitwerkTimeoutMs,
      executable: zeitwerkExecutable,
      stateRoot: defaultZeitwerkStateRoot(env, options.home),
      excludedPaths: config.excludedPaths,
    },
    migrations: {
      enabled: migrationsEnabled,
      required: false,
      timeoutMs: 0,
      executable: "",
      stateRoot: "",
      excludedPaths: config.excludedPaths,
    },
    packwerk: {
      enabled: packwerkRequested && !packwerkBlocked,
      ...(packwerkBlocked ? { blockedReason: packwerkBlocked } : {}),
      required: packwerkRequired,
      timeoutMs: packwerkTimeoutMs,
      executable: packwerkExecutable,
      stateRoot: "",
      excludedPaths: config.excludedPaths,
    },
  };
}
