import type { PatternReport } from "../patternDetector.js";
import { limitItems } from "./limits.js";
import type { TestQualityReport } from "../testQualityAnalyzer.js";
import {
  analyzerMeta, locationFields, nodeEvidence, nodeRaw, type WorkbenchDetail,
} from "./detailModel.js";
import {
  confidenceLabel, confidenceTone, formatNumber, patternLabel, plural,
} from "./format.js";

const MAX_TEST_SMELLS = 200;

const MAX_PATTERN_DETAILS = 200;

export function patternDetails(report: PatternReport): Record<string, WorkbenchDetail> {
  const details: Record<string, WorkbenchDetail> = {};
  report.matches.slice(0, limitItems(MAX_PATTERN_DETAILS)).forEach((match, index) => {
    const id = `pattern-${index}`;
    const tone = confidenceTone(match.confidence);
    const structuralLabel = match.structuralEvidence ? "structural evidence" : "convention evidence";
    details[id] = {
      id, category: "patterns", categoryLabel: "Patterns", tool: analyzerMeta("patterns").tool,
      kind: "pattern_match", title: match.node.label,
      subtitle: `${patternLabel(match.pattern)} · ${confidenceLabel(match.confidence)}`,
      severity: match.confidence, severityTone: tone,
      ...locationFields(match.node.file, match.node.startLine),
      summary: `${patternLabel(match.pattern)} detected with ${match.confidence} confidence${match.structuralEvidence ? " and structural evidence" : ""}.`,
      badges: [
        { text: patternLabel(match.pattern), tone: "cyan" },
        { text: confidenceLabel(match.confidence), tone },
        { text: structuralLabel, tone: "neutral" },
      ],
      metrics: [
        { label: "Pattern", value: patternLabel(match.pattern) },
        { label: "Confidence", value: confidenceLabel(match.confidence) },
        { label: "Structural evidence", value: match.structuralEvidence ? "yes" : "no" },
        { label: "Node kind", value: match.node.kind },
      ],
      evidence: [...match.evidence, ...nodeEvidence(match.node)],
      raw: {
        pattern: match.pattern, confidence: match.confidence, evidence: match.evidence,
        structuralEvidence: match.structuralEvidence, node: nodeRaw(match.node),
      },
    };
  });
  return details;
}

function testFileDetail(metric: TestQualityReport["metrics"][number], index: number): WorkbenchDetail {
  const clean = metric.smells.length === 0;
  return {
    id: `test-${index}`, category: "tests", categoryLabel: "Test quality", tool: analyzerMeta("tests").tool,
    kind: "test_file", title: metric.testFile,
    subtitle: `${metric.testMethodCount} tests · ${metric.assertionCount} assertions · ${metric.mockCount} mocks`,
    severity: clean ? "clean" : "smell", severityTone: clean ? "ok" : "warning",
    file: metric.testFile,
    summary: clean ? "No heuristic test smells detected in this file."
      : `${metric.smells.length} ${plural(metric.smells.length, "smell")}: ${metric.smells.join(", ")}.`,
    badges: [
      { text: `${metric.testMethodCount} tests`, tone: "lime" },
      { text: `density ${formatNumber(metric.assertionDensity)}`, tone: "neutral" },
      { text: clean ? "no smells" : `${metric.smells.length} ${plural(metric.smells.length, "smell")}`, tone: clean ? "ok" : "warning" },
    ],
    metrics: [
      { label: "Test methods", value: String(metric.testMethodCount) },
      { label: "Assertions", value: String(metric.assertionCount) },
      { label: "Mocks", value: String(metric.mockCount) },
      { label: "Assertion density", value: formatNumber(metric.assertionDensity) },
      { label: "Setup", value: metric.hasSetup ? "yes" : "no" },
      { label: "Teardown", value: metric.hasTeardown ? "yes" : "no" },
      { label: "Smells", value: metric.smells.join(", ") || "none" },
    ],
    evidence: [metric.smells.length > 0 ? `Smells detected: ${metric.smells.join(", ")}` : "No heuristic test smells detected."],
    raw: metric,
  };
}

function testSmellDetail(finding: TestQualityReport["smells"][number], index: number): WorkbenchDetail {
  return {
    id: `smell-${index}`, category: "tests", categoryLabel: "Test quality", tool: analyzerMeta("tests").tool,
    kind: "test_smell", title: finding.testFile, subtitle: finding.smell,
    severity: "warning", severityTone: "warning", rule: finding.smell, file: finding.testFile,
    summary: finding.message,
    badges: [{ text: finding.smell, tone: "warning" }, { text: "test smell", tone: "lime" }],
    metrics: [{ label: "Test file", value: finding.testFile }, { label: "Smell", value: finding.smell }],
    evidence: [`Message: ${finding.message}`, `Suggestion: ${finding.suggestion}`],
    raw: finding,
  };
}

export function testDetails(report: TestQualityReport): Record<string, WorkbenchDetail> {
  const details: Record<string, WorkbenchDetail> = {};
  report.metrics.forEach((metric, index) => { details[`test-${index}`] = testFileDetail(metric, index); });
  report.smells.slice(0, limitItems(MAX_TEST_SMELLS)).forEach((finding, index) => { details[`smell-${index}`] = testSmellDetail(finding, index); });
  return details;
}
