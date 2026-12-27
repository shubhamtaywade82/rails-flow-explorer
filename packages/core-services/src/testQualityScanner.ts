import { spawn } from "node:child_process";
import { TEST_QUALITY_SCRIPT } from "./testQualityScript.js";

export interface TestFileSignal {
  testMethods: number;
  assertions: number;
  mocks: number;
  hasSetup: boolean;
  hasTeardown: boolean;
  sharedStateWrites: number;
  orderDependenceHooks: number;
}

export interface TestQualityScan {
  status: "ok" | "failed" | "unavailable";
  reason?: string;
  files: Record<string, TestFileSignal>;
}

const SCAN_TIMEOUT_MS = 120_000;

/** Run the Prism-backed test scanner over test files in the repository. */
export function scanTestQuality(repoRoot: string): Promise<TestQualityScan> {
  return new Promise((resolve) => {
    const child = spawn("ruby", ["-", repoRoot], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      resolve({ status: "failed", reason: `test quality scan exceeded ${SCAN_TIMEOUT_MS} ms`, files: {} });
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
      resolve(parseScanOutput(stdout));
    });
    // A child that exits before reading stdin raises EPIPE on the pipe; the exit code already reports the failure.
    child.stdin.on("error", () => undefined);
    child.stdin.end(TEST_QUALITY_SCRIPT, "utf8");
  });
}

function parseScanOutput(stdout: string): TestQualityScan {
  try {
    const parsed = JSON.parse(stdout) as { files?: Record<string, TestFileSignal> };
    if (!parsed.files || typeof parsed.files !== "object") {
      return { status: "failed", reason: "test quality scan output has unexpected shape", files: {} };
    }
    return { status: "ok", files: parsed.files };
  } catch (error) {
    return { status: "failed", reason: `unreadable test quality output: ${(error as Error).message}`, files: {} };
  }
}
