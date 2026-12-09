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
