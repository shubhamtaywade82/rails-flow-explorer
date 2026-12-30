import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import {
  buildQualityGateBaseline,
  CacheStore,
  filterQualityGateReport,
  isRepositoryRelativePath,
  parseQualityGateBaseline,
  RepoService,
  runQualityGate,
  serializeQualityGateBaseline,
  toSarif,
  violationFingerprint,
  type QualityGateReport,
  type QualityViolation,
} from "../src/index.js";

function deadServiceGraph(file = "app/services/unused_service.rb"): FeatureGraph {
  return {
    repository: "test",
    revision: "abc",
    query: "routes",
    generatedAt: "2026-01-01T00:00:00.000Z",
    providers: ["test"],
    nodes: [{ id: "service:UnusedService", kind: "service", label: "UnusedService", file, metadata: {}, evidence: [] }],
    edges: [],
  };
}

function sampleReport(): QualityGateReport {
  const violations: QualityViolation[] = [
    { rule: "dead_code_unreferenced_class", node: "service:Unused", file: "app/services/unused.rb", line: 3, message: "Unused class", severity: "error", fingerprint: "fp-error" },
    { rule: "method_lines", node: "Order#total", file: "app/models/order.rb", line: 10, message: "Method too long", severity: "warning", fingerprint: "fp-warning" },
  ];
  return {
    status: "ok",
    passed: false,
    totalViolations: 2,
    errors: 1,
    warnings: 1,
    violations,
    summary: {
      total: 2,
      complexityViolations: 1,
      deadCodeItems: 1,
      cycles: 0,
      solidViolations: 0,
      couplingViolations: 0,
      rubyCriticViolations: 0,
      rubocopViolations: 0,
      brakemanViolations: 0,
      bundlerAuditViolations: 0,
      railsCheckViolations: 0,
    },
  };
}

describe("quality gate fingerprints and filtering", () => {
  it("ignores line numbers and includes cycle paths in fingerprints", () => {
    const base: QualityViolation = { rule: "method_lines", node: "Order#total", file: "app/models/order.rb", line: 10, message: "too long", severity: "warning" };
    expect(violationFingerprint(base)).toBe(violationFingerprint({ ...base, line: 99 }));
    expect(violationFingerprint(base)).not.toBe(violationFingerprint({ ...base, node: "Order#subtotal" }));
    const cycleA: QualityViolation = { rule: "circular_dependency", file: "a.rb", message: "A -> B -> A", severity: "error" };
    expect(violationFingerprint(cycleA)).not.toBe(violationFingerprint({ ...cycleA, message: "A -> C -> A" }));
  });

  it("attaches fingerprints to built violations and SARIF partial fingerprints", async () => {
    const repoRoot = await mkdtemp(path.join(os.tmpdir(), "rfe-fp-"));
    try {
      const report = await runQualityGate(repoRoot, deadServiceGraph());
      expect(report.violations[0]?.fingerprint).toMatch(/^[0-9a-f]{16}$/);
      const sarif = toSarif(report);
      expect(sarif.runs[0]?.results[0]?.partialFingerprints["rfe/violation/v1"]).toBe(report.violations[0]?.fingerprint);
    } finally {
      await rm(repoRoot, { recursive: true, force: true });
    }
  });

  it("scopes to changed files and recomputes counts, summary and pass state", () => {
    const report = filterQualityGateReport(sampleReport(), {
      scope: { mode: "changed", base: "HEAD", files: ["app/services/unused.rb"] },
    });
    expect(report.totalViolations).toBe(1);
    expect(report.errors).toBe(1);
    expect(report.warnings).toBe(0);
    expect(report.passed).toBe(false);
    expect(report.summary).toMatchObject({ total: 1, deadCodeItems: 1, complexityViolations: 0 });
    expect(report.scope).toEqual({ mode: "changed", base: "HEAD", files: ["app/services/unused.rb"] });
  });

  it("matches cycle violations through related files", () => {
    const report = sampleReport();
    report.violations = [{ rule: "circular_dependency", file: "a.rb", relatedFiles: ["a.rb", "b.rb"], message: "A -> B -> A", severity: "error", fingerprint: "fp-cycle" }];
    const filtered = filterQualityGateReport(report, { scope: { mode: "explicit", files: ["./b.rb"] } });
    expect(filtered.violations).toHaveLength(1);
  });

  it("suppresses baseline fingerprints and passes when only baseline errors remain", () => {
    const report = filterQualityGateReport(sampleReport(), { baseline: new Set(["fp-error", "fp-warning"]) });
    expect(report.violations).toEqual([]);
    expect(report.passed).toBe(true);
    expect(report.baseline).toEqual({ suppressed: 2 });
  });

  it("keeps a failing report failing when fail_on_error is false and new warnings exist", () => {
    const report = filterQualityGateReport({ ...sampleReport(), errors: 0, passed: true }, { scope: { mode: "explicit", files: ["app/models/order.rb"] } });
    expect(report.passed).toBe(true);
    expect(report.warnings).toBe(1);
  });

  it("round-trips a baseline document and rejects malformed content", () => {
    const baseline = buildQualityGateBaseline(sampleReport(), "rev1");
    expect(baseline.fingerprints).toEqual(["fp-error", "fp-warning"]);
    const parsed = parseQualityGateBaseline(serializeQualityGateBaseline(baseline));
    expect([...parsed]).toEqual(["fp-error", "fp-warning"]);
    expect(() => parseQualityGateBaseline("not json")).toThrow(/Invalid RFE baseline/);
    expect(() => parseQualityGateBaseline('{"version":2}')).toThrow(/Invalid RFE baseline/);
  });

  it("validates repository-relative path helpers", () => {
    expect(isRepositoryRelativePath(".rfe-baseline.json")).toBe(true);
    expect(isRepositoryRelativePath("config/baseline.json")).toBe(true);
    expect(isRepositoryRelativePath("../outside.json")).toBe(false);
    expect(isRepositoryRelativePath("/tmp/baseline.json")).toBe(false);
    expect(isRepositoryRelativePath("")).toBe(false);
  });
});

describe("RepoService scoped quality gate", () => {
  let tmp: string;
  let repo: string;
  let cache: CacheStore;
  let service: RepoService;
  const git = (...args: string[]): string =>
    execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-scope-"));
    repo = path.join(tmp, "app");
    await mkdir(path.join(repo, "config"), { recursive: true });
    await mkdir(path.join(repo, "app/services"), { recursive: true });
    await writeFile(path.join(repo, "config/routes.rb"), "Rails.application.routes.draw {}\n");
    await writeFile(path.join(repo, "app/services/unused_service.rb"), "class UnusedService\nend\n");
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "init");
    cache = new CacheStore(path.join(tmp, "cache.db"));
    service = new RepoService(cache, async ({ repository, revision, query }) => ({
      ...deadServiceGraph(),
      repository,
      revision,
      query,
    }));
  });

  afterEach(async () => {
    cache.close();
    await rm(tmp, { recursive: true, force: true });
  });

  it("scopes to explicit files and to git-changed files", async () => {
    const registered = await service.registerRepo(repo);
    const explicit = await service.runQualityGateScoped(registered.id, {
      scope: { files: ["app/services/unused_service.rb"] },
    });
    expect(explicit.scope).toEqual({ mode: "explicit", files: ["app/services/unused_service.rb"] });
    expect(explicit.violations.some((v) => v.rule === "dead_code_unreferenced_class")).toBe(true);

    const unrelated = await service.runQualityGateScoped(registered.id, {
      scope: { files: ["app/services/other.rb"] },
    });
    expect(unrelated.violations).toEqual([]);
    expect(unrelated.passed).toBe(true);

    await writeFile(path.join(repo, "app/services/other.rb"), "# new file\n");
    const changed = await service.runQualityGateScoped(registered.id, { scope: { changed: true } });
    expect(changed.scope?.files).toContain("app/services/other.rb");
    expect(changed.violations).toEqual([]);
  }, 30000);

  it("suppresses baseline findings and rejects baseline traversal", async () => {
    const registered = await service.registerRepo(repo);
    const full = await service.runQualityGateScoped(registered.id, {});
    const baseline = buildQualityGateBaseline(full, registered.revision);
    await writeFile(path.join(repo, ".rfe-baseline.json"), serializeQualityGateBaseline(baseline));
    const scoped = await service.runQualityGateScoped(registered.id, { scope: { baselinePath: ".rfe-baseline.json" } });
    expect(scoped.violations).toEqual([]);
    expect(scoped.baseline?.suppressed).toBeGreaterThanOrEqual(1);
    expect(scoped.passed).toBe(true);
    const saved = JSON.parse(await readFile(path.join(repo, ".rfe-baseline.json"), "utf8")) as { version: number };
    expect(saved.version).toBe(1);
    await expect(service.runQualityGateScoped(registered.id, { scope: { baselinePath: "../outside.json" } }))
      .rejects.toThrow(/stay inside the repository/);
  }, 30000);
});
