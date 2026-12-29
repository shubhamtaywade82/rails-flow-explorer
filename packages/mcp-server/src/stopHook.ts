import { existsSync } from "node:fs";
import path from "node:path";
import {
  CacheStore,
  RepoService,
  defaultDbPath,
  type QualityGateReport,
} from "@rails-flow-explorer/core-services";
import { exploreRailsFeature } from "@rails-flow-explorer/mcp-adapters";
import { flagValue } from "./config.js";

export interface StopHookOptions {
  repoPath?: string;
  configPath?: string;
  base?: string;
  baselinePath?: string;
  ratchet?: boolean;
  ratchetStrict?: boolean;
  changed?: boolean;
  dbPath?: string;
  timeoutMs?: number;
}

function isRailsOrRubyRepo(repoPath: string): boolean {
  return existsSync(path.join(repoPath, "config", "routes.rb"))
    || existsSync(path.join(repoPath, "Gemfile"))
    || existsSync(path.join(repoPath, "lib"));
}

function defaultBaselinePath(repoPath: string): string | undefined {
  const candidate = path.join(repoPath, ".rfe-baseline.json");
  return existsSync(candidate) ? candidate : undefined;
}

function eventCwd(stdinText: string): string | undefined {
  try {
    const parsed = JSON.parse(stdinText) as { cwd?: unknown };
    return typeof parsed?.cwd === "string" && parsed.cwd.trim() !== "" ? parsed.cwd.trim() : undefined;
  } catch {
    return undefined;
  }
}

export async function runStopHook(
  options: StopHookOptions,
  env: NodeJS.ProcessEnv = process.env,
  stdinText = "",
): Promise<number> {
  const repoPath = path.resolve(options.repoPath ?? eventCwd(stdinText) ?? process.cwd());
  if (!isRailsOrRubyRepo(repoPath)) return 0;

  const baselinePath = options.baselinePath ?? defaultBaselinePath(repoPath);
  const dbPath = options.dbPath ?? defaultDbPath(env);
  const timeoutMs = options.timeoutMs ?? 60000;
  const cache = new CacheStore(dbPath);
  try {
    const repoService = new RepoService(cache, ({ repository, revision, query, readSource }) =>
      exploreRailsFeature({ repository, revision, query, readSource, timeoutMs }),
    );
    const repo = await repoService.registerRepo(repoPath);
    const scope = {
      changed: options.changed !== false,
      ...(options.base ? { base: options.base } : {}),
      ...(baselinePath ? { baselinePath } : {}),
      ...(options.ratchet ? { ratchet: true } : {}),
      ...(options.ratchetStrict ? { ratchetStrict: true } : {}),
    };
    const report: QualityGateReport = await repoService.runQualityGateScoped(repo.id, {
      ...(options.configPath ? { configPath: options.configPath } : {}),
      scope,
    });
    if (report.passed) return 0;
    const hint = `rfe-mcp --quality-gate --repo . --changed${baselinePath ? " --baseline .rfe-baseline.json" : ""}${options.ratchet ? " --ratchet" : ""}${options.ratchetStrict ? " --ratchet-strict" : ""}`;
    const reason = `RFE quality gate failed on changed files (${report.errors} errors, ${report.warnings} warnings, ${report.totalViolations} violations). Run: ${hint}`;
    process.stdout.write(`${JSON.stringify({ decision: "block", reason })}\n`);
    process.stderr.write(`${reason}\n`);
    return 2;
  } catch (err) {
    process.stderr.write(`rfe-mcp stop-hook: ${err instanceof Error ? err.message : String(err)}\n`);
    return 0;
  } finally {
    cache.close();
  }
}

export function parseStopHookOptions(argv: readonly string[], env: NodeJS.ProcessEnv, cwd: string): StopHookOptions {
  const repo = flagValue(argv, "--repo");
  const configPath = flagValue(argv, "--config-path");
  const base = flagValue(argv, "--base");
  const baseline = flagValue(argv, "--baseline");
  const dbPath = flagValue(argv, "--db");
  const timeoutRaw = flagValue(argv, "--timeout-ms");
  const timeoutMs = timeoutRaw ? Number(timeoutRaw) : undefined;
  return {
    ...(repo ? { repoPath: path.resolve(cwd, repo) } : {}),
    ...(configPath ? { configPath } : {}),
    ...(base ? { base } : {}),
    ...(baseline ? { baselinePath: path.resolve(cwd, baseline) } : {}),
    ...(argv.includes("--ratchet") ? { ratchet: true } : {}),
    ...(argv.includes("--ratchet-strict") ? { ratchetStrict: true } : {}),
    ...(argv.includes("--no-changed") ? { changed: false } : {}),
    ...(dbPath ? { dbPath: path.resolve(cwd, dbPath) } : {}),
    ...(timeoutMs !== undefined && Number.isFinite(timeoutMs) ? { timeoutMs } : {}),
  };
}
