import { describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { detectDeadCode } from "../src/deadCodeAnalyzer.js";

const GRAPH: FeatureGraph = {
  repository: "test",
  revision: "abc",
  query: "routes",
  generatedAt: "2026-01-01T00:00:00.000Z",
  providers: ["test"],
  nodes: [
    { id: "route:GET:/orders", kind: "route", label: "GET /orders", metadata: {}, evidence: [] },
    { id: "controller:Orders", kind: "controller", label: "OrdersController", metadata: {}, evidence: [] },
    { id: "model:Order", kind: "model", label: "Order", metadata: {}, evidence: [] },
    { id: "service:Unused", kind: "service", label: "UnusedService", metadata: {}, evidence: [] },
    { id: "method:dead_method", kind: "method", label: "dead_method", metadata: {}, evidence: [] },
    { id: "test:orphan_spec.rb", kind: "test", label: "orphan_spec.rb", metadata: {}, evidence: [] },
    { id: "controller:Unrouted", kind: "controller", label: "UnroutedController", metadata: {}, evidence: [] },
  ],
  edges: [
    { id: "e1", source: "route:GET:/orders", target: "controller:Orders", kind: "routes_to", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "test" }] },
    { id: "e2", source: "controller:Orders", target: "model:Order", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "test" }] },
  ],
};

describe("detectDeadCode", () => {
  it("detects unreferenced service", () => {
    const report = detectDeadCode(GRAPH);
    const unused = report.items.find((i) => i.node.id === "service:Unused");
    expect(unused).toBeDefined();
    expect(unused!.kind).toBe("unreferenced_class");
  });

  it("detects isolated method", () => {
    const report = detectDeadCode(GRAPH);
    const dead = report.items.find((i) => i.node.id === "method:dead_method");
    expect(dead).toBeDefined();
    expect(dead!.kind).toBe("unused_method");
    expect(dead!.confidence).toBe("high");
  });

  it("detects orphaned test", () => {
    const report = detectDeadCode(GRAPH);
    const orphan = report.items.find((i) => i.node.id === "test:orphan_spec.rb");
    expect(orphan).toBeDefined();
    expect(orphan!.kind).toBe("orphaned_test");
  });

  it("detects unrouted controller", () => {
    const report = detectDeadCode(GRAPH);
    const unrouted = report.items.find((i) => i.node.id === "controller:Unrouted");
    expect(unrouted).toBeDefined();
    expect(unrouted!.kind).toBe("unrouted_controller");
  });

  it("does not flag routed controller or referenced model", () => {
    const report = detectDeadCode(GRAPH);
    const routed = report.items.find((i) => i.node.id === "controller:Orders");
    const model = report.items.find((i) => i.node.id === "model:Order");
    expect(routed).toBeUndefined();
    expect(model).toBeUndefined();
  });

  it("skips entry point methods", () => {
    const g: FeatureGraph = {
      ...GRAPH,
      nodes: [
        ...GRAPH.nodes,
        { id: "method:initialize", kind: "method", label: "initialize", metadata: {}, evidence: [] },
      ],
    };
    const report = detectDeadCode(g);
    const init = report.items.find((i) => i.node.id === "method:initialize");
    expect(init).toBeUndefined();
  });

  it("reports correct summary counts", () => {
    const report = detectDeadCode(GRAPH);
    expect(report.totalNodes).toBe(7);
    expect(report.summary.unusedMethods).toBe(1);
    expect(report.summary.unreferencedClasses).toBe(1);
    expect(report.summary.orphanedTests).toBe(1);
    expect(report.summary.unroutedControllers).toBe(1);
    expect(report.summary.danglingRoutes).toBe(0);
    expect(report.deadCount).toBe(4);
  });

  it("flags routes without a controller target", () => {
    const g: FeatureGraph = {
      ...GRAPH,
      nodes: [
        ...GRAPH.nodes,
        { id: "route:GET:/orphan", kind: "route", label: "GET /orphan", metadata: {}, evidence: [] },
      ],
    };
    const report = detectDeadCode(g);
    const dangling = report.items.find((i) => i.node.id === "route:GET:/orphan");
    expect(dangling).toBeDefined();
    expect(dangling!.kind).toBe("dangling_route");
    expect(dangling!.confidence).toBe("medium");
    expect(report.summary.danglingRoutes).toBe(1);
    expect(report.items.find((i) => i.node.id === "route:GET:/orders")).toBeUndefined();
  });

  it("handles empty graph", () => {
    const empty: FeatureGraph = { ...GRAPH, nodes: [], edges: [] };
    const report = detectDeadCode(empty);
    expect(report.deadCount).toBe(0);
    expect(report.totalNodes).toBe(0);
  });
});