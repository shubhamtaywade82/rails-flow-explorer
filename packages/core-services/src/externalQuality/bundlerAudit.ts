import path from "node:path";
import { isExcludedPath } from "../configLoader.js";
import {
  BUNDLER_AUDIT_DID_NOT_COMPLETE,
  BUNDLER_AUDIT_NOT_RUNNABLE,
  BUNDLER_AUDIT_OUTPUT_MALFORMED,
  BUNDLER_AUDIT_REPORT_MISSING,
  BUNDLER_AUDIT_STATE_ROOT_INSIDE_REPO,
  BUNDLER_AUDIT_TIMED_OUT,
  DEFAULT_BUNDLER_AUDIT_EXECUTABLE,
  DEFAULT_EXTERNAL_TIMEOUT_MS,
} from "./constants.js";
import { sanitizeExternalDiagnostics } from "./diagnostics.js";
import {
  asRecord,
  compareExternalFindings,
  externalFingerprint,
  externalRuleId,
  nonEmptyString,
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

const LOCKFILE = "Gemfile.lock";

interface RawAdvisory {
  id: string;
  title: string;
  criticality?: string;
  cve?: string;
  ghsa?: string;
  url?: string;
  patchedVersions?: string[];
}

type RawAuditResult =
  | { type: "unpatched_gem"; gemName: string; gemVersion: string; advisory: RawAdvisory }
  | { type: "insecure_source"; source: string };

interface RawAuditReport {
  version: string;
  results: RawAuditResult[];
}

export interface RunBundlerAuditOptions {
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
    tool: "bundler-audit",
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
  return emptyReport("failed", options, diagnostics, BUNDLER_AUDIT_OUTPUT_MALFORMED);
}

function optionalString(record: Record<string, unknown>, key: string): string | undefined | null {
  const value = record[key];
  if (value === undefined || value === null) return undefined;
  return typeof value === "string" ? value : null;
}

function parseRawAdvisory(value: unknown): RawAdvisory | null {
  const record = asRecord(value);
  if (!record) return null;
  const id = nonEmptyString(record.id);
  const title = nonEmptyString(record.title);
  if (!id || !title) return null;
  const criticality = optionalString(record, "criticality");
  const cve = optionalString(record, "cve");
  const ghsa = optionalString(record, "ghsa");
  const url = optionalString(record, "url");
  if (criticality === null || cve === null || ghsa === null || url === null) return null;
  let patchedVersions: string[] | undefined;
  if (record.patched_versions !== undefined && record.patched_versions !== null) {
    if (!Array.isArray(record.patched_versions)) return null;
    patchedVersions = [];
    for (const item of record.patched_versions) {
      if (typeof item !== "string") return null;
      patchedVersions.push(item);
    }
  }
  return {
    id,
    title,
    ...(criticality !== undefined ? { criticality } : {}),
    ...(cve !== undefined ? { cve } : {}),
    ...(ghsa !== undefined ? { ghsa } : {}),
    ...(url !== undefined ? { url } : {}),
    ...(patchedVersions !== undefined ? { patchedVersions } : {}),
  };
}

function parseRawResult(value: unknown): RawAuditResult | null {
  const record = asRecord(value);
  if (!record) return null;
  const type = nonEmptyString(record.type);
  if (type === "unpatched_gem") {
    const gem = asRecord(record.gem);
    const gemName = nonEmptyString(gem?.name);
    const gemVersion = nonEmptyString(gem?.version);
    const advisory = parseRawAdvisory(record.advisory);
    if (!gemName || !gemVersion || !advisory) return null;
    return { type, gemName, gemVersion, advisory };
  }
  if (type === "insecure_source") {
    const source = nonEmptyString(record.source);
    if (!source) return null;
    return { type, source };
  }
  return null;
}

function parseRawReport(value: unknown): RawAuditReport | null {
  const record = asRecord(value);
  if (!record) return null;
  const version = nonEmptyString(record.version);
  if (!version || !Array.isArray(record.results)) return null;
  const results: RawAuditResult[] = [];
  for (const item of record.results) {
    const parsed = parseRawResult(item);
    if (!parsed) return null;
    results.push(parsed);
  }
  return { version, results };
}

function mapCriticality(criticality: string | undefined): "error" | "warning" {
  const normalized = criticality?.toLowerCase();
  return normalized === "high" || normalized === "critical" ? "error" : "warning";
}

function buildFinding(
  result: RawAuditResult,
  file: string,
  occurrence: number,
): ExternalFinding {
  if (result.type === "insecure_source") {
    const rule = externalRuleId("bundler_audit", "insecure_source");
    return {
      tool: "bundler-audit",
      rule,
      file,
      message: `Insecure gem source: ${result.source}`,
      severity: "error",
      fingerprint: externalFingerprint(rule, file, `Insecure gem source: ${result.source}`, occurrence),
      metadata: { type: "insecure_source", source: result.source },
    };
  }
  const { advisory, gemName, gemVersion } = result;
  const rule = externalRuleId("bundler_audit", advisory.id);
  const message = `${advisory.title} (${gemName} ${gemVersion})`;
  return {
    tool: "bundler-audit",
    rule,
    file,
    message,
    severity: mapCriticality(advisory.criticality),
    fingerprint: externalFingerprint(rule, file, message, occurrence),
    metadata: {
      type: "unpatched_gem",
      gemName,
      gemVersion,
      advisoryId: advisory.id,
      criticality: advisory.criticality ?? null,
      cve: advisory.cve ?? null,
      ghsa: advisory.ghsa ?? null,
      advisoryUrl: advisory.url ?? null,
      patchedVersions: advisory.patchedVersions?.join(", ") ?? null,
    },
  };
}

/** Validate and normalize bundler-audit's JSON report into typed dependency findings. */
export function normalizeBundlerAuditReport(
  value: unknown,
  options: ExternalNormalizeOptions,
): ExternalToolReport {
  const raw = parseRawReport(value);
  if (!raw) {
    return problem(options, ["bundler-audit report did not match the expected JSON shape"]);
  }
  const excluded = options.excludedPaths ?? [];
  const findings: ExternalFinding[] = [];
  const seen = new Set<string>();
  const occurrences = new Map<string, number>();
  let unpatchedGems = 0;
  let insecureSources = 0;
  if (!isExcludedPath(LOCKFILE, excluded)) {
    for (const result of raw.results) {
      const rule = externalRuleId(
        "bundler_audit",
        result.type === "insecure_source" ? "insecure_source" : result.advisory.id,
      );
      const message = result.type === "insecure_source"
        ? `Insecure gem source: ${result.source}`
        : `${result.advisory.title} (${result.gemName} ${result.gemVersion})`;
      const dedupeKey = [LOCKFILE, rule, message].join("\0");
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      const occurrenceKey = [rule, LOCKFILE, message].join("\0");
      const occurrence = occurrences.get(occurrenceKey) ?? 0;
      occurrences.set(occurrenceKey, occurrence + 1);
      findings.push(buildFinding(result, LOCKFILE, occurrence));
      if (result.type === "unpatched_gem") unpatchedGems += 1;
      else insecureSources += 1;
    }
  }
  findings.sort(compareExternalFindings);
  return {
    tool: "bundler-audit",
    status: "ok",
    version: raw.version,
    analyzedRevision: options.analyzedRevision,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    diagnostics: sanitizeExternalDiagnostics((options.diagnostics ?? []).join("\n")),
    findings,
    summary: summarizeExternalFindings(findings, { unpatchedGems, insecureSources }),
  };
}

/** Parse bundler-audit JSON text; malformed JSON is a failed report, never an exception. */
export function parseBundlerAuditJson(
  text: string,
  options: ExternalNormalizeOptions,
): ExternalToolReport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return problem(options, ["bundler-audit wrote invalid JSON"]);
  }
  return normalizeBundlerAuditReport(parsed, options);
}

function normalizeTimeout(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : DEFAULT_EXTERNAL_TIMEOUT_MS;
}

/**
 * Run bundler-audit as a bounded child process. It reads the repository Gemfile.lock without
 * network updates, runs in a per-run scratch directory outside the repository, writes JSON there
 * and never writes into the analyzed checkout.
 */
export async function runBundlerAudit(options: RunBundlerAuditOptions): Promise<ExternalToolReport> {
  const repoRoot = await resolveRepoRoot(options.repoRoot);
  const stateRoot = path.resolve(options.stateRoot);
  if (isInsideRepository(repoRoot, stateRoot)) {
    return failure("failed", BUNDLER_AUDIT_STATE_ROOT_INSIDE_REPO, options);
  }
  const executable = options.executable?.trim() || DEFAULT_BUNDLER_AUDIT_EXECUTABLE;
  const timeoutMs = normalizeTimeout(options.timeoutMs);
  const runDir = await createRunDirectory(stateRoot);
  try {
    const reportPath = path.join(runDir, "bundler-audit.json");
    const args = [
      "check",
      "--format",
      "json",
      "--no-update",
      "--output",
      reportPath,
      "--quiet",
      repoRoot,
    ];
    const outcome = await runBoundedProcess(executable, args, { cwd: runDir, timeoutMs });
    const diagnostics = sanitizeExternalDiagnostics(outcome.stderr);
    if (outcome.spawnFailed) {
      return failure("unavailable", BUNDLER_AUDIT_NOT_RUNNABLE, options, diagnostics);
    }
    if (outcome.timedOut) {
      return failure("failed", BUNDLER_AUDIT_TIMED_OUT, options, diagnostics);
    }
    // bundler-audit exits 1 when vulnerabilities are found; that is still a complete analysis.
    if (outcome.exitCode !== 0 && outcome.exitCode !== 1) {
      return failure("failed", BUNDLER_AUDIT_DID_NOT_COMPLETE, options, diagnostics);
    }
    const report = await readExternalReport(reportPath);
    if (report.kind === "missing") {
      return outcome.exitCode === 1
        ? failure("failed", BUNDLER_AUDIT_DID_NOT_COMPLETE, options, diagnostics)
        : failure("failed", BUNDLER_AUDIT_REPORT_MISSING, options, diagnostics);
    }
    if (report.kind === "too_large") {
      return failure("failed", BUNDLER_AUDIT_OUTPUT_MALFORMED, options, diagnostics);
    }
    return parseBundlerAuditJson(report.text, {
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
