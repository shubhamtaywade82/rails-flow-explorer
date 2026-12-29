import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RUBOCOP_DID_NOT_COMPLETE,
  RUBOCOP_NOT_RUNNABLE,
  RUBOCOP_OUTPUT_MALFORMED,
  RUBOCOP_REPORT_MISSING,
  RUBOCOP_STATE_ROOT_INSIDE_REPO,
  RUBOCOP_TARGET_OUTSIDE_REPO,
  RUBOCOP_TIMED_OUT,
  normalizeRuboCopReport,
  parseRuboCopJson,
  runRuboCop,
  sanitizeExternalDiagnostics,
} from "../src/externalQuality/index.js";

const REPO_ROOT = "/repo/shop";
const scratch: string[] = [];

async function scratchDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

function offense(
  copName: string,
  severity: string,
  message: string,
  line = 1,
): Record<string, unknown> {
  return {
    severity,
    message,
    cop_name: copName,
    corrected: false,
    correctable: false,
    location: {
      start_line: line,
      start_column: 1,
      last_line: line,
      last_column: 10,
      length: 10,
      line,
      column: 1,
    },
  };
}

function rawRuboCop(repoRoot = REPO_ROOT): Record<string, unknown> {
  return {
    metadata: {
      rubocop_version: "1.93.0",
      ruby_engine: "ruby",
      ruby_version: "4.0.6",
      ruby_patchlevel: "0",
      ruby_platform: "x86_64-linux",
    },
    files: [
      {
        path: `${repoRoot}/app/models/user.rb`,
        offenses: [
          offense("Lint/Syntax", "fatal", "unexpected token", 4),
          offense("Style/Documentation", "convention", "Missing top-level documentation comment for `class User`.", 1),
          offense("Metrics/MethodLength", "error", "Method has too many lines. [40/10]", 7),
          offense("Layout/LineLength", "warning", "Line is too long. [120/100]", 12),
        ],
      },
    ],
    summary: {
      offense_count: 4,
      target_file_count: 1,
      inspected_file_count: 9,
    },
  };
}

function normalizeOptions(overrides: Record<string, unknown> = {}) {
  return {
    repoRoot: REPO_ROOT,
    analyzedRevision: "rev-abc",
    generatedAt: "2026-12-29T14:00:00.000Z",
    ...overrides,
  };
}

async function fakeRepo(): Promise<{ root: string; repo: string; stateRoot: string; record: string }> {
  const root = await scratchDir("rfe-external-rubocop-");
  const repo = path.join(root, "repo");
  await mkdir(path.join(repo, "app/models"), { recursive: true });
  await writeFile(path.join(repo, "app/models/user.rb"), "class User\nend\n");
  return { root, repo, stateRoot: path.join(root, "state"), record: path.join(root, "record") };
}

async function writeExecutable(root: string, name: string, lines: string[]): Promise<string> {
  const file = path.join(root, name);
  await writeFile(file, `${lines.join("\n")}\n`, { mode: 0o755 });
  return file;
}

function reportScript(
  record: string,
  payload: { fixture?: string; content?: string; exitCode?: number },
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
    "out=''",
    "prev=''",
    'for arg in "$@"; do',
    '  if [ "$prev" = "--out" ]; then out="$arg"; fi',
    '  prev="$arg"',
    "done",
  ];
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

describe("normalizeRuboCopReport", () => {
  it("normalizes offenses into repo-relative findings with stable rules, severities, fingerprints and summary", () => {
    const report = normalizeRuboCopReport(rawRuboCop(), normalizeOptions());
    expect(report).toMatchObject({
      tool: "rubocop",
      status: "ok",
      version: "1.93.0",
      analyzedRevision: "rev-abc",
      generatedAt: "2026-12-29T14:00:00.000Z",
    });
    expect(report.findings).toHaveLength(4);
    expect(report.findings.map((finding) => finding.rule)).toEqual([
      "rubocop_style_documentation",
      "rubocop_lint_syntax",
      "rubocop_metrics_method_length",
      "rubocop_layout_line_length",
    ]);
    expect(report.findings.map((finding) => finding.severity)).toEqual([
      "warning",
      "error",
      "error",
      "warning",
    ]);
    expect(report.findings[0]).toMatchObject({
      tool: "rubocop",
      file: "app/models/user.rb",
      line: 1,
      message: "Missing top-level documentation comment for `class User`.",
      metadata: {
        copName: "Style/Documentation",
        originalSeverity: "convention",
      },
    });
    for (const finding of report.findings) {
      expect(finding.fingerprint).toMatch(/^[a-f0-9]{16}$/);
    }
    expect(report.summary).toEqual({
      total: 4,
      errors: 2,
      warnings: 2,
      details: { inspectedFiles: 9 },
    });
    expect(report.diagnostics).toEqual([]);
  });

  it("normalizes relative and Windows paths, drops paths outside the repo and excluded files", () => {
    const raw = {
      metadata: { rubocop_version: "1.93.0" },
      files: [
        {
          path: "./app/models/user.rb",
          offenses: [offense("Style/Documentation", "convention", "Missing docs", 1)],
        },
        {
          path: "app\\services\\billing.rb",
          offenses: [offense("Style/Documentation", "convention", "Missing docs", 2)],
        },
        {
          path: `${REPO_ROOT}/vendor/bundle/legacy.rb`,
          offenses: [offense("Style/Documentation", "convention", "Missing docs", 1)],
        },
        {
          path: "/somewhere/else/evil.rb",
          offenses: [offense("Style/Documentation", "convention", "Missing docs", 1)],
        },
        {
          path: "../escaped/rogue.rb",
          offenses: [offense("Style/Documentation", "convention", "Missing docs", 1)],
        },
      ],
    };
    const report = normalizeRuboCopReport(
      raw,
      normalizeOptions({ excludedPaths: ["vendor/"] }),
    );
    expect(report.status).toBe("ok");
    expect(report.findings.map((finding) => finding.file)).toEqual([
      "app/models/user.rb",
      "app/services/billing.rb",
    ]);
    expect(report.summary).toMatchObject({ total: 2, errors: 0, warnings: 2 });
  });

  it("keeps duplicate offenses distinct by occurrence while making fingerprints line-independent", () => {
    const first = normalizeRuboCopReport(
      {
        metadata: { rubocop_version: "1.93.0" },
        files: [
          {
            path: `${REPO_ROOT}/app/models/user.rb`,
            offenses: [
              offense("Style/IfUnlessModifier", "convention", "Favor modifier if usage.", 3),
              offense("Style/IfUnlessModifier", "convention", "Favor modifier if usage.", 8),
              offense("Style/IfUnlessModifier", "convention", "Favor modifier if usage.", 8),
              offense("Style/Documentation", "convention", "Missing docs", 1),
            ],
          },
        ],
      },
      normalizeOptions(),
    );
    expect(first.status).toBe("ok");
    expect(first.findings).toHaveLength(3);
    expect(first.summary.total).toBe(3);
    const fingerprints = first.findings.map((finding) => finding.fingerprint);
    expect(new Set(fingerprints).size).toBe(3);

    const moved = normalizeRuboCopReport(
      {
        metadata: { rubocop_version: "1.93.0" },
        files: [
          {
            path: `${REPO_ROOT}/app/models/user.rb`,
            offenses: [
              offense("Style/IfUnlessModifier", "convention", "Favor modifier if usage.", 30),
              offense("Style/Documentation", "convention", "Missing docs", 2),
              offense("Style/IfUnlessModifier", "convention", "Favor modifier if usage.", 40),
            ],
          },
        ],
      },
      normalizeOptions(),
    );
    expect(moved.status).toBe("ok");
    expect(moved.findings.map((finding) => finding.fingerprint)).toEqual(
      first.findings.map((finding) => finding.fingerprint),
    );
  });

  it("fails cleanly on malformed JSON or unexpected report shapes", () => {
    const malformedJson = parseRuboCopJson("{not-json", normalizeOptions());
    expect(malformedJson).toMatchObject({
      tool: "rubocop",
      status: "failed",
      reason: RUBOCOP_OUTPUT_MALFORMED,
      findings: [],
      summary: { total: 0, errors: 0, warnings: 0 },
    });
    expect(malformedJson.diagnostics.join("\n")).toContain("invalid JSON");

    const missingMetadata = normalizeRuboCopReport({ files: [] }, normalizeOptions());
    expect(missingMetadata).toMatchObject({ status: "failed", reason: RUBOCOP_OUTPUT_MALFORMED });
    expect(missingMetadata.diagnostics.length).toBeGreaterThan(0);

    const badOffense = normalizeRuboCopReport(
      {
        metadata: { rubocop_version: "1.93.0" },
        files: [
          {
            path: `${REPO_ROOT}/app/models/user.rb`,
            offenses: [{ severity: "convention", message: "x" }],
          },
        ],
      },
      normalizeOptions(),
    );
    expect(badOffense).toMatchObject({ status: "failed", reason: RUBOCOP_OUTPUT_MALFORMED });

    const badSeverity = normalizeRuboCopReport(
      {
        metadata: { rubocop_version: "1.93.0" },
        files: [
          {
            path: `${REPO_ROOT}/app/models/user.rb`,
            offenses: [offense("Style/Documentation", "loud", "Missing docs", 1)],
          },
        ],
      },
      normalizeOptions(),
    );
    expect(badSeverity).toMatchObject({ status: "failed", reason: RUBOCOP_OUTPUT_MALFORMED });
  });
});

describe("runRuboCop invocation contract (fake executable, no RuboCop gem required)", () => {
  it("runs with the JSON contract, external cwd/report, sanitized env, exit code 1 and no repo writes", async () => {
    const { root, repo, stateRoot, record } = await fakeRepo();
    const fixture = path.join(root, "rubocop.json");
    await writeFile(fixture, JSON.stringify(rawRuboCop(repo)));
    const executable = await writeExecutable(
      root,
      "rubocop",
      reportScript(record, { fixture, exitCode: 1 }),
    );
    const before = await repoTree(repo);
    vi.stubEnv("RFE_TEST_SECRET", "do-not-forward");
    vi.stubEnv("RUBYOPT", "-rnot-allowed");

    const result = await runRuboCop({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-abc",
      executable,
      timeoutMs: 5000,
      excludedPaths: ["vendor/"],
      generatedAt: "2026-12-29T14:00:00.000Z",
    });

    expect(result.status).toBe("ok");
    expect(result.version).toBe("1.93.0");
    expect(result.findings.map((finding) => finding.rule)).toContain("rubocop_style_documentation");
    expect(result.findings[0]?.file).toBe("app/models/user.rb");

    const argv = (await readFile(path.join(record, "argv"), "utf8")).trim().split("\n");
    expect(argv.slice(0, 8)).toEqual([
      "--no-server",
      "--cache",
      "false",
      "--format",
      "json",
      "--out",
      argv[6],
      "--force-exclusion",
    ]);
    const reportPath = argv[6] ?? "";
    expect(reportPath.startsWith(stateRoot + path.sep)).toBe(true);
    expect(reportPath.startsWith(repo)).toBe(false);
    const targets = argv.slice(8);
    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) {
      expect(path.isAbsolute(target)).toBe(true);
      expect(target.startsWith(await realpath(repo))).toBe(true);
    }
    const cwd = (await readFile(path.join(record, "cwd"), "utf8")).trim();
    expect(cwd.startsWith(stateRoot + path.sep)).toBe(true);
    expect(cwd.startsWith(repo)).toBe(false);
    expect(await readdir(record)).not.toContain("secret");
    expect(await readdir(record)).not.toContain("rubyopt");
    expect(await repoTree(repo)).toEqual(before);
    expect(await readdir(stateRoot)).toEqual([]);
  });

  it("reports unavailable when the executable does not exist and cleans scratch", async () => {
    const { repo, stateRoot, root } = await fakeRepo();
    const result = await runRuboCop({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-abc",
      executable: path.join(root, "missing-rubocop"),
      timeoutMs: 1000,
    });
    expect(result).toMatchObject({
      status: "unavailable",
      reason: RUBOCOP_NOT_RUNNABLE,
      analyzedRevision: "rev-abc",
    });
    expect(await readdir(stateRoot)).toEqual([]);
  });

  it("reports failed with redacted diagnostics on a non-zero error exit", async () => {
    const { repo, stateRoot, root } = await fakeRepo();
    const executable = await writeExecutable(root, "rubocop", [
      "#!/bin/sh",
      "printf 'rubocop failed\\nAPI_KEY=super-secret-token\\n' >&2",
      "exit 2",
    ]);
    const result = await runRuboCop({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-abc",
      executable,
      timeoutMs: 1000,
    });
    expect(result).toMatchObject({ status: "failed", reason: RUBOCOP_DID_NOT_COMPLETE });
    const diagnostics = result.diagnostics.join("\n");
    expect(diagnostics).toContain("rubocop failed");
    expect(diagnostics).toContain("API_KEY=[REDACTED]");
    expect(diagnostics).not.toContain("super-secret-token");
    expect(await readdir(stateRoot)).toEqual([]);
  });

  it("reports failed on timeout and cleans scratch", async () => {
    const { repo, stateRoot, root } = await fakeRepo();
    const executable = await writeExecutable(root, "rubocop", ["#!/bin/sh", "exec sleep 5"]);
    const result = await runRuboCop({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-abc",
      executable,
      timeoutMs: 100,
    });
    expect(result).toMatchObject({ status: "failed", reason: RUBOCOP_TIMED_OUT });
    expect(await readdir(stateRoot)).toEqual([]);
  });

  it("reports failed when the report is missing or malformed", async () => {
    const { root, repo, stateRoot, record } = await fakeRepo();
    const missing = await writeExecutable(root, "rubocop-missing", reportScript(record, {}));
    const missingResult = await runRuboCop({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-abc",
      executable: missing,
      timeoutMs: 1000,
    });
    expect(missingResult).toMatchObject({ status: "failed", reason: RUBOCOP_REPORT_MISSING });
    expect(await readdir(stateRoot)).toEqual([]);

    const malformed = await writeExecutable(
      root,
      "rubocop-malformed",
      reportScript(record, { content: "{not-json" }),
    );
    const malformedResult = await runRuboCop({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-abc",
      executable: malformed,
      timeoutMs: 1000,
    });
    expect(malformedResult).toMatchObject({ status: "failed", reason: RUBOCOP_OUTPUT_MALFORMED });
    expect(await readdir(stateRoot)).toEqual([]);
  });

  it("refuses a state root inside the analyzed repository and targets outside it", async () => {
    const { root, repo, record } = await fakeRepo();
    const executable = await writeExecutable(root, "rubocop", reportScript(record, {}));
    const before = await repoTree(repo);
    const inside = await runRuboCop({
      repoRoot: repo,
      stateRoot: path.join(repo, "tmp/rubocop"),
      analyzedRevision: "rev-abc",
      executable,
      timeoutMs: 1000,
    });
    expect(inside).toMatchObject({ status: "failed", reason: RUBOCOP_STATE_ROOT_INSIDE_REPO });
    expect(await repoTree(repo)).toEqual(before);

    const escaped = await runRuboCop({
      repoRoot: repo,
      stateRoot: path.join(root, "state-outside"),
      analyzedRevision: "rev-abc",
      executable,
      timeoutMs: 1000,
      targets: ["../outside"],
    });
    expect(escaped).toMatchObject({ status: "failed", reason: RUBOCOP_TARGET_OUTSIDE_REPO });
  });
});

describe("sanitizeExternalDiagnostics", () => {
  it("bounds output and redacts secret-looking assignments, ANSI escapes and control characters", () => {
    const lines = sanitizeExternalDiagnostics(
      `progress\u001b[31m ok\nPASSWORD=hunter2\nTOKEN=abc123\n${"x".repeat(5000)}\n${Array.from(
        { length: 40 },
        (_, index) => `line-${index}`,
      ).join("\n")}`,
    );
    expect(lines.join("\n")).not.toContain("hunter2");
    expect(lines.join("\n")).not.toContain("abc123");
    expect(lines.join("\n")).toContain("PASSWORD=[REDACTED]");
    expect(lines.join("\n")).not.toContain("\u001b");
    expect(lines.join("").length).toBeLessThan(5000);
    expect(lines.length).toBeLessThanOrEqual(20);
  });
});
