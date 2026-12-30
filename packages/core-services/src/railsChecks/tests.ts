import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { isExcludedPath as configIsExcludedPath } from "../configLoader.js";
import { sanitizeExternalDiagnostics } from "../externalQuality/diagnostics.js";
import {
  asRecord,
  isNonNegativeInteger,
  nonEmptyString,
} from "../externalQuality/normalize.js";
import {
  createRunDirectory,
  readExternalReport,
  removeRunDirectory,
  runBoundedProcess,
} from "../externalQuality/runner.js";
import type { RailsTestRunner } from "./types.js";
import {
  TESTS_DID_NOT_COMPLETE,
  TESTS_NOT_RUNNABLE,
  TESTS_OUTPUT_MALFORMED,
  TESTS_REPORT_MISSING,
  TESTS_TIMED_OUT,
} from "./constants.js";
import {
  compactMessage,
  railsFingerprint,
  railsRepoRelativePath,
  redactRepoRoot,
} from "./normalize.js";
import type { RailsCheckFinding, TestsCheckReport } from "./types.js";

export interface RunTestsOptions {
  repoRoot: string;
  stateRoot: string;
  analyzedRevision: string;
  enabled: boolean;
  required: boolean;
  runner: "auto" | "rspec" | "minitest";
  executable: string;
  timeoutMs: number;
  excludedPaths: string[];
  generatedAt?: string;
}

function emptyReport(
  status: TestsCheckReport["status"],
  options: { analyzedRevision: string; generatedAt?: string },
  diagnostics: string[] = [],
  reason?: string,
  runner?: RailsTestRunner,
): TestsCheckReport {
  return {
    check: "tests",
    status,
    ...(reason !== undefined ? { reason } : {}),
    ...(runner !== undefined ? { runner } : {}),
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
  runner?: RailsTestRunner,
): TestsCheckReport {
  return emptyReport(status, options, diagnostics, reason, runner);
}

function detectedRunner(repoRoot: string, requested: "auto" | "rspec" | "minitest"): RailsTestRunner | null {
  if (requested === "rspec" || requested === "minitest") return requested;
  if (existsSync(path.join(repoRoot, ".rspec")) || existsSync(path.join(repoRoot, "spec"))) return "rspec";
  if (existsSync(path.join(repoRoot, "test")) || existsSync(path.join(repoRoot, "bin/rails"))) return "minitest";
  return null;
}

function resolveExecutable(
  repoRoot: string,
  runner: RailsTestRunner,
  configured: string,
): string {
  if (configured.trim()) return configured.trim();
  if (runner === "rspec") {
    const binstub = path.join(repoRoot, "bin/rspec");
    return existsSync(binstub) ? binstub : "rspec";
  }
  const rails = path.join(repoRoot, "bin/rails");
  if (existsSync(rails)) return rails;
  return "ruby";
}

function sanitizeDiagnostics(raw: string): string[] {
  return sanitizeExternalDiagnostics(raw);
}

function normalizeRepoPath(rawPath: string, repoRoot: string): string | null {
  const normalized = rawPath.trim().replace(/\\/g, "/");
  if (!normalized) return null;
  const absolute = path.isAbsolute(normalized) ? path.resolve(normalized) : path.resolve(repoRoot, normalized);
  const relative = path.relative(repoRoot, absolute).split(path.sep).join("/");
  if (!relative || relative === ".." || relative.startsWith("../") || path.isAbsolute(relative)) return null;
  return relative.replace(/^\.\//, "");
}

function parseRspecReport(
  value: unknown,
  repoRoot: string,
  excludedPaths: string[],
  generatedAt: string,
  analyzedRevision: string,
): { report: TestsCheckReport } | { error: string; diagnostics: string[] } {
  const record = asRecord(value);
  if (!record) return { error: TESTS_OUTPUT_MALFORMED, diagnostics: ["rspec report did not match the expected JSON shape"] };
  const version = nonEmptyString(record.version);
  const examples = Array.isArray(record.examples) ? record.examples : null;
  const summary = asRecord(record.summary);
  if (!version || !examples || !summary) return { error: TESTS_OUTPUT_MALFORMED, diagnostics: ["rspec report did not match the expected JSON shape"] };
  const exampleCount = summary.example_count;
  const failureCount = summary.failure_count;
  const pendingCount = summary.pending_count;
  const errorsOutside = summary.errors_outside_of_examples_count;
  if (!isNonNegativeInteger(exampleCount) || !isNonNegativeInteger(failureCount)
    || !isNonNegativeInteger(pendingCount) || (errorsOutside !== undefined && !isNonNegativeInteger(errorsOutside))) {
    return { error: TESTS_OUTPUT_MALFORMED, diagnostics: ["rspec report summary did not match the expected shape"] };
  }

  const findings: RailsCheckFinding[] = [];
  const occurrences = new Map<string, number>();
  let passed = 0;
  for (const rawExample of examples) {
    const example = asRecord(rawExample);
    if (!example) return { error: TESTS_OUTPUT_MALFORMED, diagnostics: ["rspec report example did not match the expected shape"] };
    const status = nonEmptyString(example.status);
    const filePath = nonEmptyString(example.file_path);
    const fullDescription = nonEmptyString(example.full_description) ?? nonEmptyString(example.description);
    const exampleId = nonEmptyString(example.id);
    const lineNumber = example.line_number;
    const exception = asRecord(example.exception);
    if (!status || !filePath || !fullDescription || !isNonNegativeInteger(lineNumber)) {
      return { error: TESTS_OUTPUT_MALFORMED, diagnostics: ["rspec report example did not match the expected shape"] };
    }
    if (status === "passed") {
      passed += 1;
      continue;
    }
    if (status !== "failed" && status !== "pending") continue;
    if (status === "pending") continue;
    const file = normalizeRepoPath(filePath, repoRoot);
    if (!file || configIsExcludedPath(file, excludedPaths)) continue;
    const exceptionMessage = nonEmptyString(exception?.message) ?? "example failed";
    const message = `${fullDescription}: ${compactMessage(redactRepoRoot(exceptionMessage, repoRoot))}`;
    const occurrenceKey = `${fullDescription}\0${file}`;
    const occurrence = occurrences.get(occurrenceKey) ?? 0;
    occurrences.set(occurrenceKey, occurrence + 1);
    findings.push({
      check: "tests",
      rule: "rails_test_failed",
      file,
      ...(lineNumber > 0 ? { line: lineNumber } : {}),
      message,
      severity: "error",
      fingerprint: railsFingerprint("rails_test_failed", file, fullDescription, occurrence),
      metadata: {
        runner: "rspec",
        ...(exampleId ? { exampleId } : {}),
        fullDescription,
        exceptionClass: nonEmptyString(exception?.class) ?? null,
      },
    });
  }

  if (isNonNegativeInteger(errorsOutside) && errorsOutside > 0) {
    findings.push({
      check: "tests",
      rule: "rails_test_run_errors",
      file: "spec",
      message: `RSpec reported ${errorsOutside} error(s) outside of examples`,
      severity: "error",
      fingerprint: railsFingerprint("rails_test_run_errors", "spec", "errors outside examples", 0),
      metadata: { runner: "rspec", errorsOutsideExamples: errorsOutside },
    });
  }

  const orderedFindings = findings.sort(compareFindingsImported);
  const errorsOutsideCount = isNonNegativeInteger(errorsOutside) ? errorsOutside : 0;
  return {
    report: {
      check: "tests",
      status: "ok",
      runner: "rspec",
      version,
      analyzedRevision,
      generatedAt,
      diagnostics: [],
      findings: orderedFindings,
      summary: {
        total: orderedFindings.length,
        errors: orderedFindings.filter((f) => f.severity === "error").length,
        warnings: orderedFindings.filter((f) => f.severity === "warning").length,
        details: {
          examples: exampleCount,
          passed,
          failed: failureCount,
          pending: pendingCount,
          errorsOutsideExamples: errorsOutsideCount,
        },
      },
    },
  };
}

function parseMinitestOutput(
  stdout: string,
  repoRoot: string,
  excludedPaths: string[],
): { findings: RailsCheckFinding[]; summary: { examples: number; failed: number; errors: number; pending: number; assertions: number } } | null {
  const summaryMatch = stdout.match(/(\d+)\s+runs,\s+(\d+)\s+assertions,\s+(\d+)\s+failures,\s+(\d+)\s+errors,\s+(\d+)\s+skips/);
  if (!summaryMatch) return null;
  const examples = Number(summaryMatch[1]);
  const assertions = Number(summaryMatch[2]);
  const failures = Number(summaryMatch[3]);
  const errors = Number(summaryMatch[4]);
  const pending = Number(summaryMatch[5]);

  const findings: RailsCheckFinding[] = [];
  const occurrences = new Map<string, number>();
  const blockRegex = /(?:^|\n)\s*\d+\)\s+(Failure|Error):\n([\s\S]*?)(?=\n\s*\d+\)\s+(?:Failure|Error):|\n\d+\s+runs,|\nFinished in|\nRun options:|$)/g;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(stdout)) !== null) {
    const kind = match[1]!;
    const body = match[2]!.trim();
    const firstLine = body.split("\n")[0]!.trim();
    const locationMatch = firstLine.match(/\[([^\]]+)\]/);
    const rawLocation = locationMatch?.[1]?.trim();
    const name = firstLine.replace(/\s*\[[^\]]*\]\s*:?\s*$/, "").replace(/:$/, "").trim();
    let file: string | null = null;
    let line: number | undefined;
    if (rawLocation) {
      const colonIndex = rawLocation.lastIndexOf(":");
      if (colonIndex > 0) {
        const candidateFile = rawLocation.slice(0, colonIndex);
        const candidateLine = Number(rawLocation.slice(colonIndex + 1));
        const normalized = railsRepoRelativePath(candidateFile, repoRoot);
        if (normalized) {
          file = normalized;
          if (Number.isInteger(candidateLine) && candidateLine > 0) line = candidateLine;
        }
      } else {
        file = railsRepoRelativePath(rawLocation, repoRoot);
      }
    }
    if (!file) {
      const stackMatch = body.match(/(?:^|\n)\s*(?:[^\n]*?)\s+([^\s:]+\.rb):(\d+)/);
      if (stackMatch) {
        const normalized = railsRepoRelativePath(stackMatch[1]!, repoRoot);
        if (normalized) {
          file = normalized;
          const candidateLine = Number(stackMatch[2]);
          if (Number.isInteger(candidateLine) && candidateLine > 0) line = candidateLine;
        }
      }
    }
    if (!file || configIsExcludedPath(file, excludedPaths)) continue;
    const messageBody = body.split("\n").slice(1).join(" ").trim() || body;
    const message = `${name}: ${compactMessage(redactRepoRoot(messageBody, repoRoot))}`;
    const identity = name || kind;
    const occurrenceKey = `${identity}\0${file}`;
    const occurrence = occurrences.get(occurrenceKey) ?? 0;
    occurrences.set(occurrenceKey, occurrence + 1);
    findings.push({
      check: "tests",
      rule: "rails_test_failed",
      file,
      ...(line !== undefined ? { line } : {}),
      message,
      severity: "error",
      fingerprint: railsFingerprint("rails_test_failed", file, identity, occurrence),
      metadata: {
        runner: "minitest",
        testName: identity,
        kind: kind.toLowerCase(),
      },
    });
  }

  if (findings.length === 0 && (failures > 0 || errors > 0)) {
    findings.push({
      check: "tests",
      rule: "rails_test_failed",
      file: "test",
      message: `Minitest reported ${failures} failure(s) and ${errors} error(s)`,
      severity: "error",
      fingerprint: railsFingerprint("rails_test_failed", "test", "aggregate failure", 0),
      metadata: { runner: "minitest", failures, errors },
    });
  }

  const ordered = findings.sort(compareFindingsImported);
  return {
    findings: ordered,
    summary: { examples, failed: failures, errors, pending, assertions },
  };
}

function compareFindingsImported(a: RailsCheckFinding, b: RailsCheckFinding): number {
  return (
    a.file.localeCompare(b.file)
    || (a.line ?? 0) - (b.line ?? 0)
    || a.rule.localeCompare(b.rule)
    || a.message.localeCompare(b.message)
    || a.fingerprint.localeCompare(b.fingerprint)
  );
}

export async function runTests(options: RunTestsOptions): Promise<TestsCheckReport> {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  if (!options.enabled) {
    return {
      check: "tests",
      status: "disabled",
      reason: "Tests are not enabled; set RFE_TESTS_ENABLED to run them (quality.tests_enabled alone does not).",
      analyzedRevision: options.analyzedRevision,
      generatedAt,
      diagnostics: [],
      findings: [],
      summary: { total: 0, errors: 0, warnings: 0 },
    };
  }

  const runner = detectedRunner(options.repoRoot, options.runner);
  if (!runner) {
    return failure("unavailable", "no RSpec or Minitest suite detected; set quality.tests_runner or RFE_TESTS_RUNNER", {
      analyzedRevision: options.analyzedRevision,
      generatedAt,
    });
  }

  const executable = resolveExecutable(options.repoRoot, runner, options.executable);
  const runDir = await createRunDirectory(options.stateRoot);
  try {
    const reportPath = path.join(runDir, "report.json");
    const args = runner === "rspec"
      ? ["--format", "json", "--out", reportPath, "--no-color"]
      : executable.endsWith("rails") || executable.endsWith("bin/rails")
        ? ["test"]
        : buildMinitestArgs(options.repoRoot);
    const outcome = await runBoundedProcess(executable, args, {
      cwd: options.repoRoot,
      timeoutMs: options.timeoutMs,
    });
    if (outcome.spawnFailed) {
      return failure("unavailable", TESTS_NOT_RUNNABLE, {
        analyzedRevision: options.analyzedRevision,
        generatedAt,
      }, sanitizeDiagnostics(outcome.stderr), runner);
    }
    if (outcome.timedOut) {
      return failure("failed", TESTS_TIMED_OUT, {
        analyzedRevision: options.analyzedRevision,
        generatedAt,
      }, sanitizeDiagnostics(outcome.stderr || outcome.stdout), runner);
    }

    if (runner === "rspec") {
      const reportRead = await readExternalReport(reportPath);
      if (reportRead.kind === "missing") {
        // rspec may still have written report to stdout? Accept only file.
        return failure("failed", TESTS_REPORT_MISSING, {
          analyzedRevision: options.analyzedRevision,
          generatedAt,
        }, sanitizeDiagnostics(outcome.stderr || outcome.stdout), runner);
      }
      if (reportRead.kind === "too_large") {
        return failure("failed", TESTS_DID_NOT_COMPLETE, {
          analyzedRevision: options.analyzedRevision,
          generatedAt,
        }, sanitizeDiagnostics("rspec report exceeded the maximum supported size"), runner);
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(reportRead.text);
      } catch {
        return failure("failed", TESTS_OUTPUT_MALFORMED, {
          analyzedRevision: options.analyzedRevision,
          generatedAt,
        }, sanitizeDiagnostics(outcome.stderr || reportRead.text), runner);
      }
      const normalized = parseRspecReport(parsed, options.repoRoot, options.excludedPaths, generatedAt, options.analyzedRevision);
      if ("error" in normalized) {
        return failure("failed", normalized.error, {
          analyzedRevision: options.analyzedRevision,
          generatedAt,
        }, sanitizeDiagnostics([...(outcome.stderr ? [outcome.stderr] : []), ...normalized.diagnostics].join("\n")), runner);
      }
      const report = normalized.report;
      // rspec exit code 1 is normal for failing tests; >1 means infra/runtime failure
      if (outcome.exitCode !== null && outcome.exitCode > 1 && report.findings.length === 0 && (report.summary.details?.errorsOutsideExamples ?? 0) === 0) {
        return failure("failed", TESTS_DID_NOT_COMPLETE, {
          analyzedRevision: options.analyzedRevision,
          generatedAt,
        }, sanitizeDiagnostics(outcome.stderr || outcome.stdout), runner);
      }
      return {
        ...report,
        runner: "rspec",
        diagnostics: sanitizeDiagnostics(outcome.stderr),
      };
    }

    // minitest
    const parsedSummary = parseMinitestOutput(outcome.stdout, options.repoRoot, options.excludedPaths);
    if (!parsedSummary) {
      // maybe rspec-style report? no.
      return failure("failed", TESTS_OUTPUT_MALFORMED, {
        analyzedRevision: options.analyzedRevision,
        generatedAt,
      }, sanitizeDiagnostics(outcome.stderr || outcome.stdout), runner);
    }
    const findings = parsedSummary.findings.filter((finding) => !configIsExcludedPath(finding.file, options.excludedPaths));
    const ordered = findings.sort(compareFindingsImported);
    const status: TestsCheckReport["status"] = outcome.exitCode === 0 || outcome.exitCode === 1 ? "ok" : "failed";
    if (status === "failed") {
      return failure("failed", TESTS_DID_NOT_COMPLETE, {
        analyzedRevision: options.analyzedRevision,
        generatedAt,
      }, sanitizeDiagnostics(outcome.stderr || outcome.stdout), runner);
    }
    const report: TestsCheckReport = {
      check: "tests",
      status: "ok",
      runner: "minitest",
      analyzedRevision: options.analyzedRevision,
      generatedAt,
      diagnostics: sanitizeDiagnostics(outcome.stderr),
      findings: ordered,
      summary: {
        total: ordered.length,
        errors: ordered.filter((f) => f.severity === "error").length,
        warnings: ordered.filter((f) => f.severity === "warning").length,
        details: {
          examples: parsedSummary.summary.examples,
          passed: parsedSummary.summary.examples - parsedSummary.summary.failed - parsedSummary.summary.errors - parsedSummary.summary.pending,
          failed: parsedSummary.summary.failed,
          errors: parsedSummary.summary.errors,
          pending: parsedSummary.summary.pending,
          assertions: parsedSummary.summary.assertions,
        },
      },
    };
    return report;
  } finally {
    await removeRunDirectory(runDir);
  }
}

function buildMinitestArgs(repoRoot: string): string[] {
  const testFiles: string[] = [];
  const testDir = path.join(repoRoot, "test");
  function walk(dir: string): void {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith("_test.rb")) testFiles.push(path.relative(repoRoot, full));
    }
  }
  walk(testDir);
  testFiles.sort();
  return ["-Ilib:test", ...testFiles];
}

