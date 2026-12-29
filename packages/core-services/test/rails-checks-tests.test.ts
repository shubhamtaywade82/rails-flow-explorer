import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runTests } from "../src/railsChecks/tests.js";

async function exists(file: string): Promise<boolean> {
  try { await access(file); return true; } catch { return false; }
}

const scratch: string[] = [];
afterEach(async () => {
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function workspace(): Promise<{ root: string; repo: string; state: string }> {
  const root = await mkdtemp(path.join(os.tmpdir(), "rfe-rails-tests-"));
  scratch.push(root);
  const repo = path.join(root, "repo");
  await mkdir(repo, { recursive: true });
  await mkdir(path.join(repo, "spec"), { recursive: true });
  await mkdir(path.join(repo, "test"), { recursive: true });
  await writeFile(path.join(repo, "spec/foo_spec.rb"), "RSpec.describe Foo do; it 'works' do; expect(1).to eq(1); end; end\n");
  await writeFile(path.join(repo, "test/foo_test.rb"), "require 'minitest/autorun'\n");
  return { root, repo, state: path.join(root, "state") };
}

async function writeFakeRspec(file: string, fixture: string, exitCode: number, delayMs = 0): Promise<void> {
  const lines = [
    "#!/bin/sh",
    "out=''",
    "prev=''",
    'for arg in "$@"; do',
    '  if [ "$prev" = "--out" ]; then out="$arg"; fi',
    '  prev="$arg"',
    "done",
    delayMs > 0 ? `sleep ${Math.ceil(delayMs / 1000)}` : "",
    `cp '${fixture}' "$out"`,
    `exit ${exitCode}`,
  ].filter(Boolean);
  await writeFile(file, `${lines.join("\n")}\n`, { mode: 0o755 });
}

async function writeFakeRails(file: string, output: string, exitCode: number, delayMs = 0): Promise<void> {
  const lines = [
    "#!/bin/sh",
    delayMs > 0 ? `sleep ${Math.ceil(delayMs / 1000)}` : "",
    `printf '%s\\n' '${output.replace(/'/g, "'\\''")}'`,
    `exit ${exitCode}`,
  ].filter(Boolean);
  await writeFile(file, `${lines.join("\n")}\n`, { mode: 0o755 });
}

describe("rails checks test runner", () => {
  it("normalizes a passing RSpec JSON report", async () => {
    const { repo, state } = await workspace();
    const fixture = path.join(scratch[scratch.length - 1], "rspec.json");
    await writeFile(fixture, JSON.stringify({
      version: "3.13.2",
      examples: [
        { id: "./spec/foo_spec.rb[1:1]", description: "works", full_description: "Foo works", status: "passed", file_path: "./spec/foo_spec.rb", line_number: 2 },
        { id: "./spec/foo_spec.rb[1:2]", description: "fails", full_description: "Foo fails", status: "failed", file_path: "./spec/foo_spec.rb", line_number: 5, exception: { class: "RSpec::Expectations::ExpectationNotMetError", message: "expected 2 got 1" } },
      ],
      summary: { duration: 0.1, example_count: 2, failure_count: 1, pending_count: 0, errors_outside_of_examples_count: 0 },
    }));
    const fake = path.join(scratch[scratch.length - 1], "rspec");
    await writeFakeRspec(fake, fixture, 1);
    const report = await runTests({
      repoRoot: repo,
      stateRoot: state,
      analyzedRevision: "rev-1",
      enabled: true,
      required: false,
      runner: "rspec",
      executable: fake,
      timeoutMs: 10000,
      excludedPaths: [],
    });
    expect(report.status).toBe("ok");
    expect(report.runner).toBe("rspec");
    expect(report.version).toBe("3.13.2");
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]).toMatchObject({
      rule: "rails_test_failed",
      file: "spec/foo_spec.rb",
      line: 5,
      severity: "error",
    });
    expect(report.summary.details).toMatchObject({ examples: 2, failed: 1, passed: 1 });
    expect(await exists(state)).toBe(true);
    const { readdir } = await import("node:fs/promises");
    expect(await readdir(state)).toEqual([]);
  }, 15000);

  it("reports unavailable when the RSpec executable cannot run", async () => {
    const { repo, state } = await workspace();
    const report = await runTests({
      repoRoot: repo,
      stateRoot: state,
      analyzedRevision: "rev-1",
      enabled: true,
      required: false,
      runner: "rspec",
      executable: path.join(repo, "missing-rspec"),
      timeoutMs: 10000,
      excludedPaths: [],
    });
    expect(report.status).toBe("unavailable");
    expect(report.reason).toContain("not runnable");
  });

  it("reports failed when RSpec times out", async () => {
    const { repo, state } = await workspace();
    const fixture = path.join(scratch[scratch.length - 1], "rspec.json");
    await writeFile(fixture, "{}");
    const fake = path.join(scratch[scratch.length - 1], "rspec-slow");
    await writeFakeRspec(fake, fixture, 0, 2);
    const report = await runTests({
      repoRoot: repo,
      stateRoot: state,
      analyzedRevision: "rev-1",
      enabled: true,
      required: false,
      runner: "rspec",
      executable: fake,
      timeoutMs: 50,
      excludedPaths: [],
    });
    expect(report.status).toBe("failed");
    expect(report.reason).toContain("timed out");
  });

  it("reports failed when RSpec output is malformed", async () => {
    const { repo, state } = await workspace();
    const fixture = path.join(scratch[scratch.length - 1], "bad.json");
    await writeFile(fixture, "{not json");
    const fake = path.join(scratch[scratch.length - 1], "rspec-bad");
    await writeFakeRspec(fake, fixture, 1);
    const report = await runTests({
      repoRoot: repo,
      stateRoot: state,
      analyzedRevision: "rev-1",
      enabled: true,
      required: false,
      runner: "rspec",
      executable: fake,
      timeoutMs: 10000,
      excludedPaths: [],
    });
    expect(report.status).toBe("failed");
    expect(report.reason).toContain("malformed");
  });

  it("normalizes Minitest output", async () => {
    const { repo, state } = await workspace();
    const fake = path.join(scratch[scratch.length - 1], "rails");
    const output = [
      "Run options: --seed 1",
      "",
      "# Running:",
      "",
      ".EF",
      "",
      "Finished in 0.001s, 3000.0 runs/s, 2000.0 assertions/s.",
      "",
      "  1) Error:",
      "FooTest#test_error:",
      "RuntimeError: boom",
      "    test/foo_test.rb:10:in 'FooTest#test_error'",
      "",
      "  2) Failure:",
      "FooTest#test_fail [test/foo_test.rb:7]:",
      "Expected: 2",
      "  Actual: 1",
      "",
      "3 runs, 2 assertions, 1 failures, 1 errors, 0 skips",
    ].join("\n");
    await writeFakeRails(fake, output, 1);
    await mkdir(path.join(repo, "bin"), { recursive: true });
    await (async () => {
      const { rename } = await import("node:fs/promises");
      await rename(fake, path.join(repo, "bin", "rails"));
    })();
    const report = await runTests({
      repoRoot: repo,
      stateRoot: state,
      analyzedRevision: "rev-1",
      enabled: true,
      required: false,
      runner: "minitest",
      executable: "bin/rails",
      timeoutMs: 10000,
      excludedPaths: [],
    });
    expect(report.status).toBe("ok");
    expect(report.runner).toBe("minitest");
    expect(report.findings).toHaveLength(2);
    expect(report.summary.details).toMatchObject({ examples: 3, failed: 1, errors: 1 });
  }, 15000);

  it("returns disabled without spawning when tests are disabled", async () => {
    const { repo, state } = await workspace();
    const marker = path.join(scratch[scratch.length - 1], "marker");
    const fake = path.join(scratch[scratch.length - 1], "rspec-marker");
    await writeFile(fake, `#!/bin/sh\nprintf ran > '${marker}'\nexit 0\n`, { mode: 0o755 });
    const report = await runTests({
      repoRoot: repo,
      stateRoot: state,
      analyzedRevision: "rev-1",
      enabled: false,
      required: false,
      runner: "rspec",
      executable: fake,
      timeoutMs: 10000,
      excludedPaths: [],
    });
    expect(report.status).toBe("disabled");
    expect(await exists(marker)).toBe(false);
  });
});
