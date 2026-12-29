import path from "node:path";
import { isExcludedPath } from "../configLoader.js";
import {
  BRAKEMAN_DID_NOT_COMPLETE,
  BRAKEMAN_NOT_RUNNABLE,
  BRAKEMAN_OUTPUT_MALFORMED,
  BRAKEMAN_REPORT_MISSING,
  BRAKEMAN_STATE_ROOT_INSIDE_REPO,
  BRAKEMAN_TIMED_OUT,
  DEFAULT_BRAKEMAN_EXECUTABLE,
  DEFAULT_EXTERNAL_TIMEOUT_MS,
} from "./constants.js";
import { sanitizeExternalDiagnostics } from "./diagnostics.js";
import {
  asRecord,
  compareExternalFindings,
  externalFingerprint,
  externalRuleId,
  isNonNegativeInteger,
  nonEmptyString,
  repoRelativePath,
  summarizeExternalFindings,
} from "./normalize.js";
import {
  createRunDirectory,
  isInsideRepository,
  readExternalReport,
  removeRunDirectory,
  resolveRepoRoot,
  runBoundedProcess,
} from "./runner.js";
import type {
  ExternalFinding,
  ExternalNormalizeOptions,
  ExternalToolReport,
  ExternalToolStatus,
} from "./types.js";

interface RawWarning {
  checkName: string;
  warningType: string;
  message: string;
  file: string;
  line?: number;
  confidence: string;
  warningCode?: number;
  cweIds?: string;
}

interface RawBrakemanReport {
  version: string;
  warnings: RawWarning[];
  checksPerformed?: number;
  ignoredWarnings?: number;
  errors?: number;
}

export interface RunBrakemanOptions {
  repoRoot: string;
  /** Scratch root for per-run directories; must be outside the analyzed repository. */
  stateRoot: string;
  analyzedRevision: string;
  executable?: string;
  timeoutMs?: number;
  excludedPaths?: string[];
  generatedAt?: string;
}

function emptyReport(
  status: ExternalToolStatus,
  options: { analyzedRevision: string; generatedAt?: string },
  diagnostics: string[] = [],
  reason?: string,
): ExternalToolReport {
  return {
    tool: "brakeman",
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
): ExternalToolReport {
  return emptyReport(status, options, diagnostics, reason);
}

function problem(options: ExternalNormalizeOptions, extra: string[]): ExternalToolReport {
  const diagnostics = sanitizeExternalDiagnostics(
    [...(options.diagnostics ?? []), ...extra].join("\n"),
  );
  return emptyReport("failed", options, diagnostics, BRAKEMAN_OUTPUT_MALFORMED);
}

function parseRawWarning(value: unknown): RawWarning | null {
  const record = asRecord(value);
  if (!record) return null;
  const checkName = nonEmptyString(record.check_name);
  const message = nonEmptyString(record.message);
  const file = nonEmptyString(record.file);
  const confidence = nonEmptyString(record.confidence);
  if (!checkName || !message || !file || !confidence) return null;
  const warningType = nonEmptyString(record.warning_type) ?? checkName;
  let line: number | undefined;
  if (record.line !== undefined && record.line !== null) {
    if (!isNonNegativeInteger(record.line)) return null;
    if (record.line > 0) line = record.line;
  }
  let warningCode: number | undefined;
  if (record.warning_code !== undefined && record.warning_code !== null) {
    if (!isNonNegativeInteger(record.warning_code)) return null;
    warningCode = record.warning_code;
  }
  let cweIds: string | undefined;
  if (record.cwe_id !== undefined && record.cwe_id !== null) {
    if (!Array.isArray(record.cwe_id)) return null;
    const ids: string[] = [];
    for (const id of record.cwe_id) {
      if (typeof id === "number" && Number.isFinite(id)) ids.push(String(id));
      else if (typeof id === "string" && id.trim().length > 0) ids.push(id.trim());
      else return null;
    }
    if (ids.length > 0) cweIds = ids.join(",");
  }
  return {
    checkName,
    warningType,
    message,
    file,
    ...(line !== undefined ? { line } : {}),
    confidence,
    ...(warningCode !== undefined ? { warningCode } : {}),
    ...(cweIds !== undefined ? { cweIds } : {}),
  };
}

function parseRawReport(value: unknown): RawBrakemanReport | null {
  const record = asRecord(value);
  if (!record) return null;
  const scanInfo = asRecord(record.scan_info);
  const version = nonEmptyString(scanInfo?.brakeman_version);
  if (!version || !Array.isArray(record.warnings)) return null;
  const warnings: RawWarning[] = [];
  for (const item of record.warnings) {
    const parsed = parseRawWarning(item);
    if (!parsed) return null;
    warnings.push(parsed);
  }
  let checksPerformed: number | undefined;
  if (scanInfo?.checks_performed !== undefined) {
    if (!Array.isArray(scanInfo.checks_performed)) return null;
    checksPerformed = scanInfo.checks_performed.length;
  }
  let ignoredWarnings: number | undefined;
  if (record.ignored_warnings !== undefined) {
    if (!Array.isArray(record.ignored_warnings)) return null;
    ignoredWarnings = record.ignored_warnings.length;
  }
  let errors: number | undefined;
  if (record.errors !== undefined) {
    if (!Array.isArray(record.errors)) return null;
    errors = record.errors.length;
  }
  return {
    version,
    warnings,
    ...(checksPerformed !== undefined ? { checksPerformed } : {}),
    ...(ignoredWarnings !== undefined ? { ignoredWarnings } : {}),
    ...(errors !== undefined ? { errors } : {}),
  };
}

function mapConfidence(confidence: string): "error" | "warning" {
  return confidence.toLowerCase() === "high" ? "error" : "warning";
}

/** Validate and normalize Brakeman's JSON report into repository-relative typed findings. */
export function normalizeBrakemanReport(
  value: unknown,
  options: ExternalNormalizeOptions,
): ExternalToolReport {
  const raw = parseRawReport(value);
  if (!raw) return problem(options, ["brakeman report did not match the expected Brakeman JSON shape"]);
  const excluded = options.excludedPaths ?? [];
  const findings: ExternalFinding[] = [];
  const seen = new Set<string>();
  const occurrences = new Map<string, number>();
  for (const warning of raw.warnings) {
    const relative = repoRelativePath(warning.file, options.repoRoot);
    if (!relative || isExcludedPath(relative, excluded)) continue;
    const rule = externalRuleId("brakeman", warning.checkName);
    const dedupeKey = [relative, warning.line ?? 0, rule, warning.message].join("\0");
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const occurrenceKey = [rule, relative, warning.message].join("\0");
    const occurrence = occurrences.get(occurrenceKey) ?? 0;
    occurrences.set(occurrenceKey, occurrence + 1);
    findings.push({
      tool: "brakeman",
      rule,
      file: relative,
      ...(warning.line !== undefined ? { line: warning.line } : {}),
      message: warning.message,
      severity: mapConfidence(warning.confidence),
      fingerprint: externalFingerprint(rule, relative, warning.message, occurrence),
      metadata: {
        warningType: warning.warningType,
        warningCode: warning.warningCode ?? null,
        confidence: warning.confidence,
        cweIds: warning.cweIds ?? null,
      },
    });
  }
  findings.sort(compareExternalFindings);
  const details: Record<string, number> = {};
  if (raw.checksPerformed !== undefined) details.checksPerformed = raw.checksPerformed;
  if (raw.ignoredWarnings !== undefined) details.ignoredWarnings = raw.ignoredWarnings;
  if (raw.errors !== undefined) details.errors = raw.errors;
  return {
    tool: "brakeman",
    status: "ok",
    version: raw.version,
    analyzedRevision: options.analyzedRevision,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    diagnostics: sanitizeExternalDiagnostics((options.diagnostics ?? []).join("\n")),
    findings,
    summary: summarizeExternalFindings(
      findings,
      Object.keys(details).length > 0 ? details : undefined,
    ),
  };
}

/** Parse Brakeman JSON text; malformed JSON is a failed report, never an exception. */
export function parseBrakemanJson(text: string, options: ExternalNormalizeOptions): ExternalToolReport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return problem(options, ["brakeman wrote invalid JSON"]);
  }
  return normalizeBrakemanReport(parsed, options);
}

function normalizeTimeout(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : DEFAULT_EXTERNAL_TIMEOUT_MS;
}

/**
 * Run Brakeman as a bounded child process. The child receives an allowlisted environment, runs in
 * a per-run scratch directory outside the repository, writes JSON there, and never writes into
 * the analyzed checkout.
 */
export async function runBrakeman(options: RunBrakemanOptions): Promise<ExternalToolReport> {
  const repoRoot = await resolveRepoRoot(options.repoRoot);
  const stateRoot = path.resolve(options.stateRoot);
  if (isInsideRepository(repoRoot, stateRoot)) {
    return failure("failed", BRAKEMAN_STATE_ROOT_INSIDE_REPO, options);
  }
  const executable = options.executable?.trim() || DEFAULT_BRAKEMAN_EXECUTABLE;
  const timeoutMs = normalizeTimeout(options.timeoutMs);
  const runDir = await createRunDirectory(stateRoot);
  try {
    const reportPath = path.join(runDir, "brakeman.json");
    const args = [
      "-q",
      "-f",
      "json",
      "-o",
      reportPath,
      "--no-pager",
      "--no-exit-on-warn",
      repoRoot,
    ];
    const outcome = await runBoundedProcess(executable, args, { cwd: runDir, timeoutMs });
    const diagnostics = sanitizeExternalDiagnostics(outcome.stderr);
    if (outcome.spawnFailed) return failure("unavailable", BRAKEMAN_NOT_RUNNABLE, options, diagnostics);
    if (outcome.timedOut) return failure("failed", BRAKEMAN_TIMED_OUT, options, diagnostics);
    if (outcome.exitCode !== 0) {
      return failure("failed", BRAKEMAN_DID_NOT_COMPLETE, options, diagnostics);
    }
    const report = await readExternalReport(reportPath);
    if (report.kind === "missing") {
      return failure("failed", BRAKEMAN_REPORT_MISSING, options, diagnostics);
    }
    if (report.kind === "too_large") {
      return failure("failed", BRAKEMAN_OUTPUT_MALFORMED, options, diagnostics);
    }
    return parseBrakemanJson(report.text, {
      repoRoot,
      analyzedRevision: options.analyzedRevision,
      excludedPaths: options.excludedPaths ?? [],
      diagnostics,
      ...(options.generatedAt !== undefined ? { generatedAt: options.generatedAt } : {}),
    });
  } finally {
    await removeRunDirectory(runDir);
  }
}
