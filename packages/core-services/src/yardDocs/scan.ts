import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { buildSanitizedEnv } from "@rails-flow-explorer/mcp-adapters";
import { YARD_READER_SCRIPT } from "./script.js";

export interface YardObject {
  /** Constant path as YARD names it, for example `Admin::UsersController`. */
  path: string;
  /** Source file relative to the repository root. */
  file: string;
  line: number | null;
  /** First sentence of the docstring, whitespace collapsed; empty when the object has no docstring. */
  summary: string;
}

/** Outcome of one scan. `unavailable` means YARD or Ruby cannot start; `failed` means it ran without a usable registry. */
export type YardScan =
  | { status: "ok"; objects: YardObject[] }
  | { status: "unavailable" | "failed"; reason: string };

/** Reasons are fixed strings, so raw stderr and OS error text never reach a coverage record. */
export const YARD_NOT_RUNNABLE = "yard is not runnable";
export const YARD_DID_NOT_COMPLETE = "yard scan did not complete";
export const YARD_OUTPUT_MALFORMED = "yard output has an unexpected shape";

const SCAN_TIMEOUT_MS = 60_000;
/** Only these directories are documented: YARD given no paths would parse every file in the repository. */
const SOURCE_DIRS = ["app", "lib"];

interface ProcessOutcome {
  exitCode: number | null;
  stdout: string;
  spawnFailed: boolean;
  timedOut: boolean;
}

function runProcess(
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; stdin: string },
): Promise<ProcessOutcome> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: options.cwd, env: options.env, stdio: ["pipe", "pipe", "ignore"] });
    let stdout = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, SCAN_TIMEOUT_MS);
    // A child that exits before reading stdin raises EPIPE on the pipe; the exit code already reports the failure.
    child.stdin.on("error", () => undefined);
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.on("error", () => {
      clearTimeout(timer);
      resolve({ exitCode: null, stdout, spawnFailed: true, timedOut });
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolve({ exitCode, stdout, spawnFailed: false, timedOut });
    });
    child.stdin.end(options.stdin);
  });
}

/**
 * Document the Rails source of `repoRoot` with YARD and read the class and module docstrings back.
 *
 * Isolation: `--no-yardopts` stops YARD from reading the repository's `.yardopts`, which can `--load` Ruby code.
 * `--db` points at a per-scan directory, so no `.yardoc` is written into the repository and a repository-provided
 * registry is never loaded. The child environment is the allowlisted one from buildSanitizedEnv.
 */
export async function scanYardDocs(repoRoot: string, stateRoot: string): Promise<YardScan> {
  const sources = SOURCE_DIRS.filter((dir) => existsSync(path.join(repoRoot, dir)));
  if (sources.length === 0) return { status: "ok", objects: [] };
  await mkdir(stateRoot, { recursive: true, mode: 0o700 });
  const runDir = await mkdtemp(path.join(stateRoot, "run-"));
  try {
    return await generateAndRead(repoRoot, runDir, sources);
  } finally {
    await rm(runDir, { recursive: true, force: true });
  }
}

async function generateAndRead(repoRoot: string, runDir: string, sources: string[]): Promise<YardScan> {
  const env = buildSanitizedEnv();
  const registry = path.join(runDir, ".yardoc");
  const args = ["doc", "--no-yardopts", "--no-cache", "--no-progress", "--no-stats", "-n", "--db", registry, ...sources];
  const generated = await runProcess("yard", args, { cwd: repoRoot, env, stdin: "" });
  if (generated.spawnFailed) return { status: "unavailable", reason: YARD_NOT_RUNNABLE };
  if (generated.timedOut || generated.exitCode !== 0) return { status: "failed", reason: YARD_DID_NOT_COMPLETE };
  const read = await runProcess("ruby", ["-", registry], { cwd: runDir, env, stdin: YARD_READER_SCRIPT });
  if (read.spawnFailed) return { status: "unavailable", reason: YARD_NOT_RUNNABLE };
  if (read.timedOut || read.exitCode !== 0) return { status: "failed", reason: YARD_DID_NOT_COMPLETE };
  return parseYardObjects(read.stdout);
}

/** Parse the reader's stdout. Anything that does not match the expected shape is a failure, never an empty result. */
export function parseYardObjects(stdout: string): YardScan {
  let parsed: { objects?: unknown } | null;
  try {
    parsed = JSON.parse(stdout) as { objects?: unknown } | null;
  } catch {
    return { status: "failed", reason: YARD_OUTPUT_MALFORMED };
  }
  const objects = parsed?.objects;
  if (!Array.isArray(objects) || !objects.every(isYardObject)) {
    return { status: "failed", reason: YARD_OUTPUT_MALFORMED };
  }
  return { status: "ok", objects };
}

function isYardObject(value: unknown): value is YardObject {
  const obj = value as Partial<YardObject> | null;
  const lineOk = obj?.line === null || (typeof obj?.line === "number" && Number.isInteger(obj.line) && obj.line > 0);
  return typeof obj?.path === "string" && typeof obj.file === "string" && typeof obj.summary === "string" && lineOk;
}
