import os from "node:os";
import path from "node:path";

export const DEFAULT_MCP_TIMEOUT_MS = 60_000;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 600_000;

/**
 * Default SQLite cache location. It lives under the user's cache directory, never under the
 * working directory, so analysing a Rails project cannot write into that project.
 */
export function defaultDbPath(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  const xdg = env.XDG_CACHE_HOME?.trim();
  const base = xdg ? xdg : path.join(home, ".cache");
  return path.join(base, "rails-flow-explorer", "explorer.db");
}

/** Parse RFE_MCP_TIMEOUT_MS: an integer number of milliseconds, defaulting when unset or blank. */
export function parseTimeoutMs(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_MCP_TIMEOUT_MS;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < MIN_TIMEOUT_MS || value > MAX_TIMEOUT_MS) {
    throw new Error(
      `RFE_MCP_TIMEOUT_MS must be an integer from ${MIN_TIMEOUT_MS} to ${MAX_TIMEOUT_MS}, got "${raw}"`,
    );
  }
  return value;
}

export type YardMode = "auto" | "off";

/** Parse RFE_YARD: `auto` (the default) runs YARD when it is installed; `off` skips it. */
export function parseYardMode(raw: string | undefined): YardMode {
  const value = raw?.trim().toLowerCase() ?? "";
  if (value === "" || value === "auto") return "auto";
  if (value === "off") return "off";
  throw new Error(`RFE_YARD must be "auto" or "off", got "${raw}"`);
}

/**
 * Scratch root for YARD registries. Each scan creates its own directory under it and removes it afterwards,
 * so no registry outlives its scan and no `.yardoc` is written into the analysed repository.
 */
export function defaultYardStateRoot(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  return path.join(path.dirname(defaultDbPath(env, home)), "yard");
}

const MIN_RUBYCRITIC_TIMEOUT_MS = 1_000;
const MAX_RUBYCRITIC_TIMEOUT_MS = 600_000;

function parseBooleanFlag(raw: string | undefined, name: string): boolean | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = raw.trim().toLowerCase();
  if (value === "true" || value === "1" || value === "yes" || value === "on") return true;
  if (value === "false" || value === "0" || value === "no" || value === "off") return false;
  throw new Error(`${name} must be "true" or "false", got "${raw}"`);
}

export function parseRubyCriticEnabled(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_RUBYCRITIC_ENABLED");
}

export function parseRubyCriticRequired(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_RUBYCRITIC_REQUIRED");
}

/** Parse RFE_RUBYCRITIC_TIMEOUT_MS into a bounded positive integer, or undefined when unset. */
export function parseRubyCriticTimeoutMs(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < MIN_RUBYCRITIC_TIMEOUT_MS || value > MAX_RUBYCRITIC_TIMEOUT_MS) {
    throw new Error(
      `RFE_RUBYCRITIC_TIMEOUT_MS must be an integer from ${MIN_RUBYCRITIC_TIMEOUT_MS} to ${MAX_RUBYCRITIC_TIMEOUT_MS}, got "${raw}"`,
    );
  }
  return value;
}

/** Parse RFE_RUBYCRITIC_PATH, ignoring blank values. */
export function parseRubyCriticPath(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  return value ? value : undefined;
}

/** Scratch root for RubyCritic runs; always under cache state, never inside the analyzed repository. */
export function defaultRubyCriticStateRoot(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  return path.join(path.dirname(defaultDbPath(env, home)), "rubycritic");
}

const MIN_EXTERNAL_TIMEOUT_MS = 1_000;
const MAX_EXTERNAL_TIMEOUT_MS = 600_000;

function parseExternalTimeoutMs(raw: string | undefined, name: string): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < MIN_EXTERNAL_TIMEOUT_MS || value > MAX_EXTERNAL_TIMEOUT_MS) {
    throw new Error(
      `${name} must be an integer from ${MIN_EXTERNAL_TIMEOUT_MS} to ${MAX_EXTERNAL_TIMEOUT_MS}, got "${raw}"`,
    );
  }
  return value;
}

function parseExternalPath(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  return value ? value : undefined;
}

export function parseRuboCopEnabled(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_RUBOCOP_ENABLED");
}

export function parseRuboCopRequired(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_RUBOCOP_REQUIRED");
}

export function parseRuboCopTimeoutMs(raw: string | undefined): number | undefined {
  return parseExternalTimeoutMs(raw, "RFE_RUBOCOP_TIMEOUT_MS");
}

export function parseRuboCopPath(raw: string | undefined): string | undefined {
  return parseExternalPath(raw);
}

export function defaultRuboCopStateRoot(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  return path.join(path.dirname(defaultDbPath(env, home)), "rubocop");
}

export function parseBrakemanEnabled(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_BRAKEMAN_ENABLED");
}

export function parseBrakemanRequired(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_BRAKEMAN_REQUIRED");
}

export function parseBrakemanTimeoutMs(raw: string | undefined): number | undefined {
  return parseExternalTimeoutMs(raw, "RFE_BRAKEMAN_TIMEOUT_MS");
}

export function parseBrakemanPath(raw: string | undefined): string | undefined {
  return parseExternalPath(raw);
}

export function defaultBrakemanStateRoot(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  return path.join(path.dirname(defaultDbPath(env, home)), "brakeman");
}

export function parseBundlerAuditEnabled(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_BUNDLER_AUDIT_ENABLED");
}

export function parseBundlerAuditRequired(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_BUNDLER_AUDIT_REQUIRED");
}

export function parseBundlerAuditTimeoutMs(raw: string | undefined): number | undefined {
  return parseExternalTimeoutMs(raw, "RFE_BUNDLER_AUDIT_TIMEOUT_MS");
}

export function parseBundlerAuditPath(raw: string | undefined): string | undefined {
  return parseExternalPath(raw);
}

export function defaultBundlerAuditStateRoot(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  return path.join(path.dirname(defaultDbPath(env, home)), "bundler-audit");
}

const MIN_RAILS_CHECKS_TIMEOUT_MS = 1_000;
const MAX_RAILS_CHECKS_TIMEOUT_MS = 600_000;

function parseRailsChecksTimeoutMs(raw: string | undefined, name: string): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < MIN_RAILS_CHECKS_TIMEOUT_MS || value > MAX_RAILS_CHECKS_TIMEOUT_MS) {
    throw new Error(`${name} must be an integer from ${MIN_RAILS_CHECKS_TIMEOUT_MS} to ${MAX_RAILS_CHECKS_TIMEOUT_MS}, got "${raw}"`);
  }
  return value;
}

export function parseTestsEnabled(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_TESTS_ENABLED");
}

export function parseTestsRequired(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_TESTS_REQUIRED");
}

export function parseTestsTimeoutMs(raw: string | undefined): number | undefined {
  return parseRailsChecksTimeoutMs(raw, "RFE_TESTS_TIMEOUT_MS");
}

export function parseTestsRunner(raw: string | undefined): "auto" | "rspec" | "minitest" | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = raw.trim().toLowerCase();
  if (value === "auto" || value === "rspec" || value === "minitest") return value;
  throw new Error(`RFE_TESTS_RUNNER must be "auto", "rspec" or "minitest", got "${raw}"`);
}

export function parseTestsPath(raw: string | undefined): string | undefined {
  return parseExternalPath(raw);
}

export function parseCoverageEnabled(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_COVERAGE_ENABLED");
}

export function parseCoverageRequired(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_COVERAGE_REQUIRED");
}

export function parseCoveragePath(raw: string | undefined): string | undefined {
  return parseExternalPath(raw);
}

export function parseCoverageMinPercent(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error(`RFE_COVERAGE_MIN_PERCENT must be a number from 0 to 100, got "${raw}"`);
  }
  return value;
}

export function parseZeitwerkEnabled(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_ZEITWERK_ENABLED");
}

export function parseZeitwerkRequired(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_ZEITWERK_REQUIRED");
}

export function parseZeitwerkTimeoutMs(raw: string | undefined): number | undefined {
  return parseRailsChecksTimeoutMs(raw, "RFE_ZEITWERK_TIMEOUT_MS");
}

export function parseZeitwerkPath(raw: string | undefined): string | undefined {
  return parseExternalPath(raw);
}

export function parseMigrationsEnabled(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_MIGRATIONS_ENABLED");
}

export function parsePackwerkEnabled(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_PACKWERK_ENABLED");
}

export function parsePackwerkRequired(raw: string | undefined): boolean | undefined {
  return parseBooleanFlag(raw, "RFE_PACKWERK_REQUIRED");
}

export function parsePackwerkTimeoutMs(raw: string | undefined): number | undefined {
  return parseRailsChecksTimeoutMs(raw, "RFE_PACKWERK_TIMEOUT_MS");
}

export function parsePackwerkPath(raw: string | undefined): string | undefined {
  return parseExternalPath(raw);
}

export function defaultTestsStateRoot(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  return path.join(path.dirname(defaultDbPath(env, home)), "tests");
}

export function defaultZeitwerkStateRoot(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  return path.join(path.dirname(defaultDbPath(env, home)), "zeitwerk");
}
