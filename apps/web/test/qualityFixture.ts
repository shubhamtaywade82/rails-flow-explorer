import type { GraphNode } from "@rails-flow-explorer/graph-core";
import type { QualityOverviewReport } from "../src/api/client.js";

export const UNUSED_NODE: GraphNode = {
  id: "service:UnusedService",
  kind: "service",
  label: "UnusedService",
  file: "app/services/unused_service.rb",
  startLine: 4,
  metadata: {},
  evidence: [],
};

const LEGACY_NODE: GraphNode = {
  id: "file:app/services/legacy.rb",
  kind: "file",
  label: "legacy.rb",
  file: "app/services/legacy.rb",
  metadata: {},
  evidence: [],
};

export const QUALITY_REPORT: QualityOverviewReport = {
  status: "ok",
  query: "routes",
  revision: "abc1234",
  generatedAt: "2026-12-04T00:00:00.000Z",
  gate: {
    status: "ok",
    passed: false,
    totalViolations: 3,
    errors: 2,
    warnings: 1,
    summary: {
      total: 3,
      complexityViolations: 1,
      deadCodeItems: 1,
      cycles: 1,
      solidViolations: 0,
      couplingViolations: 0,
      rubyCriticViolations: 0,
    },
    violations: [
      {
        rule: "max_cyclomatic",
        node: "UnusedService#call",
        file: "app/services/unused_service.rb",
        line: 4,
        message: "UnusedService#call has cyclomatic complexity 12 (threshold: 10)",
        severity: "warning",
      },
      {
        rule: "dead_code_unreferenced_class",
        node: UNUSED_NODE.id,
        file: "app/services/unused_service.rb",
        line: 4,
        message: "service UnusedService has no incoming or outgoing edges — completely isolated",
        severity: "error",
      },
      {
        rule: "circular_dependency",
        node: UNUSED_NODE.id,
        file: "app/services/unused_service.rb",
        line: 4,
        message: "Circular dependency: UnusedService -> legacy.rb",
        severity: "error",
      },
    ],
  },
  complexity: {
    status: "ok",
    filesScanned: 2,
    totalMethods: 3,
    totalViolations: 1,
    violations: [
      {
        file: "app/services/unused_service.rb",
        line: 4,
        className: "UnusedService",
        methodName: "call",
        metric: "cyclomatic",
        value: 12,
        threshold: 10,
        message: "UnusedService#call has cyclomatic complexity 12 (threshold: 10)",
      },
    ],
    hotspots: [
      {
        file: "app/services/unused_service.rb",
        className: "UnusedService",
        methodName: "call",
        metrics: { lines: 35, cyclomatic: 12, parameters: 2, nesting: 4, assignments: 5, startLine: 4 },
      },
    ],
    summary: { avgCyclomatic: 6, avgLines: 20, maxCyclomatic: 12, maxLines: 35 },
  },
  deadCode: {
    status: "ok",
    totalNodes: 2,
    deadCount: 1,
    items: [
      {
        kind: "unreferenced_class",
        node: UNUSED_NODE,
        reason: "service UnusedService has no incoming or outgoing edges — completely isolated",
        confidence: "high",
      },
    ],
    summary: {
      unusedMethods: 0,
      unreferencedClasses: 1,
      orphanedTests: 0,
      unroutedControllers: 0,
      danglingRoutes: 0,
    },
  },
  cycles: {
    status: "ok",
    totalNodes: 2,
    totalEdges: 2,
    cycleCount: 1,
    cycles: [
      {
        nodes: [UNUSED_NODE, LEGACY_NODE],
        edges: ["edge-1", "edge-2"],
        path: [UNUSED_NODE.id, LEGACY_NODE.id, UNUSED_NODE.id],
        size: 2,
      },
    ],
    summary: { largestCycleSize: 2, nodesInCycles: 2 },
  },
  solid: {
    status: "ok",
    totalClasses: 1,
    violationCount: 1,
    violations: [
      {
        principle: "S",
        node: UNUSED_NODE,
        responsibilityCount: 2,
        responsibilities: ["persistence", "notification"],
        reason: "2 distinct responsibility clusters: persistence, notification",
        severity: "warning",
      },
    ],
    implementedPrinciples: ["S", "D"],
    requestedPrinciples: ["S", "D"],
    summary: {
      avgResponsibilities: 2,
      maxResponsibilities: 2,
      classesWithMultipleResponsibilities: 1,
      dipViolations: 0,
    },
  },
  patterns: {
    status: "ok",
    totalNodes: 2,
    matches: [
      {
        pattern: "service_object",
        node: UNUSED_NODE,
        confidence: "high",
        evidence: ["kind=service", "path=app/services/"],
        structuralEvidence: true,
      },
    ],
    summary: {
      service_object: 1,
      form_object: 0,
      query_object: 0,
      value_object: 0,
      repository: 0,
      poro: 0,
      strategy: 0,
      observer: 0,
      decorator: 0,
      factory: 0,
    },
  },
  coupling: {
    nodes: [
      { node: UNUSED_NODE, metrics: { afferent: 0, efferent: 2, instability: 1, abstract: false } },
      { node: LEGACY_NODE, metrics: { afferent: 1, efferent: 1, instability: 0.5, abstract: false } },
    ],
    summary: {
      totalNodes: 2,
      avgInstability: 0.75,
      abstractness: 0,
      mostCoupled: [{ id: UNUSED_NODE.id, label: "UnusedService", afferent: 0, efferent: 2 }],
    },
  },
  rubyCritic: {
    status: "disabled",
    reason: "RubyCritic is not enabled; set quality.rubycritic_enabled or RFE_RUBYCRITIC_ENABLED to run it.",
    analyzedRevision: "abc1234",
    generatedAt: "2026-12-04T00:00:00.000Z",
    diagnostics: [],
  },
  testQuality: {
    status: "ok",
    totalTestFiles: 1,
    totalSourceFiles: 2,
    testToCodeRatio: 0.5,
    coverage: {
      tested: ["app/models/user.rb"],
      untested: ["app/services/unused_service.rb"],
      ratio: 0.5,
    },
    metrics: [
      {
        testFile: "spec/services/unused_service_spec.rb",
        testMethodCount: 2,
        assertionCount: 1,
        mockCount: 1,
        assertionDensity: 0.5,
        hasSetup: true,
        hasTeardown: false,
        smells: ["low_assertion_density"],
      },
    ],
    smells: [
      {
        testFile: "spec/services/unused_service_spec.rb",
        smell: "low_assertion_density",
        message: "fewer than one assertion per test method",
        suggestion: "Split broad examples or add focused assertions per behavior.",
      },
    ],
    suggestions: ["Add focused assertions."],
    untestedSources: ["app/services/unused_service.rb"],
    summary: {
      totalTests: 2,
      totalAssertions: 1,
      totalMocks: 1,
      avgAssertionDensity: 0.5,
      testsWithSmells: 1,
      smellCount: 1,
      untestedCount: 1,
    },
  },
};
