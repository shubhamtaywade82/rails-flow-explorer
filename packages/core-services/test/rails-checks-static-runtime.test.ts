import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCoverage } from "../src/railsChecks/coverage.js";
import { runMigrations } from "../src/railsChecks/migrations.js";
import { runZeitwerk } from "../src/railsChecks/zeitwerk.js";

const scratch: string[] = [];
afterEach(async () => {
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("rails checks coverage, migrations and zeitwerk", () => {
  it("parses SimpleCov resultsets and reports files below threshold", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rfe-cov-"));
    scratch.push(root);
    const repo = path.join(root, "repo");
    await mkdir(path.join(repo, "coverage"), { recursive: true });
    await mkdir(path.join(repo, "app/models"), { recursive: true });
    await writeFile(path.join(repo, "app/models/user.rb"), "class User; end\n");
    await writeFile(path.join(repo, "coverage/.resultset.json"), JSON.stringify({
      RSpec: { coverage: { [path.join(repo, "app/models/user.rb")]: { lines: [1, 0, null] } } },
    }));
    const report = await runCoverage({
      repoRoot: repo,
      analyzedRevision: "rev-1",
      enabled: true,
      required: false,
      coveragePath: "coverage/.resultset.json",
      minPercent: 80,
      excludedPaths: [],
    });
    expect(report.status).toBe("ok");
    expect(report.summary.details?.percent).toBe(50);
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]).toMatchObject({ rule: "rails_coverage_below_threshold", file: "app/models/user.rb" });
  });

  it("reports unavailable when the coverage report is missing", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rfe-cov-missing-"));
    scratch.push(root);
    const repo = path.join(root, "repo");
    await mkdir(repo, { recursive: true });
    const report = await runCoverage({
      repoRoot: repo,
      analyzedRevision: "rev-1",
      enabled: true,
      required: false,
      coveragePath: "coverage/.resultset.json",
      minPercent: 80,
      excludedPaths: [],
    });
    expect(report.status).toBe("unavailable");
  });

  it("detects pending, invalid and duplicate migrations", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rfe-mig-"));
    scratch.push(root);
    const repo = path.join(root, "repo");
    await mkdir(path.join(repo, "db/migrate"), { recursive: true });
    await writeFile(path.join(repo, "db/migrate/20240101000000_create_users.rb"), "");
    await writeFile(path.join(repo, "db/migrate/20240202000000_add_posts.rb"), "");
    await writeFile(path.join(repo, "db/migrate/20240202000000_duplicate.rb"), "");
    await writeFile(path.join(repo, "db/migrate/badname.rb"), "");
    await writeFile(path.join(repo, "db/schema.rb"), "ActiveRecord::Schema[7.1].define(version: 2024_01_01_000000) do\nend\n");
    const report = await runMigrations({
      repoRoot: repo,
      analyzedRevision: "rev-1",
      enabled: true,
    });
    const rules = report.findings.map((finding) => finding.rule);
    expect(rules).toContain("rails_pending_migration");
    expect(rules).toContain("rails_duplicate_migration_version");
    expect(rules).toContain("rails_invalid_migration_filename");
    expect(report.summary.details?.schemaVersion).toBe("20240101000000");
  });

  it("runs Zeitwerk and reports non-zero output as a finding", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rfe-zeit-"));
    scratch.push(root);
    const repo = path.join(root, "repo");
    await mkdir(path.join(repo, "bin"), { recursive: true });
    await writeFile(path.join(repo, "bin/rails"), "#!/bin/sh\nprintf 'uninitialized constant Foo\\n' >&2\nexit 1\n", { mode: 0o755 });
    const report = await runZeitwerk({
      repoRoot: repo,
      stateRoot: path.join(root, "state"),
      analyzedRevision: "rev-1",
      enabled: true,
      required: false,
      executable: "bin/rails",
      timeoutMs: 10000,
    });
    expect(report.status).toBe("ok");
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]).toMatchObject({ rule: "rails_zeitwerk_failed" });
    expect(report.diagnostics.join("\n")).toContain("uninitialized constant");
  });

  it("reports unavailable when Zeitwerk executable is missing", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rfe-zeit-missing-"));
    scratch.push(root);
    const repo = path.join(root, "repo");
    await mkdir(repo, { recursive: true });
    const report = await runZeitwerk({
      repoRoot: repo,
      stateRoot: path.join(root, "state"),
      analyzedRevision: "rev-1",
      enabled: true,
      required: false,
      executable: "bin/rails",
      timeoutMs: 10000,
    });
    expect(report.status).toBe("unavailable");
  });
});
