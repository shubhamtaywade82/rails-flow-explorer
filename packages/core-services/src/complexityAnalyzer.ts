import { spawn } from "node:child_process";
import { COMPLEXITY_SCRIPT } from "./complexityReferences/script.js";

export interface MethodComplexity {
  lines: number;
  cyclomatic: number;
  parameters: number;
  nesting: number;
  assignments: number;
  startLine?: number;
  endLine?: number;
}

export interface ClassComplexity {
  lines: number;
  startLine?: number;
  endLine?: number;
  methods: Record<string, MethodComplexity>;
  instanceVariables: number;
}

export interface FileComplexity {
  classes: Record<string, ClassComplexity>;
}

export interface ComplexityScan {
  status: "ok" | "failed" | "unavailable";
  reason?: string;
  files: Record<string, FileComplexity>;
}

const SCAN_TIMEOUT_MS = 120_000;

export function scanComplexity(repoRoot: string): Promise<ComplexityScan> {
  return new Promise((resolve) => {
    const child = spawn("ruby", ["-", repoRoot], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      resolve({ status: "failed", reason: `complexity scan exceeded ${SCAN_TIMEOUT_MS} ms`, files: {} });
    }, SCAN_TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ status: "unavailable", reason: `ruby is not runnable: ${error.message}`, files: {} });
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      if (exitCode !== 0) {
        resolve({ status: "failed", reason: stderr.trim().split("\n")[0] || `ruby exited with ${exitCode}`, files: {} });
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as { files?: Record<string, FileComplexity> };
        if (!parsed.files || typeof parsed.files !== "object") {
          resolve({ status: "failed", reason: "complexity scan output has unexpected shape", files: {} });
          return;
        }
        resolve({ status: "ok", files: parsed.files });
      } catch (error) {
        resolve({ status: "failed", reason: `unreadable complexity output: ${(error as Error).message}`, files: {} });
      }
    });
    // A child that exits before reading stdin raises EPIPE on the pipe; the exit code already reports the failure.
    child.stdin.on("error", () => undefined);
    child.stdin.end(COMPLEXITY_SCRIPT, "utf8");
  });
}