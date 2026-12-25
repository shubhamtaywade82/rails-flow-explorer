import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { analyzeSolid, type SolidOptions, type SolidReport } from "./solidAnalyzer.js";
import { detectPatterns, type PatternReport } from "./patternDetector.js";

export { analyzeSolid, IMPLEMENTED_SOLID_PRINCIPLES, type SolidOptions, type SolidPrinciple, type SolidReport, type SrViolation } from "./solidAnalyzer.js";
export { detectPatterns, type PatternOptions, type PatternReport, type PatternMatch, type DesignPattern } from "./patternDetector.js";

export interface SolidAuditReport {
  status: "ok";
  solid: SolidReport;
  patterns: PatternReport;
  summary: {
    totalViolations: number;
    totalPatterns: number;
    srpViolations: number;
    dipViolations: number;
  };
}

export function analyzeSolidAudit(graph: FeatureGraph, options: SolidOptions = {}): SolidAuditReport {
  const solid = analyzeSolid(graph, options);
  const patterns = detectPatterns(graph);
  return {
    status: "ok",
    solid,
    patterns,
    summary: {
      totalViolations: solid.violationCount,
      totalPatterns: patterns.matches.length,
      srpViolations: solid.violations.filter((v) => v.principle === "S").length,
      dipViolations: solid.violations.filter((v) => v.principle === "D").length,
    },
  };
}