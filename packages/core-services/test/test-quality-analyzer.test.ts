import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";

vi.mock("../src/testQualityScanner.js", () => ({ scanTestQuality: vi.fn() }));

import { analyzeTestQuality } from "../src/testQualityAnalyzer.js";
import { scanTestQuality } from "../src/testQualityScanner.js";

const GRAPH: FeatureGraph = {
  repository: "test",
  revision: "abc",
  query: "routes",
  generatedAt: "2026-01-01T00:00:00.000Z",
  providers: ["test"],
  nodes: [
    { id: "route:GET:/orders", kind: "route", label: "GET /orders", metadata: {}, evidence: [] },
    { id: "service:OrderService", kind: "service", label: "OrderService", file: "app/services/order_service.rb", metadata: {}, evidence: [] },
    { id: "model:Order", kind: "model", label: "Order", file: "app/models/order.rb", metadata: {}, evidence: [] },
    { id: "test:spec/services/order_service_spec.rb", kind: "test", label: "spec/services/order_service_spec.rb", metadata: {}, evidence: [] },
  ],
  edges: [
    {
      id: "e1",
      source: "service:OrderService",
      target: "test:spec/services/order_service_spec.rb",
      kind: "tested_by",
      confidence: "inferred",
      evidence: [],
    },
  ],
};

function signal(overrides: Partial<{
  testMethods: number;
  assertions: number;
  mocks: number;
  hasSetup: boolean;
  hasTeardown: boolean;
  sharedStateWrites: number;
  orderDependenceHooks: number;
}> = {}) {
  return {
    testMethods: 2,
    assertions: 4,
    mocks: 0,
    hasSetup: false,
    hasTeardown: false,
    sharedStateWrites: 0,
    orderDependenceHooks: 0,
    ...overrides,
  };
}

describe("analyzeTestQuality", () => {
  beforeEach(() => {
    vi.mocked(scanTestQuality).mockReset();
  });

  it("computes coverage, ratios, and metric summaries", async () => {
    vi.mocked(scanTestQuality).mockResolvedValueOnce({
      status: "ok",
      files: {
        "spec/services/order_service_spec.rb": signal({ hasSetup: true }),
        "spec/models/order_spec.rb": signal({ testMethods: 1, assertions: 2 }),
      },
    });

    const report = await analyzeTestQuality("/repo", GRAPH);
    expect(report.status).toBe("ok");
    expect(report.totalTestFiles).toBe(2);
    expect(report.totalSourceFiles).toBe(2);
    expect(report.testToCodeRatio).toBe(1);
    expect(report.coverage.tested).toEqual(["app/services/order_service.rb"]);
    expect(report.coverage.untested).toEqual(["app/models/order.rb"]);
    expect(report.coverage.ratio).toBe(0.5);
    expect(report.summary.totalTests).toBe(3);
    expect(report.summary.totalAssertions).toBe(6);
    expect(report.summary.avgAssertionDensity).toBe(2);
    const serviceMetric = report.metrics.find((m) => m.testFile === "spec/services/order_service_spec.rb");
    expect(serviceMetric?.hasSetup).toBe(true);
  });

  it("flags test smells with findings and deduplicated suggestions", async () => {
    vi.mocked(scanTestQuality).mockResolvedValueOnce({
      status: "ok",
      files: {
        "spec/bad_spec.rb": signal({
          testMethods: 25,
          assertions: 1,
          mocks: 8,
          sharedStateWrites: 2,
          orderDependenceHooks: 1,
        }),
        "spec/empty_spec.rb": signal({ testMethods: 1, assertions: 0 }),
      },
    });

    const report = await analyzeTestQuality("/repo", GRAPH);
    const bad = report.metrics.find((m) => m.testFile === "spec/bad_spec.rb");
    expect(bad?.smells).toEqual([
      "low_assertion_density",
      "excessive_mocking",
      "shared_mutable_state",
      "order_dependence",
      "too_many_tests",
    ]);
    const empty = report.metrics.find((m) => m.testFile === "spec/empty_spec.rb");
    expect(empty?.smells).toEqual(["no_assertions"]);
    expect(report.summary.testsWithSmells).toBe(2);
    expect(report.smells.length).toBe(6);
    expect(report.suggestions.length).toBe(6);
  });

  it("uses configurable thresholds", async () => {
    vi.mocked(scanTestQuality).mockResolvedValueOnce({
      status: "ok",
      files: { "spec/order_spec.rb": signal({ testMethods: 2, assertions: 3, mocks: 2 }) },
    });

    const report = await analyzeTestQuality("/repo", GRAPH, { maxMocksPerFile: 1, maxTestsPerFile: 1 });
    expect(report.metrics[0]?.smells).toContain("excessive_mocking");
    expect(report.metrics[0]?.smells).toContain("too_many_tests");
  });

  it("filters metrics, coverage, and summary by focus", async () => {
    vi.mocked(scanTestQuality).mockResolvedValueOnce({
      status: "ok",
      files: {
        "spec/services/order_service_spec.rb": signal({ testMethods: 2, assertions: 4 }),
        "spec/models/order_spec.rb": signal({ testMethods: 1, assertions: 0 }),
      },
    });

    const report = await analyzeTestQuality("/repo", GRAPH, {}, "app/services/order_service.rb");
    expect(report.focus).toBe("app/services/order_service.rb");
    expect(report.totalTestFiles).toBe(1);
    expect(report.metrics.map((m) => m.testFile)).toEqual(["spec/services/order_service_spec.rb"]);
    expect(report.coverage.tested).toEqual(["app/services/order_service.rb"]);
    expect(report.coverage.untested).toEqual([]);
    expect(report.coverage.ratio).toBe(1);
    expect(report.totalSourceFiles).toBe(1);
    expect(report.summary.totalTests).toBe(2);
    expect(report.summary.smellCount).toBe(0);
    expect(report.untestedSources).toEqual([]);
  });

  it("matches camelCase symbol focus and test file focus", async () => {
    vi.mocked(scanTestQuality).mockResolvedValueOnce({
      status: "ok",
      files: {
        "spec/services/order_service_spec.rb": signal({ assertions: 0 }),
        "spec/models/order_spec.rb": signal({ assertions: 2 }),
      },
    });
    const symbol = await analyzeTestQuality("/repo", GRAPH, {}, "OrderService");
    expect(symbol.metrics.map((m) => m.testFile)).toEqual(["spec/services/order_service_spec.rb"]);
    expect(symbol.smells).toHaveLength(1);
    expect(symbol.coverage.tested).toEqual(["app/services/order_service.rb"]);

    vi.mocked(scanTestQuality).mockResolvedValueOnce({
      status: "ok",
      files: {
        "spec/services/order_service_spec.rb": signal({ assertions: 2 }),
        "spec/models/order_spec.rb": signal({ assertions: 0 }),
      },
    });
    const testFile = await analyzeTestQuality("/repo", GRAPH, {}, "spec/models/order_spec.rb");
    expect(testFile.metrics.map((m) => m.testFile)).toEqual(["spec/models/order_spec.rb"]);
    expect(testFile.coverage.untested).toEqual(["app/models/order.rb"]);
  });

  it("returns an empty focused report when nothing matches", async () => {
    vi.mocked(scanTestQuality).mockResolvedValueOnce({
      status: "ok",
      files: { "spec/services/order_service_spec.rb": signal() },
    });
    const report = await analyzeTestQuality("/repo", GRAPH, {}, "nonexistent");
    expect(report.totalTestFiles).toBe(0);
    expect(report.totalSourceFiles).toBe(0);
    expect(report.coverage).toEqual({ tested: [], untested: [], ratio: 0 });
    expect(report.smells).toEqual([]);
  });

  it("propagates scanner status and failure reason", async () => {
    vi.mocked(scanTestQuality).mockResolvedValueOnce({
      status: "unavailable",
      reason: "ruby missing",
      files: {},
    });
    const report = await analyzeTestQuality("/repo", GRAPH);
    expect(report.status).toBe("unavailable");
    expect(report.reason).toBe("ruby missing");
    expect(report.metrics).toEqual([]);
  });

  it("handles an empty graph and no test files", async () => {
    vi.mocked(scanTestQuality).mockResolvedValueOnce({ status: "ok", files: {} });
    const report = await analyzeTestQuality("/repo", { ...GRAPH, nodes: [], edges: [] });
    expect(report.totalTestFiles).toBe(0);
    expect(report.testToCodeRatio).toBe(0);
    expect(report.smells).toEqual([]);
  });
});
