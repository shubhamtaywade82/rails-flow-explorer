import type { QualityGateReport, QualityViolation } from "./qualityGate.js";
import { violationFingerprint } from "./qualityGateReport.js";

export interface SarifLog {
  $schema: string;
  version: string;
  runs: SarifRun[];
}

export interface SarifRun {
  tool: { driver: { name: string; version: string; rules: SarifRule[] } };
  results: SarifResult[];
}

export interface SarifRule {
  id: string;
  name: string;
  shortDescription: { text: string };
  defaultConfiguration: { level: "error" | "warning" | "note" };
}

export interface SarifResult {
  ruleId: string;
  level: "error" | "warning" | "note";
  message: { text: string };
  partialFingerprints: Record<string, string>;
  locations: Array<{
    physicalLocation: {
      artifactLocation: { uri: string };
      region?: { startLine: number };
    };
  }>;
  relatedLocations?: Array<{
    physicalLocation: {
      artifactLocation: { uri: string };
    };
  }>;
}

const RULE_DESCRIPTIONS: Record<string, string> = {
  method_lines: "Method exceeds line limit",
  class_lines: "Class exceeds line limit",
  cyclomatic: "Cyclomatic complexity exceeds threshold",
  parameters: "Too many parameters",
  nesting: "Nesting depth exceeds threshold",
  dead_code_unused_method: "Potentially unused method",
  dead_code_unreferenced_class: "Potentially unreferenced class",
  dead_code_orphaned_test: "Orphaned test (no linked source)",
  dead_code_unrouted_controller: "Controller with no route",
  dead_code_dangling_route: "Route with no controller target",
  circular_dependency: "Circular dependency detected",
  srp_violation: "Single Responsibility Principle violation",
  high_coupling: "High afferent coupling",
};

const RUBYCRITIC_ANALYZER_NAMES: Record<string, string> = { reek: "Reek", flay: "Flay", flog: "Flog" };

function describeRubyCriticRule(id: string): string | null {
  if (id === "rubycritic_unavailable") return "RubyCritic is required but unavailable";
  if (id === "rubycritic_failed") return "RubyCritic is required but analysis failed";
  const match = /^rubycritic_(reek|flay|flog)_(.+)$/.exec(id);
  if (!match) return null;
  const analyzer = RUBYCRITIC_ANALYZER_NAMES[match[1]!]!;
  return `RubyCritic ${analyzer} finding: ${match[2]!.replace(/_/g, " ")}`;
}

function describeRule(id: string): string {
  if (id.startsWith("forbidden_pattern_")) return `Forbidden design pattern: ${id.slice("forbidden_pattern_".length)}`;
  return describeRubyCriticRule(id) ?? RULE_DESCRIPTIONS[id] ?? id;
}

function relatedLocations(violation: QualityViolation): SarifResult["relatedLocations"] {
  const files = (violation.relatedFiles ?? []).filter((file) => file !== violation.file);
  if (files.length === 0) return undefined;
  return files.map((file) => ({ physicalLocation: { artifactLocation: { uri: file } } }));
}

export function toSarif(report: QualityGateReport, toolVersion = "0.6.0"): SarifLog {
  const ruleIds = [...new Set(report.violations.map((v) => v.rule))];

  const rules: SarifRule[] = ruleIds.map((id) => ({
    id,
    name: id.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    shortDescription: { text: describeRule(id) },
    defaultConfiguration: {
      level: report.violations.find((v) => v.rule === id)?.severity === "error" ? "error" : "warning",
    },
  }));

  const results: SarifResult[] = report.violations.map((v) => {
    const related = relatedLocations(v);
    return {
      ruleId: v.rule,
      level: v.severity === "error" ? "error" : "warning",
      message: { text: v.message },
      partialFingerprints: { "rfe/violation/v1": v.fingerprint ?? violationFingerprint(v) },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: v.file },
            ...(v.line ? { region: { startLine: v.line } } : {}),
          },
        },
      ],
      ...(related ? { relatedLocations: related } : {}),
    };
  });

  return {
    $schema: "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/main/sarif-2.1.0/schema/sarif-schema-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: { driver: { name: "rails-flow-explorer", version: toolVersion, rules } },
        results,
      },
    ],
  };
}
