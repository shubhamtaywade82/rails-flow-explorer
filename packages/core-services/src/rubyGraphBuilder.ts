import { spawn } from "node:child_process";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import {
  assembleRubyGraph,
  emptyRubyGraph,
  type RubyGraphOptions,
  type RubyGraphScanData,
} from "./rubyGraphAssembler.js";
import { RUBY_GRAPH_SCRIPT } from "./rubyGraphScript.js";

export type RubyGraphScan =
  | { status: "ok"; data: RubyGraphScanData }
  | { status: "failed" | "unavailable"; reason: string };

const SCAN_TIMEOUT_MS = 120_000;

function parseScanOutput(stdout: string): RubyGraphScan {
  try {
    const parsed = JSON.parse(stdout) as Partial<RubyGraphScanData>;
    if (!Array.isArray(parsed.files) || typeof parsed.tests !== "object" || parsed.tests === null) {
      return { status: "failed", reason: "Ruby graph scan output has unexpected shape" };
    }
    return {
      status: "ok",
      data: {
        files: parsed.files,
        tests: parsed.tests as RubyGraphScanData["tests"],
        parseErrors: Array.isArray(parsed.parseErrors) ? parsed.parseErrors : [],
      },
    };
  } catch (error) {
    return { status: "failed", reason: `Unreadable Ruby graph output: ${(error as Error).message}` };
  }
}

/** Run the Prism-based standalone Ruby graph scanner over a repository root. */
export function scanRubyGraph(repoRoot: string): Promise<RubyGraphScan> {
  return new Promise((resolve) => {
    const child = spawn("ruby", ["-", repoRoot], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      resolve({ status: "failed", reason: `Ruby graph scan exceeded ${SCAN_TIMEOUT_MS} ms` });
    }, SCAN_TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ status: "unavailable", reason: `ruby is not runnable: ${error.message}` });
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      if (exitCode !== 0) {
        resolve({ status: "failed", reason: stderr.trim().split("\n")[0] || `ruby exited with ${exitCode}` });
        return;
      }
      resolve(parseScanOutput(stdout));
    });
    // A child that exits before reading stdin raises EPIPE on the pipe; the exit code already reports the failure.
    child.stdin.on("error", () => undefined);
    child.stdin.end(RUBY_GRAPH_SCRIPT, "utf8");
  });
}

/** Build a FeatureGraph for a standalone Ruby repository (gem or app) without rails-ai-context. */
export async function buildRubyGraph(repoRoot: string, options: RubyGraphOptions): Promise<FeatureGraph> {
  const scan = await scanRubyGraph(repoRoot);
  if (scan.status !== "ok") return emptyRubyGraph(options, scan.reason);
  return assembleRubyGraph(scan.data, options);
}
