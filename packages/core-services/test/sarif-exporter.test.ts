import { describe, expect, it } from "vitest";
import type { QualityGateReport } from "../src/qualityGate.js";
import { toSarif } from "../src/sarifExporter.js";

const REPORT: QualityGateReport = {
  status: "ok",
  passed: false,
  totalViolations: 2,
  errors: 1,
  warnings: 1,
  violations: [
    {
      rule: "dead_code_unused_method",
      file: "app/services/order_service.rb",
      line: 12,
      message: "method unused",
      severity: "error",
    },
    {
      rule: "cyclomatic",
      file: "app/models/order.rb",
      message: "method too complex",
      severity: "warning",
    },
  ],
  summary: {
    total: 2,
    complexityViolations: 1,
    deadCodeItems: 1,
    cycles: 0,
    solidViolations: 0,
    couplingViolations: 0,
  },
};

describe("toSarif", () => {
  it("emits SARIF 2.1.0 with tool metadata, rules, and results", () => {
    const sarif = toSarif(REPORT, "9.9.9");
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.$schema).toContain("sarif-2.1.0");
    const run = sarif.runs[0]!;
    expect(run.tool.driver).toMatchObject({ name: "rails-flow-explorer", version: "9.9.9" });
    expect(run.tool.driver.rules.map((rule) => rule.id)).toEqual([
      "dead_code_unused_method",
      "cyclomatic",
    ]);
    expect(run.tool.driver.rules[0]).toMatchObject({
      name: "Dead Code Unused Method",
      shortDescription: { text: "Potentially unused method" },
      defaultConfiguration: { level: "error" },
    });
    expect(run.results).toHaveLength(2);
    expect(run.results[0]).toMatchObject({
      ruleId: "dead_code_unused_method",
      level: "error",
      message: { text: "method unused" },
      locations: [{
        physicalLocation: {
          artifactLocation: { uri: "app/services/order_service.rb" },
          region: { startLine: 12 },
        },
      }],
    });
    expect(run.results[1]?.locations[0]?.physicalLocation.region).toBeUndefined();
  });

  it("describes forbidden-pattern rules derived from the pattern name", () => {
    const sarif = toSarif({
      ...REPORT,
      violations: [{
        rule: "forbidden_pattern_service_object",
        file: "app/services/order_service.rb",
        message: "Forbidden pattern",
        severity: "error",
      }],
    });
    expect(sarif.runs[0]!.tool.driver.rules[0]?.shortDescription.text)
      .toBe("Forbidden design pattern: service_object");
  });

  it("emits zero results for a clean report", () => {
    const sarif = toSarif({ ...REPORT, violations: [], totalViolations: 0, errors: 0, warnings: 0 });
    expect(sarif.runs[0]!.results).toEqual([]);
    expect(sarif.runs[0]!.tool.driver.rules).toEqual([]);
  });
});
