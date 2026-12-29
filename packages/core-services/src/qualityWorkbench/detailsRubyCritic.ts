import type { QualityOverviewReport } from "../qualityOverview.js";
import type { RubyCriticAnalysisOk, RubyCriticFile, RubyCriticSmell } from "../rubyCritic/index.js";
import { limitItems } from "./limits.js";
import { analyzerMeta, locationFields, type WorkbenchDetail } from "./detailModel.js";
import { formatNumber, locationLabel, severityTone } from "./format.js";

const MAX_SMELL_DETAILS = 200;
const MAX_FILE_DETAILS = 200;

function smellDetail(smell: RubyCriticSmell, index: number): WorkbenchDetail {
  const severity = smell.status === "new" ? "warning" : "info";
  const locations = smell.locations.map((location) => locationLabel(location.file, location.line)).filter(Boolean);
  return {
    id: `rubycritic-${index}`,
    category: "rubycritic",
    categoryLabel: "RubyCritic",
    tool: analyzerMeta("rubycritic").tool,
    kind: "rubycritic_smell",
    title: smell.context || smell.type,
    subtitle: `${smell.analyzer} · ${smell.type}`,
    severity,
    severityTone: severityTone(severity === "warning" ? "warning" : "warning"),
    rule: smell.rule,
    ...locationFields(smell.file, smell.line),
    summary: smell.message,
    badges: [
      { text: smell.analyzer, tone: "ruby" },
      { text: smell.type, tone: "neutral" },
      ...(smell.status ? [{ text: smell.status, tone: "info" as const }] : []),
    ],
    metrics: [
      { label: "Analyzer", value: smell.analyzer },
      { label: "Type", value: smell.type },
      { label: "Cost", value: formatNumber(smell.cost) },
      ...(smell.score !== undefined ? [{ label: "Score", value: formatNumber(smell.score) }] : []),
      { label: "Fingerprint", value: smell.fingerprint },
    ],
    evidence: [
      smell.message,
      ...locations.map((location) => `Location: ${location}`),
      ...(smell.relatedFiles.length > 0 ? [`Related files: ${smell.relatedFiles.join(", ")}`] : []),
    ],
    raw: smell,
  };
}

function fileDetail(file: RubyCriticFile, index: number): WorkbenchDetail {
  return {
    id: `rubycritic-file-${index}`,
    category: "rubycritic",
    categoryLabel: "RubyCritic",
    tool: analyzerMeta("rubycritic").tool,
    kind: "rubycritic_file",
    title: file.name || file.path,
    subtitle: `rating ${file.rating} · Flog ${formatNumber(file.complexity)}`,
    severity: file.rating >= "D" ? "warning" : "info",
    severityTone: file.rating >= "D" ? "warning" : "ok",
    ...locationFields(file.path),
    summary: `RubyCritic rated ${file.path} ${file.rating} with Flog complexity ${formatNumber(file.complexity)}, duplication ${formatNumber(file.duplication)}, and churn ${formatNumber(file.churn)}.`,
    badges: [
      { text: `rating ${file.rating}`, tone: file.rating >= "D" ? "warning" : "ok" },
      { text: `Flog ${formatNumber(file.complexity)}`, tone: "gold" },
      { text: `dup ${formatNumber(file.duplication)}`, tone: "copper" },
    ],
    metrics: [
      { label: "Rating", value: file.rating },
      { label: "Flog complexity", value: formatNumber(file.complexity) },
      { label: "Duplication", value: formatNumber(file.duplication) },
      { label: "Churn", value: formatNumber(file.churn) },
      { label: "Methods", value: String(file.methodsCount) },
      { label: "Cost", value: formatNumber(file.cost) },
    ],
    evidence: [
      `Committed at: ${file.committedAt ?? "unknown"}`,
      `Path: ${file.path}`,
    ],
    raw: file,
  };
}

function overallDetail(analysis: RubyCriticAnalysisOk): WorkbenchDetail {
  return {
    id: "rubycritic-0",
    category: "rubycritic",
    categoryLabel: "RubyCritic",
    tool: analyzerMeta("rubycritic").tool,
    kind: "rubycritic_overview",
    title: `RubyCritic ${analysis.version}`,
    subtitle: `score ${formatNumber(analysis.score)} · rating ${analysis.rating}`,
    summary: `RubyCritic analyzed ${analysis.summary.filesAnalyzed} files and reported ${analysis.summary.totalSmells} smells.`,
    badges: [
      { text: `score ${formatNumber(analysis.score)}`, tone: "ruby" },
      { text: `rating ${analysis.rating}`, tone: "neutral" },
    ],
    metrics: [
      { label: "Version", value: analysis.version },
      { label: "Score", value: formatNumber(analysis.score) },
      { label: "Rating", value: analysis.rating },
      { label: "Files", value: String(analysis.summary.filesAnalyzed) },
      { label: "Smells", value: String(analysis.summary.totalSmells) },
    ],
    evidence: analysis.diagnostics,
    raw: analysis,
  };
}

export function rubyCriticDetails(report: QualityOverviewReport): Record<string, WorkbenchDetail> {
  const details: Record<string, WorkbenchDetail> = {};
  const analysis = report.rubyCritic;
  if (analysis.status !== "ok") return details;
  details["rubycritic-0"] = overallDetail(analysis);
  analysis.files.slice(0, limitItems(MAX_FILE_DETAILS)).forEach((file, index) => {
    details[`rubycritic-file-${index}`] = fileDetail(file, index);
  });
  analysis.smells.slice(0, limitItems(MAX_SMELL_DETAILS)).forEach((smell, index) => {
    const detail = smellDetail(smell, index);
    details[`rubycritic-${index}`] = detail;
    details[`rubycritic-smell-${index}`] = { ...detail, id: `rubycritic-smell-${index}` };
  });
  return details;
}
