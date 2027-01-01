import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runTests } from "../src/railsChecks/tests.js";

const scratch: string[] = [];
afterEach(async () => {
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function toolAvailable(command: string): boolean {
  try {
    execFileSync("sh", ["-c", `command -v ${command}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const RSpec_AVAILABLE = toolAvailable("rspec");
const MINITEST_AVAILABLE = true;

describe("rails checks real-tool compatibility", () => {
  it.skipIf(!RSpec_AVAILABLE)("runs real RSpec through the test runner", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rfe-rails-rspec-compat-"));
    scratch.push(root);
    const repo = path.join(root, "repo");
    await mkdir(path.join(repo, "spec"), { recursive: true });
    await writeFile(path.join(repo, "spec/foo_spec.rb"), "RSpec.describe 'Foo' do\n  it 'passes' do\n    expect(1).to eq(1)\n  end\nend\n");
    const report = await runTests({
      repoRoot: repo,
      stateRoot: path.join(root, "state"),
      analyzedRevision: "compat-revision",
      enabled: true,
      required: false,
      runner: "auto",
      executable: "",
      timeoutMs: 120000,
      excludedPaths: [],
    });
    expect(report.status).toBe("ok");
    expect(report.runner).toBe("rspec");
    expect(report.findings).toHaveLength(0);
    expect((report.summary.details as { examples?: number })?.examples).toBe(1);
  }, 30000);

  it.skipIf(!MINITEST_AVAILABLE)("runs real Minitest through the test runner", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rfe-rails-minitest-compat-"));
    scratch.push(root);
    const repo = path.join(root, "repo");
    await mkdir(path.join(repo, "test"), { recursive: true });
    await writeFile(path.join(repo, "test/foo_test.rb"), "require 'minitest/autorun'\nclass FooTest < Minitest::Test\n  def test_passes\n    assert_equal 1, 1\n  end\nend\n");
    const report = await runTests({
      repoRoot: repo,
      stateRoot: path.join(root, "state"),
      analyzedRevision: "compat-revision",
      enabled: true,
      required: false,
      runner: "auto",
      executable: "",
      timeoutMs: 120000,
      excludedPaths: [],
    });
    expect(report.status).toBe("ok");
    expect(report.runner).toBe("minitest");
    expect(report.findings).toHaveLength(0);
  }, 30000);
});

describe("rails checks documentation contract", () => {
  it("documents config, env, runner, coverage, migrations, zeitwerk and MCP usage", async () => {
    const readme = await readFile(path.resolve(process.cwd(), "../../README.md"), "utf8");
    const sectionStart = readme.indexOf("### Optional test, coverage and Rails checks");
    expect(sectionStart).toBeGreaterThan(-1);
    const section = readme.slice(sectionStart);
    for (const snippet of [
      "tests_enabled: true",
      "tests_required: false",
      "tests_timeout_ms: 300000",
      "tests_runner: auto",
      "tests_path: \"\"",
      "coverage_enabled: true",
      "coverage_required: false",
      "coverage_path: coverage/.resultset.json",
      "coverage_min_percent: 80",
      "zeitwerk_enabled: true",
      "zeitwerk_required: false",
      "zeitwerk_timeout_ms: 120000",
      "zeitwerk_path: bin/rails",
      "migrations_enabled: true",
      "packwerk_enabled: true",
      "packwerk_required: false",
      "packwerk_timeout_ms: 120000",
      "packwerk_path: \"\"",
      "RFE_TESTS_ENABLED",
      "RFE_TESTS_REQUIRED",
      "RFE_TESTS_TIMEOUT_MS",
      "RFE_TESTS_RUNNER",
      "RFE_TESTS_PATH",
      "RFE_COVERAGE_ENABLED",
      "RFE_COVERAGE_REQUIRED",
      "RFE_COVERAGE_PATH",
      "RFE_COVERAGE_MIN_PERCENT",
      "RFE_ZEITWERK_ENABLED",
      "RFE_ZEITWERK_REQUIRED",
      "RFE_ZEITWERK_TIMEOUT_MS",
      "RFE_ZEITWERK_PATH",
      "RFE_MIGRATIONS_ENABLED",
      "RFE_PACKWERK_ENABLED",
      "RFE_PACKWERK_REQUIRED",
      "RFE_PACKWERK_TIMEOUT_MS",
      "RFE_PACKWERK_PATH",
      "rails_test_failed",
      "rails_coverage_below_threshold",
      "rails_pending_migration",
      "rails_invalid_migration_filename",
      "rails_duplicate_migration_version",
      "rails_zeitwerk_failed",
      "rails_packwerk_validation_failed",
      "rfe_rails_checks_report",
      "SimpleCov",
      "coverage/.resultset.json",
      "bin/rails",
    ]) {
      expect(section, `README is missing ${snippet}`).toContain(snippet);
    }
  });

  it("documents the tool in the MCP server README", async () => {
    const readme = await readFile(path.resolve(process.cwd(), "../../packages/mcp-server/README.md"), "utf8");
    expect(readme).toContain("rfe_rails_checks_report");
  });

  it("documents the tool in agent rules", async () => {
    const rules = await readFile(path.resolve(process.cwd(), "../../docs/agents/rfe-rails-quality-rules.md"), "utf8");
    expect(rules).toContain("rfe_rails_checks_report");
  });
});
