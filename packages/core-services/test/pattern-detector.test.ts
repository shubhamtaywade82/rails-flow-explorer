import { describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { detectPatterns } from "../src/patternDetector.js";

const GRAPH: FeatureGraph = {
  repository: "test", revision: "abc", query: "routes",
  generatedAt: "2026-01-01T00:00:00.000Z", providers: ["test"],
  nodes: [
    { id: "service:OrderService", kind: "service", label: "OrderService", file: "app/services/order_service.rb", metadata: {}, evidence: [] },
    { id: "service:PaymentForm", kind: "service", label: "PaymentForm", file: "app/forms/payment_form.rb", metadata: {}, evidence: [] },
    { id: "service:OrderQuery", kind: "service", label: "OrderQuery", file: "app/queries/order_query.rb", metadata: {}, evidence: [] },
    { id: "service:Money", kind: "model", label: "Money", file: "app/models/money.rb", metadata: {}, evidence: [] },
    { id: "service:OrderRepository", kind: "service", label: "OrderRepository", file: "app/repositories/order_repository.rb", metadata: {}, evidence: [] },
    { id: "service:OrderPresenter", kind: "service", label: "OrderPresenter", file: "app/presenters/order_presenter.rb", metadata: {}, evidence: [] },
    { id: "service:OrderFactory", kind: "service", label: "OrderFactory", file: "app/factories/order_factory.rb", metadata: {}, evidence: [] },
  ],
  edges: [],
};

describe("detectPatterns", () => {
  it("detects service objects", () => {
    const report = detectPatterns(GRAPH);
    const services = report.matches.filter((m) => m.pattern === "service_object");
    expect(services.length).toBeGreaterThanOrEqual(1);
  });

  it("detects form objects", () => {
    const report = detectPatterns(GRAPH);
    const forms = report.matches.filter((m) => m.pattern === "form_object");
    expect(forms.length).toBeGreaterThanOrEqual(1);
  });

  it("detects query objects", () => {
    const report = detectPatterns(GRAPH);
    const queries = report.matches.filter((m) => m.pattern === "query_object");
    expect(queries.length).toBeGreaterThanOrEqual(1);
  });

  it("detects value objects", () => {
    const report = detectPatterns(GRAPH);
    const values = report.matches.filter((m) => m.pattern === "value_object");
    expect(values.length).toBeGreaterThanOrEqual(1);
  });

  it("detects repositories", () => {
    const report = detectPatterns(GRAPH);
    const repos = report.matches.filter((m) => m.pattern === "repository");
    expect(repos.length).toBeGreaterThanOrEqual(1);
  });

  it("detects decorators/presenters", () => {
    const report = detectPatterns(GRAPH);
    const decs = report.matches.filter((m) => m.pattern === "decorator");
    expect(decs.length).toBeGreaterThanOrEqual(1);
  });

  it("detects factories", () => {
    const report = detectPatterns(GRAPH);
    const factories = report.matches.filter((m) => m.pattern === "factory");
    expect(factories.length).toBeGreaterThanOrEqual(1);
  });

  it("reports summary counts", () => {
    const report = detectPatterns(GRAPH);
    expect(report.totalNodes).toBe(7);
    expect(report.summary.service_object).toBeGreaterThanOrEqual(1);
  });

  it("handles empty graph", () => {
    const empty: FeatureGraph = { ...GRAPH, nodes: [], edges: [] };
    const report = detectPatterns(empty);
    expect(report.totalNodes).toBe(0);
    expect(report.matches).toHaveLength(0);
  });

  it("reports high confidence when kind, path, method, and edge evidence agree", () => {
    const graph: FeatureGraph = {
      ...GRAPH,
      nodes: [
        { id: "service:OrderService", kind: "service", label: "OrderService", file: "app/services/order_service.rb", metadata: {}, evidence: [] },
        { id: "method:OrderService#call", kind: "method", label: "call", file: "app/services/order_service.rb", metadata: {}, evidence: [] },
        { id: "model:Order", kind: "model", label: "Order", file: "app/models/order.rb", metadata: {}, evidence: [] },
      ],
      edges: [{
        id: "e1", source: "service:OrderService", target: "model:Order", kind: "calls",
        confidence: "inferred", evidence: [{ provider: "test", kind: "static_analysis", description: "call" }],
      }],
    };
    const match = detectPatterns(graph).matches.find((m) => m.pattern === "service_object");
    expect(match).toMatchObject({ confidence: "high", structuralEvidence: true });
    expect(match?.evidence).toContain("kind=service");
    expect(match?.evidence).toContain("methods call");
  });

  it("distinguishes naming-only matches and honors includeUndocumented", () => {
    const graph: FeatureGraph = {
      ...GRAPH,
      nodes: [{
        id: "file:app/services/checkout.rb", kind: "file", label: "checkout",
        file: "app/services/checkout.rb", metadata: {}, evidence: [],
      }],
      edges: [],
    };
    expect(detectPatterns(graph).matches).toHaveLength(0);
    const undocumented = detectPatterns(graph, { includeUndocumented: true }).matches;
    expect(undocumented).toHaveLength(1);
    expect(undocumented[0]).toMatchObject({ pattern: "service_object", confidence: "low", structuralEvidence: false });
  });

  it("filters by pattern and recognizes value object equality methods", () => {
    const graph: FeatureGraph = {
      ...GRAPH,
      nodes: [
        { id: "model:Money", kind: "model", label: "Money", file: "app/models/money.rb", metadata: {}, evidence: [] },
        { id: "method:Money#==", kind: "method", label: "==", file: "app/models/money.rb", metadata: {}, evidence: [] },
        { id: "method:Money#eql?", kind: "method", label: "eql?", file: "app/models/money.rb", metadata: {}, evidence: [] },
      ],
      edges: [],
    };
    const report = detectPatterns(graph, { pattern: "value_object" });
    expect(report.matches).toHaveLength(1);
    expect(report.matches[0]?.evidence).toEqual(expect.arrayContaining(["defines ==, eql?"]));
    expect(report.summary.value_object).toBe(1);
    expect(report.summary.service_object).toBe(0);
  });
});
