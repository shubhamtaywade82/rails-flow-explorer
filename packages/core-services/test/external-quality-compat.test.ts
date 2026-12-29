import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runBrakeman } from "../src/externalQuality/brakeman.js";
import { runBundlerAudit } from "../src/externalQuality/bundlerAudit.js";
import { runRuboCop } from "../src/externalQuality/rubocop.js";

const scratch: string[] = [];

function toolAvailable(command: string): boolean {
  try {
    execFileSync("sh", ["-c", `command -v ${command}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function bundlerAuditDatabaseAvailable(): boolean {
  const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  return existsSync(path.join(dataHome, "ruby-advisory-db"));
}

const RUBOCOP_AVAILABLE = toolAvailable("rubocop");
const BRAKEMAN_AVAILABLE = toolAvailable("brakeman");
const BUNDLER_AUDIT_AVAILABLE = toolAvailable("bundler-audit") && bundlerAuditDatabaseAvailable();

async function workspace(): Promise<{ root: string; repo: string; state: string }> {
  const root = await mkdtemp(path.join(os.tmpdir(), "rfe-ext-compat-"));
  scratch.push(root);
  const repo = path.join(root, "repo");
  await mkdir(repo, { recursive: true });
  return { root, repo, state: path.join(root, "state") };
}

async function entries(dir: string): Promise<string[]> {
  return (await readdir(dir, { recursive: true })).map(String).sort();
}

function readmeUrl(name: string): URL {
  return new URL(`../../../${name}`, import.meta.url);
}

afterEach(async () => {
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("external quality real-tool compatibility", () => {
  it.skipIf(!RUBOCOP_AVAILABLE)("runs real RuboCop with no repository writes", async () => {
    const { repo, state } = await workspace();
    await mkdir(path.join(repo, "app/models"), { recursive: true });
    await writeFile(
      path.join(repo, "app/models/user.rb"),
      "class User\n  def call\n    unused = 1\n    :ok\n  end\nend\n",
    );
    const before = await entries(repo);

    const report = await runRuboCop({
      repoRoot: repo,
      stateRoot: state,
      analyzedRevision: "compat-revision",
      executable: "rubocop",
      timeoutMs: 120_000,
      excludedPaths: [],
    });

    expect(report.status).toBe("ok");
    expect(report.version).toMatch(/^\d+\.\d+/);
    expect(report.analyzedRevision).toBe("compat-revision");
    expect(report.findings.map((finding) => finding.rule)).toContain("rubocop_lint_useless_assignment");
    expect(report.summary.total).toBe(report.findings.length);
    expect(report.findings.every((finding) =>
      !path.isAbsolute(finding.file) && !finding.file.startsWith(".."))).toBe(true);
    expect(JSON.stringify(report)).not.toContain(repo);
    expect(await entries(repo)).toEqual(before);
    expect(await readdir(state)).toEqual([]);
  }, 30_000);

  it.skipIf(!BRAKEMAN_AVAILABLE)("runs real Brakeman with no repository writes", async () => {
    const { repo, state } = await workspace();
    await mkdir(path.join(repo, "app/controllers"), { recursive: true });
    await mkdir(path.join(repo, "config"), { recursive: true });
    await writeFile(
      path.join(repo, "config/routes.rb"),
      'Rails.application.routes.draw do\n  get "/users/:id" => "users#show"\nend\n',
    );
    await writeFile(
      path.join(repo, "app/controllers/users_controller.rb"),
      "class UsersController < ApplicationController\n  def show\n    redirect_to params[:url]\n    User.where(\"name = '#{params[:name]}'\")\n  end\nend\n",
    );
    const before = await entries(repo);

    const report = await runBrakeman({
      repoRoot: repo,
      stateRoot: state,
      analyzedRevision: "compat-revision",
      executable: "brakeman",
      timeoutMs: 120_000,
      excludedPaths: [],
    });

    expect(report.status).toBe("ok");
    expect(report.version).toMatch(/^\d+\.\d+/);
    expect(report.analyzedRevision).toBe("compat-revision");
    expect(report.findings.length).toBeGreaterThan(0);
    expect(report.findings.every((finding) => finding.rule.startsWith("brakeman_"))).toBe(true);
    expect(report.findings.map((finding) => finding.rule)).toContain("brakeman_redirect");
    expect(report.summary.total).toBe(report.findings.length);
    expect(report.findings.every((finding) =>
      !path.isAbsolute(finding.file) && !finding.file.startsWith(".."))).toBe(true);
    expect(JSON.stringify(report)).not.toContain(repo);
    expect(await entries(repo)).toEqual(before);
    expect(await readdir(state)).toEqual([]);
  }, 30_000);

  it.skipIf(!BUNDLER_AUDIT_AVAILABLE)("runs real bundler-audit with no repository writes", async () => {
    const { repo, state } = await workspace();
    await writeFile(path.join(repo, "Gemfile"), 'source "https://rubygems.org"\ngem "rack"\n');
    await writeFile(
      path.join(repo, "Gemfile.lock"),
      "GEM\n  remote: https://rubygems.org/\n  specs:\n    rack (2.0.1)\n\nPLATFORMS\n  ruby\n\nDEPENDENCIES\n  rack\n\nBUNDLED WITH\n   2.4.0\n",
    );
    const before = await entries(repo);

    const report = await runBundlerAudit({
      repoRoot: repo,
      stateRoot: state,
      analyzedRevision: "compat-revision",
      executable: "bundler-audit",
      timeoutMs: 120_000,
      excludedPaths: [],
    });

    expect(report.status).toBe("ok");
    expect(report.version).toMatch(/^\d+\.\d+/);
    expect(report.analyzedRevision).toBe("compat-revision");
    expect(report.findings.map((finding) => finding.rule)).toContain("bundler_audit_cve_2018_16471");
    expect(report.findings.every((finding) => finding.file === "Gemfile.lock")).toBe(true);
    expect(report.summary.total).toBe(report.findings.length);
    expect(JSON.stringify(report)).not.toContain("ruby-advisory-db");
    expect(JSON.stringify(report)).not.toContain(repo);
    expect(await entries(repo)).toEqual(before);
    expect(await readdir(state)).toEqual([]);
  }, 30_000);
});

describe("external quality documentation contract", () => {
  it("documents installation, configuration, env vars, compatibility, limits, read-only guarantees and CI usage", async () => {
    const readme = await readFile(readmeUrl("README.md"), "utf8");
    const sectionStart = readme.indexOf("### Optional RuboCop, Brakeman and bundler-audit providers");
    expect(sectionStart).toBeGreaterThan(-1);
    const section = readme.slice(sectionStart);

    for (const snippet of [
      "gem install --user-install --no-document rubocop brakeman bundler-audit",
      "bundler-audit --update",
      "1.93.0",
      "8.1.1",
      "0.9.3",
      "rubocop_enabled: true",
      "rubocop_required: false",
      "rubocop_timeout_ms: 120000",
      "rubocop_path: rubocop",
      "brakeman_enabled: true",
      "brakeman_required: false",
      "brakeman_timeout_ms: 120000",
      "brakeman_path: brakeman",
      "bundler_audit_enabled: true",
      "bundler_audit_required: false",
      "bundler_audit_timeout_ms: 120000",
      "bundler_audit_path: bundler-audit",
      "RFE_RUBOCOP_ENABLED",
      "RFE_RUBOCOP_REQUIRED",
      "RFE_RUBOCOP_TIMEOUT_MS",
      "RFE_RUBOCOP_PATH",
      "RFE_BRAKEMAN_ENABLED",
      "RFE_BRAKEMAN_REQUIRED",
      "RFE_BRAKEMAN_TIMEOUT_MS",
      "RFE_BRAKEMAN_PATH",
      "RFE_BUNDLER_AUDIT_ENABLED",
      "RFE_BUNDLER_AUDIT_REQUIRED",
      "RFE_BUNDLER_AUDIT_TIMEOUT_MS",
      "RFE_BUNDLER_AUDIT_PATH",
      "rubocop_<cop>",
      "brakeman_<check>",
      "bundler_audit_<advisory>",
      "rubocop_unavailable",
      "brakeman_failed",
      "bundler_audit_unavailable",
      "rfe_external_quality_report",
      "externalQuality",
      "SARIF",
      "skip honestly",
      "never writes to the analyzed repository",
      "scratch directories",
      "auto-correct",
      "advisory database",
      "external-tools",
      "external-quality-compat.test.ts",
    ]) {
      expect(section, `README is missing ${snippet}`).toContain(snippet);
    }
    expect(readme).toContain("| `rfe_external_quality_report` | yes |");
  });

  it("installs optional tools in CI and documents GitHub Action support", async () => {
    const ci = await readFile(readmeUrl(".github/workflows/ci.yml"), "utf8");
    expect(ci).toContain("gem install --user-install --no-document yard rubocop brakeman bundler-audit");
    expect(ci).toContain("bundler-audit --update");
    expect(ci).toContain("pnpm test");

    const action = await readFile(readmeUrl("action.yml"), "utf8");
    expect(action).toContain("external-tools:");
    expect(action).toContain("gem install --user-install --no-document");
    expect(action).toContain("rubocop|brakeman|bundler-audit");
    expect(action).toContain("GITHUB_PATH");
    expect(action).toContain("bundler-audit --update");
  });

  it("documents opt-in external providers and honest statuses in the agent rules", async () => {
    const rules = await readFile(readmeUrl("docs/agents/rfe-rails-quality-rules.md"), "utf8");
    expect(rules).toContain("rfe_external_quality_report");
    expect(rules).toContain("RuboCop");
    expect(rules).toContain("Brakeman");
    expect(rules).toContain("bundler-audit");
    expect(rules).toContain("unavailable");
    expect(rules).toContain("disabled");
  });
});
