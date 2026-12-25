import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { loadConfig } from "./configLoader.js";
import { analyzeComplexity } from "./complexityReport.js";
import { detectDeadCode } from "./deadCodeAnalyzer.js";
import { detectCycles } from "./cycleDetector.js";
import { analyzeSolid } from "./solidAnalyzer.js";
import { detectPatterns } from "./patternDetector.js";
import { computeCoupling } from "./couplingAnalyzer.js";

export interface QualityViolation {
  rule: string;
  file: string;
  line?: number;
  message: string;
  severity: "error" | "warning";
}

export interface QualityGateReport {
  status: "ok";
  passed: boolean;
  totalViolations: number;
  errors: number;
  warnings: number;
  violations: QualityViolation[];
  summary: {
    complexityViolations: number;
    deadCodeItems: number;
    cycles: number;
    solidViolations: number;
    couplingViolations: number;
  };
}

export async function runQualityGate(
  repoPath: string,
  graph: FeatureGraph,
  configPath?: string,
): Promise<QualityGateReport> {
  const config = await loadConfig(repoPath, configPath);
  const violations: QualityViolation[] = [];

  // Complexity
  const complexity = await analyzeComplexity(repoPath, {
    maxMethodLines: config.maxMethodLines,
    maxClassLines: config.maxClassLines,
    maxCyclomatic: config.maxCyclomatic,
    maxParameters: config.maxParameters,
    maxNesting: config.maxNesting,
  });
  for (const v of complexity.violations) {
    violations.push({ rule: v.metric, file: v.file, message: v.message, severity: "warning" });
  }

  // Dead code
  const deadCode = detectDeadCode(graph);
  for (const item of deadCode.items) {
    violations.push({
      rule: `dead_code_${item.kind}`,
      file: item.node.file ?? "unknown",
      message: item.reason,
      severity: item.confidence === "high" ? "error" : "warning",
    });
  }

  // Cycles
  const cycles = detectCycles(graph);
  for (const cycle of cycles.cycles) {
    violations.push({
      rule: "circular_dependency",
      file: cycle.nodes[0]?.file ?? "unknown",
      message: `Circular dependency: ${cycle.nodes.map((n) => n.label).join(" -> ")}`,
      severity: "error",
    });
  }

  // SOLID
  const solid = analyzeSolid(graph);
  for (const v of solid.violations) {
    violations.push({
      rule: "srp_violation",
      file: v.node.file ?? "unknown",
      message: v.reason,
      severity: v.severity,
    });
  }

  // Coupling
  const coupling = computeCoupling(graph);
  for (const { node, metrics } of coupling.nodes) {
    if (metrics.afferent > config.maxCouplingAfferent) {
      violations.push({
        rule: "high_coupling",
        file: node.file ?? "unknown",
        message: `${node.label} has afferent coupling ${metrics.afferent} (threshold: ${config.maxCouplingAfferent})`,
        severity: "warning",
      });
    }
  }

  // Forbidden patterns
  const patterns = detectPatterns(graph);
  for (const forbidden of config.forbiddenPatterns) {
    const matches = patterns.matches.filter((m) => m.pattern === forbidden);
    for (const m of matches) {
      violations.push({
        rule: `forbidden_pattern_${forbidden}`,
        file: m.node.file ?? "unknown",
        message: `Forbidden pattern "${forbidden}" detected in ${m.node.label}`,
        severity: "error",
      });
    }
  }

  const errors = violations.filter((v) => v.severity === "error").length;
  const warnings = violations.filter((v) => v.severity === "warning").length;
  const passed = config.failOnError ? errors === 0 : true;

  return {
    status: "ok",
    passed,
    totalViolations: violations.length,
    errors,
    warnings,
    violations,
    summary: {
      complexityViolations: complexity.totalViolations,
      deadCodeItems: deadCode.deadCount,
      cycles: cycles.cycleCount,
      solidViolations: solid.violationCount,
      couplingViolations: violations.filter((v) => v.rule === "high_coupling").length,
    },
  };
}
