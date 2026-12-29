import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RUBYCRITIC_DID_NOT_COMPLETE,
  RUBYCRITIC_NOT_RUNNABLE,
  RUBYCRITIC_OUTPUT_MALFORMED,
  RUBYCRITIC_REPORT_MISSING,
  RUBYCRITIC_STATE_ROOT_INSIDE_REPO,
  RUBYCRITIC_TIMED_OUT,
  runRubyCritic,
  sanitizeRubyCriticDiagnostics,
  type RubyCriticAnalysisOk,
} from "../src/rubyCritic/index.js";

const scratch: string[] = [];

async function scratchDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

async function fakeRepo(): Promise<{ root: string; repo: string; stateRoot: string; record: string }> {
  const root = await scratchDir("rfe-rubycritic-");
  const repo = path.join(root, "repo");
  await mkdir(path.join(repo, "app/models"), { recursive: true });
  await writeFile(path.join(repo, "app/models/order.rb"), "class Order\n  def total\n    1\n  end\nend\n");
  return { root, repo, stateRoot: path.join(root, "state"), record: path.join(root, "record") };
}

function fixtureJson(repo: string): string {
  return JSON.stringify({
    metadata: { rubycritic: { version: "5.0.0" } },
    score: 76.25,
    analysed_modules: [
      {
        name: "Order",
        path: path.join(repo, "app/models/order.rb"),
        smells: [
          {
            type: "HighComplexity",
            context: "Order#total",
            message: "has a flog score of 31",
            cost: 0,
            score: 31,
            status: "new",
            locations: [{ path: path.join(repo, "app/models/order.rb"), line: 2 }],
          },
        ],
        churn: 2,
        committed_at: "2026-12-29 08:30:00 +0530",
        complexity: 31,
        duplication: 0,
        methods_count: 1,
        cost: 1.24,
        rating: "B",
      },
    ],
  });
}

async function writeExecutable(root: string, name: string, lines: string[]): Promise<string> {
  const file = path.join(root, name);
  await writeFile(file, `${lines.join("\n")}\n`, { mode: 0o755 });
  return file;
}

function reportScript(record: string, reportDirPayload: { fixture?: string; content?: string }): string[] {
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
    '  if [ "$prev" = "--path" ]; then out="$arg"; fi',
    '  prev="$arg"',
    "done",
    'mkdir -p "$out"',
  ];
  if (reportDirPayload.fixture) {
    lines.push(`cp '${reportDirPayload.fixture}' "$out/report.json"`);
  }
  if (reportDirPayload.content !== undefined) {
    lines.push(`printf '%s' '${reportDirPayload.content}' > "$out/report.json"`);
  }
  return lines;
}

async function repoTree(repo: string): Promise<string[]> {
  return (await readdir(repo, { recursive: true })).map(String).sort();
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("runRubyCritic invocation contract (fake executable, no RubyCritic gem required)", () => {
  it("runs with --no-browser, argument arrays, external cwd/report, sanitized env and no repo writes", async () => {
    const { root, repo, stateRoot, record } = await fakeRepo();
    const fixture = path.join(root, "fixture.json");
    await writeFile(fixture, fixtureJson(repo));
    const executable = await writeExecutable(root, "rubycritic", reportScript(record, { fixture }));
    const before = await repoTree(repo);
    vi.stubEnv("RFE_TEST_SECRET", "do-not-forward");
    vi.stubEnv("RUBYOPT", "-rnot-allowed");

    const result = await runRubyCritic({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-abc",
      executable,
      timeoutMs: 5000,
      excludedPaths: ["vendor/"],
    });

    expect(result.status).toBe("ok");
    const ok = result as RubyCriticAnalysisOk;
    expect(ok.version).toBe("5.0.0");
    expect(ok.analyzedRevision).toBe("rev-abc");
    expect(ok.files[0]?.path).toBe("app/models/order.rb");
    expect(ok.smells[0]?.rule).toBe("rubycritic_flog_high_complexity");

    const argv = (await readFile(path.join(record, "argv"), "utf8")).trim().split("\n");
    expect(argv.slice(0, 4)).toEqual(["--no-browser", "--format", "json", "--path"]);
    const reportDir = argv[4] ?? "";
    expect(reportDir.startsWith(stateRoot + path.sep)).toBe(true);
    expect(reportDir.startsWith(repo)).toBe(false);
    const targets = argv.slice(5);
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

  it("reports unavailable when the configured executable does not exist and cleans scratch", async () => {
    const { repo, stateRoot, root } = await fakeRepo();
    const result = await runRubyCritic({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-abc",
      executable: path.join(root, "missing-rubycritic"),
      timeoutMs: 1000,
    });
    expect(result).toMatchObject({
      status: "unavailable",
      reason: RUBYCRITIC_NOT_RUNNABLE,
      analyzedRevision: "rev-abc",
    });
    expect(await readdir(stateRoot)).toEqual([]);
  });

  it("reports failed with redacted diagnostics on non-zero exit", async () => {
    const { repo, stateRoot, root } = await fakeRepo();
    const executable = await writeExecutable(root, "rubycritic", [
      "#!/bin/sh",
      "printf 'console failed\\nAPI_KEY=super-secret-token\\n' >&2",
      "exit 7",
    ]);
    const result = await runRubyCritic({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-abc",
      executable,
      timeoutMs: 1000,
    });
    expect(result).toMatchObject({ status: "failed", reason: RUBYCRITIC_DID_NOT_COMPLETE });
    const diagnostics = result.diagnostics.join("\n");
    expect(diagnostics).toContain("console failed");
    expect(diagnostics).toContain("API_KEY=[REDACTED]");
    expect(diagnostics).not.toContain("super-secret-token");
    expect(await readdir(stateRoot)).toEqual([]);
  });

  it("reports failed on timeout and cleans scratch", async () => {
    const { repo, stateRoot, root } = await fakeRepo();
    const executable = await writeExecutable(root, "rubycritic", ["#!/bin/sh", "exec sleep 5"]);
    const result = await runRubyCritic({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-abc",
      executable,
      timeoutMs: 100,
    });
    expect(result).toMatchObject({ status: "failed", reason: RUBYCRITIC_TIMED_OUT });
    expect(await readdir(stateRoot)).toEqual([]);
  });

  it("reports failed when the report is malformed or missing", async () => {
    const { root, repo, stateRoot, record } = await fakeRepo();
    const malformed = await writeExecutable(
      root,
      "rubycritic-malformed",
      reportScript(record, { content: "{not-json" }),
    );
    const malformedResult = await runRubyCritic({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-abc",
      executable: malformed,
      timeoutMs: 1000,
    });
    expect(malformedResult).toMatchObject({ status: "failed", reason: RUBYCRITIC_OUTPUT_MALFORMED });
    expect(await readdir(stateRoot)).toEqual([]);

    const missing = await writeExecutable(
      root,
      "rubycritic-missing-report",
      reportScript(record, {}),
    );
    const missingResult = await runRubyCritic({
      repoRoot: repo,
      stateRoot,
      analyzedRevision: "rev-abc",
      executable: missing,
      timeoutMs: 1000,
    });
    expect(missingResult).toMatchObject({ status: "failed", reason: RUBYCRITIC_REPORT_MISSING });
    expect(await readdir(stateRoot)).toEqual([]);
  });

  it("refuses a state root inside the analyzed repository", async () => {
    const { root, repo, record } = await fakeRepo();
    const executable = await writeExecutable(root, "rubycritic", reportScript(record, {}));
    const before = await repoTree(repo);
    const result = await runRubyCritic({
      repoRoot: repo,
      stateRoot: path.join(repo, "tmp/rubycritic"),
      analyzedRevision: "rev-abc",
      executable,
      timeoutMs: 1000,
    });
    expect(result).toMatchObject({ status: "failed", reason: RUBYCRITIC_STATE_ROOT_INSIDE_REPO });
    expect(await repoTree(repo)).toEqual(before);
  });
});

describe("sanitizeRubyCriticDiagnostics", () => {
  it("bounds output and redacts secret-looking assignments and control characters", () => {
    const lines = sanitizeRubyCriticDiagnostics(
      `progress\u001b[31m ok\nPASSWORD=hunter2\nTOKEN=abc123\n${"x".repeat(5000)}`,
    );
    expect(lines.join("\n")).not.toContain("hunter2");
    expect(lines.join("\n")).not.toContain("abc123");
    expect(lines.join("\n")).toContain("PASSWORD=[REDACTED]");
    expect(lines.join("\n")).not.toContain("\u001b");
    expect(lines.join("").length).toBeLessThan(5000);
  });
});
