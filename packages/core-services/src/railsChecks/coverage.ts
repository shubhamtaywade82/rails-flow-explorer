import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import {
  COVERAGE_NOT_FOUND,
  COVERAGE_OUTPUT_MALFORMED,
  COVERAGE_PATH_OUTSIDE_REPO,
} from "./constants.js";
import { asRecord } from "../externalQuality/normalize.js";
import { railsFingerprint, railsRepoRelativePath } from "./normalize.js";
import { isExcludedPath as configIsExcludedPath } from "../configLoader.js";
import type { CoverageCheckReport, RailsCheckFinding } from "./types.js";

export interface RunCoverageOptions {
  repoRoot: string;
  analyzedRevision: string;
  enabled: boolean;
  required: boolean;
  coveragePath: string;
  minPercent: number;
  excludedPaths: string[];
  generatedAt?: string;
}

function emptyReport(
  status: CoverageCheckReport["status"],
  options: { analyzedRevision: string; generatedAt?: string },
  diagnostics: string[] = [],
  reason?: string,
): CoverageCheckReport {
  return {
    check: "coverage",
    status,
    ...(reason !== undefined ? { reason } : {}),
    analyzedRevision: options.analyzedRevision,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    diagnostics,
    findings: [],
    summary: { total: 0, errors: 0, warnings: 0 },
  };
}

function failure(
  status: "unavailable" | "failed",
  reason: string,
  options: { analyzedRevision: string; generatedAt?: string },
  diagnostics: string[] = [],
): CoverageCheckReport {
  return emptyReport(status, options, diagnostics, reason);
}

function mergeLineCoverage(suites: Record<string, unknown>): Map<string, { covered: number; relevant: number }> {
  const result = new Map<string, { covered: number; relevant: number; lines: Array<number | null> }>();
  for (const suiteValue of Object.values(suites)) {
    const suite = asRecord(suiteValue);
    const coverage = asRecord(suite?.coverage);
    if (!coverage) continue;
    for (const [rawPath, rawFile] of Object.entries(coverage)) {
      const fileRecord = asRecord(rawFile);
      const lines = Array.isArray(fileRecord?.lines) ? fileRecord!.lines : null;
      if (!lines) throw new Error("coverage file did not match the expected SimpleCov shape");
      const normalizedPath = rawPath;
      const existing = result.get(normalizedPath);
      const merged = existing?.lines ?? new Array(Math.max(existing?.lines.length ?? 0, lines.length)).fill(null);
      if (merged.length < lines.length) merged.length = lines.length;
      for (let i = 0; i < lines.length; i += 1) {
        const value = lines[i];
        if (value === null) continue;
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
          throw new Error("coverage file did not match the expected SimpleCov shape");
        }
        if (merged[i] === null) merged[i] = value;
        else merged[i] = Math.max(merged[i] as number, value);
      }
      let covered = 0;
      let relevant = 0;
      for (const value of merged) {
        if (value === null) continue;
        relevant += 1;
        if (value > 0) covered += 1;
      }
      result.set(normalizedPath, { covered, relevant, lines: merged });
    }
  }
  return new Map(Array.from(result.entries()).map(([pathKey, value]) => [pathKey, { covered: value.covered, relevant: value.relevant }]));
}

export async function runCoverage(options: RunCoverageOptions): Promise<CoverageCheckReport> {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  if (!options.enabled) {
    return {
      check: "coverage",
      status: "disabled",
      reason: "Coverage is not enabled; set quality.coverage_enabled or RFE_COVERAGE_ENABLED to run it.",
      analyzedRevision: options.analyzedRevision,
      generatedAt,
      diagnostics: [],
      findings: [],
      summary: { total: 0, errors: 0, warnings: 0 },
    };
  }

  const resolvedPath = options.coveragePath.trim();
  if (!resolvedPath) {
    return failure("failed", COVERAGE_OUTPUT_MALFORMED, {
      analyzedRevision: options.analyzedRevision,
      generatedAt,
    }, ["coverage report path is empty"]);
  }
  const absolutePath = path.resolve(options.repoRoot, resolvedPath);
  const relativePath = path.relative(options.repoRoot, absolutePath).split(path.sep).join("/");
  if (!relativePath || relativePath === ".." || relativePath.startsWith("../") || path.isAbsolute(relativePath)) {
    return failure("failed", COVERAGE_PATH_OUTSIDE_REPO, {
      analyzedRevision: options.analyzedRevision,
      generatedAt,
    }, ["coverage report path must stay inside the repository"]);
  }

  let rawText: string;
  try {
    const info = await stat(absolutePath);
    if (!info.isFile()) throw new Error("missing");
    if (info.size > 16 * 1024 * 1024) throw new Error("too large");
    rawText = await readFile(absolutePath, "utf8");
  } catch {
    const report = failure("unavailable", COVERAGE_NOT_FOUND, {
      analyzedRevision: options.analyzedRevision,
      generatedAt,
    }, [`coverage report not found at ${relativePath}`]);
    return report;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return failure("failed", COVERAGE_OUTPUT_MALFORMED, {
      analyzedRevision: options.analyzedRevision,
      generatedAt,
    }, ["coverage report is not valid JSON"]);
  }

  const suites = asRecord(parsed);
  if (!suites || Object.keys(suites).length === 0) {
    return failure("failed", COVERAGE_OUTPUT_MALFORMED, {
      analyzedRevision: options.analyzedRevision,
      generatedAt,
    }, ["coverage report did not match the expected SimpleCov shape"]);
  }

  let merged: Map<string, { covered: number; relevant: number }>;
  try {
    merged = mergeLineCoverage(suites);
  } catch {
    return failure("failed", COVERAGE_OUTPUT_MALFORMED, {
      analyzedRevision: options.analyzedRevision,
      generatedAt,
    }, ["coverage report did not match the expected SimpleCov shape"]);
  }

  const findings: RailsCheckFinding[] = [];
  const occurrences = new Map<string, number>();
  let totalLines = 0;
  let coveredLines = 0;
  const fileEntries: Array<{ file: string; covered: number; relevant: number; percent: number }> = [];

  for (const [rawPath, counts] of merged.entries()) {
    const file = railsRepoRelativePath(rawPath, options.repoRoot);
    if (!file || configIsExcludedPath(file, options.excludedPaths)) continue;
    if (counts.relevant <= 0) continue;
    const percent = (counts.covered / counts.relevant) * 100;
    totalLines += counts.relevant;
    coveredLines += counts.covered;
    fileEntries.push({ file, covered: counts.covered, relevant: counts.relevant, percent });
  }

  const threshold = options.minPercent;
  if (threshold > 0) {
    for (const entry of fileEntries) {
      if (entry.percent >= threshold) continue;
      const occurrence = occurrences.get(entry.file) ?? 0;
      occurrences.set(entry.file, occurrence + 1);
      findings.push({
        check: "coverage",
        rule: "rails_coverage_below_threshold",
        file: entry.file,
        message: `Line coverage ${entry.percent.toFixed(1)}% is below threshold ${threshold}% (${entry.covered}/${entry.relevant} lines)`,
        severity: "error",
        fingerprint: railsFingerprint("rails_coverage_below_threshold", entry.file, `${entry.percent.toFixed(2)}:${threshold}`, occurrence),
        metadata: {
          coveredLines: entry.covered,
          relevantLines: entry.relevant,
          percent: Math.round(entry.percent * 100) / 100,
          threshold,
        },
      });
    }
  }

  const overallPercent = totalLines > 0 ? (coveredLines / totalLines) * 100 : 100;
  if (threshold > 0 && totalLines > 0 && overallPercent < threshold && findings.length === 0) {
    // All files individually meet threshold but weighted total does not; report on the least-covered file.
    const least = [...fileEntries].sort((a, b) => a.percent - b.percent)[0];
    if (least) {
      findings.push({
        check: "coverage",
        rule: "rails_coverage_below_threshold",
        file: least.file,
        message: `Overall line coverage ${overallPercent.toFixed(1)}% is below threshold ${threshold}% (${coveredLines}/${totalLines} lines)`,
        severity: "error",
        fingerprint: railsFingerprint("rails_coverage_below_threshold", least.file, `overall:${overallPercent.toFixed(2)}:${threshold}`, 0),
        metadata: {
          coveredLines,
          relevantLines: totalLines,
          percent: Math.round(overallPercent * 100) / 100,
          threshold,
          overall: true,
        },
      });
    }
  }

  const ordered = findings.sort((a, b) => a.file.localeCompare(b.file) || a.message.localeCompare(b.message));
  return {
    check: "coverage",
    status: "ok",
    analyzedRevision: options.analyzedRevision,
    generatedAt,
    diagnostics: [],
    findings: ordered,
    summary: {
      total: ordered.length,
      errors: ordered.filter((f) => f.severity === "error").length,
      warnings: ordered.filter((f) => f.severity === "warning").length,
      details: {
        totalLines,
        coveredLines,
        percent: Math.round(overallPercent * 100) / 100,
        threshold,
        files: fileEntries.length,
        filesBelowThreshold: fileEntries.filter((entry) => threshold > 0 && entry.percent < threshold).length,
      },
    },
  };
}
