import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, stat } from "node:fs/promises";
import path from "node:path";
import { buildSanitizedEnv } from "@rails-flow-explorer/mcp-adapters";
import { MAX_EXTERNAL_REPORT_BYTES } from "./constants.js";

export interface ExternalProcessOptions {
  cwd: string;
  timeoutMs: number;
  /** Source environment override for tests; defaults to process.env. Always sanitized. */
  env?: NodeJS.ProcessEnv;
}

export interface ExternalProcessOutcome {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  spawnFailed: boolean;
  timedOut: boolean;
}

const MAX_STDERR_CHARS = 8_192;

/**
 * Run a local analysis executable with an allowlisted environment, piped no stdin, capped stderr
 * and a hard timeout. Arguments are passed as an array; no shell is involved.
 */
export function runBoundedProcess(
  command: string,
  args: string[],
  options: ExternalProcessOptions,
): Promise<ExternalProcessOutcome> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    const MAX_STDOUT_CHARS = 262_144;
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: buildSanitizedEnv(options.env ?? process.env),
      stdio: ["ignore", "pipe", "pipe"],
    });
    const finish = (outcome: ExternalProcessOutcome): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(outcome);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, options.timeoutMs);
    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length >= MAX_STDOUT_CHARS) return;
      stdout += chunk.toString("utf8").slice(0, MAX_STDOUT_CHARS - stdout.length);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length >= MAX_STDERR_CHARS) return;
      stderr += chunk.toString("utf8").slice(0, MAX_STDERR_CHARS - stderr.length);
    });
    child.on("error", () => finish({ exitCode: null, stdout, stderr, spawnFailed: true, timedOut }));
    child.on("close", (exitCode) => finish({ exitCode, stdout, stderr, spawnFailed: false, timedOut }));
  });
}

export async function resolveRepoRoot(repoRoot: string): Promise<string> {
  return realpath(repoRoot).catch(() => path.resolve(repoRoot));
}

export function isInsideRepository(repoRoot: string, candidate: string): boolean {
  const relative = path.relative(repoRoot, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/** Resolve repository-relative targets to absolute paths, rejecting any path that escapes the repo. */
export function resolveExternalTargets(
  repoRoot: string,
  requested: string[] | undefined,
  defaults: string[],
): string[] | null {
  const choices = requested && requested.length > 0
    ? requested
    : defaults.filter((dir) => existsSync(path.join(repoRoot, dir)));
  const targets = choices.length > 0 ? choices : ["."];
  const resolved: string[] = [];
  for (const target of targets) {
    const absolute = path.resolve(repoRoot, target);
    const relative = path.relative(repoRoot, absolute);
    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
    resolved.push(absolute);
  }
  return resolved;
}

export async function createRunDirectory(stateRoot: string): Promise<string> {
  await mkdir(stateRoot, { recursive: true, mode: 0o700 });
  return mkdtemp(path.join(stateRoot, "run-"));
}

export async function removeRunDirectory(runDir: string): Promise<void> {
  await rm(runDir, { recursive: true, force: true });
}

export type ExternalReportRead =
  | { kind: "ok"; text: string }
  | { kind: "missing" }
  | { kind: "too_large" };

/** Read a tool-written JSON report with a bounded size; never throws for missing or oversized files. */
export async function readExternalReport(reportPath: string): Promise<ExternalReportRead> {
  try {
    const info = await stat(reportPath);
    if (!info.isFile()) return { kind: "missing" };
    if (info.size > MAX_EXTERNAL_REPORT_BYTES) return { kind: "too_large" };
    return { kind: "ok", text: await readFile(reportPath, "utf8") };
  } catch {
    return { kind: "missing" };
  }
}
