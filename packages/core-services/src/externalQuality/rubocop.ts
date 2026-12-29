import path from "node:path";
import { isExcludedPath } from "../configLoader.js";
import {
  DEFAULT_EXTERNAL_TIMEOUT_MS,
  DEFAULT_RUBOCOP_EXECUTABLE,
  RUBOCOP_DID_NOT_COMPLETE,
  RUBOCOP_NOT_RUNNABLE,
  RUBOCOP_OUTPUT_MALFORMED,
  RUBOCOP_REPORT_MISSING,
  RUBOCOP_STATE_ROOT_INSIDE_REPO,
  RUBOCOP_TARGET_OUTSIDE_REPO,
  RUBOCOP_TIMED_OUT,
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
  resolveExternalTargets,
  resolveRepoRoot,
  runBoundedProcess,
} from "./runner.js";
import type {
  ExternalFinding,
  ExternalNormalizeOptions,
  ExternalToolReport,
  ExternalToolStatus,
} from "./types.js";

const DEFAULT_TARGETS = ["app", "lib"];
const KNOWN_SEVERITIES = new Set(["fatal", "error", "warning", "convention", "refactor", "info"]);

interface RawOffense {
  severity: string;
  message: string;
  copName: string;
  line?: number;
}

interface RawFile {
  path: string;
  offenses: RawOffense[];
}

interface RawReport {
  version: string;
  files: RawFile[];
  inspectedFiles?: number;
}

export interface RunRuboCopOptions {
  repoRoot: string;
  /** Scratch root for per-run directories; must be outside the analyzed repository. */
  stateRoot: string;
  analyzedRevision: string;
  executable?: string;
  timeoutMs?: number;
  excludedPaths?: string[];
  /** Optional repository-relative source files/directories to analyze instead of app/lib defaults. */
  targets?: string[];
  generatedAt?: string;
}

function emptyReport(
  status: ExternalToolStatus,
  options: { analyzedRevision: string; generatedAt?: string },
  diagnostics: string[] = [],
  reason?: string,
): ExternalToolReport {
  return {
    tool: "rubocop",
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
  return emptyReport("failed", options, diagnostics, RUBOCOP_OUTPUT_MALFORMED);
}

function parseRawOffense(value: unknown): RawOffense | null {
  const record = asRecord(value);
  if (!record) return null;
  const severity = nonEmptyString(record.severity)?.toLowerCase();
  const message = nonEmptyString(record.message);
  const copName = nonEmptyString(record.cop_name);
  const location = asRecord(record.location);
  const startLine = location?.start_line;
  if (
    !severity || !KNOWN_SEVERITIES.has(severity)
    || !message || !copName || !location || !isNonNegativeInteger(startLine)
  ) {
    return null;
  }
  return {
    severity,
    message,
    copName,
    ...(startLine > 0 ? { line: startLine } : {}),
  };
}

function parseRawReport(value: unknown): RawReport | null {
  const record = asRecord(value);
  if (!record) return null;
  const metadata = asRecord(record.metadata);
  const version = nonEmptyString(metadata?.rubocop_version);
  if (!version || !Array.isArray(record.files)) return null;
  const files: RawFile[] = [];
  for (const item of record.files) {
    const fileRecord = asRecord(item);
    const filePath = nonEmptyString(fileRecord?.path);
    if (!fileRecord || !filePath || !Array.isArray(fileRecord.offenses)) return null;
    const offenses: RawOffense[] = [];
    for (const rawOffense of fileRecord.offenses) {
      const parsed = parseRawOffense(rawOffense);
      if (!parsed) return null;
      offenses.push(parsed);
    }
    files.push({ path: filePath, offenses });
  }
  let inspectedFiles: number | undefined;
  if (record.summary !== undefined) {
    const summary = asRecord(record.summary);
    if (!summary) return null;
    if (summary.inspected_file_count !== undefined) {
      if (!isNonNegativeInteger(summary.inspected_file_count)) return null;
      inspectedFiles = summary.inspected_file_count;
    }
  }
  return {
    version,
    files,
    ...(inspectedFiles !== undefined ? { inspectedFiles } : {}),
  };
}

function mapSeverity(raw: string): "error" | "warning" {
  return raw === "fatal" || raw === "error" ? "error" : "warning";
}

/** Validate and normalize RuboCop's JSON report into repository-relative typed findings. */
export function normalizeRuboCopReport(
  value: unknown,
  options: ExternalNormalizeOptions,
): ExternalToolReport {
  const raw = parseRawReport(value);
  if (!raw) return problem(options, ["rubocop report did not match the expected RuboCop JSON shape"]);
  const excluded = options.excludedPaths ?? [];
  const findings: ExternalFinding[] = [];
  const seen = new Set<string>();
  const occurrences = new Map<string, number>();
  for (const file of raw.files) {
    const relative = repoRelativePath(file.path, options.repoRoot);
    if (!relative || isExcludedPath(relative, excluded)) continue;
    for (const offense of file.offenses) {
      const rule = externalRuleId("rubocop", offense.copName);
      const dedupeKey = [relative, offense.line ?? 0, rule, offense.message].join("\0");
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      const occurrenceKey = [rule, relative, offense.message].join("\0");
      const occurrence = occurrences.get(occurrenceKey) ?? 0;
      occurrences.set(occurrenceKey, occurrence + 1);
      findings.push({
        tool: "rubocop",
        rule,
        file: relative,
        ...(offense.line !== undefined ? { line: offense.line } : {}),
        message: offense.message,
        severity: mapSeverity(offense.severity),
        fingerprint: externalFingerprint(rule, relative, offense.message, occurrence),
        metadata: { copName: offense.copName, originalSeverity: offense.severity },
      });
    }
  }
  findings.sort(compareExternalFindings);
  return {
    tool: "rubocop",
    status: "ok",
    version: raw.version,
    analyzedRevision: options.analyzedRevision,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    diagnostics: sanitizeExternalDiagnostics((options.diagnostics ?? []).join("\n")),
    findings,
    summary: summarizeExternalFindings(
      findings,
      raw.inspectedFiles !== undefined ? { inspectedFiles: raw.inspectedFiles } : undefined,
    ),
  };
}

/** Parse RuboCop JSON text; malformed JSON is a failed report, never an exception. */
export function parseRuboCopJson(text: string, options: ExternalNormalizeOptions): ExternalToolReport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return problem(options, ["rubocop wrote invalid JSON"]);
  }
  return normalizeRuboCopReport(parsed, options);
}

function normalizeTimeout(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : DEFAULT_EXTERNAL_TIMEOUT_MS;
}

/**
 * Run RuboCop as a bounded child process. The child receives an allowlisted environment, runs in
 * a per-run scratch directory outside the repository, writes JSON there, and never auto-corrects
 * or writes into the analyzed checkout.
 */
export async function runRuboCop(options: RunRuboCopOptions): Promise<ExternalToolReport> {
  const repoRoot = await resolveRepoRoot(options.repoRoot);
  const stateRoot = path.resolve(options.stateRoot);
  if (isInsideRepository(repoRoot, stateRoot)) {
    return failure("failed", RUBOCOP_STATE_ROOT_INSIDE_REPO, options);
  }
  const targets = resolveExternalTargets(repoRoot, options.targets, DEFAULT_TARGETS);
  if (!targets) return failure("failed", RUBOCOP_TARGET_OUTSIDE_REPO, options);
  const executable = options.executable?.trim() || DEFAULT_RUBOCOP_EXECUTABLE;
  const timeoutMs = normalizeTimeout(options.timeoutMs);
  const runDir = await createRunDirectory(stateRoot);
  try {
    const reportPath = path.join(runDir, "rubocop.json");
    const args = [
      "--no-server",
      "--cache",
      "false",
      "--format",
      "json",
      "--out",
      reportPath,
      "--force-exclusion",
      ...targets,
    ];
    const outcome = await runBoundedProcess(executable, args, { cwd: runDir, timeoutMs });
    const diagnostics = sanitizeExternalDiagnostics(outcome.stderr);
    if (outcome.spawnFailed) return failure("unavailable", RUBOCOP_NOT_RUNNABLE, options, diagnostics);
    if (outcome.timedOut) return failure("failed", RUBOCOP_TIMED_OUT, options, diagnostics);
    // RuboCop exits 1 when offenses are found; that is still a complete analysis.
    if (outcome.exitCode !== 0 && outcome.exitCode !== 1) {
      return failure("failed", RUBOCOP_DID_NOT_COMPLETE, options, diagnostics);
    }
    const report = await readExternalReport(reportPath);
    if (report.kind === "missing") {
      return failure("failed", RUBOCOP_REPORT_MISSING, options, diagnostics);
    }
    if (report.kind === "too_large") {
      return failure("failed", RUBOCOP_OUTPUT_MALFORMED, options, diagnostics);
    }
    return parseRuboCopJson(report.text, {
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
