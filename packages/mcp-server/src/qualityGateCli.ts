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
  markdownOutput?: string;
  allowFailures: boolean;
  dbPath: string;
  timeoutMs: number;
}

const MAX_SUMMARY_VIOLATIONS = 20;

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
  const markdownOutput = flagValue(argv, "--markdown-output");
  return {
    repoPath: runtime.repo ?? cwd,
    ...(configPath ? { configPath } : {}),
    format,
    ...(output ? { outputPath: path.resolve(cwd, output) } : {}),
    ...(markdownOutput ? { markdownOutput: path.resolve(cwd, markdownOutput) } : {}),
    allowFailures: argv.includes("--allow-failures"),
    dbPath: runtime.dbPath,
    timeoutMs: runtime.mcpTimeoutMs,
  };
}

function summaryLine(report: QualityGateReport): string {
  return `RFE quality gate: ${report.passed ? "passed" : "failed"} (${report.errors} errors, ${report.warnings} warnings, ${report.totalViolations} violations)\n`;
}

function mdCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function violationRows(report: QualityGateReport): string[] {
  if (report.violations.length === 0) return ["No violations reported."];
  const rows = ["| Severity | Rule | Location | Message |", "| --- | --- | --- | --- |"];
  for (const violation of report.violations.slice(0, MAX_SUMMARY_VIOLATIONS)) {
    const location = violation.line ? `${violation.file}:${violation.line}` : violation.file;
    rows.push(`| ${violation.severity} | ${mdCell(violation.rule)} | ${mdCell(location)} | ${mdCell(violation.message)} |`);
  }
  if (report.violations.length > MAX_SUMMARY_VIOLATIONS) {
    rows.push(`\n_Showing the first ${MAX_SUMMARY_VIOLATIONS} of ${report.violations.length} violations._`);
  }
  return rows;
}

/** Markdown summary used for GitHub step summaries, PR comments, and `--markdown-output`. */
export function renderGateSummary(report: QualityGateReport): string {
  const status = report.passed ? "Passed" : "Failed";
  const summary = report.summary;
  return [
    "## RFE Quality Gate",
    "",
    `**${status}**: ${report.errors} errors, ${report.warnings} warnings, ${report.totalViolations} violations.`,
    "",
    "| Check | Findings |",
    "| --- | --- |",
    `| Complexity | ${summary.complexityViolations} |`,
    `| Dead code | ${summary.deadCodeItems} |`,
    `| Cycles | ${summary.cycles} |`,
    `| SOLID | ${summary.solidViolations} |`,
    `| Coupling | ${summary.couplingViolations} |`,
    "",
    ...violationRows(report),
    "",
  ].join("\n");
}

async function appendStepSummary(env: NodeJS.ProcessEnv, markdown: string): Promise<void> {
  const summaryPath = env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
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
    const markdown = renderGateSummary(report);
    if (options.markdownOutput) await writeFile(options.markdownOutput, markdown, "utf8");
    await appendStepSummary(env, markdown);
    return report.passed || options.allowFailures ? 0 : 1;
  } finally {
    cache.close();
  }
}
