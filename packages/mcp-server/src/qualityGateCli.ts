import { appendFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CacheStore, RepoService, toSarif, type QualityGateReport } from "@rails-flow-explorer/core-services";
import { exploreRailsFeature } from "@rails-flow-explorer/mcp-adapters";
import { flagValue, type RuntimeConfig } from "./config.js";
import { RFE_MCP_VERSION } from "./toolHelpers.js";

export interface QualityGateCliOptions {
  repoPath: string;
  configPath?: string;
  format: "json" | "sarif";
  outputPath?: string;
  allowFailures: boolean;
  dbPath: string;
  timeoutMs: number;
}

export function parseQualityGateOptions(
  argv: readonly string[],
  runtime: RuntimeConfig,
  cwd: string,
): QualityGateCliOptions {
  const format = flagValue(argv, "--format") ?? "json";
  if (format !== "json" && format !== "sarif") {
    throw new Error(`Unsupported --format "${format}"; use json or sarif`);
  }
  const configPath = flagValue(argv, "--config-path");
  const output = flagValue(argv, "--output");
  return {
    repoPath: runtime.repo ?? cwd,
    ...(configPath ? { configPath } : {}),
    format,
    ...(output ? { outputPath: path.resolve(cwd, output) } : {}),
    allowFailures: argv.includes("--allow-failures"),
    dbPath: runtime.dbPath,
    timeoutMs: runtime.mcpTimeoutMs,
  };
}

function summaryLine(report: QualityGateReport): string {
  return `RFE quality gate: ${report.passed ? "passed" : "failed"} (${report.errors} errors, ${report.warnings} warnings, ${report.totalViolations} violations)\n`;
}

async function appendStepSummary(env: NodeJS.ProcessEnv, report: QualityGateReport): Promise<void> {
  const summaryPath = env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  const status = report.passed ? "Passed" : "Failed";
  const markdown = `## RFE Quality Gate\n\n**${status}**: ${report.errors} errors, ${report.warnings} warnings, ${report.totalViolations} violations.\n`;
  await appendFile(summaryPath, markdown, "utf8").catch(() => undefined);
}

/** Run the quality gate for a repository path and emit JSON or SARIF. Returns the process exit code. */
export async function runQualityGateCli(
  options: QualityGateCliOptions,
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  const cache = new CacheStore(options.dbPath);
  try {
    const repoService = new RepoService(cache, ({ repository, revision, query, readSource }) =>
      exploreRailsFeature({ repository, revision, query, readSource, timeoutMs: options.timeoutMs }),
    );
    const repo = await repoService.registerRepo(options.repoPath);
    const report = await repoService.runQualityGate(repo.id, "routes", false, options.configPath);
    const payload = options.format === "sarif" ? toSarif(report, RFE_MCP_VERSION) : report;
    const serialized = `${JSON.stringify(payload, null, 2)}\n`;
    if (options.outputPath) {
      await writeFile(options.outputPath, serialized, "utf8");
      process.stdout.write(`${summaryLine(report)}Report written to ${options.outputPath}\n`);
    } else {
      process.stdout.write(serialized);
    }
    await appendStepSummary(env, report);
    return report.passed || options.allowFailures ? 0 : 1;
  } finally {
    cache.close();
  }
}
