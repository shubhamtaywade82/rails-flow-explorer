import { describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { detectCycles } from "../src/cycleDetector.js";

const NO_CYCLE: FeatureGraph = {
  repository: "test", revision: "abc", query: "routes",
  generatedAt: "2026-01-01T00:00:00.000Z", providers: ["test"],
  nodes: [
    { id: "a", kind: "service", label: "A", metadata: {}, evidence: [] },
    { id: "b", kind: "service", label: "B", metadata: {}, evidence: [] },
    { id: "c", kind: "service", label: "C", metadata: {}, evidence: [] },
  ],
  edges: [
    { id: "e1", source: "a", target: "b", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
    { id: "e2", source: "b", target: "c", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
  ],
};

const WITH_CYCLE: FeatureGraph = {
  ...NO_CYCLE,
  edges: [
    { id: "e1", source: "a", target: "b", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
    { id: "e2", source: "b", target: "c", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
    { id: "e3", source: "c", target: "a", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
  ],
};

const SELF_LOOP: FeatureGraph = {
  repository: "test", revision: "abc", query: "routes",
  generatedAt: "2026-01-01T00:00:00.000Z", providers: ["test"],
  nodes: [{ id: "a", kind: "service", label: "A", metadata: {}, evidence: [] }],
  edges: [{ id: "e1", source: "a", target: "a", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] }],
};

describe("detectCycles", () => {
  it("returns no cycles for DAG", () => {
    const report = detectCycles(NO_CYCLE);
    expect(report.cycleCount).toBe(0);
    expect(report.cycles).toHaveLength(0);
    expect(report.summary.largestCycleSize).toBe(0);
    expect(report.summary.nodesInCycles).toBe(0);
  });

  it("detects a 3-node cycle", () => {
    const report = detectCycles(WITH_CYCLE);
    expect(report.cycleCount).toBe(1);
    expect(report.cycles[0].size).toBe(3);
    expect(report.cycles[0].nodes.map((n) => n.id).sort()).toEqual(["a", "b", "c"]);
    expect(report.cycles[0].path).toHaveLength(4);
    expect(report.cycles[0].path[0]).toBe(report.cycles[0].path[3]);
    expect(new Set(report.cycles[0].path.slice(0, 3))).toEqual(new Set(["a", "b", "c"]));
    expect(report.summary.nodesInCycles).toBe(3);
  });

  it("detects self-loop", () => {
    const report = detectCycles(SELF_LOOP);
    expect(report.cycleCount).toBe(1);
    expect(report.cycles[0].size).toBe(1);
    expect(report.cycles[0].nodes[0].id).toBe("a");
    expect(report.cycles[0].path).toEqual(["a", "a"]);
  });

  it("handles empty graph", () => {
    const empty: FeatureGraph = { ...NO_CYCLE, nodes: [], edges: [] };
    const report = detectCycles(empty);
    expect(report.cycleCount).toBe(0);
    expect(report.totalNodes).toBe(0);
  });

  it("detects multiple independent cycles", () => {
    const g: FeatureGraph = {
      repository: "test", revision: "abc", query: "routes",
      generatedAt: "2026-01-01T00:00:00.000Z", providers: ["test"],
      nodes: [
        { id: "a", kind: "service", label: "A", metadata: {}, evidence: [] },
        { id: "b", kind: "service", label: "B", metadata: {}, evidence: [] },
        { id: "c", kind: "service", label: "C", metadata: {}, evidence: [] },
        { id: "d", kind: "service", label: "D", metadata: {}, evidence: [] },
      ],
      edges: [
        { id: "e1", source: "a", target: "b", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
        { id: "e2", source: "b", target: "a", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
        { id: "e3", source: "c", target: "d", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
        { id: "e4", source: "d", target: "c", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
      ],
    };
    const report = detectCycles(g);
    expect(report.cycleCount).toBe(2);
    expect(report.summary.nodesInCycles).toBe(4);
  });

  it("sorts cycles by size descending", () => {
    const g: FeatureGraph = {
      repository: "test", revision: "abc", query: "routes",
      generatedAt: "2026-01-01T00:00:00.000Z", providers: ["test"],
      nodes: [
        { id: "a", kind: "service", label: "A", metadata: {}, evidence: [] },
        { id: "b", kind: "service", label: "B", metadata: {}, evidence: [] },
        { id: "c", kind: "service", label: "C", metadata: {}, evidence: [] },
        { id: "d", kind: "service", label: "D", metadata: {}, evidence: [] },
        { id: "e", kind: "service", label: "E", metadata: {}, evidence: [] },
      ],
      edges: [
        { id: "e1", source: "a", target: "b", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
        { id: "e2", source: "b", target: "a", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
        { id: "e3", source: "c", target: "d", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
        { id: "e4", source: "d", target: "e", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
        { id: "e5", source: "e", target: "c", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
      ],
    };
    const report = detectCycles(g);
    expect(report.cycleCount).toBe(2);
    expect(report.cycles[0].size).toBe(3);
    expect(report.cycles[1].size).toBe(2);
  });
});
