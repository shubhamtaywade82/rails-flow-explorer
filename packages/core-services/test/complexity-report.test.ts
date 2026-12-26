import { describe, expect, it, vi } from "vitest";
import { analyzeComplexity } from "../src/complexityReport.js";

vi.mock("../src/complexityAnalyzer.js", () => ({
  scanComplexity: vi.fn(),
}));

import { scanComplexity } from "../src/complexityAnalyzer.js";

describe("analyzeComplexity", () => {
  it("returns violations for methods exceeding thresholds", async () => {
    vi.mocked(scanComplexity).mockResolvedValueOnce({
      status: "ok",
      files: {
        "app/services/foo.rb": {
          classes: {
            Foo: {
              lines: 50,
              methods: {
                bar: { lines: 40, cyclomatic: 15, parameters: 6, nesting: 4, assignments: 2, startLine: 12 },
                baz: { lines: 5, cyclomatic: 1, parameters: 0, nesting: 0, assignments: 0 },
              },
              instanceVariables: 2,
            },
          },
        },
      },
    });

    const report = await analyzeComplexity("/tmp/testrepo", {
      maxMethodLines: 30,
      maxClassLines: 300,
      maxCyclomatic: 10,
      maxParameters: 4,
      maxNesting: 3,
    });

    expect(report.status).toBe("ok");
    expect(report.filesScanned).toBe(1);
    expect(report.totalMethods).toBe(2);
    expect(report.totalViolations).toBe(4); // lines, cyclomatic, params, nesting
    expect(report.violations.map((v) => v.metric)).toContain("method_lines");
    expect(report.violations.map((v) => v.metric)).toContain("cyclomatic");
    expect(report.violations.map((v) => v.metric)).toContain("parameters");
    expect(report.violations.map((v) => v.metric)).toContain("nesting");
    expect(report.hotspots.length).toBe(1);
    expect(report.hotspots[0].methodName).toBe("bar");
    expect(report.hotspots[0].metrics.startLine).toBe(12);
    expect(report.violations.find((v) => v.metric === "cyclomatic")?.line).toBe(12);
    expect(report.summary.maxCyclomatic).toBe(15);
    expect(report.summary.avgLines).toBe(22.5);
  });

  it("returns empty when no violations", async () => {
    vi.mocked(scanComplexity).mockResolvedValueOnce({
      status: "ok",
      files: {
        "app/models/order.rb": {
          classes: {
            Order: {
              lines: 20,
              methods: { find: { lines: 5, cyclomatic: 1, parameters: 1, nesting: 0, assignments: 0 } },
              instanceVariables: 0,
            },
          },
        },
      },
    });

    const report = await analyzeComplexity("/tmp/testrepo");
    expect(report.totalViolations).toBe(0);
    expect(report.hotspots.length).toBe(0);
  });

  it("propagates scan failure", async () => {
    vi.mocked(scanComplexity).mockResolvedValueOnce({
      status: "unavailable",
      reason: "ruby not found",
      files: {},
    });

    const report = await analyzeComplexity("/tmp/testrepo");
    expect(report.status).toBe("unavailable");
    expect(report.reason).toBe("ruby not found");
  });

  it("sorts hotspots by the requested metric", async () => {
    vi.mocked(scanComplexity).mockResolvedValueOnce({
      status: "ok",
      files: {
        "app/a.rb": {
          classes: {
            A: {
              lines: 20,
              methods: {
                long_and_simple: { lines: 35, cyclomatic: 2, parameters: 0, nesting: 0, assignments: 0 },
                short_and_branchy: { lines: 5, cyclomatic: 12, parameters: 0, nesting: 0, assignments: 0 },
              },
              instanceVariables: 0,
            },
          },
        },
      },
    });
    const byLines = await analyzeComplexity("/tmp/testrepo", undefined, "lines");
    expect(byLines.hotspots.map((h) => h.methodName)).toEqual(["long_and_simple", "short_and_branchy"]);
    vi.mocked(scanComplexity).mockResolvedValueOnce({
      status: "ok",
      files: {
        "app/a.rb": {
          classes: {
            A: {
              lines: 20,
              methods: {
                long_and_simple: { lines: 35, cyclomatic: 2, parameters: 0, nesting: 0, assignments: 0 },
                short_and_branchy: { lines: 5, cyclomatic: 12, parameters: 0, nesting: 0, assignments: 0 },
              },
              instanceVariables: 0,
            },
          },
        },
      },
    });
    const byCyclomatic = await analyzeComplexity("/tmp/testrepo", undefined, "cyclomatic");
    expect(byCyclomatic.hotspots.map((h) => h.methodName)).toEqual(["short_and_branchy", "long_and_simple"]);
  });

  it("flags class-level violations", async () => {
    vi.mocked(scanComplexity).mockResolvedValueOnce({
      status: "ok",
      files: {
        "app/models/god.rb": {
          classes: {
            God: {
              lines: 400,
              methods: { do_all: { lines: 10, cyclomatic: 1, parameters: 0, nesting: 0, assignments: 0 } },
              instanceVariables: 5,
            },
          },
        },
      },
    });

    const report = await analyzeComplexity("/tmp/testrepo");
    expect(report.violations.some((v) => v.metric === "class_lines")).toBe(true);
  });
});