import { appendFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  buildQualityGateBaseline,
  CacheStore,
  RepoService,
  serializeQualityGateBaseline,
  toSarif,
  type QualityGateReport,
  type QualityGateScopeOptions,
} from "@rails-flow-explorer/core-services";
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
  changed?: boolean;
  base?: string;
  changedFiles?: string[];
  baselinePath?: string;
  baselineWrite?: string;
  ratchet?: boolean;
  ratchetStrict?: boolean;
  dbPath: string;
  timeoutMs: number;
}

const MAX_SUMMARY_VIOLATIONS = 20;

function collectFlagValues(argv: readonly string[], flag: string): string[] {
  const values: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index + 1];
    if (argv[index] === flag && value !== undefined) values.push(value);
  }
  return values;
}

function parseScopeFlags(argv: readonly string[], cwd: string): Partial<QualityGateCliOptions> {
  const base = flagValue(argv, "--base");
  if (base && !argv.includes("--changed")) throw new Error("--base requires --changed");
  const changedFiles = collectFlagValues(argv, "--changed-file").filter((value) => value.trim() !== "");
  const baseline = flagValue(argv, "--baseline");
  const baselineWrite = flagValue(argv, "--baseline-write");
  const ratchet = argv.includes("--ratchet");
  const ratchetStrict = argv.includes("--ratchet-strict");
  if (ratchet && !baseline) throw new Error("--ratchet requires --baseline");
  if (ratchetStrict && !baseline) throw new Error("--ratchet-strict requires --baseline");
  return {
    ...(argv.includes("--changed") ? { changed: true } : {}),
    ...(base ? { base } : {}),
    ...(changedFiles.length > 0 ? { changedFiles } : {}),
    ...(baseline ? { baselinePath: path.resolve(cwd, baseline) } : {}),
    ...(baselineWrite ? { baselineWrite: path.resolve(cwd, baselineWrite) } : {}),
    ...(ratchet ? { ratchet: true } : {}),
    ...(ratchetStrict ? { ratchetStrict: true } : {}),
  };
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
  const markdownOutput = flagValue(argv, "--markdown-output");
  return {
    repoPath: runtime.repo ?? cwd,
    ...(configPath ? { configPath } : {}),
    format,
    ...(output ? { outputPath: path.resolve(cwd, output) } : {}),
    ...(markdownOutput ? { markdownOutput: path.resolve(cwd, markdownOutput) } : {}),
    allowFailures: argv.includes("--allow-failures"),
    ...parseScopeFlags(argv, cwd),
    dbPath: runtime.dbPath,
    timeoutMs: runtime.mcpTimeoutMs,
  };
}

function summaryLine(report: QualityGateReport): string {
  const line = `RFE quality gate: ${report.passed ? "passed" : "failed"} (${report.errors} errors, ${report.warnings} warnings, ${report.totalViolations} violations)`;
  const scope = report.scope ? ` [scope: ${report.scope.files.length} files]` : "";
  const stale = report.baseline?.stale !== undefined ? `, ${report.baseline.stale} stale` : "";
  const baseline = report.baseline ? ` [baseline suppressed: ${report.baseline.suppressed}${stale}]` : "";
  return `${line}${scope}${baseline}\n`;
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

function scopeLines(report: QualityGateReport): string[] {
  const lines: string[] = [];
  if (report.scope) {
    const kind = report.scope.mode === "changed" ? "changed files" : "selected files";
    const base = report.scope.base ? ` vs ${report.scope.base}` : "";
    lines.push(`_Scope: ${kind} (${report.scope.files.length})${base}._`, "");
  }
  if (report.baseline) {
    const ratchet = report.baseline.ratchet
      ? `; ratchet on, ${report.baseline.stale ?? 0} stale baseline entrie(s) no longer match a finding`
      : "";
    lines.push(`_Baseline suppressed ${report.baseline.suppressed} known violation(s)${ratchet}._`, "");
  }
  return lines;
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
    ...scopeLines(report),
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

function scopeOptions(options: QualityGateCliOptions): QualityGateScopeOptions | undefined {
  const scope: QualityGateScopeOptions = {
    ...(options.changed ? { changed: true } : {}),
    ...(options.base ? { base: options.base } : {}),
    ...(options.changedFiles ? { files: options.changedFiles } : {}),
    ...(options.baselinePath ? { baselinePath: options.baselinePath } : {}),
    ...(options.ratchet ? { ratchet: true } : {}),
    ...(options.ratchetStrict ? { ratchetStrict: true } : {}),
  };
  return Object.keys(scope).length > 0 ? scope : undefined;
}

function runOptions(options: QualityGateCliOptions, scope: QualityGateScopeOptions | undefined) {
  return {
    ...(options.configPath ? { configPath: options.configPath } : {}),
    ...(scope ? { scope } : {}),
  };
}

async function writeBaseline(
  report: QualityGateReport,
  revision: string | undefined,
  target: string,
): Promise<void> {
  const baseline = buildQualityGateBaseline(report, revision);
  await writeFile(target, serializeQualityGateBaseline(baseline), "utf8");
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
    const scope = scopeOptions(options);
    const report = await repoService.runQualityGateScoped(repo.id, runOptions(options, scope));
    if (options.baselineWrite) {
      const full = scope ? await repoService.runQualityGateScoped(repo.id, runOptions(options, undefined)) : report;
      await writeBaseline(full, repo.revision, options.baselineWrite);
    }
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
