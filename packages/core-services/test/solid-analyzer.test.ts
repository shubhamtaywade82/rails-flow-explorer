import { describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { analyzeSolid } from "../src/solidAnalyzer.js";

const GRAPH: FeatureGraph = {
  repository: "test", revision: "abc", query: "routes",
  generatedAt: "2026-01-01T00:00:00.000Z", providers: ["test"],
  nodes: [
    { id: "service:OrderService", kind: "service", label: "OrderService", file: "app/services/order_service.rb", metadata: {}, evidence: [] },
    { id: "method:save", kind: "method", label: "save", file: "app/services/order_service.rb", metadata: {}, evidence: [] },
    { id: "method:validate", kind: "method", label: "validate", file: "app/services/order_service.rb", metadata: {}, evidence: [] },
    { id: "method:notify", kind: "method", label: "notify_customer", file: "app/services/order_service.rb", metadata: {}, evidence: [] },
    { id: "method:calculate", kind: "method", label: "calculate_total", file: "app/services/order_service.rb", metadata: {}, evidence: [] },
    { id: "service:PaymentProcessor", kind: "service", label: "PaymentProcessor", file: "app/services/payment_processor.rb", metadata: {}, evidence: [] },
    { id: "method:process", kind: "method", label: "process_payment", file: "app/services/payment_processor.rb", metadata: {}, evidence: [] },
  ],
  edges: [],
};

describe("analyzeSolid", () => {
  it("detects SRP violation for multi-responsibility class", () => {
    const report = analyzeSolid(GRAPH);
    const orderService = report.violations.find((v) => v.node.label === "OrderService");
    expect(orderService).toBeDefined();
    expect(orderService!.responsibilityCount).toBeGreaterThanOrEqual(3);
    expect(orderService!.principle).toBe("S");
    expect(orderService!.responsibilities).toContain("persistence");
    expect(orderService!.responsibilities).toContain("validation");
    expect(orderService!.responsibilities).toContain("notification");
    expect(orderService!.responsibilities).toContain("calculation");
  });

  it("detects suspicious name", () => {
    const g: FeatureGraph = {
      ...GRAPH,
      nodes: [
        { id: "service:OrderAndPaymentManager", kind: "service", label: "OrderAndPaymentManager", file: "app/services/order_and_payment_manager.rb", metadata: {}, evidence: [] },
        { id: "method:do", kind: "method", label: "do_stuff", file: "app/services/order_and_payment_manager.rb", metadata: {}, evidence: [] },
      ],
      edges: [],
    };
    const report = analyzeSolid(g);
    const suspicious = report.violations.find((v) => v.node.label === "OrderAndPaymentManager");
    expect(suspicious).toBeDefined();
    expect(suspicious!.reason).toContain("multiple responsibilities");
  });

  it("reports summary correctly", () => {
    const report = analyzeSolid(GRAPH);
    expect(report.totalClasses).toBe(2);
    expect(report.summary.maxResponsibilities).toBeGreaterThanOrEqual(3);
  });

  it("filters by SOLID principle and reports what is implemented", () => {
    const report = analyzeSolid(GRAPH, { principles: ["O", "D"] });
    expect(report.violations).toEqual([]);
    expect(report.violationCount).toBe(0);
    expect(report.requestedPrinciples).toEqual(["O", "D"]);
    expect(report.implementedPrinciples).toEqual(["S", "D"]);
    expect(report.totalClasses).toBe(2);

    const srp = analyzeSolid(GRAPH, { principles: ["S", "D"] });
    expect(srp.violations.length).toBeGreaterThanOrEqual(1);
    expect(srp.requestedPrinciples).toEqual(["S", "D"]);
  });

  it("detects dependency-inversion violations for concrete-heavy modules", () => {
    const graph: FeatureGraph = {
      repository: "test", revision: "abc", query: "routes",
      generatedAt: "2026-01-01T00:00:00.000Z", providers: ["test"],
      nodes: [
        { id: "service:OrderService", kind: "service", label: "OrderService", file: "app/services/order_service.rb", metadata: {}, evidence: [] },
        { id: "model:Order", kind: "model", label: "Order", file: "app/models/order.rb", metadata: {}, evidence: [] },
        { id: "model:Customer", kind: "model", label: "Customer", file: "app/models/customer.rb", metadata: {}, evidence: [] },
        { id: "service:Mailer", kind: "service", label: "Mailer", file: "app/services/mailer.rb", metadata: {}, evidence: [] },
      ],
      edges: [
        { id: "e1", source: "service:OrderService", target: "model:Order", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
        { id: "e2", source: "service:OrderService", target: "model:Customer", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
        { id: "e3", source: "service:OrderService", target: "service:Mailer", kind: "calls", confidence: "explicit", evidence: [{ provider: "test", kind: "source_reference", description: "t" }] },
      ],
    };
    const report = analyzeSolid(graph, { principles: ["D"] });
    const dip = report.violations.find((v) => v.principle === "D");
    expect(dip).toBeDefined();
    expect(dip!.node.id).toBe("service:OrderService");
    expect(dip!.reason).toContain("depends directly on 3 concrete components");
    expect(report.summary.dipViolations).toBe(1);
    expect(report.requestedPrinciples).toEqual(["D"]);
  });

  it("handles empty graph", () => {
    const empty: FeatureGraph = { ...GRAPH, nodes: [], edges: [] };
    const report = analyzeSolid(empty);
    expect(report.totalClasses).toBe(0);
    expect(report.violationCount).toBe(0);
  });
});
