import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { CacheStore, RepoService } from "../src/index.js";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";

const execFileAsync = promisify(execFile);
const scratch: string[] = [];
afterEach(async () => {
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function fixtureGraph(repository: string, revision: string, query: string): FeatureGraph {
  return { repository, revision, query, generatedAt: "2026-12-29T00:00:00.000Z", providers: ["test"], nodes: [], edges: [] };
}

describe("rails checks integration", () => {
  it("reports disabled checks by default without spawning", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rfe-rails-integration-"));
    scratch.push(root);
    const repoDir = path.join(root, "shop");
    await mkdir(path.join(repoDir, "config"), { recursive: true });
    await writeFile(path.join(repoDir, "config/routes.rb"), "Rails.application.routes.draw {}\n");
    await execFileAsync("git", ["init"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.email", "test@example.com"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.name", "Test"], { cwd: repoDir });
    await execFileAsync("git", ["add", "-A"], { cwd: repoDir });
    await execFileAsync("git", ["commit", "-m", "init"], { cwd: repoDir });

    const cache = new CacheStore(path.join(root, "cache.db"));
    const repoService = new RepoService(cache, async ({ repository, revision, query }) => fixtureGraph(repository, revision, query));
    const registered = await repoService.registerRepo(repoDir, "shop");
    const report = await repoService.analyzeRailsChecks(registered.id);
    expect(report.tests.status).toBe("disabled");
    expect(report.coverage.status).toBe("disabled");
    expect(report.zeitwerk.status).toBe("disabled");
    expect(report.migrations.status).toBe("disabled");
    expect(report.packwerk.status).toBe("disabled");

    const overview = await repoService.analyzeQualityOverview(registered.id);
    expect(overview).toHaveProperty("railsChecks.tests.status", "disabled");
    cache.close();
  });

  it("includes enabled migration findings in the quality gate", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rfe-rails-gate-"));
    scratch.push(root);
    const repoDir = path.join(root, "shop");
    await mkdir(path.join(repoDir, "config"), { recursive: true });
    await mkdir(path.join(repoDir, "db/migrate"), { recursive: true });
    await writeFile(path.join(repoDir, "db/migrate/badname.rb"), "");
    await writeFile(path.join(repoDir, "config/routes.rb"), "Rails.application.routes.draw {}\n");
    await writeFile(path.join(repoDir, ".rfe.yml"), "quality:\n  migrations_enabled: true\n");
    await execFileAsync("git", ["init"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.email", "test@example.com"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.name", "Test"], { cwd: repoDir });
    await execFileAsync("git", ["add", "-A"], { cwd: repoDir });
    await execFileAsync("git", ["commit", "-m", "init"], { cwd: repoDir });

    const cache = new CacheStore(path.join(root, "cache.db"));
    const repoService = new RepoService(cache, async ({ repository, revision, query }) => fixtureGraph(repository, revision, query));
    const registered = await repoService.registerRepo(repoDir, "shop");
    const gate = await repoService.runQualityGate(registered.id);
    expect(gate.violations.some((violation) => violation.rule === "rails_invalid_migration_filename")).toBe(true);
    cache.close();
  });
});
