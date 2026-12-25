import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { analyzeSolid, type SolidReport } from "./solidAnalyzer.js";
import { detectPatterns, type PatternReport } from "./patternDetector.js";

export { analyzeSolid, type SolidReport, type SrViolation } from "./solidAnalyzer.js";
export { detectPatterns, type PatternReport, type PatternMatch, type DesignPattern } from "./patternDetector.js";

export interface SolidAuditReport {
  status: "ok";
  solid: SolidReport;
  patterns: PatternReport;
  summary: {
    totalViolations: number;
    totalPatterns: number;
    srpViolations: number;
  };
}

export function analyzeSolidAudit(graph: FeatureGraph): SolidAuditReport {
  const solid = analyzeSolid(graph);
  const patterns = detectPatterns(graph);
  return {
    status: "ok",
    solid,
    patterns,
    summary: {
      totalViolations: solid.violationCount,
      totalPatterns: patterns.matches.length,
      srpViolations: solid.violationCount,
    },
  };
}