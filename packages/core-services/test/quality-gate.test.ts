import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { runQualityGate } from "../src/qualityGate.js";

function graphWithDeadService(): FeatureGraph {
  return {
    repository: "test",
    revision: "abc",
    query: "routes",
    generatedAt: "2026-01-01T00:00:00.000Z",
    providers: ["test"],
    nodes: [
      {
        id: "service:UnusedService",
        kind: "service",
        label: "UnusedService",
        file: "app/services/unused_service.rb",
        metadata: {},
        evidence: [],
      },
    ],
    edges: [],
  };
}

describe("runQualityGate", () => {
  let repoRoot: string;

  beforeEach(async () => {
    repoRoot = await mkdtemp(path.join(os.tmpdir(), "rfe-gate-"));
  });

  afterEach(async () => {
    await rm(repoRoot, { recursive: true, force: true });
  });

  it("fails when a high-confidence dead code violation is reported", async () => {
    const report = await runQualityGate(repoRoot, graphWithDeadService());
    expect(report.status).toBe("ok");
    expect(report.passed).toBe(false);
    expect(report.errors).toBeGreaterThanOrEqual(1);
    expect(report.violations.some((v) => v.rule === "dead_code_unreferenced_class")).toBe(true);
    expect(report.summary.deadCodeItems).toBeGreaterThanOrEqual(1);
    expect(report.summary.total).toBe(report.totalViolations);
    expect(report.violations[0]?.node).toBe("service:UnusedService");
  });

  it("respects fail_on_error: false from .rfe.yml", async () => {
    await writeFile(path.join(repoRoot, ".rfe.yml"), "quality:\n  fail_on_error: false\n");
    const report = await runQualityGate(repoRoot, graphWithDeadService());
    expect(report.errors).toBeGreaterThanOrEqual(1);
    expect(report.passed).toBe(true);
  });

  it("excludes configured paths and keeps evidence line numbers", async () => {
    const graph = graphWithDeadService();
    graph.nodes[0]!.startLine = 12;
    await writeFile(path.join(repoRoot, ".rfe.yml"), "quality:\n  excluded_paths:\n    - app/services/\n");
    const report = await runQualityGate(repoRoot, graph);
    expect(report.violations.some((v) => v.rule === "dead_code_unreferenced_class")).toBe(false);
    expect(report.summary.deadCodeItems).toBe(0);
    expect(report.totalViolations).toBe(0);

    await writeFile(path.join(repoRoot, ".rfe.yml"), "quality:\n  excluded_paths:\n    - vendor/\n");
    const included = await runQualityGate(repoRoot, graph);
    const violation = included.violations.find((v) => v.rule === "dead_code_unreferenced_class");
    expect(violation?.line).toBe(12);
  });
});
