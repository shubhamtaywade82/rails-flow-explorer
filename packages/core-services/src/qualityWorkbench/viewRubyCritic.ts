import type { QualityOverviewReport } from "../qualityOverview.js";
import type { RubyCriticAnalysisOk, RubyCriticFile, RubyCriticSmell } from "../rubyCritic/index.js";
import { limitItems } from "./limits.js";
import {
  badge, detailAttr, emptyBox, esc, formatNumber, locationLabel, metricCard, panel, plural,
  searchAttr, unavailableNotice, viewHead,
} from "./format.js";
import { barList } from "./charts.js";

const MAX_FILES = 100;
const MAX_SMELLS = 200;

function ratingRank(rating: string): number {
  const ranks: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, E: 4, F: 5 };
  return ranks[rating.toUpperCase()] ?? 99;
}

function smellCard(smell: RubyCriticSmell, index: number): string {
  const location = locationLabel(smell.file, smell.line);
  const related = smell.relatedFiles.length > 0
    ? `<span class="item-foot">related: ${esc(smell.relatedFiles.join(", "))}</span>`
    : "";
  const search = searchAttr([
    smell.type, smell.analyzer, smell.rule, smell.context, smell.message, smell.file, smell.line,
    smell.locations.map((item) => locationLabel(item.file, item.line)).join(" "), "rubycritic",
  ]);
  return `<button type="button" class="item-card tone-ruby" ${detailAttr(`rubycritic-${index}`)} data-filterable ${search}>`
    + `<span class="item-top">${badge(smell.analyzer, "ruby")}${badge(smell.type, "neutral")}`
    + `<span class="spacer"></span><span class="item-loc mono">${esc(location)}</span></span>`
    + `<strong class="item-title">${esc(smell.context || smell.type)}</strong>`
    + `<span class="item-sub">${esc(smell.message)}</span>${related}</button>`;
}

function fileRow(file: RubyCriticFile, index: number, detailPrefix: string): string {
  const location = file.path;
  return `<button type="button" class="mini-row" ${detailAttr(`${detailPrefix}-${index}`)} title="${esc(location)}">`
    + `<span class="mini-main"><strong>${esc(file.name || file.path)}</strong><small class="mono">${esc(file.path)}</small></span>`
    + `<span class="mini-stats">${badge(`rating ${file.rating}`, file.rating >= "D" ? "warning" : "ok")}`
    + `${badge(`Flog ${formatNumber(file.complexity)}`, "gold")}`
    + `${badge(`dup ${formatNumber(file.duplication)}`, "copper")}`
    + `${badge(`churn ${formatNumber(file.churn)}`, "neutral")}</span></button>`;
}

function fileIndex(files: RubyCriticFile[], target: RubyCriticFile): number {
  return files.findIndex((file) => file.path === target.path);
}

function lowestRatedPanel(analysis: RubyCriticAnalysisOk): string {
  const sorted = [...analysis.files]
    .sort((a, b) => ratingRank(b.rating) - ratingRank(a.rating) || b.complexity - a.complexity)
    .slice(0, limitItems(MAX_FILES));
  if (sorted.length === 0) {
    return panel({ title: "Lowest-rated files", body: emptyBox("No files were rated by RubyCritic.") });
  }
  const rows = sorted.map((file) => fileRow(file, fileIndex(analysis.files, file), "rubycritic-file")).join("");
  return panel({
    title: "Lowest-rated files",
    meta: `${sorted.length} of ${analysis.files.length}`,
    body: `<div class="mini-list">${rows}</div>`
      + `<p class="note-text">Sorted by RubyCritic rating (F first), then Flog complexity. Ratings are RubyCritic's A–F scale.</p>`,
  });
}

function smellsByTypePanel(analysis: RubyCriticAnalysisOk): string {
  const entries = Object.entries(analysis.summary.smellsByType)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (entries.length === 0) {
    return panel({ title: "Smells by type", body: emptyBox("No smells were reported by RubyCritic.") });
  }
  const items = entries.map(([type, count]) => ({
    label: type,
    value: count,
    tone: "ruby" as const,
    valueLabel: String(count),
  }));
  const byAnalyzer = Object.entries(analysis.summary.smellsByAnalyzer)
    .map(([analyzer, count]) => ({ label: analyzer, value: count, tone: "neutral" as const, valueLabel: String(count) }));
  return panel({
    title: "Smells by type",
    meta: `${analysis.summary.totalSmells} ${plural(analysis.summary.totalSmells, "smell")}`,
    body: `${barList(items)}<h3 class="subhead">By analyzer</h3>${barList(byAnalyzer)}`,
  });
}

function duplicationPanel(analysis: RubyCriticAnalysisOk): string {
  const sorted = [...analysis.files].sort((a, b) => b.duplication - a.duplication).slice(0, limitItems(MAX_FILES));
  if (sorted.length === 0 || sorted.every((file) => file.duplication === 0)) {
    return panel({ title: "Duplication hotspots", body: emptyBox("No duplication hotspots were reported by RubyCritic.") });
  }
  const rows = sorted
    .filter((file) => file.duplication > 0)
    .map((file) => fileRow(file, fileIndex(analysis.files, file), "rubycritic-file"))
    .join("");
  return panel({
    title: "Duplication hotspots",
    meta: "Flay",
    body: `<div class="mini-list">${rows}</div><p class="note-text">Sorted by RubyCritic duplication score. Flay detects duplicated code structures.</p>`,
  });
}

function complexityPanel(analysis: RubyCriticAnalysisOk): string {
  const sorted = [...analysis.files].sort((a, b) => b.complexity - a.complexity).slice(0, limitItems(MAX_FILES));
  if (sorted.length === 0) {
    return panel({ title: "Flog complexity hotspots", body: emptyBox("No complexity hotspots were reported by RubyCritic.") });
  }
  const rows = sorted.map((file) => fileRow(file, fileIndex(analysis.files, file), "rubycritic-file")).join("");
  return panel({
    title: "Flog complexity hotspots",
    meta: "Flog",
    body: `<div class="mini-list">${rows}</div><p class="note-text">Sorted by RubyCritic Flog complexity. This is distinct from RFE's Prism cyclomatic complexity.</p>`,
  });
}

function churnPanel(analysis: RubyCriticAnalysisOk): string {
  const sorted = [...analysis.files].sort((a, b) => b.churn - a.churn || b.complexity - a.complexity).slice(0, limitItems(MAX_FILES));
  if (sorted.length === 0) {
    return panel({ title: "Churn vs complexity", body: emptyBox("No churn data was reported by RubyCritic.") });
  }
  const rows = sorted.map((file) =>
    `<div class="kv-row"><span class="mono">${esc(file.path)}</span><code>churn ${formatNumber(file.churn)} · Flog ${formatNumber(file.complexity)} · ${esc(file.rating)}</code></div>`).join("");
  return panel({
    title: "Churn vs complexity",
    meta: `${sorted.length} files`,
    body: `<div class="kv-grid">${rows}</div><p class="note-text">RubyCritic's file churn is shown alongside Flog complexity to highlight risky, changing files.</p>`,
  });
}

function smellsPanel(analysis: RubyCriticAnalysisOk): string {
  if (analysis.smells.length === 0) {
    return panel({ title: "File findings", meta: "0 findings", body: emptyBox("No smells were reported by RubyCritic.") });
  }
  const shown = analysis.smells.slice(0, limitItems(MAX_SMELLS));
  const cards = shown.map((smell, index) => smellCard(smell, index)).join("");
  const capNote = analysis.smells.length > shown.length
    ? `<p class="note-text">Showing the first ${shown.length} of ${analysis.smells.length} smells; all remain in the embedded report data.</p>` : "";
  return panel({
    title: "File findings",
    rawMeta: `<span data-filter-count="rubycritic">Showing ${shown.length} of ${analysis.smells.length}</span>`,
    id: "rubycritic-findings",
    body: `<div class="item-list">${cards}</div>${capNote}`
      + `<div class="empty-box view-empty-search" data-empty-for="rubycritic" hidden>No RubyCritic findings match the current search.</div>`,
  });
}

function rubyCriticStats(analysis: RubyCriticAnalysisOk): string {
  const cards = [
    metricCard({ label: "Score", value: formatNumber(analysis.score), hint: "RubyCritic overall score", tone: "ruby" }),
    metricCard({ label: "Rating", value: analysis.rating, hint: "derived overall rating", tone: "neutral" }),
    metricCard({ label: "Files", value: String(analysis.summary.filesAnalyzed), hint: "analyzed modules", tone: "cyan" }),
    metricCard({ label: "Smells", value: String(analysis.summary.totalSmells), hint: "Reek/Flay/Flog findings", tone: analysis.summary.totalSmells > 0 ? "warning" : "ok" }),
    metricCard({ label: "Avg Flog", value: formatNumber(analysis.summary.averageComplexity), hint: `max ${formatNumber(analysis.summary.maxComplexity)}`, tone: "gold" }),
    metricCard({ label: "Avg duplication", value: formatNumber(analysis.summary.averageDuplication), hint: `max ${formatNumber(analysis.summary.maxDuplication)}`, tone: "copper" }),
    metricCard({ label: "Avg churn", value: formatNumber(analysis.summary.averageChurn), hint: `max ${formatNumber(analysis.summary.maxChurn)}`, tone: "iris" }),
    metricCard({ label: "Version", value: analysis.version, hint: "pinned RubyCritic", tone: "neutral" }),
  ];
  return `<div class="metric-grid">${cards.join("")}</div>`;
}

export function renderRubyCriticView(report: QualityOverviewReport): string {
  const analysis = report.rubyCritic;
  const subtitle = "Independent RubyCritic analysis: Reek code smells, Flay duplication, Flog complexity, ratings, and churn. RubyCritic findings reuse RFE's gate and SARIF flow when configured.";
  const header = viewHead({ title: "RubyCritic", accent: "quality", subtitle });
  const notice = unavailableNotice(analysis.status, analysis.status === "ok" ? undefined : analysis.reason);
  if (analysis.status !== "ok") {
    return `<section class="view" data-view="rubycritic" hidden>${header}${notice}${emptyBox("RubyCritic did not produce an analysis for this repository.")}</section>`;
  }
  const content = `${rubyCriticStats(analysis)}`
    + `<div class="split-layout">${lowestRatedPanel(analysis)}${smellsByTypePanel(analysis)}</div>`
    + `<div class="split-layout">${duplicationPanel(analysis)}${complexityPanel(analysis)}</div>`
    + `${churnPanel(analysis)}${smellsPanel(analysis)}`;
  return `<section class="view" data-view="rubycritic" hidden>${header}${notice}${content}</section>`;
}
