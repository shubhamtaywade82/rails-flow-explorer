import { describe, expect, it } from "vitest";
import {
  filterQualityGateReport,
  type QualityGateReport,
  type QualityViolation,
} from "../src/index.js";

function reportWith(violations: QualityViolation[], passed = false): QualityGateReport {
  const errors = violations.filter((v) => v.severity === "error").length;
  return {
    status: "ok",
    passed,
    totalViolations: violations.length,
    errors,
    warnings: violations.length - errors,
    violations,
    summary: {
      total: violations.length,
      complexityViolations: 0,
      deadCodeItems: 0,
      cycles: 0,
      solidViolations: 0,
      couplingViolations: 0,
      rubyCriticViolations: 0,
      rubocopViolations: 0,
      brakemanViolations: 0,
      bundlerAuditViolations: 0,
      railsCheckViolations: 0,
    },
  };
}

const WARNING: QualityViolation = {
  rule: "method_lines",
  node: "Order#total",
  file: "app/models/order.rb",
  line: 10,
  message: "Method too long",
  severity: "warning",
  fingerprint: "fp-warning",
};
const ERROR: QualityViolation = {
  rule: "dead_code_unreferenced_class",
  node: "service:Unused",
  file: "app/services/unused.rb",
  line: 3,
  message: "Unused class",
  severity: "error",
  fingerprint: "fp-error",
};

describe("quality gate ratchet", () => {
  it("fails on a new warning that is outside the baseline when ratchet is on", () => {
    const report = reportWith([WARNING], true);
    const plain = filterQualityGateReport(report, { baseline: new Set(["fp-other"]) });
    expect(plain.passed).toBe(true);
    expect(plain.baseline).toEqual({ suppressed: 0 });

    const ratcheted = filterQualityGateReport(report, {
      baseline: new Set(["fp-other"]),
      ratchet: true,
    });
    expect(ratcheted.passed).toBe(false);
    expect(ratcheted.totalViolations).toBe(1);
    expect(ratcheted.baseline).toEqual({ suppressed: 0, stale: 1, ratchet: true });
  });

  it("reports stale baseline entries and fails on them only in strict mode", () => {
    const report = reportWith([WARNING], true);
    const lenient = filterQualityGateReport(report, {
      baseline: new Set(["fp-warning", "fp-fixed-long-ago"]),
      ratchet: true,
    });
    expect(lenient.passed).toBe(true);
    expect(lenient.baseline).toEqual({ suppressed: 1, stale: 1, ratchet: true });

    const strict = filterQualityGateReport(report, {
      baseline: new Set(["fp-warning", "fp-fixed-long-ago"]),
      ratchet: true,
      ratchetStrict: true,
    });
    expect(strict.passed).toBe(false);
    expect(strict.baseline).toEqual({ suppressed: 1, stale: 1, ratchet: true });
    expect(strict.violations).toHaveLength(0);
  });

  it("keeps existing behaviour when ratchet is off and the baseline is clean", () => {
    const report = reportWith([WARNING, ERROR], false);
    const result = filterQualityGateReport(report, { baseline: new Set(["fp-warning", "fp-error"]) });
    expect(result.passed).toBe(true);
    expect(result.baseline).toEqual({ suppressed: 2 });
    expect(result.baseline).not.toHaveProperty("stale");
  });

  it("ignores ratchet when no baseline is given", () => {
    const report = reportWith([WARNING], true);
    const result = filterQualityGateReport(report, { ratchet: true, ratchetStrict: true });
    expect(result.passed).toBe(true);
    expect(result.baseline).toBeUndefined();
  });
});
