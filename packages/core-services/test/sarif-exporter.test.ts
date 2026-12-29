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
    rubyCriticViolations: 0,
    rubocopViolations: 0,
    brakemanViolations: 0,
    bundlerAuditViolations: 0,
      railsCheckViolations: 0,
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

  it("exports RubyCritic findings with analyst-specific rules, fingerprints and related locations", () => {
    const sarif = toSarif({
      ...REPORT,
      violations: [
        {
          rule: "rubycritic_flay_duplicate_code",
          node: "Identical code",
          file: "app/models/copy.rb",
          line: 2,
          message: "Identical code: found in 2 nodes",
          severity: "warning",
          fingerprint: "rc-fp-1",
          relatedFiles: ["app/models/order.rb"],
        },
        {
          rule: "rubycritic_flog_high_complexity",
          node: "Copy#total",
          file: "app/models/copy.rb",
          line: 4,
          message: "Copy#total: has a flog score of 42",
          severity: "warning",
          fingerprint: "rc-fp-2",
        },
        {
          rule: "rubycritic_reek_long_parameter_list",
          node: "Copy#total",
          file: "app/models/copy.rb",
          line: 4,
          message: "Copy#total: has 5 parameters",
          severity: "warning",
          fingerprint: "rc-fp-3",
        },
        {
          rule: "rubycritic_unavailable",
          file: ".rfe.yml",
          message: "RubyCritic is required but unavailable: rubycritic is not runnable",
          severity: "error",
        },
      ],
    }, "1.2.3");

    const run = sarif.runs[0]!;
    const flayRule = run.tool.driver.rules.find((rule) => rule.id === "rubycritic_flay_duplicate_code");
    const flogRule = run.tool.driver.rules.find((rule) => rule.id === "rubycritic_flog_high_complexity");
    const reekRule = run.tool.driver.rules.find((rule) => rule.id === "rubycritic_reek_long_parameter_list");
    const unavailableRule = run.tool.driver.rules.find((rule) => rule.id === "rubycritic_unavailable");
    expect(flayRule?.shortDescription.text).toMatch(/Flay.*duplicate code/i);
    expect(flogRule?.shortDescription.text).toMatch(/Flog.*high complexity/i);
    expect(reekRule?.shortDescription.text).toMatch(/Reek.*long parameter list/i);
    expect(unavailableRule?.shortDescription.text).toMatch(/RubyCritic.*unavailable/i);

    const duplicate = run.results.find((result) => result.ruleId === "rubycritic_flay_duplicate_code");
    expect(duplicate).toMatchObject({
      level: "warning",
      partialFingerprints: { "rfe/violation/v1": "rc-fp-1" },
      locations: [{
        physicalLocation: {
          artifactLocation: { uri: "app/models/copy.rb" },
          region: { startLine: 2 },
        },
      }],
      relatedLocations: [{
        physicalLocation: { artifactLocation: { uri: "app/models/order.rb" } },
      }],
    });
    expect(run.results.find((result) => result.ruleId === "rubycritic_unavailable")?.level).toBe("error");
    expect(run.tool.driver.rules.map((rule) => rule.id)).not.toContain("cyclomatic");
  });

  it("exports external quality findings with readable provider rule descriptions and fingerprints", () => {
    const sarif = toSarif({
      ...REPORT,
      violations: [
        {
          rule: "rubocop_metrics_method_length",
          file: "app/models/user.rb",
          line: 5,
          message: "Method has too many lines. [40/10]",
          severity: "error",
          fingerprint: "ext-fp-1",
        },
        {
          rule: "brakeman_redirect",
          file: "app/controllers/users_controller.rb",
          line: 3,
          message: "Possible unprotected redirect",
          severity: "error",
          fingerprint: "ext-fp-2",
        },
        {
          rule: "bundler_audit_cve_2018_16471",
          file: "Gemfile.lock",
          message: "Possible XSS vulnerability in Rack (rack 2.0.1)",
          severity: "warning",
          fingerprint: "ext-fp-3",
        },
        {
          rule: "rubocop_unavailable",
          file: ".rfe.yml",
          message: "RuboCop is required but unavailable: rubocop is not runnable",
          severity: "error",
        },
        {
          rule: "brakeman_failed",
          file: ".rfe.yml",
          message: "Brakeman is required but failed: brakeman analysis timed out",
          severity: "error",
        },
        {
          rule: "bundler_audit_unavailable",
          file: ".rfe.yml",
          message: "bundler-audit is required but unavailable: bundler-audit is not runnable",
          severity: "error",
        },
      ],
    }, "1.2.3");

    const run = sarif.runs[0]!;
    const description = (id: string) => run.tool.driver.rules.find((rule) => rule.id === id)?.shortDescription.text;
    expect(description("rubocop_metrics_method_length")).toBe("RuboCop finding: metrics method length");
    expect(description("brakeman_redirect")).toBe("Brakeman security warning: redirect");
    expect(description("bundler_audit_cve_2018_16471")).toBe("bundler-audit vulnerability: CVE-2018-16471");
    expect(description("rubocop_unavailable")).toBe("RuboCop is required but unavailable");
    expect(description("brakeman_failed")).toBe("Brakeman is required but analysis failed");
    expect(description("bundler_audit_unavailable")).toBe("bundler-audit is required but unavailable");

    expect(run.results.find((result) => result.ruleId === "rubocop_metrics_method_length")).toMatchObject({
      level: "error",
      partialFingerprints: { "rfe/violation/v1": "ext-fp-1" },
      locations: [{
        physicalLocation: {
          artifactLocation: { uri: "app/models/user.rb" },
          region: { startLine: 5 },
        },
      }],
    });
    expect(run.results.find((result) => result.ruleId === "bundler_audit_cve_2018_16471")).toMatchObject({
      level: "warning",
      partialFingerprints: { "rfe/violation/v1": "ext-fp-3" },
    });
    expect(run.results.find((result) => result.ruleId === "rubocop_unavailable")?.level).toBe("error");
  });
});
