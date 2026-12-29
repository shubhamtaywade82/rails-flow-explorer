import { createHash } from "node:crypto";
import { externalFingerprint, repoRelativePath, snakeCase } from "../externalQuality/normalize.js";
import type { RailsCheckFinding } from "./types.js";

export { asRecord, nonEmptyString, isFiniteNumber, isNonNegativeInteger } from "../externalQuality/normalize.js";

export function railsFingerprint(rule: string, file: string, identity: string, occurrence = 0): string {
  return externalFingerprint(rule, file, identity, occurrence);
}

export function railsRepoRelativePath(rawPath: string, repoRoot: string): string | null {
  return repoRelativePath(rawPath, repoRoot);
}

export function railsSnakeCase(value: string): string {
  return snakeCase(value);
}

export function compareRailsFindings(a: RailsCheckFinding, b: RailsCheckFinding): number {
  return (
    a.file.localeCompare(b.file)
    || (a.line ?? 0) - (b.line ?? 0)
    || a.rule.localeCompare(b.rule)
    || a.message.localeCompare(b.message)
    || a.fingerprint.localeCompare(b.fingerprint)
  );
}

export function railsSummary(findings: RailsCheckFinding[], details?: Record<string, string | number | boolean | null>): {
  total: number;
  errors: number;
  warnings: number;
  details?: Record<string, string | number | boolean | null>;
} {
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

export function redactRepoRoot(text: string, repoRoot: string): string {
  const variants = [repoRoot, repoRoot.replace(/\\/g, "/")];
  let result = text;
  for (const variant of variants) {
    if (!variant) continue;
    result = result.split(variant).join(".");
  }
  return result;
}

export function compactMessage(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, 500);
}

export function sha1(value: string): string {
  return createHash("sha1").update(value).digest("hex").slice(0, 16);
}


