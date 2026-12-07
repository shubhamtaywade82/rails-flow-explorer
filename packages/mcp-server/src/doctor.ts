import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { CacheStore } from "@rails-flow-explorer/core-services";
import { buildSanitizedEnv } from "@rails-flow-explorer/mcp-adapters";
import type { RuntimeConfig } from "./config.js";

const execFileAsync = promisify(execFile);
const MIN_NODE_MAJOR = 24;
const PROBE_TIMEOUT_MS = 20_000;

export interface Check {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function checkNode(nodeVersion: string): Check {
  const major = Number(nodeVersion.split(".")[0]);
  const ok = major >= MIN_NODE_MAJOR;
  const detail = ok ? `v${nodeVersion}` : `v${nodeVersion} is below ${MIN_NODE_MAJOR}; install Node.js ${MIN_NODE_MAJOR} or later`;
  return { name: "node", ok, detail };
}

/** Runs `rails-ai-context version` with the same sanitized environment the adapter gives it. */
export async function probeRailsAiContext(cwd: string): Promise<string> {
  const { stdout } = await execFileAsync("rails-ai-context", ["version"], {
    cwd,
    env: buildSanitizedEnv(),
    timeout: PROBE_TIMEOUT_MS,
  });
  return stdout.trim();
}

export async function checkRailsAiContext(probe: () => Promise<string>): Promise<Check> {
  try {
    const version = await probe();
    return { name: "rails-ai-context", ok: true, detail: version || "found" };
  } catch (err) {
    return {
      name: "rails-ai-context",
      ok: false,
      detail: `not runnable on PATH (${errorText(err)}). Install with: gem install rails-ai-context`,
    };
  }
}

/** Caller verification scans Ruby source with prism, so the Ruby on PATH must load it. */
export async function probePrism(cwd: string): Promise<string> {
  const { stdout } = await execFileAsync("ruby", ["-rprism", "-e", "puts Prism::VERSION"], {
    cwd,
    env: buildSanitizedEnv(),
    timeout: PROBE_TIMEOUT_MS,
  });
  return stdout.trim();
}

export async function checkPrism(probe: () => Promise<string>): Promise<Check> {
  try {
    return { name: "prism", ok: true, detail: `prism ${await probe()}` };
  } catch (err) {
    return {
      name: "prism",
      ok: false,
      detail: `ruby cannot load prism (${errorText(err)}). Caller verification needs it; without it every caller is reported unverified. Use Ruby 3.3 or later.`,
    };
  }
}

export function checkRepository(config: RuntimeConfig): Check {
  if (config.repo === undefined) {
    return { name: "repository", ok: true, detail: "none configured; repositories already in the cache remain available" };
  }
  const isRails = existsSync(path.join(config.repo, "config", "routes.rb"));
  const detail = isRails ? `${config.repo} (from ${config.repoSource})` : `${config.repo} has no config/routes.rb`;
  return { name: "repository", ok: isRails, detail };
}

export function checkCache(dbPath: string): Check {
  try {
    new CacheStore(dbPath).close();
    return { name: "cache", ok: true, detail: dbPath };
  } catch (err) {
    return { name: "cache", ok: false, detail: `${dbPath} is not writable: ${errorText(err)}` };
  }
}

/** Every preflight check, in order. Each check is independent, so one failure never hides another. */
export async function runDoctor(options: {
  config: RuntimeConfig;
  nodeVersion: string;
  probe: () => Promise<string>;
  prismProbe?: () => Promise<string>;
}): Promise<Check[]> {
  const prism = options.prismProbe ?? (() => probePrism(process.cwd()));
  return [
    checkNode(options.nodeVersion),
    await checkRailsAiContext(options.probe),
    await checkPrism(prism),
    checkRepository(options.config),
    checkCache(options.config.dbPath),
  ];
}

export function formatChecks(checks: readonly Check[]): string {
  return `${checks.map((c) => `[${c.ok ? "ok" : "FAIL"}] ${c.name}: ${c.detail}`).join("\n")}\n`;
}
