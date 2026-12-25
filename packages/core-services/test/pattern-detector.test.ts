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
});
