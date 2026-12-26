import type { DesignPattern, PatternMatch, PatternReport } from "../patternDetector.js";
import { limitItems } from "./limits.js";
import type { QualityOverviewReport } from "../qualityOverview.js";
import { barList } from "./charts.js";
import {
  badge, confidenceLabel, confidenceTone, detailAttr, emptyBox, esc, formatPercent,
  locationLabel, metricCard, panel, patternLabel, patternTone, searchAttr, viewHead,
} from "./format.js";

const PATTERN_ORDER: readonly DesignPattern[] = [
  "service_object", "form_object", "query_object", "value_object", "repository",
  "poro", "strategy", "observer", "decorator", "factory",
];

function countConfidence(report: PatternReport, confidence: PatternMatch["confidence"]): number {
  return report.matches.filter((match) => match.confidence === confidence).length;
}

function patternStats(report: PatternReport): string {
  const structural = report.matches.filter((match) => match.structuralEvidence).length;
  const types = PATTERN_ORDER.filter((pattern) => report.summary[pattern] > 0).length;
  const cards = [
    metricCard({ label: "Matches", value: String(report.matches.length), hint: `${report.totalNodes} nodes scanned`, tone: "cyan" }),
    metricCard({ label: "Pattern types", value: `${types} / ${PATTERN_ORDER.length}`, hint: "with at least one match", tone: "lime" }),
    metricCard({ label: "High confidence", value: String(countConfidence(report, "high")), hint: "2+ signals, structural", tone: "ruby" }),
    metricCard({ label: "Medium confidence", value: String(countConfidence(report, "medium")), hint: "2+ convention signals", tone: "warning" }),
    metricCard({ label: "Low confidence", value: String(countConfidence(report, "low")), hint: "single signal", tone: "info" }),
    metricCard({ label: "Structural evidence", value: `${formatPercent(report.matches.length > 0 ? structural / report.matches.length : 0)}`, hint: `${structural} of ${report.matches.length} matches`, tone: "iris" }),
  ];
  return `<div class="metric-grid">${cards.join("")}</div>`;
}

function patternFilters(report: PatternReport): string {
  const present = PATTERN_ORDER.filter((pattern) => report.summary[pattern] > 0);
  const patternOptions = present
    .map((pattern) => `<option value="${esc(pattern)}">${esc(patternLabel(pattern))} (${report.summary[pattern]})</option>`).join("");
  const confidences: PatternMatch["confidence"][] = ["high", "medium", "low"];
  const confidenceOptions = confidences
    .filter((confidence) => countConfidence(report, confidence) > 0)
    .map((confidence) => `<option value="${esc(confidence)}">${esc(confidenceLabel(confidence))}</option>`).join("");
  return `<div class="filter-bar"><label class="filter-field"><span>Pattern</span>`
    + `<select class="select" data-filter-key="patternName"><option value="">All patterns</option>${patternOptions}</select></label>`
    + `<label class="filter-field"><span>Confidence</span>`
    + `<select class="select" data-filter-key="patternConfidence"><option value="">All confidence levels</option>${confidenceOptions}</select></label>`
    + `<button type="button" class="btn btn-quiet" data-reset-filters>Reset filters</button></div>`;
}

function patternCard(match: PatternMatch, index: number): string {
  const tone = confidenceTone(match.confidence);
  const location = locationLabel(match.node.file, match.node.startLine);
  const kindLabel = match.structuralEvidence ? "structural evidence" : "convention evidence";
  const search = searchAttr([
    match.pattern, patternLabel(match.pattern), match.confidence, kindLabel, match.node.label,
    match.node.id, match.node.kind, match.node.file, match.evidence.join(" "), "pattern",
  ]);
  const evidenceText = match.evidence.join(" · ");
  return `<button type="button" class="item-card tone-${tone}" ${detailAttr(`pattern-${index}`)} data-filterable `
    + `data-pattern="${esc(match.pattern)}" data-confidence="${esc(match.confidence)}" ${search}>`
    + `<span class="item-top">${badge(patternLabel(match.pattern), patternTone(match.pattern))}`
    + `${badge(confidenceLabel(match.confidence), tone)}${badge(kindLabel, "neutral")}`
    + `<span class="spacer"></span><span class="item-loc mono">${esc(location)}</span></span>`
    + `<strong class="item-title">${esc(match.node.label)}</strong>`
    + `<span class="item-sub">${esc(match.node.kind)} · ${esc(match.node.id)}</span>`
    + `<span class="item-foot mono">${esc(evidenceText)}</span></button>`;
}

const MAX_PATTERN_MATCHES = 200;

function matchesPanel(report: PatternReport, includeUndocumented: boolean): string {
  if (report.matches.length === 0) {
    const hint = includeUndocumented
      ? "No pattern matches were found with the current detection signals."
      : "No pattern matches met the default two-signal threshold. Low-confidence single-signal matches are omitted unless --include-undocumented-patterns is used.";
    return panel({ title: "Pattern matches", meta: "0 matches", body: emptyBox(esc(hint)), id: "pattern-matches" });
  }
  const shown = report.matches.slice(0, limitItems(MAX_PATTERN_MATCHES));
  const cards = shown.map((match, index) => patternCard(match, index)).join("");
  const capNote = report.matches.length > shown.length
    ? `<p class="note-text">Showing the first ${shown.length} of ${report.matches.length} matches; all remain in the embedded report data.</p>` : "";
  return panel({
    title: "Pattern matches",
    rawMeta: `<span data-filter-count="patterns">Showing ${shown.length} of ${shown.length}</span>`,
    id: "pattern-matches",
    body: `${patternFilters(report)}<div class="item-list">${cards}</div>${capNote}`
      + `<div class="empty-box view-empty-search" data-empty-for="patterns" hidden>No pattern matches fit the current search and filters.</div>`,
  });
}

function distribution(report: PatternReport): string {
  const items = PATTERN_ORDER.map((pattern) => ({
    label: patternLabel(pattern),
    value: report.summary[pattern],
    tone: patternTone(pattern),
  }));
  return barList(items);
}

function sidePanels(report: PatternReport, includeUndocumented: boolean): string {
  const distributionBody = `${distribution(report)}<p class="note-text">Counts are per node and pattern; one node can match more than one pattern.</p>`;
  const methodBody = `<ul class="scope-list">`
    + `<li><strong>Convention-required patterns</strong> (${esc(["query_object", "repository", "poro", "strategy", "decorator", "factory"].map(patternLabel).join(", "))}) need a path or class-name convention before structural signals count.</li>`
    + `<li><strong>Confidence</strong> is <em>high</em> with 2+ evidence signals including graph kind/method/edge evidence, <em>medium</em> with 2+ convention-only signals, and <em>low</em> with a single signal.</li>`
    + `<li><strong>Low-confidence matches ${includeUndocumented ? "were included" : "are excluded"}</strong> for this run (${includeUndocumented ? "includeUndocumented requested" : "default two-signal threshold"}).</li>`
    + `<li>Pattern detection is heuristic and should be reviewed as an inventory, not ground truth.</li></ul>`;
  return `<div class="panel-stack">${panel({ title: "Pattern distribution", body: distributionBody })}`
    + `${panel({ title: "Detection rules", body: methodBody })}</div>`;
}

export function renderPatternsView(report: QualityOverviewReport, includeUndocumented: boolean): string {
  const subtitle = `Evidence-backed design-pattern inventory from graph kind, methods, edges, and Rails conventions across ${report.patterns.totalNodes} nodes. ${includeUndocumented ? "Low-confidence matches included." : "Low-confidence single-signal matches omitted."}`;
  const header = viewHead({ title: "Design", accent: "patterns", subtitle });
  return `<section class="view" data-view="patterns" hidden>${header}${patternStats(report.patterns)}`
    + `<div class="split-layout">${matchesPanel(report.patterns, includeUndocumented)}${sidePanels(report.patterns, includeUndocumented)}</div></section>`;
}
