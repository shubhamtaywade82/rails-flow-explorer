import { writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import path from "node:path";
import {
  CacheStore, RepoService, loadConfig, renderQualityWorkbenchHtml,
} from "@rails-flow-explorer/core-services";
import { exploreRailsFeature } from "@rails-flow-explorer/mcp-adapters";
import { flagValue, type RuntimeConfig } from "./config.js";
import { RFE_MCP_VERSION } from "./toolHelpers.js";

export interface QualityWorkbenchCliOptions {
  repoPath: string;
  outputPath: string;
  configPath?: string;
  query: string;
  refresh: boolean;
  includeUndocumentedPatterns: boolean;
  views?: string[];
  maxItems?: number;
  dbPath: string;
  timeoutMs: number;
}

const DEFAULT_OUTPUT = "rfe-quality-workbench.html";

export function parseQualityWorkbenchOptions(
  argv: readonly string[],
  runtime: RuntimeConfig,
  cwd: string,
): QualityWorkbenchCliOptions {
  const configPath = flagValue(argv, "--config-path");
  const output = flagValue(argv, "--output") ?? DEFAULT_OUTPUT;
  const query = flagValue(argv, "--query")?.trim() || "routes";
  const viewsRaw = flagValue(argv, "--views");
  const views = viewsRaw
    ? viewsRaw.split(",").map((value) => value.trim()).filter(Boolean)
    : undefined;
  const maxItemsRaw = flagValue(argv, "--max-items");
  const maxItems = maxItemsRaw ? Number(maxItemsRaw) : undefined;
  if (maxItems !== undefined && (!Number.isInteger(maxItems) || maxItems <= 0)) {
    throw new Error("--max-items must be a positive integer");
  }
  const allowed = new Set(["gate", "complexity", "solid", "dead_code", "coupling", "patterns", "tests", "cycles", "sarif", "rubycritic"]);
  if (views && views.some((view) => !allowed.has(view))) {
    throw new Error(`Unsupported --views value; use a comma-separated list of: ${[...allowed].join(", ")}`);
  }
  return {
    repoPath: runtime.repo ?? cwd,
    outputPath: path.resolve(cwd, output),
    ...(configPath ? { configPath } : {}),
    query,
    refresh: argv.includes("--refresh"),
    includeUndocumentedPatterns: argv.includes("--include-undocumented-patterns"),
    ...(views ? { views } : {}),
    ...(maxItems !== undefined ? { maxItems } : {}),
    dbPath: runtime.dbPath,
    timeoutMs: runtime.mcpTimeoutMs,
  };
}

function summaryLine(options: QualityWorkbenchCliOptions, gate: { passed: boolean; errors: number; warnings: number; totalViolations: number }): string {
  return `RFE quality workbench written to ${options.outputPath}\n`
    + `Gate ${gate.passed ? "passed" : "failed"}: ${gate.errors} errors, ${gate.warnings} warnings, ${gate.totalViolations} violations. `
    + "This export succeeds whenever analysis completes, regardless of gate status.\n";
}

function compressWorkbenchHtml(html: string): string {
  const startMarker = '<script id="rfe-workbench-data" type="application/json">';
  const endMarker = "</script>";
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start + startMarker.length);
  if (start < 0 || end < 0) return html;
  const json = html.slice(start + startMarker.length, end);
  const compressed = gzipSync(Buffer.from(json, "utf8")).toString("base64");
  return html.slice(0, start)
    + `<script id="rfe-workbench-data" type="text/plain" data-encoding="gzip-base64">${compressed}</script>`
    + html.slice(end + endMarker.length);
}

/** Analyze a repository and write the offline quality workbench HTML. Returns the process exit code. */
export async function runQualityWorkbenchCli(options: QualityWorkbenchCliOptions): Promise<number> {
  const cache = new CacheStore(options.dbPath);
  try {
    const repoService = new RepoService(cache, ({ repository, revision, query, readSource }) =>
      exploreRailsFeature({ repository, revision, query, readSource, timeoutMs: options.timeoutMs }),
    );
    const startedAt = Date.now();
    let stepStartedAt = startedAt;
    const logStep = (step: string) => {
      const now = Date.now();
      process.stderr.write(`rfe-mcp: ${step} (+${now - stepStartedAt} ms, total ${now - startedAt} ms)\\n`);
      stepStartedAt = now;
    };
    process.stderr.write("rfe-mcp: registering repository\\n");
    const repo = await repoService.registerRepo(options.repoPath);
    process.stderr.write("rfe-mcp: building feature graph\\n");
    const graphStartedAt = Date.now();
    const overview = await repoService.analyzeQualityOverview(repo.id, {
      query: options.query,
      refresh: options.refresh,
      includeUndocumented: options.includeUndocumentedPatterns,
      ...(options.configPath ? { configPath: options.configPath } : {}),
      onProgress: logStep,
    });
    process.stderr.write(`rfe-mcp: analysis complete (graph ${Date.now() - graphStartedAt} ms)\\n`);
    const config = await loadConfig(repo.path, options.configPath);
    const html = renderQualityWorkbenchHtml(overview, {
      repository: repo.name,
      config,
      toolVersion: RFE_MCP_VERSION,
      includeUndocumentedPatterns: options.includeUndocumentedPatterns,
      ...(options.views ? { views: options.views } : {}),
      ...(options.maxItems !== undefined ? { maxItems: options.maxItems } : {}),
    });
    const compressed = html.length > 256 * 1024 ? compressWorkbenchHtml(html) : html;
    const output = compressed.replace(/>\s+</g, "><");
    await writeFile(options.outputPath, output, "utf8");
    process.stdout.write(summaryLine(options, overview.gate));
    return 0;
  } finally {
    cache.close();
  }
}
