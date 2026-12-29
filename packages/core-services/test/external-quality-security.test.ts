import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BRAKEMAN_DID_NOT_COMPLETE,
  BRAKEMAN_NOT_RUNNABLE,
  BRAKEMAN_OUTPUT_MALFORMED,
  BRAKEMAN_REPORT_MISSING,
  BRAKEMAN_STATE_ROOT_INSIDE_REPO,
  BRAKEMAN_TIMED_OUT,
  BUNDLER_AUDIT_DID_NOT_COMPLETE,
  BUNDLER_AUDIT_NOT_RUNNABLE,
  BUNDLER_AUDIT_OUTPUT_MALFORMED,
  BUNDLER_AUDIT_REPORT_MISSING,
  BUNDLER_AUDIT_STATE_ROOT_INSIDE_REPO,
  BUNDLER_AUDIT_TIMED_OUT,
  normalizeBrakemanReport,
  normalizeBundlerAuditReport,
  parseBrakemanJson,
  parseBundlerAuditJson,
  runBrakeman,
  runBundlerAudit,
} from "../src/externalQuality/index.js";

const REPO_ROOT = "/repo/shop";
const scratch: string[] = [];

async function scratchDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

function normalizeOptions(overrides: Record<string, unknown> = {}) {
  return {
    repoRoot: REPO_ROOT,
    analyzedRevision: "rev-sec",
    generatedAt: "2026-12-29T14:30:00.000Z",
    ...overrides,
  };
}

function brakemanWarning(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    warning_type: "Redirect",
    warning_code: 18,
    fingerprint: "brakeman-internal-fingerprint",
    check_name: "Redirect",
    message: "Possible unprotected redirect",
    file: `${REPO_ROOT}/app/controllers/users_controller.rb`,
    line: 3,
    link: "https://brakemanscanner.org/docs/warning_types/redirect/",
    code: "redirect_to(params[:url])",
    render_path: null,
    location: { type: "method", class: "UsersController", method: "show" },
    user_input: "params[:url]",
    confidence: "High",
    cwe_id: [601],
    ...overrides,
  };
}

function rawBrakeman(repoRoot = REPO_ROOT): Record<string, unknown> {
  return {
    scan_info: {
      app_path: repoRoot,
      rails_version: "7.1.0",
      security_warnings: 3,
      checks_performed: ["Redirect", "SQL", "RenderInline"],
      brakeman_version: "8.1.1",
    },
    warnings: [
      brakemanWarning({ file: `${repoRoot}/app/controllers/users_controller.rb` }),
      brakemanWarning({
        warning_type: "SQL Injection",
        warning_code: 0,
        check_name: "SQL",
        message: "Possible SQL injection",
        code: "User.where(\"name = '#{params[:name]}'\")",
        confidence: "Medium",
        cwe_id: [89],
        line: 4,
      }),
      brakemanWarning({
        warning_type: "Cross-Site Scripting",
        warning_code: 84,
        check_name: "RenderInline",
        message: "Unescaped parameter value rendered inline",
        code: "render(inline => params[:template], {})",
        confidence: "Weak",
        cwe_id: [79],
        line: 5,
      }),
    ],
    ignored_warnings: [],
    errors: [],
    obsolete: [],
  };
}

function auditAdvisory(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    path: "/home/someone/.local/share/ruby-advisory-db/gems/rack/CVE-2018-16471.yml",
    id: "CVE-2018-16471",
    url: "https://example.test/CVE-2018-16471",
    title: "Possible XSS vulnerability in Rack",
    date: "2018-11-05",
    description: "A long description",
    cvss_v2: null,
    cvss_v3: 6.1,
    cve: "2018-16471",
    osvdb: null,
    ghsa: "5r2p-j47h-mhpg",
    unaffected_versions: [],
    patched_versions: ["~> 1.6.11", ">= 2.0.6"],
    criticality: "medium",
    ...overrides,
  };
}

function rawBundlerAudit(): Record<string, unknown> {
  return {
    version: "0.9.3",
    created_at: "2026-12-29 19:25:20 +0530",
    results: [
      {
        type: "unpatched_gem",
        gem: { name: "rack", version: "2.0.1" },
        advisory: auditAdvisory(),
      },
      {
        type: "unpatched_gem",
        gem: { name: "rails", version: "6.0.0" },
        advisory: auditAdvisory({
          id: "CVE-2020-0001",
          title: "Critical Rails issue",
          cve: "2020-0001",
          ghsa: null,
          url: "https://example.test/CVE-2020-0001",
          patched_versions: [">= 6.0.3"],
          criticality: "critical",
        }),
      },
      {
        type: "insecure_source",
        source: "http://rubygems.org",
      },
    ],
  };
}

async function fakeRepo(): Promise<{ root: string; repo: string; stateRoot: string; record: string }> {
  const root = await scratchDir("rfe-external-security-");
  const repo = path.join(root, "repo");
  await mkdir(path.join(repo, "app/controllers"), { recursive: true });
  await writeFile(path.join(repo, "app/controllers/users_controller.rb"), "class UsersController\nend\n");
  await writeFile(path.join(repo, "Gemfile.lock"), "GEM\n  specs:\n    rack (2.0.1)\n");
  return { root, repo, stateRoot: path.join(root, "state"), record: path.join(root, "record") };
}

async function writeExecutable(root: string, name: string, lines: string[]): Promise<string> {
  const file = path.join(root, name);
  await writeFile(file, `${lines.join("\n")}\n`, { mode: 0o755 });
  return file;
}

function reportScript(
  record: string,
  outputFlag: "-o" | "--output",
  payload: { fixture?: string; content?: string; exitCode?: number; stderr?: string },
): string[] {
  const lines = [
    "#!/bin/sh",
    "set -eu",
    `record='${record}'`,
    'mkdir -p "$record"',
    'printf \'%s\\n\' "$@" > "$record/argv"',
    'pwd > "$record/cwd"',
    'if [ -n "${RFE_TEST_SECRET:-}" ]; then printf leaked > "$record/secret"; fi',
    'if [ -n "${RUBYOPT:-}" ]; then printf leaked > "$record/rubyopt"; fi',
  ];
  if (payload.stderr !== undefined) {
    lines.push(`printf '%s\\n' '${payload.stderr.replace(/'/g, "'\\''")}' >&2`);
  }
  lines.push(
    "out=''",
    "prev=''",
    'for arg in "$@"; do',
    `  if [ "$prev" = "${outputFlag}" ]; then out="$arg"; fi`,
    '  prev="$arg"',
    "done",
  );
  if (payload.fixture) {
    lines.push(`cp '${payload.fixture}' "$out"`);
  }
  if (payload.content !== undefined) {
    lines.push(`printf '%s' '${payload.content}' > "$out"`);
  }
  lines.push(`exit ${payload.exitCode ?? 0}`);
  return lines;
}

async function repoTree(repo: string): Promise<string[]> {
  return (await readdir(repo, { recursive: true })).map(String).sort();
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("normalizeBrakemanReport", () => {
  it("normalizes warnings into repo-relative findings with rules, severities, fingerprints and summary", () => {
    const report = normalizeBrakemanReport(rawBrakeman(), normalizeOptions());
    expect(report).toMatchObject({
      tool: "brakeman",
      status: "ok",
      version: "8.1.1",
      analyzedRevision: "rev-sec",
      generatedAt: "2026-12-29T14:30:00.000Z",
      diagnostics: [],
      summary: {
        total: 3,
        errors: 1,
        warnings: 2,
        details: { checksPerformed: 3, ignoredWarnings: 0, errors: 0 },
      },
    });
    expect(report.findings.map((finding) => finding.rule)).toEqual([
      "brakeman_redirect",
      "brakeman_sql",
      "brakeman_render_inline",
    ]);
    expect(report.findings.map((finding) => finding.severity)).toEqual(["error", "warning", "warning"]);
    expect(report.findings[0]).toMatchObject({
      tool: "brakeman",
      file: "app/controllers/users_controller.rb",
      line: 3,
      message: "Possible unprotected redirect",
      metadata: {
        warningType: "Redirect",
        warningCode: 18,
        confidence: "High",
        cweIds: "601",
      },
    });
    for (const finding of report.findings) {
      expect(finding.fingerprint).toMatch(/^[a-f0-9]{16}$/);
    }
  });

  it("normalizes paths, excludes skipped files and keeps duplicate warnings distinct but line-independent", () => {
    const report = normalizeBrakemanReport(
      {
        scan_info: {
          brakeman_version: "8.1.1",
          checks_performed: ["Redirect"],
        },
        warnings: [
          brakemanWarning({ file: "./app/controllers/users_controller.rb", line: 3 }),
          brakemanWarning({ file: "./app/controllers/users_controller.rb", line: 9 }),
          brakemanWarning({ file: "./app/controllers/users_controller.rb", line: 9 }),
          brakemanWarning({ file: "app\\models\\user.rb", line: 1 }),
          brakemanWarning({ file: `${REPO_ROOT}/vendor/legacy.rb`, line: 1 }),
          brakemanWarning({ file: "/outside/else/evil.rb", line: 1 }),
          brakemanWarning({ file: "../escaped/rogue.rb", line: 1 }),
        ],
        ignored_warnings: [],
        errors: [],
      },
      normalizeOptions({ excludedPaths: ["vendor/"] }),
    );
    expect(report.status).toBe("ok");
    expect(report.findings).toHaveLength(3);
    expect(report.findings.map((finding) => finding.file)).toEqual([
      "app/controllers/users_controller.rb",
      "app/controllers/users_controller.rb",
      "app/models/user.rb",
    ]);
    expect(new Set(report.findings.map((finding) => finding.fingerprint)).size).toBe(3);
    const controllerFingerprints = report.findings
      .filter((finding) => finding.file === "app/controllers/users_controller.rb")
      .map((finding) => finding.fingerprint);

    const moved = normalizeBrakemanReport(
      {
        scan_info: { brakeman_version: "8.1.1" },
        warnings: [
          brakemanWarning({ file: "./app/controllers/users_controller.rb", line: 30 }),
          brakemanWarning({ file: "./app/controllers/users_controller.rb", line: 90 }),
          brakemanWarning({ file: "app\\models\\user.rb", line: 5 }),
        ],
      },
      normalizeOptions({ excludedPaths: ["vendor/"] }),
    );
    expect(moved.status).toBe("ok");
    expect(
      moved.findings
        .filter((finding) => finding.file === "app/controllers/users_controller.rb")
        .map((finding) => finding.fingerprint),
    ).toEqual(controllerFingerprints);
  });

  it("fails cleanly on malformed JSON or unexpected report shapes", () => {
    const invalid = parseBrakemanJson("{not-json", normalizeOptions());
    expect(invalid).toMatchObject({
      tool: "brakeman",
      status: "failed",
      reason: BRAKEMAN_OUTPUT_MALFORMED,
      findings: [],
      summary: { total: 0, errors: 0, warnings: 0 },
    });
    expect(invalid.diagnostics.join("\n")).toContain("invalid JSON");

    const cases: unknown[] = [
      { warnings: [] },
      { scan_info: { brakeman_version: "8.1.1" }, warnings: "nope" },
      { scan_info: { brakeman_version: "8.1.1" }, warnings: [{}] },
      {
        scan_info: { brakeman_version: "8.1.1" },
        warnings: [brakemanWarning({ check_name: undefined })],
      },
      {
        scan_info: { brakeman_version: "8.1.1" },
        warnings: [brakemanWarning({ line: "3" })],
      },
      {
        scan_info: { brakeman_version: "8.1.1" },
        warnings: [brakemanWarning({ confidence: undefined })],
      },
      {
        scan_info: { brakeman_version: "8.1.1" },
        warnings: [brakemanWarning({ cwe_id: "601" })],
      },
    ];
    for (const raw of cases) {
      const failed = normalizeBrakemanReport(raw, normalizeOptions());
      expect(failed.status).toBe("failed");
      expect(failed.reason).toBe(BRAKEMAN_OUTPUT_MALFORMED);
      expect(failed.diagnostics.length).toBeGreaterThan(0);
    }
  });
});

describe("normalizeBundlerAuditReport", () => {
  it("normalizes advisories and insecure sources with rules, severities, fingerprints and summary", () => {
    const report = normalizeBundlerAuditReport(rawBundlerAudit(), normalizeOptions());
    expect(report).toMatchObject({
      tool: "bundler-audit",
      status: "ok",
      version: "0.9.3",
      analyzedRevision: "rev-sec",
      generatedAt: "2026-12-29T14:30:00.000Z",
      diagnostics: [],
      summary: {
        total: 3,
        errors: 2,
        warnings: 1,
        details: { unpatchedGems: 2, insecureSources: 1 },
      },
    });
    expect(report.findings.map((finding) => finding.rule)).toEqual([
      "bundler_audit_cve_2018_16471",
      "bundler_audit_cve_2020_0001",
      "bundler_audit_insecure_source",
    ]);
    expect(report.findings.map((finding) => finding.severity)).toEqual(["warning", "error", "error"]);
    expect(report.findings[0]).toMatchObject({
      tool: "bundler-audit",
      file: "Gemfile.lock",
      message: "Possible XSS vulnerability in Rack (rack 2.0.1)",
      metadata: {
        type: "unpatched_gem",
        gemName: "rack",
        gemVersion: "2.0.1",
        advisoryId: "CVE-2018-16471",
        criticality: "medium",
        cve: "2018-16471",
        ghsa: "5r2p-j47h-mhpg",
        advisoryUrl: "https://example.test/CVE-2018-16471",
        patchedVersions: "~> 1.6.11, >= 2.0.6",
      },
    });
    expect(report.findings[2]).toMatchObject({
      file: "Gemfile.lock",
      message: "Insecure gem source: http://rubygems.org",
      metadata: { type: "insecure_source", source: "http://rubygems.org" },
    });
    for (const finding of report.findings) {
      expect(finding.fingerprint).toMatch(/^[a-f0-9]{16}$/);
    }
    expect(JSON.stringify(report)).not.toContain("ruby-advisory-db");
  });

  it("deduplicates identical results and honors excluded paths", () => {
    const raw = rawBundlerAudit();
    const results = raw.results as unknown[];
    const deduped = normalizeBundlerAuditReport(
      { ...raw, results: [...results, results[0]] },
      normalizeOptions(),
    );
    expect(deduped.status).toBe("ok");
    expect(deduped.findings).toHaveLength(3);

    const excluded = normalizeBundlerAuditReport(raw, normalizeOptions({ excludedPaths: ["Gemfile.lock"] }));
    expect(excluded).toMatchObject({
      status: "ok",
      findings: [],
      summary: { total: 0, errors: 0, warnings: 0, details: { unpatchedGems: 0, insecureSources: 0 } },
    });
  });

  it("fails cleanly on malformed JSON or unexpected result shapes", () => {
    const invalid = parseBundlerAuditJson("{not-json", normalizeOptions());
    expect(invalid).toMatchObject({
      tool: "bundler-audit",
      status: "failed",
      reason: BUNDLER_AUDIT_OUTPUT_MALFORMED,
      findings: [],
      summary: { total: 0, errors: 0, warnings: 0 },
    });
    expect(invalid.diagnostics.join("\n")).toContain("invalid JSON");

    const malformed: unknown[] = [
      { results: [] },
      { version: "0.9.3", results: "nope" },
      { version: "0.9.3", results: [{ type: "unpatched_gem", gem: { name: "rack" }, advisory: auditAdvisory() }] },
      { version: "0.9.3", results: [{ type: "unpatched_gem", gem: { name: "rack", version: "2.0.1" }, advisory: {} }] },
      { version: "0.9.3", results: [{ type: "insecure_source" }] },
      { version: "0.9.3", results: [{ type: "mystery" }] },
    ];
    for (const raw of malformed) {
      const failed = normalizeBundlerAuditReport(raw, normalizeOptions());
      expect(failed.status).toBe("failed");
      expect(failed.reason).toBe(BUNDLER_AUDIT_OUTPUT_MALFORMED);
      expect(failed.diagnostics.length).toBeGreaterThan(0);
    }
  });
});

describe("runBrakeman invocation contract (fake executable, no Brakeman gem required)", () => {
  it("runs with the JSON contract, external cwd/report, sanitized env and no repo writes", async () => {
    const { root, repo, stateRoot, record } = await fakeRepo();
    const fixture = path.join(root, "brakeman.json");
    await writeFile(fixture, JSON.stringify(rawBrakeman(repo)));
    const executable = await writeExecutable(root, "brakeman", reportScript(record, "-o", { fixture }));
    const before = await repoTree(repo);
    vi.stubEnv("RFE_TEST_SECRET", "do-not-forward");
    vi.stubEnv("RUBYOPT", "-rnot-allowed");

    const result = await runBrakeman({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-sec",
      executable,
      timeoutMs: 5000,
      excludedPaths: ["vendor/"],
      generatedAt: "2026-12-29T14:30:00.000Z",
    });

    expect(result.status).toBe("ok");
    expect(result.version).toBe("8.1.1");
    expect(result.findings.map((finding) => finding.rule)).toContain("brakeman_redirect");

    const argv = (await readFile(path.join(record, "argv"), "utf8")).trim().split("\n");
    expect(argv.slice(0, 6)).toEqual(["-q", "-f", "json", "-o", argv[4], "--no-pager"]);
    const reportPath = argv[4] ?? "";
    expect(reportPath.startsWith(stateRoot + path.sep)).toBe(true);
    expect(reportPath.startsWith(repo)).toBe(false);
    expect(argv[6]).toBe("--no-exit-on-warn");
    expect(argv[7]).toBe(await realpath(repo));
    const cwd = (await readFile(path.join(record, "cwd"), "utf8")).trim();
    expect(cwd.startsWith(stateRoot + path.sep)).toBe(true);
    expect(cwd.startsWith(repo)).toBe(false);
    expect(await readdir(record)).not.toContain("secret");
    expect(await readdir(record)).not.toContain("rubyopt");
    expect(await repoTree(repo)).toEqual(before);
    expect(await readdir(stateRoot)).toEqual([]);
  });

  it("reports unavailable, timeout, non-zero failure, missing/malformed report and unsafe state root", async () => {
    const { root, repo, stateRoot, record } = await fakeRepo();
    const missingExe = await runBrakeman({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-sec",
      executable: path.join(root, "missing-brakeman"),
      timeoutMs: 1000,
    });
    expect(missingExe).toMatchObject({ status: "unavailable", reason: BRAKEMAN_NOT_RUNNABLE });
    expect(await readdir(stateRoot)).toEqual([]);

    const slow = await writeExecutable(root, "brakeman-slow", ["#!/bin/sh", "exec sleep 5"]);
    const timedOut = await runBrakeman({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-sec",
      executable: slow,
      timeoutMs: 100,
    });
    expect(timedOut).toMatchObject({ status: "failed", reason: BRAKEMAN_TIMED_OUT });
    expect(await readdir(stateRoot)).toEqual([]);

    const failing = await writeExecutable(root, "brakeman-fail", [
      "#!/bin/sh",
      "printf 'brakeman exploded\\nAPI_KEY=super-secret-token\\n' >&2",
      "exit 4",
    ]);
    const failed = await runBrakeman({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-sec",
      executable: failing,
      timeoutMs: 1000,
    });
    expect(failed).toMatchObject({ status: "failed", reason: BRAKEMAN_DID_NOT_COMPLETE });
    expect(failed.diagnostics.join("\n")).toContain("brakeman exploded");
    expect(failed.diagnostics.join("\n")).toContain("API_KEY=[REDACTED]");
    expect(failed.diagnostics.join("\n")).not.toContain("super-secret-token");

    const missingReportExe = await writeExecutable(
      root,
      "brakeman-missing-report",
      reportScript(record, "-o", {}),
    );
    const missingReport = await runBrakeman({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-sec",
      executable: missingReportExe,
      timeoutMs: 1000,
    });
    expect(missingReport).toMatchObject({ status: "failed", reason: BRAKEMAN_REPORT_MISSING });

    const malformedExe = await writeExecutable(
      root,
      "brakeman-malformed",
      reportScript(record, "-o", { content: "{not-json" }),
    );
    const malformed = await runBrakeman({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-sec",
      executable: malformedExe,
      timeoutMs: 1000,
    });
    expect(malformed).toMatchObject({ status: "failed", reason: BRAKEMAN_OUTPUT_MALFORMED });

    const before = await repoTree(repo);
    const unsafe = await runBrakeman({
      repoRoot: repo,
      stateRoot: path.join(repo, "tmp/brakeman"),
      analyzedRevision: "rev-sec",
      executable: malformedExe,
      timeoutMs: 1000,
    });
    expect(unsafe).toMatchObject({ status: "failed", reason: BRAKEMAN_STATE_ROOT_INSIDE_REPO });
    expect(await repoTree(repo)).toEqual(before);
    expect(await readdir(stateRoot)).toEqual([]);
  });
});

describe("runBundlerAudit invocation contract (fake executable, no bundler-audit gem required)", () => {
  it("accepts exit code 1 with a JSON report, uses external cwd/report, sanitized env and no repo writes", async () => {
    const { root, repo, stateRoot, record } = await fakeRepo();
    const fixture = path.join(root, "audit.json");
    await writeFile(fixture, JSON.stringify(rawBundlerAudit()));
    const executable = await writeExecutable(
      root,
      "bundler-audit",
      reportScript(record, "--output", { fixture, exitCode: 1 }),
    );
    const before = await repoTree(repo);
    vi.stubEnv("RFE_TEST_SECRET", "do-not-forward");
    vi.stubEnv("RUBYOPT", "-rnot-allowed");

    const result = await runBundlerAudit({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-sec",
      executable,
      timeoutMs: 5000,
      generatedAt: "2026-12-29T14:30:00.000Z",
    });

    expect(result.status).toBe("ok");
    expect(result.version).toBe("0.9.3");
    expect(result.findings.map((finding) => finding.rule)).toContain("bundler_audit_cve_2018_16471");

    const argv = (await readFile(path.join(record, "argv"), "utf8")).trim().split("\n");
    expect(argv.slice(0, 5)).toEqual(["check", "--format", "json", "--no-update", "--output"]);
    const reportPath = argv[5] ?? "";
    expect(reportPath.startsWith(stateRoot + path.sep)).toBe(true);
    expect(reportPath.startsWith(repo)).toBe(false);
    expect(argv.slice(6)).toEqual(["--quiet", await realpath(repo)]);
    const cwd = (await readFile(path.join(record, "cwd"), "utf8")).trim();
    expect(cwd.startsWith(stateRoot + path.sep)).toBe(true);
    expect(cwd.startsWith(repo)).toBe(false);
    expect(await readdir(record)).not.toContain("secret");
    expect(await readdir(record)).not.toContain("rubyopt");
    expect(await repoTree(repo)).toEqual(before);
    expect(await readdir(stateRoot)).toEqual([]);
  });

  it("reports unavailable, timeout, failures, missing/malformed reports and unsafe state root", async () => {
    const { root, repo, stateRoot, record } = await fakeRepo();
    const missingExe = await runBundlerAudit({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-sec",
      executable: path.join(root, "missing-bundler-audit"),
      timeoutMs: 1000,
    });
    expect(missingExe).toMatchObject({ status: "unavailable", reason: BUNDLER_AUDIT_NOT_RUNNABLE });

    const slow = await writeExecutable(root, "bundler-audit-slow", ["#!/bin/sh", "exec sleep 5"]);
    const timedOut = await runBundlerAudit({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-sec",
      executable: slow,
      timeoutMs: 100,
    });
    expect(timedOut).toMatchObject({ status: "failed", reason: BUNDLER_AUDIT_TIMED_OUT });

    const noLock = await writeExecutable(
      root,
      "bundler-audit-nolock",
      reportScript(record, "--output", {
        exitCode: 1,
        stderr: "Could not find \"Gemfile.lock\" in \"/tmp/repo\"",
      }),
    );
    const failedNoLock = await runBundlerAudit({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-sec",
      executable: noLock,
      timeoutMs: 1000,
    });
    expect(failedNoLock).toMatchObject({ status: "failed", reason: BUNDLER_AUDIT_DID_NOT_COMPLETE });
    expect(failedNoLock.diagnostics.join("\n")).toContain("Could not find");

    const missingReportExe = await writeExecutable(
      root,
      "bundler-audit-missing-report",
      reportScript(record, "--output", { exitCode: 0 }),
    );
    const missingReport = await runBundlerAudit({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-sec",
      executable: missingReportExe,
      timeoutMs: 1000,
    });
    expect(missingReport).toMatchObject({ status: "failed", reason: BUNDLER_AUDIT_REPORT_MISSING });

    const boom = await writeExecutable(root, "bundler-audit-boom", [
      "#!/bin/sh",
      "printf 'boom PASSWORD=hunter2\\n' >&2",
      "exit 2",
    ]);
    const failed = await runBundlerAudit({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-sec",
      executable: boom,
      timeoutMs: 1000,
    });
    expect(failed).toMatchObject({ status: "failed", reason: BUNDLER_AUDIT_DID_NOT_COMPLETE });
    expect(failed.diagnostics.join("\n")).toContain("PASSWORD=[REDACTED]");
    expect(failed.diagnostics.join("\n")).not.toContain("hunter2");

    const malformedExe = await writeExecutable(
      root,
      "bundler-audit-malformed",
      reportScript(record, "--output", { content: "{not-json" }),
    );
    const malformed = await runBundlerAudit({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-sec",
      executable: malformedExe,
      timeoutMs: 1000,
    });
    expect(malformed).toMatchObject({ status: "failed", reason: BUNDLER_AUDIT_OUTPUT_MALFORMED });

    const before = await repoTree(repo);
    const unsafe = await runBundlerAudit({
      repoRoot: repo,
      stateRoot: path.join(repo, "tmp/bundler-audit"),
      analyzedRevision: "rev-sec",
      executable: malformedExe,
      timeoutMs: 1000,
    });
    expect(unsafe).toMatchObject({ status: "failed", reason: BUNDLER_AUDIT_STATE_ROOT_INSIDE_REPO });
    expect(await repoTree(repo)).toEqual(before);
    expect(await readdir(stateRoot)).toEqual([]);
  });
});
