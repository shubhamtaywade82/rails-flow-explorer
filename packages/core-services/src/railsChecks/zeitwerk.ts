import path from "node:path";
import {
  ZEITWERK_NOT_RUNNABLE,
  ZEITWERK_TIMED_OUT,
} from "./constants.js";
import { sanitizeExternalDiagnostics } from "../externalQuality/diagnostics.js";
import {
  createRunDirectory,
  removeRunDirectory,
  runBoundedProcess,
} from "../externalQuality/runner.js";
import { compactMessage, railsFingerprint, railsSummary, redactRepoRoot } from "./normalize.js";
import type { ZeitwerkCheckReport } from "./types.js";

export interface RunZeitwerkOptions {
  repoRoot: string;
  stateRoot: string;
  analyzedRevision: string;
  enabled: boolean;
  required: boolean;
  executable: string;
  timeoutMs: number;
  generatedAt?: string;
}

function emptyReport(
  status: ZeitwerkCheckReport["status"],
  options: { analyzedRevision: string; generatedAt?: string },
  diagnostics: string[] = [],
  reason?: string,
): ZeitwerkCheckReport {
  return {
    check: "zeitwerk",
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
): ZeitwerkCheckReport {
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
  return path.join(repoRoot, "bin", "rails");
}

export async function runZeitwerk(options: RunZeitwerkOptions): Promise<ZeitwerkCheckReport> {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  if (!options.enabled) {
    return {
      check: "zeitwerk",
      status: "disabled",
      reason: "Zeitwerk is not enabled; set RFE_ZEITWERK_ENABLED to run it (quality.zeitwerk_enabled alone does not).",
      analyzedRevision: options.analyzedRevision,
      generatedAt,
      diagnostics: [],
      findings: [],
      summary: { total: 0, errors: 0, warnings: 0 },
    };
  }

  const executable = resolveExecutable(options.repoRoot, options.executable);
  const runDir = await createRunDirectory(options.stateRoot);
  try {
    const outcome = await runBoundedProcess(executable, ["zeitwerk:check"], {
      cwd: options.repoRoot,
      timeoutMs: options.timeoutMs,
    });
    const diagnostics = sanitizeExternalDiagnostics([outcome.stdout, outcome.stderr].filter(Boolean).join("\n"));
    if (outcome.spawnFailed) {
      return failure("unavailable", ZEITWERK_NOT_RUNNABLE, {
        analyzedRevision: options.analyzedRevision,
        generatedAt,
      }, diagnostics);
    }
    if (outcome.timedOut) {
      return failure("failed", ZEITWERK_TIMED_OUT, {
        analyzedRevision: options.analyzedRevision,
        generatedAt,
      }, diagnostics);
    }
    if (outcome.exitCode === 0) {
      return {
        check: "zeitwerk",
        status: "ok",
        analyzedRevision: options.analyzedRevision,
        generatedAt,
        diagnostics,
        findings: [],
        summary: { total: 0, errors: 0, warnings: 0, details: { exitCode: 0 } },
      };
    }
    const finding: ZeitwerkCheckReport["findings"][number] = {
      check: "zeitwerk",
      rule: "rails_zeitwerk_failed",
      file: executable.startsWith(options.repoRoot)
        ? path.relative(options.repoRoot, executable).split(path.sep).join("/") || "bin/rails"
        : "bin/rails",
      message: `Zeitwerk check failed with exit code ${outcome.exitCode}: ${compactMessage(redactRepoRoot(diagnostics.join(" "), options.repoRoot))}`,
      severity: "error",
      fingerprint: railsFingerprint("rails_zeitwerk_failed", "bin/rails", `exit ${outcome.exitCode}`, 0),
    };
    return {
      check: "zeitwerk",
      status: "ok",
      analyzedRevision: options.analyzedRevision,
      generatedAt,
      diagnostics,
      findings: [finding],
      summary: railsSummary([finding], { exitCode: outcome.exitCode ?? -1 }),
    };
  } finally {
    await removeRunDirectory(runDir);
  }
}

