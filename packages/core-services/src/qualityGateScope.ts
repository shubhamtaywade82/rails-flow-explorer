import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  buildGateFields,
  violationFingerprint,
} from "./qualityGateReport.js";
import type {
  QualityGateReport,
  QualityGateScope,
  QualityViolation,
} from "./qualityGate.js";

export interface QualityGateFilterOptions {
  scope?: QualityGateScope;
  baseline?: ReadonlySet<string>;
  /** Fail on any finding outside the baseline, even warnings; reports `stale` baseline entries. */
  ratchet?: boolean;
  /** Also fail while the baseline contains fingerprints that no longer match a finding. */
  ratchetStrict?: boolean;
}

export interface QualityGateBaselineFile {
  version: 1;
  generatedAt: string;
  revision?: string;
  fingerprints: string[];
}

function normalizeChangedPath(file: string): string {
  return file.trim().replace(/\\/g, "/").replace(/^\.\//, "");
}

function matchesFiles(violation: QualityViolation, files: ReadonlySet<string>): boolean {
  if (files.has(normalizeChangedPath(violation.file))) return true;
  return (violation.relatedFiles ?? []).some((file) => files.has(normalizeChangedPath(file)));
}

function fingerprintOf(violation: QualityViolation): string {
  return violation.fingerprint ?? violationFingerprint(violation);
}

function applyScope(report: QualityGateReport, scope: QualityGateScope): QualityGateReport {
  const files = new Set(scope.files.map(normalizeChangedPath));
  return {
    ...report,
    violations: report.violations.filter((violation) => matchesFiles(violation, files)),
    scope,
  };
}

/**
 * Filter a gate report to scoped files and/or a baseline. Counts, summary buckets and pass/fail
 * always describe the visible violations only.
 */
export function filterQualityGateReport(
  report: QualityGateReport,
  options: QualityGateFilterOptions,
): QualityGateReport {
  const scoped = options.scope ? applyScope(report, options.scope) : report;
  const baseline = options.baseline;
  const ratchet = baseline !== undefined && options.ratchet === true;
  const visible = baseline
    ? scoped.violations.filter((violation) => !baseline.has(fingerprintOf(violation)))
    : scoped.violations;
  const newlySuppressed = scoped.violations.length - visible.length;
  const suppressed = (report.baseline?.suppressed ?? 0) + newlySuppressed;
  let stale: number | undefined;
  if (baseline && ratchet) {
    const current = new Set(scoped.violations.map(fingerprintOf));
    stale = [...baseline].filter((fingerprint) => !current.has(fingerprint)).length;
  }
  const failOnError = !(report.errors > 0 && report.passed);
  const fields = buildGateFields(visible, failOnError);
  const strictStale = ratchet && options.ratchetStrict === true && (stale ?? 0) > 0;
  const passed = ratchet
    ? visible.length === 0 && !strictStale
    : fields.passed;
  return {
    status: "ok",
    ...fields,
    passed,
    ...(scoped.scope ? { scope: scoped.scope } : {}),
    ...(baseline
      ? { baseline: { suppressed, ...(ratchet ? { stale: stale ?? 0, ratchet: true } : {}) } }
      : report.baseline ? { baseline: report.baseline } : {}),
  };
}

/** Versioned baseline document written by `--baseline-write`. */
export function buildQualityGateBaseline(
  report: QualityGateReport,
  revision?: string,
): QualityGateBaselineFile {
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    ...(revision ? { revision } : {}),
    fingerprints: [...new Set(report.violations.map(fingerprintOf))].sort(),
  };
}

export function serializeQualityGateBaseline(baseline: QualityGateBaselineFile): string {
  return `${JSON.stringify(baseline, null, 2)}\n`;
}

export function parseQualityGateBaseline(text: string): Set<string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Invalid RFE baseline: not valid JSON");
  }
  const candidate = parsed as Partial<QualityGateBaselineFile> | null;
  if (!candidate || candidate.version !== 1 || !Array.isArray(candidate.fingerprints)
    || candidate.fingerprints.some((value) => typeof value !== "string")) {
    throw new Error("Invalid RFE baseline: expected { version: 1, fingerprints: string[] }");
  }
  return new Set(candidate.fingerprints);
}

/** Read a baseline relative to the repository root, or from an absolute path (CLI use). */
export async function readQualityGateBaseline(
  repoPath: string,
  baselinePath: string,
): Promise<Set<string>> {
  if (!path.isAbsolute(baselinePath) && !isRepositoryRelativePath(baselinePath)) {
    throw new Error(`Baseline path must stay inside the repository: ${baselinePath}`);
  }
  const resolved = path.isAbsolute(baselinePath) ? baselinePath : path.resolve(repoPath, baselinePath);
  let text: string;
  try {
    text = await readFile(resolved, "utf8");
  } catch {
    throw new Error(`Baseline file not found or unreadable: ${baselinePath}`);
  }
  return parseQualityGateBaseline(text);
}

/** Whether a value is a safe repository-relative path (no absolute path, no `..` segment). */
export function isRepositoryRelativePath(value: string): boolean {
  if (!value || value.includes("\0") || path.isAbsolute(value)) return false;
  const normalized = value.replace(/\\/g, "/").replace(/^\.\//, "");
  return !normalized.split("/").includes("..");
}
