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
