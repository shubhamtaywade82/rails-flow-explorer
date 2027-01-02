import { existsSync } from "node:fs";
import path from "node:path";
import { sanitizeExternalDiagnostics } from "../externalQuality/diagnostics.js";
import {
  runBoundedProcess,
} from "../externalQuality/runner.js";
import { isExcludedPath } from "../configLoader.js";
import { compactMessage, railsFingerprint, railsRepoRelativePath, redactRepoRoot } from "./normalize.js";
import {
  PACKWERK_DID_NOT_COMPLETE,
  PACKWERK_NOT_CONFIGURED,
  PACKWERK_NOT_RUNNABLE,
  PACKWERK_OUTPUT_MALFORMED,
  PACKWERK_TIMED_OUT,
} from "./constants.js";
import type { PackwerkCheckReport, RailsCheckFinding } from "./types.js";

export interface RunPackwerkOptions {
  repoRoot: string;
  analyzedRevision: string;
  enabled: boolean;
  required: boolean;
  executable: string;
  timeoutMs: number;
  excludedPaths: string[];
  generatedAt?: string;
}

function emptyReport(
  status: PackwerkCheckReport["status"],
  options: { analyzedRevision: string; generatedAt?: string },
  diagnostics: string[] = [],
  reason?: string,
): PackwerkCheckReport {
  return {
    check: "packwerk",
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
): PackwerkCheckReport {
  return emptyReport(status, options, diagnostics, reason);
}

function resolveExecutable(repoRoot: string, configured: string): string {
  if (configured.trim()) {
    const value = configured.trim();
    if (value.includes("/") || value.includes("\\")) {
      return path.isAbsolute(value) ? value : path.resolve(repoRoot, value);
    }
    return value;
  }
  const binstub = path.join(repoRoot, "bin", "packwerk");
  return existsSync(binstub) ? path.join("bin", "packwerk") : "packwerk";
}

function manifestPathForPackage(packageName: string): string {
  const normalized = packageName.trim().replace(/^\.\/+/, "");
  if (!normalized || normalized === "." || normalized === "root") return "package.yml";
  return `${normalized}/package.yml`;
}

function parseValidationFindings(stdout: string, repoRoot: string): RailsCheckFinding[] {
  const marker = /Validation failed/i.exec(stdout);
  if (!marker) return [];
  const body = stdout.slice(marker.index + marker[0].length).trim();
  if (!body) return [];
  const findings: RailsCheckFinding[] = [];
  const lines = body.split("\n");
  let currentPackage: string | null = null;
  let foundInvalidDependency = false;
  for (const rawLine of lines) {
    const packageMatch = rawLine.match(/^\s{2}([^\s:][^:]*?):\s*$/);
    if (packageMatch) {
      currentPackage = packageMatch[1]!.trim();
      continue;
    }
    const dependencyMatch = rawLine.match(/^\s{4}-\s*(.+?)\s*$/);
    if (dependencyMatch && currentPackage) {
      const dependency = dependencyMatch[1]!.trim();
      foundInvalidDependency = true;
      findings.push({
        check: "packwerk",
        rule: "rails_packwerk_validation_failed",
        file: manifestPathForPackage(currentPackage),
        message: `Invalid dependency ${dependency} declared by ${currentPackage}`,
        severity: "error",
        fingerprint: railsFingerprint("rails_packwerk_validation_failed", manifestPathForPackage(currentPackage), `${currentPackage}:${dependency}`, findings.length),
      });
      continue;
    }
  }
  if (foundInvalidDependency) return findings;
  return [{
    check: "packwerk",
    rule: "rails_packwerk_validation_failed",
    file: "packwerk.yml",
    message: compactMessage(redactRepoRoot(body, repoRoot)),
    severity: "error",
    fingerprint: railsFingerprint("rails_packwerk_validation_failed", "packwerk.yml", compactMessage(redactRepoRoot(body, repoRoot)), 0),
  }];
}

function parseCheckFindings(
  stdout: string,
  repoRoot: string,
  excludedPaths: string[],
): { findings: RailsCheckFinding[]; stale: boolean; strictCount: number } {
  const findings: RailsCheckFinding[] = [];
  const stale = /There were stale violations found/i.test(stdout);
  if (stale) {
    findings.push({
      check: "packwerk",
      rule: "rails_packwerk_stale_violation",
      file: "packwerk.yml",
      message: "There were stale violations found, please run `packwerk update-todo`",
      severity: "error",
      fingerprint: railsFingerprint("rails_packwerk_stale_violation", "packwerk.yml", "stale violations", 0),
    });
  }

  const strictLines = stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /cannot have .* violations on .* because strict mode is enabled/i.test(line));
  for (const line of strictLines) {
    const referencePackage = line.split(/\s+/)[0] ?? ".";
    findings.push({
      check: "packwerk",
      rule: "rails_packwerk_strict_violation",
      file: manifestPathForPackage(referencePackage),
      message: line,
      severity: "error",
      fingerprint: railsFingerprint("rails_packwerk_strict_violation", manifestPathForPackage(referencePackage), line, findings.length),
    });
  }

  const headerRegex = /^([A-Za-z0-9_./@-]+\.(?:rb|rake|erb|haml|slim|builder|jbuilder))(?::(\d+))?(?::(\d+))?$/;
  const lines = stdout.split("\n");
  const blocks: Array<{ header: string; messageLines: string[] }> = [];
  let current: { header: string; messageLines: string[] } | null = null;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (headerRegex.test(trimmed)) {
      if (current) blocks.push(current);
      current = { header: trimmed, messageLines: [] };
      continue;
    }
    if (!current) continue;
    if (
      /^\d+ offenses? detected$/i.test(trimmed)
      || /There were stale violations found/i.test(trimmed)
      || /No stale violations detected/i.test(trimmed)
      || trimmed.startsWith("📦")
      || trimmed === ""
    ) {
      // Keep blank lines inside a message? Packwerk separates paragraphs with blank lines.
      // We preserve non-empty collection by pushing a marker only when message already has content.
      if (trimmed === "") {
        current.messageLines.push("");
      }
      if (/^\d+ offenses? detected$/i.test(trimmed) || /There were stale violations found/i.test(trimmed) || /No stale violations detected/i.test(trimmed) || trimmed.startsWith("📦")) {
        blocks.push(current);
        current = null;
      }
      continue;
    }
    current.messageLines.push(rawLine);
  }
  if (current) blocks.push(current);

  const occurrences = new Map<string, number>();
  for (const block of blocks) {
    const headerMatch = block.header.match(headerRegex);
    if (!headerMatch) continue;
    const rawFile = headerMatch[1]!;
    const lineNumber = headerMatch[2] ? Number(headerMatch[2]) : undefined;
    const file = railsRepoRelativePath(rawFile, repoRoot);
    if (!file || isExcludedPath(file, excludedPaths)) continue;
    const message = block.messageLines.join("\n").trim();
    if (!message) continue;
    let rule = "rails_packwerk_violation";
    if (/Dependency violation:/i.test(message)) rule = "rails_packwerk_dependency_violation";
    else if (/Privacy violation:/i.test(message)) rule = "rails_packwerk_privacy_violation";
    else if (/Layer violation:/i.test(message)) rule = "rails_packwerk_layer_violation";

    const occurrenceKey = `${rule}\0${file}\0${message}`;
    const occurrence = occurrences.get(occurrenceKey) ?? 0;
    occurrences.set(occurrenceKey, occurrence + 1);

    findings.push({
      check: "packwerk",
      rule,
      file,
      ...(lineNumber !== undefined && lineNumber > 0 ? { line: lineNumber } : {}),
      message: compactMessage(redactRepoRoot(message, repoRoot)),
      severity: "error",
      fingerprint: railsFingerprint(rule, file, compactMessage(redactRepoRoot(message, repoRoot)), occurrence),
    });
  }

  return { findings, stale, strictCount: strictLines.length };
}



export async function runPackwerk(options: RunPackwerkOptions): Promise<PackwerkCheckReport> {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  if (!options.enabled) {
    return {
      check: "packwerk",
      status: "disabled",
      reason: "Packwerk is not enabled; set RFE_PACKWERK_ENABLED to run it (quality.packwerk_enabled alone does not).",
      analyzedRevision: options.analyzedRevision,
      generatedAt,
      diagnostics: [],
      findings: [],
      summary: { total: 0, errors: 0, warnings: 0 },
    };
  }

  const configCandidates = ["packwerk.yml", "packwerk.yaml"];
  const configPath = configCandidates.find((name) => existsSync(path.join(options.repoRoot, name)));
  if (!configPath) {
    return failure("unavailable", `${PACKWERK_NOT_CONFIGURED} (no packwerk.yml or packwerk.yaml found).`, {
      analyzedRevision: options.analyzedRevision,
      generatedAt,
    });
  }

  const executable = resolveExecutable(options.repoRoot, options.executable);
  const timeoutMs = options.timeoutMs > 0 ? options.timeoutMs : 120000;

  const validateOutcome = await runBoundedProcess(executable, ["validate"], {
    cwd: options.repoRoot,
    timeoutMs,
  });
  const validateDiagnostics = sanitizeExternalDiagnostics([validateOutcome.stdout, validateOutcome.stderr].filter(Boolean).join("\n"));
  if (validateOutcome.spawnFailed) {
    return failure("unavailable", PACKWERK_NOT_RUNNABLE, {
      analyzedRevision: options.analyzedRevision,
      generatedAt,
    }, validateDiagnostics);
  }
  if (validateOutcome.timedOut) {
    return failure("failed", PACKWERK_TIMED_OUT, {
      analyzedRevision: options.analyzedRevision,
      generatedAt,
    }, validateDiagnostics);
  }

  const validationFindings = validateOutcome.exitCode === 0 ? [] : parseValidationFindings(validateOutcome.stdout, options.repoRoot);
  if (validationFindings.length > 0) {
    return {
      check: "packwerk",
      status: "ok",
      analyzedRevision: options.analyzedRevision,
      generatedAt,
      diagnostics: validateDiagnostics,
      findings: validationFindings.sort((a, b) => a.file.localeCompare(b.file) || a.message.localeCompare(b.message)),
      summary: {
        total: validationFindings.length,
        errors: validationFindings.filter((f) => f.severity === "error").length,
        warnings: validationFindings.filter((f) => f.severity === "warning").length,
        details: {
          config: configPath,
          validateExitCode: validateOutcome.exitCode ?? -1,
          checkExitCode: null,
          validationFailed: true,
        },
      },
    };
  }
  if (validateOutcome.exitCode !== 0) {
    const diagnostics = validateDiagnostics;
    if (diagnostics.length > 0) {
      return failure("failed", PACKWERK_DID_NOT_COMPLETE, {
        analyzedRevision: options.analyzedRevision,
        generatedAt,
      }, diagnostics);
    }
    return failure("failed", PACKWERK_OUTPUT_MALFORMED, {
      analyzedRevision: options.analyzedRevision,
      generatedAt,
    }, diagnostics);
  }

  const checkOutcome = await runBoundedProcess(executable, ["check"], {
    cwd: options.repoRoot,
    timeoutMs,
  });
  const checkDiagnostics = sanitizeExternalDiagnostics([checkOutcome.stdout, checkOutcome.stderr].filter(Boolean).join("\n"));
  const diagnostics = sanitizeExternalDiagnostics([validateDiagnostics.join("\n"), checkDiagnostics.join("\n")].filter(Boolean).join("\n"));

  if (checkOutcome.spawnFailed) {
    return failure("unavailable", PACKWERK_NOT_RUNNABLE, {
      analyzedRevision: options.analyzedRevision,
      generatedAt,
    }, diagnostics);
  }
  if (checkOutcome.timedOut) {
    return failure("failed", PACKWERK_TIMED_OUT, {
      analyzedRevision: options.analyzedRevision,
      generatedAt,
    }, diagnostics);
  }

  const parsed = parseCheckFindings(checkOutcome.stdout, options.repoRoot, options.excludedPaths);
  const findings = parsed.findings.filter((finding) => {
    if (finding.file === "packwerk.yml" || finding.file.endsWith("package.yml")) return !isExcludedPath(finding.file, options.excludedPaths);
    return !isExcludedPath(finding.file, options.excludedPaths);
  });

  if (checkOutcome.exitCode !== 0 && findings.length === 0) {
    if (diagnostics.length > 0) {
      return failure("failed", PACKWERK_DID_NOT_COMPLETE, {
        analyzedRevision: options.analyzedRevision,
        generatedAt,
      }, diagnostics);
    }
    return failure("failed", PACKWERK_OUTPUT_MALFORMED, {
      analyzedRevision: options.analyzedRevision,
      generatedAt,
    }, diagnostics);
  }

  const ordered = findings.sort((a, b) => a.file.localeCompare(b.file) || a.message.localeCompare(b.message));
  return {
    check: "packwerk",
    status: "ok",
    analyzedRevision: options.analyzedRevision,
    generatedAt,
    diagnostics,
    findings: ordered,
    summary: {
      total: ordered.length,
      errors: ordered.filter((f) => f.severity === "error").length,
      warnings: ordered.filter((f) => f.severity === "warning").length,
      details: {
        config: configPath,
        validateExitCode: validateOutcome.exitCode ?? -1,
        checkExitCode: checkOutcome.exitCode ?? -1,
        staleViolations: parsed.stale ? 1 : 0,
        strictViolations: parsed.strictCount,
      },
    },
  };
}
