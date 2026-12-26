import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { loadConfig } from "./configLoader.js";
import { analyzeComplexity, type ComplexityReport } from "./complexityReport.js";
import { detectDeadCode, type DeadCodeReport } from "./deadCodeAnalyzer.js";
import { detectCycles, type CycleReport } from "./cycleDetector.js";
import { analyzeSolid, type SolidReport } from "./solidAnalyzer.js";
import { detectPatterns, type PatternReport } from "./patternDetector.js";
import { computeCoupling, type CouplingReport } from "./couplingAnalyzer.js";
import { analyzeTestQuality, type TestQualityReport } from "./testQualityAnalyzer.js";
import { buildQualityGateReport, type QualityGateReport } from "./qualityGate.js";

export interface QualityOverviewOptions {
  configPath?: string;
  /** Include low-confidence name-only pattern matches in the patterns report. */
  includeUndocumentedPatterns?: boolean;
  /** Optional progress callback for long-running analysis. */
  onProgress?: (step: string) => void;
}

export interface QualityOverviewReport {
  status: "ok";
  query: string;
  revision: string;
  generatedAt: string;
  gate: QualityGateReport;
  complexity: ComplexityReport;
  deadCode: DeadCodeReport;
  cycles: CycleReport;
  solid: SolidReport;
  patterns: PatternReport;
  coupling: CouplingReport;
  testQuality: TestQualityReport;
}

/**
 * Run every quality analyzer once against the same graph and derive the gate
 * from those results, so the dashboard and the gate always agree.
 */
export async function analyzeQualityOverview(
  repoPath: string,
  graph: FeatureGraph,
  options: QualityOverviewOptions = {},
): Promise<QualityOverviewReport> {
  const progress = options.onProgress ?? (() => undefined);
  const config = await loadConfig(repoPath, options.configPath);
  progress("loading configuration");
  const complexity = await analyzeComplexity(repoPath, config);
  progress("complexity analysis complete");
  const deadCode = detectDeadCode(graph);
  progress("dead-code analysis complete");
  const cycles = detectCycles(graph);
  progress("cycle detection complete");
  const solid = analyzeSolid(graph);
  progress("SOLID audit complete");
  const coupling = computeCoupling(graph);
  progress("coupling analysis complete");
  const defaultPatterns = detectPatterns(graph);
  const patterns = options.includeUndocumentedPatterns ? detectPatterns(graph, { includeUndocumented: true }) : defaultPatterns;
  progress("pattern detection complete");
  const testQuality = await analyzeTestQuality(repoPath, graph);
  progress("test-quality analysis complete");
  const gate = buildQualityGateReport(
    graph,
    { complexity, deadCode, cycles, solid, coupling, patterns: defaultPatterns },
    config,
  );
  return {
    status: "ok",
    query: graph.query,
    revision: graph.revision,
    generatedAt: new Date().toISOString(),
    gate,
    complexity,
    deadCode,
    cycles,
    solid,
    patterns,
    coupling,
    testQuality,
  };
}
