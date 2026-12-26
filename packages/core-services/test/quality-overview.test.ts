import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { analyzeQualityOverview } from "../src/qualityOverview.js";
import { runQualityGate } from "../src/qualityGate.js";

function overviewGraph(): FeatureGraph {
  return {
    repository: "test",
    revision: "rev-1",
    query: "routes",
    generatedAt: "2026-01-01T00:00:00.000Z",
    providers: ["test"],
    nodes: [
      {
        id: "service:UnusedService",
        kind: "service",
        label: "UnusedService",
        file: "app/services/unused_service.rb",
        startLine: 4,
        metadata: {},
        evidence: [],
      },
      {
        id: "file:app/services/legacy.rb",
        kind: "file",
        label: "legacy.rb",
        file: "app/services/legacy.rb",
        metadata: {},
        evidence: [],
      },
    ],
    edges: [],
  };
}

describe("analyzeQualityOverview", () => {
  let repoRoot: string;

  beforeEach(async () => {
    repoRoot = await mkdtemp(path.join(os.tmpdir(), "rfe-overview-"));
  });

  afterEach(async () => {
    await rm(repoRoot, { recursive: true, force: true });
  });

  it("returns every analyzer report and derives the same gate result as runQualityGate", async () => {
    const graph = overviewGraph();
    const overview = await analyzeQualityOverview(repoRoot, graph);
    const gate = await runQualityGate(repoRoot, graph);

    expect(overview.status).toBe("ok");
    expect(overview.query).toBe("routes");
    expect(overview.revision).toBe("rev-1");
    expect(overview.gate.passed).toBe(gate.passed);
    expect(overview.gate.totalViolations).toBe(gate.totalViolations);
    expect(overview.gate.errors).toBe(gate.errors);
    expect(overview.gate.warnings).toBe(gate.warnings);
    expect(overview.gate.violations).toEqual(gate.violations);
    expect(overview.deadCode.deadCount).toBeGreaterThanOrEqual(1);
    expect(overview.gate.summary.deadCodeItems).toBe(overview.gate.violations.filter((v) => v.rule.startsWith("dead_code_")).length);
    expect(overview.solid.implementedPrinciples).toEqual(["S", "D"]);
    expect(overview.complexity.status).toBeDefined();
    expect(overview.testQuality.status).toBeDefined();
  });

  it("keeps configured exclusions in the gate while reporting full analyzer output", async () => {
    await writeFile(path.join(repoRoot, ".rfe.yml"), "quality:\n  excluded_paths:\n    - app/services/\n");
    const overview = await analyzeQualityOverview(repoRoot, overviewGraph());
    expect(overview.gate.totalViolations).toBe(0);
    expect(overview.deadCode.items.some((item) => item.node.id === "service:UnusedService")).toBe(true);
  });

  it("includes low-confidence naming matches only when includeUndocumentedPatterns is enabled", async () => {
    const graph = overviewGraph();
    const documented = await analyzeQualityOverview(repoRoot, graph);
    const undocumented = await analyzeQualityOverview(repoRoot, graph, { includeUndocumentedPatterns: true });

    expect(undocumented.patterns.matches.length).toBeGreaterThan(documented.patterns.matches.length);
    expect(undocumented.patterns.matches.some((m) => m.confidence === "low")).toBe(true);
    expect(documented.patterns.matches.some((m) => m.confidence === "low")).toBe(false);
    expect(undocumented.gate.totalViolations).toBe(documented.gate.totalViolations);
  });
});
