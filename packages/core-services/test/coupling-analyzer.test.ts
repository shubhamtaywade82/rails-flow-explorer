import { describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { computeCoupling, findHighCoupling } from "../src/couplingAnalyzer.js";

const GRAPH: FeatureGraph = {
  repository: "test",
  revision: "abc",
  query: "Order",
  generatedAt: "2026-01-01T00:00:00.000Z",
  providers: ["test"],
  nodes: [
    { id: "model:Order", kind: "model", label: "Order", metadata: {}, evidence: [] },
    { id: "service:Billing", kind: "service", label: "Billing", metadata: {}, evidence: [] },
    { id: "controller:Orders", kind: "controller", label: "Orders", metadata: {}, evidence: [] },
    { id: "isolated:Foo", kind: "service", label: "Foo", metadata: {}, evidence: [] },
  ],
  edges: [
    { id: "e1", source: "controller:Orders", target: "model:Order", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "test" }] },
    { id: "e2", source: "controller:Orders", target: "service:Billing", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "test" }] },
    { id: "e3", source: "service:Billing", target: "model:Order", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "test" }] },
  ],
};

describe("computeCoupling", () => {
  it("counts afferent and efferent correctly", () => {
    const report = computeCoupling(GRAPH);
    const order = report.nodes.find((n) => n.node.id === "model:Order")!;
    expect(order.metrics.afferent).toBe(2); // from controller + service
    expect(order.metrics.efferent).toBe(0);
    expect(order.metrics.instability).toBe(0);

    const billing = report.nodes.find((n) => n.node.id === "service:Billing")!;
    expect(billing.metrics.afferent).toBe(1); // from controller
    expect(billing.metrics.efferent).toBe(1); // to Order
    expect(billing.metrics.instability).toBe(0.5);

    const controller = report.nodes.find((n) => n.node.id === "controller:Orders")!;
    expect(controller.metrics.afferent).toBe(0);
    expect(controller.metrics.efferent).toBe(2);
    expect(controller.metrics.instability).toBe(1);

    const isolated = report.nodes.find((n) => n.node.id === "isolated:Foo")!;
    expect(isolated.metrics.afferent).toBe(0);
    expect(isolated.metrics.efferent).toBe(0);
    expect(isolated.metrics.instability).toBe(0);
  });

  it("computes summary correctly", () => {
    const report = computeCoupling(GRAPH);
    expect(report.summary.totalNodes).toBe(4);
    expect(report.summary.abstractness).toBe(0);
    const billing = report.nodes.find((n) => n.node.id === "service:Billing")!;
    expect(billing.metrics.abstract).toBe(false);
    const concernNode = report.nodes.find((n) => n.node.id === "isolated:Foo")!;
    // isolated:Foo is not a concern, so it stays concrete
    expect(concernNode.metrics.abstract).toBe(false);
    const allIds = report.summary.mostCoupled.map((n) => n.id);
    expect(allIds).toContain("controller:Orders");
    expect(allIds).toContain("model:Order");
    expect(allIds).toContain("service:Billing");
  });

  it("marks concerns as abstract and reports abstractness", () => {
    const g: FeatureGraph = {
      ...GRAPH,
      nodes: [...GRAPH.nodes, { id: "concern:Auditable", kind: "concern", label: "Auditable", metadata: {}, evidence: [] }],
    };
    const report = computeCoupling(g);
    const concern = report.nodes.find((n) => n.node.id === "concern:Auditable")!;
    expect(concern.metrics.abstract).toBe(true);
    expect(report.summary.abstractness).toBeGreaterThan(0);
  });

  it("handles empty graph", () => {
    const empty: FeatureGraph = { ...GRAPH, nodes: [], edges: [] };
    const report = computeCoupling(empty);
    expect(report.summary.totalNodes).toBe(0);
    expect(report.summary.avgInstability).toBe(0);
  });
});

describe("findHighCoupling", () => {
  it("finds nodes above threshold", () => {
    const result = findHighCoupling(GRAPH, 1);
    expect(result.length).toBe(1);
    expect(result[0].node.id).toBe("model:Order");
  });

  it("returns empty when no nodes exceed threshold", () => {
    const result = findHighCoupling(GRAPH, 100);
    expect(result.length).toBe(0);
  });
});