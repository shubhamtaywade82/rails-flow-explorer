import type { ComplexityReport } from "../complexityReport.js";
import { limitItems } from "./limits.js";
import type { DeadCodeReport } from "../deadCodeAnalyzer.js";
import type { QualityOverviewReport } from "../qualityOverview.js";
import type { SolidReport } from "../solidAnalyzer.js";
import {
  analyzerMeta, gateCategory, locationFields, nodeEvidence, nodeRaw,
  type DetailMetric, type WorkbenchDetail,
} from "./detailModel.js";
import {
  confidenceLabel, confidenceTone, formatNumber, humanize, locationLabel, severityTone,
} from "./format.js";

function gateDetail(violation: QualityOverviewReport["gate"]["violations"][number], index: number): WorkbenchDetail {
  const category = gateCategory(violation.rule);
  const metrics: DetailMetric[] = [
    { label: "Rule", value: violation.rule },
    { label: "Severity", value: violation.severity },
    { label: "Analyzer", value: category.label },
  ];
  if (violation.node) metrics.push({ label: "Node", value: violation.node });
  const evidence = [violation.message, ...(violation.node ? [`Node: ${violation.node}`] : [])];
  return {
    id: `gate-${index}`,
    category: category.id,
    categoryLabel: category.label,
    tool: category.tool,
    kind: "gate_violation",
    title: violation.node ?? locationLabel(violation.file, violation.line),
    subtitle: violation.message,
    severity: violation.severity,
    severityTone: severityTone(violation.severity),
    rule: violation.rule,
    ...locationFields(violation.file, violation.line),
    summary: violation.message,
    badges: [
      { text: violation.severity, tone: severityTone(violation.severity) },
      { text: violation.rule, tone: "neutral" },
      { text: category.label, tone: category.tone },
    ],
    metrics,
    evidence,
    raw: violation,
  };
}

const MAX_GATE_DETAILS = 200;

export function gateDetails(report: QualityOverviewReport): Record<string, WorkbenchDetail> {
  const details: Record<string, WorkbenchDetail> = {};
  report.gate.violations.slice(0, limitItems(MAX_GATE_DETAILS)).forEach((violation, index) => {
    details[`gate-${index}`] = gateDetail(violation, index);
  });
  return details;
}

function complexityViolationDetail(violation: ComplexityReport["violations"][number], index: number): WorkbenchDetail {
  const title = violation.methodName === "<class>" ? violation.className : `${violation.className}#${violation.methodName}`;
  return {
    id: `complexity-${index}`, category: "complexity", categoryLabel: "Complexity",
    tool: analyzerMeta("complexity").tool, kind: "complexity_violation", title, subtitle: violation.message,
    severity: "warning", severityTone: "warning", rule: violation.metric,
    ...locationFields(violation.file, violation.line), summary: violation.message,
    badges: [
      { text: violation.metric, tone: "warning" },
      { text: `${formatNumber(violation.value)} > ${formatNumber(violation.threshold)}`, tone: "gold" },
    ],
    metrics: [
      { label: "Class", value: violation.className },
      { label: "Method", value: violation.methodName },
      { label: "Metric", value: violation.metric },
      { label: "Value", value: formatNumber(violation.value) },
      { label: "Threshold", value: formatNumber(violation.threshold) },
    ],
    evidence: [violation.message, ...(violation.line !== undefined ? [`Source location: ${violation.file}:${violation.line}`] : [])],
    raw: violation,
  };
}

function hotspotDetail(hotspot: ComplexityReport["hotspots"][number], index: number): WorkbenchDetail {
  const metrics = hotspot.metrics;
  const metricRows: DetailMetric[] = [
    { label: "Lines", value: String(metrics.lines) },
    { label: "Cyclomatic", value: String(metrics.cyclomatic) },
    { label: "Parameters", value: String(metrics.parameters) },
    { label: "Nesting", value: String(metrics.nesting) },
    { label: "Assignments", value: String(metrics.assignments) },
  ];
  if (metrics.startLine !== undefined) metricRows.push({ label: "Start line", value: String(metrics.startLine) });
  if (metrics.endLine !== undefined) metricRows.push({ label: "End line", value: String(metrics.endLine) });
  return {
    id: `hotspot-${index}`, category: "complexity", categoryLabel: "Complexity",
    tool: analyzerMeta("complexity").tool, kind: "complexity_hotspot",
    title: `${hotspot.className}#${hotspot.methodName}`,
    subtitle: `${metrics.lines} lines · cyclomatic ${metrics.cyclomatic}`,
    severity: "warning", severityTone: "warning",
    ...locationFields(hotspot.file, metrics.startLine),
    summary: `Method hotspot: ${metrics.lines} lines, cyclomatic complexity ${metrics.cyclomatic}, ${metrics.parameters} parameters, nesting ${metrics.nesting}, ${metrics.assignments} assignments.`,
    badges: [
      { text: `${metrics.lines} lines`, tone: "gold" },
      { text: `cyclomatic ${metrics.cyclomatic}`, tone: "copper" },
      { text: `nesting ${metrics.nesting}`, tone: "neutral" },
    ],
    metrics: metricRows,
    evidence: [`Method metrics from the Prism complexity scan: ${JSON.stringify(metrics)}`],
    raw: hotspot,
  };
}

export function complexityDetails(report: ComplexityReport): Record<string, WorkbenchDetail> {
  const details: Record<string, WorkbenchDetail> = {};
  report.violations.forEach((violation, index) => {
    details[`complexity-${index}`] = complexityViolationDetail(violation, index);
  });
  report.hotspots.forEach((hotspot, index) => {
    details[`hotspot-${index}`] = hotspotDetail(hotspot, index);
  });
  return details;
}

function solidViolationDetail(violation: SolidReport["violations"][number], index: number): WorkbenchDetail {
  return {
    id: `solid-${index}`, category: "solid", categoryLabel: "SOLID", tool: analyzerMeta("solid").tool,
    kind: "solid_violation", title: violation.node.label, subtitle: violation.reason,
    severity: violation.severity, severityTone: severityTone(violation.severity),
    ...locationFields(violation.node.file, violation.node.startLine),
    summary: violation.reason,
    badges: [
      { text: `Principle ${violation.principle}`, tone: "iris" },
      { text: violation.severity, tone: severityTone(violation.severity) },
      ...(violation.responsibilityCount > 0 ? [{ text: `${violation.responsibilityCount} responsibilities`, tone: "gold" as const }] : []),
    ],
    metrics: [
      { label: "Principle", value: violation.principle },
      { label: "Node kind", value: violation.node.kind },
      { label: "Severity", value: violation.severity },
      { label: "Responsibilities", value: String(violation.responsibilityCount) },
      ...(violation.responsibilities.length > 0 ? [{ label: "Clusters", value: violation.responsibilities.join(", ") }] : []),
    ],
    evidence: [
      violation.reason,
      ...(violation.responsibilities.length > 0 ? [`Responsibility clusters: ${violation.responsibilities.join(", ")}`] : []),
      ...nodeEvidence(violation.node),
    ],
    raw: {
      principle: violation.principle, severity: violation.severity, reason: violation.reason,
      responsibilities: violation.responsibilities, responsibilityCount: violation.responsibilityCount,
      node: nodeRaw(violation.node),
    },
  };
}

const MAX_SOLID_DETAILS = 200;

export function solidDetails(report: SolidReport): Record<string, WorkbenchDetail> {
  const details: Record<string, WorkbenchDetail> = {};
  report.violations.slice(0, limitItems(MAX_SOLID_DETAILS)).forEach((violation, index) => {
    details[`solid-${index}`] = solidViolationDetail(violation, index);
  });
  return details;
}

const MAX_DEAD_DETAILS = 200;

export function deadCodeDetails(report: DeadCodeReport): Record<string, WorkbenchDetail> {
  const details: Record<string, WorkbenchDetail> = {};
  report.items.slice(0, limitItems(MAX_DEAD_DETAILS)).forEach((item, index) => {
    const id = `dead-${index}`;
    const tone = confidenceTone(item.confidence);
    details[id] = {
      id, category: "dead_code", categoryLabel: "Dead code", tool: analyzerMeta("dead_code").tool,
      kind: "dead_code_candidate", title: item.node.label, subtitle: item.reason,
      severity: item.confidence, severityTone: tone,
      ...locationFields(item.node.file, item.node.startLine),
      summary: item.reason,
      badges: [
        { text: confidenceLabel(item.confidence), tone },
        { text: humanize(item.kind), tone: "magenta" },
        { text: item.node.kind, tone: "neutral" },
      ],
      metrics: [
        { label: "Kind", value: humanize(item.kind) },
        { label: "Confidence", value: confidenceLabel(item.confidence) },
        { label: "Node kind", value: item.node.kind },
        { label: "Node ID", value: item.node.id },
      ],
      evidence: [item.reason, ...nodeEvidence(item.node)],
      raw: { kind: item.kind, confidence: item.confidence, reason: item.reason, node: nodeRaw(item.node) },
    };
  });
  return details;
}
