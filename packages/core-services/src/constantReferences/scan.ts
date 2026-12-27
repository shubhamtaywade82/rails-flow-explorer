import { spawn } from "node:child_process";
import { buildSanitizedEnv } from "@rails-flow-explorer/mcp-adapters";
import { CONSTANT_REFERENCE_SCRIPT } from "./script.js";

export type ReferenceRelation = "code" | "test" | "migration" | "association_class_name";

export interface ConstantReference {
  file: string;
  line: number;
  raw: string;
  resolved: string;
  relation: ReferenceRelation;
  mixin?: boolean;
}

export interface ConstantDefinition {
  name: string;
  file: string;
  startLine: number;
  endLine: number;
}

/** Outcome of one scan. `unavailable` means Ruby could not run; `failed` means it ran and did not produce a result. */
export type ConstantScan =
  | {
      status: "ok";
      scannedFiles: number;
      parseErrors: string[];
      references: ConstantReference[];
      definitions?: ConstantDefinition[];
    }
  | { status: "unavailable" | "failed"; reason: string };

const SCAN_TIMEOUT_MS = 60_000;
const RELATIONS: ReadonlySet<string> = new Set(["code", "test", "migration", "association_class_name"]);

/** Parse the scanner's stdout. Anything that does not match the expected shape is a failure, never an empty result. */
export function parseScanOutput(exitCode: number | null, stdout: string, stderr: string): ConstantScan {
  if (exitCode !== 0) {
    return { status: "failed", reason: stderr.trim().split("\n")[0] || `ruby exited with ${exitCode}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch (error) {
    return { status: "failed", reason: `unreadable scan output: ${(error as Error).message}` };
  }
  const shape = parsed as { scannedFiles?: unknown; parseErrors?: unknown; references?: unknown; definitions?: unknown };
  if (typeof shape.scannedFiles !== "number" || !Array.isArray(shape.parseErrors) || !Array.isArray(shape.references)) {
    return { status: "failed", reason: "scan output has an unexpected shape" };
  }
  const references = shape.references as ConstantReference[];
  if (!references.every(isReference)) return { status: "failed", reason: "scan output has a malformed reference" };
  if (shape.definitions !== undefined && (!Array.isArray(shape.definitions) || !shape.definitions.every(isDefinition))) {
    return { status: "failed", reason: "scan output has a malformed definition" };
  }
  const definitions = shape.definitions as ConstantDefinition[] | undefined;
  return {
    status: "ok",
    scannedFiles: shape.scannedFiles,
    parseErrors: shape.parseErrors as string[],
    references,
    ...(definitions ? { definitions } : {}),
  };
}

function isDefinition(value: unknown): value is ConstantDefinition {
  const def = value as Partial<ConstantDefinition>;
  return typeof def?.name === "string" && typeof def.file === "string"
    && typeof def.startLine === "number" && typeof def.endLine === "number";
}

function isReference(value: unknown): value is ConstantReference {
  const ref = value as Partial<ConstantReference>;
  return typeof ref?.file === "string" && typeof ref.line === "number" && typeof ref.raw === "string"
    && typeof ref.resolved === "string" && typeof ref.relation === "string" && RELATIONS.has(ref.relation)
    && (ref.mixin === undefined || typeof ref.mixin === "boolean");
}

/**
 * Resolve references to any of `targets` (constant names such as `Budget`) across the Ruby files of `repoRoot`.
 * One Ruby process serves all targets, so a change that touches many symbols costs one scan.
 */
export function scanConstantReferences(repoRoot: string, targets: string[]): Promise<ConstantScan> {
  return new Promise((resolve) => {
    const child = spawn("ruby", ["-", repoRoot, ...targets], {
      stdio: ["pipe", "pipe", "pipe"],
      env: buildSanitizedEnv(),
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      resolve({ status: "failed", reason: `constant scan exceeded ${SCAN_TIMEOUT_MS} ms` });
    }, SCAN_TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ status: "unavailable", reason: `ruby is not runnable: ${error.message}` });
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolve(parseScanOutput(exitCode, stdout, stderr));
    });
    // A child that exits before reading stdin raises EPIPE on the pipe; the exit code already reports the failure.
    child.stdin.on("error", () => undefined);
    child.stdin.end(CONSTANT_REFERENCE_SCRIPT);
  });
}
