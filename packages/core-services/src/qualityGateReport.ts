import { createHash } from "node:crypto";
import type {
  QualityGateReport,
  QualityGateSummary,
  QualityViolation,
} from "./qualityGate.js";

type GateFieldKey =
  | "passed"
  | "totalViolations"
  | "errors"
  | "warnings"
  | "violations"
  | "summary";

export type QualityGateFields = Pick<QualityGateReport, GateFieldKey>;

/**
 * Stable finding identity used by baselines. Line numbers are deliberately excluded so code
 * movement does not turn an existing finding into a new one; cycles include their path because
 * each cycle gets its own entry.
 */
export function violationFingerprint(violation: QualityViolation): string {
  const parts = [violation.rule, violation.file, violation.node ?? ""];
  if (violation.rule === "circular_dependency") parts.push(violation.message);
  return createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 16);
}

type RuleFamily =
  | "complexity"
  | "dead_code"
  | "cycles"
  | "solid"
  | "coupling"
  | "rubycritic"
  | "rubocop"
  | "brakeman"
  | "bundler_audit"
  | "rails_checks"
  | "other";

const COMPLEXITY_RULES = new Set(["method_lines", "class_lines", "cyclomatic", "parameters", "nesting"]);

function ruleFamily(rule: string): RuleFamily {
  if (COMPLEXITY_RULES.has(rule)) return "complexity";
  if (rule.startsWith("dead_code_")) return "dead_code";
  if (rule === "circular_dependency") return "cycles";
  if (rule === "srp_violation") return "solid";
  if (rule === "high_coupling") return "coupling";
  if (rule.startsWith("rubycritic_")) return "rubycritic";
  if (rule.startsWith("rubocop_")) return "rubocop";
  if (rule.startsWith("brakeman_")) return "brakeman";
  if (rule.startsWith("bundler_audit_")) return "bundler_audit";
  if (rule.startsWith("rails_")) return "rails_checks";
  if (rule === "tests_unavailable" || rule === "tests_failed"
    || rule === "coverage_unavailable" || rule === "coverage_failed"
    || rule === "zeitwerk_unavailable" || rule === "zeitwerk_failed") return "rails_checks";
  return "other";
}

export function summarizeViolations(violations: readonly QualityViolation[]): QualityGateSummary {
  const summary: QualityGateSummary = {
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
  };
  for (const violation of violations) {
    const family = ruleFamily(violation.rule);
    if (family === "complexity") summary.complexityViolations += 1;
    else if (family === "dead_code") summary.deadCodeItems += 1;
    else if (family === "cycles") summary.cycles += 1;
    else if (family === "solid") summary.solidViolations += 1;
    else if (family === "coupling") summary.couplingViolations += 1;
    else if (family === "rubycritic") summary.rubyCriticViolations += 1;
    else if (family === "rubocop") summary.rubocopViolations += 1;
    else if (family === "brakeman") summary.brakemanViolations += 1;
    else if (family === "bundler_audit") summary.bundlerAuditViolations += 1;
    else if (family === "rails_checks") summary.railsCheckViolations += 1;
  }
  return summary;
}

export function buildGateFields(
  violations: readonly QualityViolation[],
  failOnError: boolean,
): QualityGateFields {
  const list = [...violations];
  const errors = list.filter((violation) => violation.severity === "error").length;
  const warnings = list.length - errors;
  return {
    passed: failOnError ? errors === 0 : true,
    totalViolations: list.length,
    errors,
    warnings,
    violations: list,
    summary: summarizeViolations(list),
  };
}
