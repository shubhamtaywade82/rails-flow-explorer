import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, stat } from "node:fs/promises";
import path from "node:path";
import { buildSanitizedEnv } from "@rails-flow-explorer/mcp-adapters";
import {
  DEFAULT_RUBYCRITIC_EXECUTABLE,
  DEFAULT_RUBYCRITIC_TIMEOUT_MS,
  RUBYCRITIC_DID_NOT_COMPLETE,
  RUBYCRITIC_NOT_RUNNABLE,
  RUBYCRITIC_OUTPUT_MALFORMED,
  RUBYCRITIC_REPORT_MISSING,
  RUBYCRITIC_STATE_ROOT_INSIDE_REPO,
  RUBYCRITIC_TARGET_OUTSIDE_REPO,
  RUBYCRITIC_TIMED_OUT,
} from "./constants.js";
import { sanitizeRubyCriticDiagnostics } from "./diagnostics.js";
import { historyEnv } from "./history.js";
import { parseRubyCriticJson } from "./normalize.js";
import type { RubyCriticAnalysis } from "./types.js";

export { sanitizeRubyCriticDiagnostics } from "./diagnostics.js";

export interface RubyCriticRunOptions {
  repoRoot: string;
  /** Scratch root for per-run directories; must be outside the analyzed repository. */
  stateRoot: string;
  analyzedRevision: string;
  executable?: string;
  timeoutMs?: number;
  excludedPaths?: string[];
  /** Optional repository-relative source files/directories to analyze instead of app/lib defaults. */
  targets?: string[];
  generatedAt?: string;
}

const MAX_STDERR_CHARS = 8_192;
const MAX_REPORT_BYTES = 16 * 1024 * 1024;
const DEFAULT_TARGETS = ["app", "lib"];

interface ProcessOutcome {
  exitCode: number | null;
  stderr: string;
  spawnFailed: boolean;
  timedOut: boolean;
}

function runProcess(command: string, args: string[], cwd: string, timeoutMs: number, git: Record<string, string>): Promise<ProcessOutcome> {
  return new Promise((resolve) => {
    let stderr = "";
    let timedOut = false;
    let settled = false;
    const child = spawn(command, args, {
      cwd,
      env: { ...buildSanitizedEnv(), ...git },
      stdio: ["ignore", "ignore", "pipe"],
    });
    const finish = (outcome: ProcessOutcome): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(outcome);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length >= MAX_STDERR_CHARS) return;
      stderr += chunk.toString("utf8").slice(0, MAX_STDERR_CHARS - stderr.length);
    });
    child.on("error", () => finish({ exitCode: null, stderr, spawnFailed: true, timedOut }));
    child.on("close", (exitCode) => finish({ exitCode, stderr, spawnFailed: false, timedOut }));
  });
}

function failure(
  status: "unavailable" | "failed",
  reason: string,
  options: RubyCriticRunOptions,
  diagnostics: string[] = [],
): RubyCriticAnalysis {
  return {
    status,
    reason,
    analyzedRevision: options.analyzedRevision,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    diagnostics,
  };
}

function resolveTargets(repoRoot: string, requested: string[] | undefined): string[] | null {
  const choices = requested && requested.length > 0
    ? requested
    : DEFAULT_TARGETS.filter((dir) => existsSync(path.join(repoRoot, dir)));
  const targets = choices.length > 0 ? choices : ["."];
  const resolved: string[] = [];
  for (const target of targets) {
    const absolute = path.resolve(repoRoot, target);
    const relative = path.relative(repoRoot, absolute);
    if (relative.startsWith("..") || path.isAbsolute(relative)) return null;
    resolved.push(absolute);
  }
  return resolved;
}

function isInsideRepository(repoRoot: string, candidate: string): boolean {
  const relative = path.relative(repoRoot, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function normalizeTimeout(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : DEFAULT_RUBYCRITIC_TIMEOUT_MS;
}

async function readReport(
  reportDir: string,
  options: RubyCriticRunOptions,
  repoRoot: string,
  diagnostics: string[],
): Promise<RubyCriticAnalysis> {
  const reportPath = path.join(reportDir, "report.json");
  try {
    const info = await stat(reportPath);
    if (!info.isFile()) return failure("failed", RUBYCRITIC_REPORT_MISSING, options, diagnostics);
    if (info.size > MAX_REPORT_BYTES) {
      return failure("failed", RUBYCRITIC_OUTPUT_MALFORMED, options, diagnostics);
    }
    const text = await readFile(reportPath, "utf8");
    return parseRubyCriticJson(text, {
      repoRoot,
      analyzedRevision: options.analyzedRevision,
      excludedPaths: options.excludedPaths ?? [],
      diagnostics,
      ...(options.generatedAt !== undefined ? { generatedAt: options.generatedAt } : {}),
    });
  } catch {
    return failure("failed", RUBYCRITIC_REPORT_MISSING, options, diagnostics);
  }
}

async function executeRun(
  repoRoot: string,
  runDir: string,
  targets: string[],
  options: RubyCriticRunOptions,
): Promise<RubyCriticAnalysis> {
  const executable = options.executable?.trim() || DEFAULT_RUBYCRITIC_EXECUTABLE;
  const reportDir = path.join(runDir, "report");
  const args = ["--no-browser", "--format", "json", "--path", reportDir, ...targets];
  const git = await historyEnv(targets[0]!, runDir);
  const outcome = await runProcess(executable, args, runDir, normalizeTimeout(options.timeoutMs), git);
  const diagnostics = sanitizeRubyCriticDiagnostics(outcome.stderr);
  if (outcome.spawnFailed) return failure("unavailable", RUBYCRITIC_NOT_RUNNABLE, options, diagnostics);
  if (outcome.timedOut) return failure("failed", RUBYCRITIC_TIMED_OUT, options, diagnostics);
  if (outcome.exitCode !== 0) {
    return failure("failed", RUBYCRITIC_DID_NOT_COMPLETE, options, diagnostics);
  }
  return readReport(reportDir, options, repoRoot, diagnostics);
}

/**
 * Run RubyCritic as a bounded child process. The child receives an allowlisted environment,
 * runs in a per-run scratch directory outside the repository, writes JSON there, and never
 * opens a browser or modifies the analyzed checkout. Its git commands read the checkout's
 * history but none of its settings.
 */
export async function runRubyCritic(options: RubyCriticRunOptions): Promise<RubyCriticAnalysis> {
  const repoRoot = await realpath(options.repoRoot).catch(() => path.resolve(options.repoRoot));
  const stateRoot = path.resolve(options.stateRoot);
  if (isInsideRepository(repoRoot, stateRoot)) {
    return failure("failed", RUBYCRITIC_STATE_ROOT_INSIDE_REPO, options);
  }
  const targets = resolveTargets(repoRoot, options.targets);
  if (!targets) return failure("failed", RUBYCRITIC_TARGET_OUTSIDE_REPO, options);
  await mkdir(stateRoot, { recursive: true, mode: 0o700 });
  const runDir = await mkdtemp(path.join(stateRoot, "run-"));
  try {
    return await executeRun(repoRoot, runDir, targets, options);
  } finally {
    await rm(runDir, { recursive: true, force: true });
  }
}
