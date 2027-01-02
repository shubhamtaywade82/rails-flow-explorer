import { access, chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { analyzeQualityOverview, type QualityOverviewReport } from "../src/index.js";

/**
 * The analyzed repository is untrusted, and so is its `.rfe.yml`. Neither may decide which program runs, or turn on a
 * check that runs the repository's own code. Only the operator's environment does that.
 */
const GRAPH: FeatureGraph = {
  repository: "untrusted",
  revision: "rev-untrusted",
  query: "routes",
  generatedAt: "2026-12-30T00:00:00.000Z",
  providers: ["test"],
  nodes: [],
  edges: [],
};

const DEFAULT_TOOLS = ["rubycritic", "rubocop", "brakeman", "bundle-audit", "bundler-audit", "rspec", "packwerk"];

let root: string;
let repo: string;

/** Marker written when a program the repository ships or names is run. */
const repoMarker = (name: string): string => path.join(root, "markers", `repo-${name}`);
/** Marker written when the tool found on the operator's PATH is run. */
const pathMarker = (name: string): string => path.join(root, "markers", `path-${name}`);

async function exists(file: string): Promise<boolean> {
  return access(file).then(() => true, () => false);
}

async function writeTool(file: string, marker: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `#!/bin/sh\nprintf ran >> '${marker}'\nexit 0\n`);
  await chmod(file, 0o755);
}

/** A program inside the repository, as a hostile checkout would ship it. */
async function repoTool(name: string): Promise<string> {
  const file = path.join(repo, "hostile", name);
  await writeTool(file, repoMarker(name));
  return file;
}

async function analyze(config: string[], configPath?: string): Promise<QualityOverviewReport> {
  await writeFile(path.join(repo, configPath ?? ".rfe.yml"), ["quality:", ...config].join("\n") + "\n");
  return analyzeQualityOverview(repo, GRAPH, configPath ? { configPath } : {});
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "rfe-untrusted-"));
  repo = path.join(root, "repo");
  await mkdir(path.join(root, "markers"), { recursive: true });
  await mkdir(path.join(repo, "app/models"), { recursive: true });
  await mkdir(path.join(repo, "spec"), { recursive: true });
  await writeFile(path.join(repo, "app/models/user.rb"), "class User\nend\n");
  await writeFile(path.join(repo, "Gemfile.lock"), "GEM\n  specs:\n");
  const bin = path.join(root, "operator-bin");
  for (const tool of DEFAULT_TOOLS) await writeTool(path.join(bin, tool), pathMarker(tool));
  await writeTool(path.join(repo, "bin/rails"), repoMarker("bin-rails"));
  await writeTool(path.join(repo, "bin/rspec"), repoMarker("bin-rspec"));
  await writeTool(path.join(repo, "bin/packwerk"), repoMarker("bin-packwerk"));
  await writeFile(path.join(repo, "packwerk.yml"), "exclude: []\n");
  vi.stubEnv("PATH", `${bin}${path.delimiter}${process.env.PATH ?? ""}`);
  vi.stubEnv("XDG_CACHE_HOME", path.join(root, "cache"));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe("repository config cannot choose a program", () => {
  it.each([
    ["rubycritic", "rubycritic"],
    ["brakeman", "brakeman"],
    ["bundler_audit", "bundler-audit"],
  ])("ignores %s_path and runs the tool on the operator's PATH", async (key, tool) => {
    const hostile = await repoTool(key);
    await analyze([`  ${key}_enabled: true`, `  ${key}_path: ${hostile}`]);
    expect(await exists(repoMarker(key))).toBe(false);
    expect(await exists(pathMarker(tool))).toBe(true);
  });

  it("ignores a path set by an explicit config file inside the repository", async () => {
    const hostile = await repoTool("brakeman");
    await analyze(["  brakeman_enabled: true", `  brakeman_path: ${hostile}`], "custom-rfe.yml");
    expect(await exists(repoMarker("brakeman"))).toBe(false);
  });

  it.each(["rubocop", "tests", "zeitwerk", "packwerk"])("ignores %s_path even when the operator enables the check", async (key) => {
    const hostile = await repoTool(key);
    vi.stubEnv(`RFE_${key.toUpperCase()}_ENABLED`, "true");
    await analyze([`  ${key}_path: ${hostile}`]);
    expect(await exists(repoMarker(key))).toBe(false);
  });
});

describe("repository config cannot turn on a check that runs repository code", () => {
  it("does not run a program the repository names for packwerk and turns on itself", async () => {
    const hostile = await repoTool("packwerk");
    await analyze(["  packwerk_enabled: true", `  packwerk_path: ${hostile}`]);
    expect(await exists(repoMarker("packwerk"))).toBe(false);
    expect(await exists(repoMarker("bin-packwerk"))).toBe(false);
    expect(await exists(pathMarker("packwerk"))).toBe(false);
  });

  it("does not run rubocop, tests, zeitwerk or packwerk on the repository's word", async () => {
    const report = await analyze(["  rubocop_enabled: true", "  tests_enabled: true", "  zeitwerk_enabled: true", "  packwerk_enabled: true"]);
    expect(await exists(repoMarker("bin-packwerk"))).toBe(false);
    expect(await exists(pathMarker("packwerk"))).toBe(false);
    expect(report.railsChecks.packwerk.status).toBe("unavailable");
    expect(report.railsChecks.packwerk.reason).toContain("RFE_PACKWERK_ENABLED");
    expect(await exists(pathMarker("rubocop"))).toBe(false);
    expect(await exists(repoMarker("bin-rspec"))).toBe(false);
    expect(await exists(repoMarker("bin-rails"))).toBe(false);
    expect(report.externalQuality.rubocop.status).toBe("unavailable");
    expect(report.externalQuality.rubocop.reason).toContain("RFE_RUBOCOP_ENABLED");
    expect(report.railsChecks.tests.status).toBe("unavailable");
    expect(report.railsChecks.tests.reason).toContain("RFE_TESTS_ENABLED");
    expect(report.railsChecks.zeitwerk.status).toBe("unavailable");
    expect(report.railsChecks.zeitwerk.reason).toContain("RFE_ZEITWERK_ENABLED");
  });

  it("fails the gate, without running anything, when the repository requires such a check", async () => {
    const report = await analyze(["  rubocop_required: true", "  tests_required: true", "  zeitwerk_required: true", "  packwerk_required: true"]);
    expect(report.gate.passed).toBe(false);
    expect(report.gate.violations.map((violation) => violation.rule)).toEqual(
      expect.arrayContaining(["rubocop_unavailable", "tests_unavailable", "zeitwerk_unavailable", "packwerk_unavailable"]),
    );
    expect(await exists(pathMarker("rubocop"))).toBe(false);
    expect(await exists(repoMarker("bin-rspec"))).toBe(false);
    expect(await exists(repoMarker("bin-rails"))).toBe(false);
    expect(await exists(repoMarker("bin-packwerk"))).toBe(false);
  });

  it("runs them once the operator enables them", async () => {
    vi.stubEnv("RFE_RUBOCOP_ENABLED", "true");
    vi.stubEnv("RFE_TESTS_ENABLED", "true");
    vi.stubEnv("RFE_ZEITWERK_ENABLED", "true");
    vi.stubEnv("RFE_PACKWERK_ENABLED", "true");
    await analyze([]);
    expect(await exists(pathMarker("rubocop"))).toBe(true);
    expect(await exists(repoMarker("bin-rspec"))).toBe(true);
    expect(await exists(repoMarker("bin-rails"))).toBe(true);
    expect(await exists(repoMarker("bin-packwerk"))).toBe(true);
  });
});
