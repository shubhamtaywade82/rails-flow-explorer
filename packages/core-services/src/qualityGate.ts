import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";
import { isExcludedPath, loadConfig, type RfeQualityConfig } from "./configLoader.js";
import { analyzeComplexity, type ComplexityReport } from "./complexityReport.js";
import { detectDeadCode, type DeadCodeReport } from "./deadCodeAnalyzer.js";
import { detectCycles, type Cycle, type CycleReport } from "./cycleDetector.js";
import { analyzeSolid, type SolidReport } from "./solidAnalyzer.js";
import { detectPatterns, type PatternReport } from "./patternDetector.js";
import { computeCoupling, type CouplingReport } from "./couplingAnalyzer.js";
import { buildGateFields, violationFingerprint } from "./qualityGateReport.js";
import { resolveRubyCriticSettings, runRubyCritic, type RubyCriticAnalysis } from "./rubyCritic/index.js";
import {
  resolveExternalQualitySettings,
  runExternalQuality,
  type ExternalQualityReport,
  type ExternalToolReport,
} from "./externalQuality/index.js";
import {
  resolveRailsChecksSettings,
  runRailsChecks,
  type RailsChecksReport,
} from "./railsChecks/index.js";

interface ExternalGateDescriptor {
  prefix: "rubocop" | "brakeman" | "bundler_audit";
  label: string;
  required: boolean;
}

export interface QualityViolation {
  rule: string;
  /** Graph node id or class/method identifier the finding points at. */
  node?: string;
  file: string;
  line?: number;
  message: string;
  severity: "error" | "warning";
  /** Stable identity across line moves, used for baselines and SARIF partial fingerprints. */
  fingerprint?: string;
  /** Other files touched by the finding (cycles span every node in the cycle). */
  relatedFiles?: string[];
}

export interface QualityGateScope {
  mode: "changed" | "explicit";
  base?: string;
  files: string[];
}

export interface QualityGateBaselineSummary {
  suppressed: number;
  /** Baseline fingerprints that no longer match a finding; only reported in ratchet mode. */
  stale?: number;
  /** True when the gate ran in ratchet mode (any new finding fails). */
  ratchet?: boolean;
}

export interface QualityGateSummary {
  total: number;
  complexityViolations: number;
  deadCodeItems: number;
  cycles: number;
  solidViolations: number;
  couplingViolations: number;
  rubyCriticViolations: number;
  rubocopViolations: number;
  brakemanViolations: number;
  bundlerAuditViolations: number;
  railsCheckViolations: number;
}

export interface QualityGateReport {
  status: "ok";
  passed: boolean;
  totalViolations: number;
  errors: number;
  warnings: number;
  violations: QualityViolation[];
  summary: QualityGateSummary;
  scope?: QualityGateScope;
  baseline?: QualityGateBaselineSummary;
}

/** Analyzer outputs the quality gate aggregates; reused so overview and gate stay consistent. */
export interface QualityGateInputs {
  complexity: ComplexityReport;
  deadCode: DeadCodeReport;
  cycles: CycleReport;
  solid: SolidReport;
  coupling: CouplingReport;
  patterns: PatternReport;
  rubyCritic?: RubyCriticAnalysis;
  externalQuality?: ExternalQualityReport;
  railsChecks?: RailsChecksReport;
}

function nodeLine(node: GraphNode): number | undefined {
  return node.startLine
    ?? node.evidence.find((e) => e.file === node.file && e.startLine !== undefined)?.startLine
    ?? node.evidence.find((e) => e.startLine !== undefined)?.startLine;
}

function isExcludedFile(file: string | undefined, config: RfeQualityConfig): boolean {
  return file !== undefined && isExcludedPath(file, config.excludedPaths);
}

function cycleLocation(
  graph: FeatureGraph,
  cycle: Cycle,
  config: RfeQualityConfig,
): { node: string; file: string; line?: number } | null {
  const node = cycle.nodes.find((n) => n.file !== undefined && !isExcludedFile(n.file, config));
  if (!node?.file) return null;
  const edge = graph.edges.find((e) => cycle.edges.includes(e.id)
    && e.evidence.some((ev) => ev.file === node.file && ev.startLine !== undefined));
  const line = edge?.evidence.find((ev) => ev.file === node.file && ev.startLine !== undefined)?.startLine
    ?? nodeLine(node);
  return { node: node.id, file: node.file, ...(line !== undefined ? { line } : {}) };
}

function collectComplexity(report: ComplexityReport, config: RfeQualityConfig): QualityViolation[] {
  return report.violations
    .filter((v) => !isExcludedFile(v.file, config))
    .map((v) => ({
      rule: v.metric,
      node: v.methodName === "<class>" ? v.className : `${v.className}#${v.methodName}`,
      file: v.file,
      ...(v.line !== undefined ? { line: v.line } : {}),
      message: v.message,
      severity: "warning" as const,
    }));
}

function collectDeadCode(report: DeadCodeReport, config: RfeQualityConfig): QualityViolation[] {
  return report.items
    .filter((item) => !isExcludedFile(item.node.file, config))
    .map((item) => {
      const line = nodeLine(item.node);
      return {
        rule: `dead_code_${item.kind}`,
        node: item.node.id,
        file: item.node.file ?? "unknown",
        ...(line !== undefined ? { line } : {}),
        message: item.reason,
        severity: item.confidence === "high" ? ("error" as const) : ("warning" as const),
      };
    });
}

function collectCycles(
  graph: FeatureGraph,
  report: CycleReport,
  config: RfeQualityConfig,
): QualityViolation[] {
  const violations: QualityViolation[] = [];
  for (const cycle of report.cycles) {
    const location = cycleLocation(graph, cycle, config);
    if (!location) continue;
    const relatedFiles = cycle.nodes
      .map((n) => n.file)
      .filter((file): file is string => file !== undefined);
    violations.push({
      rule: "circular_dependency",
      ...location,
      ...(relatedFiles.length > 0 ? { relatedFiles } : {}),
      message: `Circular dependency: ${cycle.nodes.map((n) => n.label).join(" -> ")}`,
      severity: "error",
    });
  }
  return violations;
}

function collectSolid(report: SolidReport, config: RfeQualityConfig): QualityViolation[] {
  return report.violations
    .filter((v) => !isExcludedFile(v.node.file, config))
    .map((v) => {
      const line = nodeLine(v.node);
      return {
        rule: "srp_violation",
        node: v.node.id,
        file: v.node.file ?? "unknown",
        ...(line !== undefined ? { line } : {}),
        message: v.reason,
        severity: v.severity,
      };
    });
}

function collectCoupling(report: CouplingReport, config: RfeQualityConfig): QualityViolation[] {
  const violations: QualityViolation[] = [];
  for (const { node, metrics } of report.nodes) {
    if (isExcludedFile(node.file, config)) continue;
    if (metrics.afferent <= config.maxCouplingAfferent) continue;
    const line = nodeLine(node);
    violations.push({
      rule: "high_coupling",
      node: node.id,
      file: node.file ?? "unknown",
      ...(line !== undefined ? { line } : {}),
      message: `${node.label} has afferent coupling ${metrics.afferent} (threshold: ${config.maxCouplingAfferent})`,
      severity: "warning",
    });
  }
  return violations;
}

function collectForbiddenPatterns(report: PatternReport, config: RfeQualityConfig): QualityViolation[] {
  const violations: QualityViolation[] = [];
  for (const forbidden of config.forbiddenPatterns) {
    const matches = report.matches.filter((m) => m.pattern === forbidden);
    for (const match of matches) {
      if (isExcludedFile(match.node.file, config)) continue;
      const line = nodeLine(match.node);
      violations.push({
        rule: `forbidden_pattern_${forbidden}`,
        node: match.node.id,
        file: match.node.file ?? "unknown",
        ...(line !== undefined ? { line } : {}),
        message: `Forbidden pattern "${forbidden}" detected in ${match.node.label}`,
        severity: "error",
      });
    }
  }
  return violations;
}

function collectRubyCritic(analysis: RubyCriticAnalysis | undefined, config: RfeQualityConfig): QualityViolation[] {
  if (!analysis || analysis.status === "disabled") return [];
  if (analysis.status === "ok") {
    return analysis.smells
      .filter((smell) => !isExcludedFile(smell.file, config))
      .map((smell) => ({
        rule: smell.rule,
        node: smell.context,
        file: smell.file,
        ...(smell.line !== undefined ? { line: smell.line } : {}),
        message: `${smell.context}: ${smell.message}`,
        severity: "warning" as const,
        fingerprint: smell.fingerprint,
        ...(smell.relatedFiles.length > 0 ? { relatedFiles: smell.relatedFiles } : {}),
      }));
  }
  if (!config.rubycriticRequired) return [];
  const rule = analysis.status === "unavailable" ? "rubycritic_unavailable" : "rubycritic_failed";
  return [{
    rule,
    file: ".rfe.yml",
    message: `RubyCritic is required but ${analysis.status}: ${analysis.reason}`,
    severity: "error",
  }];
}

function collectExternalTool(
  report: ExternalToolReport | undefined,
  config: RfeQualityConfig,
  descriptor: ExternalGateDescriptor,
): QualityViolation[] {
  if (!report || report.status === "disabled") return [];
  if (report.status === "ok") {
    return report.findings
      .filter((finding) => !isExcludedFile(finding.file, config))
      .map((finding) => ({
        rule: finding.rule,
        file: finding.file,
        ...(finding.line !== undefined ? { line: finding.line } : {}),
        message: finding.message,
        severity: finding.severity,
        fingerprint: finding.fingerprint,
      }));
  }
  if (!descriptor.required) return [];
  const rule = report.status === "unavailable"
    ? `${descriptor.prefix}_unavailable`
    : `${descriptor.prefix}_failed`;
  return [{
    rule,
    file: ".rfe.yml",
    message: `${descriptor.label} is required but ${report.status}: ${report.reason ?? "no reason reported"}`,
    severity: "error",
  }];
}

function collectExternalQuality(
  externalQuality: ExternalQualityReport | undefined,
  config: RfeQualityConfig,
): QualityViolation[] {
  if (!externalQuality) return [];
  return [
    ...collectExternalTool(externalQuality.rubocop, config, {
      prefix: "rubocop",
      label: "RuboCop",
      required: config.rubocopRequired,
    }),
    ...collectExternalTool(externalQuality.brakeman, config, {
      prefix: "brakeman",
      label: "Brakeman",
      required: config.brakemanRequired,
    }),
    ...collectExternalTool(externalQuality.bundlerAudit, config, {
      prefix: "bundler_audit",
      label: "bundler-audit",
      required: config.bundlerAuditRequired,
    }),
  ];
}

function collectRailsChecks(report: RailsChecksReport | undefined, config: RfeQualityConfig): QualityViolation[] {
  if (!report) return [];
  const violations: QualityViolation[] = [];
  for (const check of [report.tests, report.coverage, report.zeitwerk, report.migrations, report.packwerk]) {
    for (const finding of check.findings) {
      violations.push({
        rule: finding.rule,
        file: finding.file,
        ...(finding.line !== undefined ? { line: finding.line } : {}),
        message: finding.message,
        severity: finding.severity,
        fingerprint: finding.fingerprint,
      });
    }
  }
  const descriptors = [
    { report: report.tests, required: config.testsRequired, prefix: "tests", label: "Tests" },
    { report: report.coverage, required: config.coverageRequired, prefix: "coverage", label: "Coverage" },
    { report: report.zeitwerk, required: config.zeitwerkRequired, prefix: "zeitwerk", label: "Zeitwerk" },
    { report: report.packwerk, required: config.packwerkRequired, prefix: "packwerk", label: "Packwerk" },
  ] as const;
  for (const descriptor of descriptors) {
    if (!descriptor.required) continue;
    if (descriptor.report.status !== "unavailable" && descriptor.report.status !== "failed") continue;
    violations.push({
      rule: descriptor.report.status === "unavailable"
        ? `${descriptor.prefix}_unavailable`
        : `${descriptor.prefix}_failed`,
      file: ".rfe.yml",
      message: `${descriptor.label} is required but ${descriptor.report.status}: ${descriptor.report.reason ?? "no reason reported"}`,
      severity: "error",
    });
  }
  return violations;
}

/** Build a quality gate report from analyzer results that were already computed. */
export function buildQualityGateReport(
  graph: FeatureGraph,
  inputs: QualityGateInputs,
  config: RfeQualityConfig,
): QualityGateReport {
  const complexity = collectComplexity(inputs.complexity, config);
  const deadCode = collectDeadCode(inputs.deadCode, config);
  const cycles = collectCycles(graph, inputs.cycles, config);
  const solid = collectSolid(inputs.solid, config);
  const coupling = collectCoupling(inputs.coupling, config);
  const forbidden = collectForbiddenPatterns(inputs.patterns, config);
  const rubyCritic = collectRubyCritic(inputs.rubyCritic, config);
  const externalQuality = collectExternalQuality(inputs.externalQuality, config);
  const railsChecks = collectRailsChecks(inputs.railsChecks, config);
  const violations = [
    ...complexity,
    ...deadCode,
    ...cycles,
    ...solid,
    ...coupling,
    ...forbidden,
    ...rubyCritic,
    ...externalQuality,
    ...railsChecks,
  ].map((violation) => ({
    ...violation,
    fingerprint: violation.fingerprint ?? violationFingerprint(violation),
  }));
  return { status: "ok", ...buildGateFields(violations, config.failOnError) };
}

export async function runQualityGate(
  repoPath: string,
  graph: FeatureGraph,
  configPath?: string,
): Promise<QualityGateReport> {
  const config = await loadConfig(repoPath, configPath);
  const complexity = await analyzeComplexity(repoPath, {
    maxMethodLines: config.maxMethodLines,
    maxClassLines: config.maxClassLines,
    maxCyclomatic: config.maxCyclomatic,
    maxParameters: config.maxParameters,
    maxNesting: config.maxNesting,
  });
  const settings = resolveRubyCriticSettings(config);
  const rubyCritic = settings.enabled
    ? await runRubyCritic({
        repoRoot: repoPath,
        stateRoot: settings.stateRoot,
        analyzedRevision: graph.revision,
        executable: settings.executable,
        timeoutMs: settings.timeoutMs,
        excludedPaths: settings.excludedPaths,
      })
    : undefined;
  const externalSettings = resolveExternalQualitySettings(config);
  const externalQuality = await runExternalQuality({
    repoRoot: repoPath,
    analyzedRevision: graph.revision,
    settings: externalSettings,
  });
  const railsSettings = resolveRailsChecksSettings(config);
  const railsChecks = await runRailsChecks({
    repoRoot: repoPath,
    analyzedRevision: graph.revision,
    settings: railsSettings,
  });
  const inputs: QualityGateInputs = {
    complexity,
    deadCode: detectDeadCode(graph),
    cycles: detectCycles(graph),
    solid: analyzeSolid(graph),
    coupling: computeCoupling(graph),
    patterns: detectPatterns(graph),
    ...(rubyCritic ? { rubyCritic } : {}),
    externalQuality,
    railsChecks,
  };
  return buildQualityGateReport(graph, inputs, config);
}
