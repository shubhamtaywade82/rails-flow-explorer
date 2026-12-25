import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";
import { scanTestQuality, type TestFileSignal } from "./testQualityScanner.js";

export type TestSmell =
  | "no_assertions"
  | "low_assertion_density"
  | "excessive_mocking"
  | "shared_mutable_state"
  | "order_dependence"
  | "too_many_tests";

export interface TestQualityThresholds {
  maxTestsPerFile: number;
  maxMocksPerFile: number;
  minAssertionDensity: number;
}

export const DEFAULT_TEST_QUALITY_THRESHOLDS: TestQualityThresholds = {
  maxTestsPerFile: 20,
  maxMocksPerFile: 5,
  minAssertionDensity: 1,
};

export interface TestQualityMetric {
  testFile: string;
  testMethodCount: number;
  assertionCount: number;
  mockCount: number;
  assertionDensity: number;
  hasSetup: boolean;
  hasTeardown: boolean;
  smells: TestSmell[];
}

export interface TestSmellFinding {
  testFile: string;
  smell: TestSmell;
  message: string;
  suggestion: string;
}

export interface TestQualityReport {
  status: "ok" | "failed" | "unavailable";
  reason?: string;
  /** Normalized focus filter applied to test and source paths, when one was given. */
  focus?: string;
  totalTestFiles: number;
  totalSourceFiles: number;
  testToCodeRatio: number;
  coverage: {
    tested: string[];
    untested: string[];
    ratio: number;
  };
  metrics: TestQualityMetric[];
  smells: TestSmellFinding[];
  suggestions: string[];
  untestedSources: string[];
  summary: {
    totalTests: number;
    totalAssertions: number;
    totalMocks: number;
    avgAssertionDensity: number;
    testsWithSmells: number;
    smellCount: number;
    untestedCount: number;
  };
}

const SMELL_COPY: Record<TestSmell, { message: string; suggestion: string }> = {
  no_assertions: {
    message: "test file defines examples but contains no assertions",
    suggestion: "Add assertions or expectations that verify observable behavior.",
  },
  low_assertion_density: {
    message: "fewer than one assertion per test method",
    suggestion: "Split broad examples or add focused assertions per behavior.",
  },
  excessive_mocking: {
    message: "test file uses more than the allowed number of mocks/doubles",
    suggestion: "Reduce mock density and prefer real objects or focused fakes.",
  },
  shared_mutable_state: {
    message: "test file writes to class or global variables",
    suggestion: "Replace global/class variable mutation with per-example setup.",
  },
  order_dependence: {
    message: "test file uses before/after(:all|:context) hooks shared across examples",
    suggestion: "Move shared state into per-example before/setup hooks.",
  },
  too_many_tests: {
    message: "test file contains more tests than the configured limit",
    suggestion: "Split the test file by behavior or subject.",
  },
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function emptyReport(status: TestQualityReport["status"], reason?: string): TestQualityReport {
  return {
    status,
    ...(reason ? { reason } : {}),
    totalTestFiles: 0,
    totalSourceFiles: 0,
    testToCodeRatio: 0,
    coverage: { tested: [], untested: [], ratio: 0 },
    metrics: [],
    smells: [],
    suggestions: [],
    untestedSources: [],
    summary: {
      totalTests: 0,
      totalAssertions: 0,
      totalMocks: 0,
      avgAssertionDensity: 0,
      testsWithSmells: 0,
      smellCount: 0,
      untestedCount: 0,
    },
  };
}

function collectCoverage(graph: FeatureGraph): { tested: string[]; untested: string[]; sourceCount: number } {
  const testedIds = new Set(graph.edges.filter((e) => e.kind === "tested_by").map((e) => e.source));
  const sourceNodes = graph.nodes.filter(
    (n) => n.kind !== "test" && n.kind !== "route" && n.kind !== "database_table",
  );
  const pathOf = (n: GraphNode) => n.file ?? n.label;
  const tested = sourceNodes.filter((n) => testedIds.has(n.id)).map(pathOf);
  const untested = sourceNodes.filter((n) => !testedIds.has(n.id)).map(pathOf);
  return { tested: [...new Set(tested)], untested: [...new Set(untested)], sourceCount: sourceNodes.length };
}

function detectSmells(signal: TestFileSignal, density: number, thresholds: TestQualityThresholds): TestSmell[] {
  const smells: TestSmell[] = [];
  if (signal.testMethods > 0 && signal.assertions === 0) smells.push("no_assertions");
  if (signal.assertions > 0 && density < thresholds.minAssertionDensity) smells.push("low_assertion_density");
  if (signal.mocks > thresholds.maxMocksPerFile) smells.push("excessive_mocking");
  if (signal.sharedStateWrites > 0) smells.push("shared_mutable_state");
  if (signal.orderDependenceHooks > 0) smells.push("order_dependence");
  if (signal.testMethods > thresholds.maxTestsPerFile) smells.push("too_many_tests");
  return smells;
}

function buildMetric(
  testFile: string,
  signal: TestFileSignal,
  thresholds: TestQualityThresholds,
): TestQualityMetric {
  const density = signal.testMethods > 0 ? signal.assertions / signal.testMethods : 0;
  return {
    testFile,
    testMethodCount: signal.testMethods,
    assertionCount: signal.assertions,
    mockCount: signal.mocks,
    assertionDensity: round2(density),
    hasSetup: signal.hasSetup,
    hasTeardown: signal.hasTeardown,
    smells: detectSmells(signal, density, thresholds),
  };
}

function buildFindings(metrics: TestQualityMetric[]): TestSmellFinding[] {
  const findings: TestSmellFinding[] = [];
  for (const metric of metrics) {
    for (const smell of metric.smells) {
      const copy = SMELL_COPY[smell];
      findings.push({
        testFile: metric.testFile,
        smell,
        message: `${metric.testFile}: ${copy.message}`,
        suggestion: copy.suggestion,
      });
    }
  }
  return findings;
}

function average(values: number[]): number {
  return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function snakeCase(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

function fileStem(file: string): string {
  const base = (file.split("/").pop() ?? file).toLowerCase();
  return base.replace(/\.(rb|rake)$/, "").replace(/_(spec|test)$/, "");
}

function buildFocusMatcher(focus: string | undefined): ((file: string) => boolean) | undefined {
  const normalized = (focus ?? "").trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (!normalized) return undefined;
  const pathNeedles = [...new Set([normalized.toLowerCase(), snakeCase(normalized)])];
  if (normalized.includes("/")) {
    const endsWithSeparator = normalized.endsWith("/");
    const stem = endsWithSeparator ? "" : fileStem(normalized);
    return (file: string) => {
      const lower = file.toLowerCase();
      if (pathNeedles.some((needle) => lower.includes(needle))) return true;
      return !endsWithSeparator && stem.length >= 2 && fileStem(file) === stem;
    };
  }
  const stem = fileStem(normalized);
  const needles = new Set(pathNeedles);
  if (stem.length >= 2) {
    needles.add(stem);
    needles.add(snakeCase(stem));
  }
  const needleList = [...needles];
  return (file: string) => {
    const lower = file.toLowerCase();
    return needleList.some((needle) => lower.includes(needle));
  };
}

/** Analyze test quality signals against graph coverage and configurable smell thresholds. */
interface ReportInput {
  metrics: TestQualityMetric[];
  findings: TestSmellFinding[];
  tested: string[];
  untested: string[];
  sourceCount: number;
  focus?: string;
}

function buildReport({ metrics, findings, tested, untested, sourceCount, focus }: ReportInput): TestQualityReport {
  const totalTests = metrics.reduce((sum, m) => sum + m.testMethodCount, 0);
  const totalAssertions = metrics.reduce((sum, m) => sum + m.assertionCount, 0);
  const totalMocks = metrics.reduce((sum, m) => sum + m.mockCount, 0);
  return {
    status: "ok",
    ...(focus ? { focus } : {}),
    totalTestFiles: metrics.length,
    totalSourceFiles: sourceCount,
    testToCodeRatio: sourceCount > 0 ? round2(metrics.length / sourceCount) : 0,
    coverage: {
      tested,
      untested,
      ratio: sourceCount > 0 ? round2(tested.length / sourceCount) : 0,
    },
    metrics,
    smells: findings,
    suggestions: [...new Set(findings.map((f) => f.suggestion))],
    untestedSources: untested,
    summary: {
      totalTests,
      totalAssertions,
      totalMocks,
      avgAssertionDensity: round2(average(metrics.map((m) => m.assertionDensity))),
      testsWithSmells: metrics.filter((m) => m.smells.length > 0).length,
      smellCount: findings.length,
      untestedCount: untested.length,
    },
  };
}

export async function analyzeTestQuality(
  repoPath: string,
  graph: FeatureGraph,
  thresholds: Partial<TestQualityThresholds> = {},
  focus?: string,
): Promise<TestQualityReport> {
  const scan = await scanTestQuality(repoPath);
  if (scan.status !== "ok") return emptyReport(scan.status, scan.reason);

  const limits = { ...DEFAULT_TEST_QUALITY_THRESHOLDS, ...thresholds };
  const allMetrics = Object.entries(scan.files)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([file, signal]) => buildMetric(file, signal, limits));
  const matcher = buildFocusMatcher(focus);
  const metrics = matcher ? allMetrics.filter((m) => matcher(m.testFile)) : allMetrics;
  const findings = buildFindings(metrics);
  const coverage = collectCoverage(graph);
  const tested = matcher ? coverage.tested.filter(matcher) : coverage.tested;
  const untested = matcher ? coverage.untested.filter(matcher) : coverage.untested;
  const sourceCount = matcher ? tested.length + untested.length : coverage.sourceCount;
  const normalizedFocus = matcher ? (focus ?? "").trim().replace(/\\/g, "/").replace(/^\.\//, "") : undefined;
  return buildReport({
    metrics, findings, tested, untested, sourceCount,
    ...(normalizedFocus ? { focus: normalizedFocus } : {}),
  });
}
