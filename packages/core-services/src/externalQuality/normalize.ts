import { createHash } from "node:crypto";
import path from "node:path";
import type { ExternalFinding, ExternalToolSummary } from "./types.js";

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isNonNegativeInteger(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0;
}

/** Convert a tool identifier such as `Style/Documentation` into a stable rule slug. */
export function snakeCase(value: string): string {
  return value
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

/** RFE rule id carrying the provider prefix so tool findings stay distinct from Prism rules. */
export function externalRuleId(prefix: "rubocop" | "brakeman" | "bundler_audit", rawId: string): string {
  const slug = snakeCase(rawId);
  return slug ? `${prefix}_${slug}` : prefix;
}

/** Line-independent finding identity reused by baselines and SARIF partial fingerprints. */
export function externalFingerprint(
  rule: string,
  file: string,
  message: string,
  occurrence = 0,
): string {
  return createHash("sha256")
    .update([rule, file, message, String(occurrence)].join("\0"))
    .digest("hex")
    .slice(0, 16);
}

/** Convert tool-reported paths to repository-relative POSIX paths, rejecting escapes. */
export function repoRelativePath(rawPath: string, repoRoot: string): string | null {
  const normalized = rawPath.trim().replace(/\\/g, "/");
  if (!normalized || normalized.includes("\0")) return null;
  const root = path.resolve(repoRoot);
  const absolute = path.isAbsolute(normalized) ? path.resolve(normalized) : path.resolve(root, normalized);
  const relative = path.relative(root, absolute).split(path.sep).join("/");
  if (!relative || relative === ".." || relative.startsWith("../") || path.isAbsolute(relative)) return null;
  return relative.replace(/^\.\//, "");
}

export function summarizeExternalFindings(
  findings: ExternalFinding[],
  details?: Record<string, string | number | boolean | null>,
): ExternalToolSummary {
  let errors = 0;
  let warnings = 0;
  for (const finding of findings) {
    if (finding.severity === "error") errors += 1;
    else warnings += 1;
  }
  return {
    total: findings.length,
    errors,
    warnings,
    ...(details !== undefined ? { details } : {}),
  };
}

export function compareExternalFindings(a: ExternalFinding, b: ExternalFinding): number {
  return (
    a.file.localeCompare(b.file)
    || (a.line ?? 0) - (b.line ?? 0)
    || a.rule.localeCompare(b.rule)
    || a.message.localeCompare(b.message)
    || a.fingerprint.localeCompare(b.fingerprint)
  );
}
