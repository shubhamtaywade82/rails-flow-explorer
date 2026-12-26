import type { DeadCodeItem, DeadCodeKind, DeadCodeReport } from "../deadCodeAnalyzer.js";
import { limitItems } from "./limits.js";
import type { QualityOverviewReport } from "../qualityOverview.js";
import { barList } from "./charts.js";
import {
  badge, confidenceLabel, confidenceTone, detailAttr, emptyBox, esc, locationLabel,
  metricCard, panel, searchAttr, viewHead,
} from "./format.js";

const KIND_ORDER: readonly DeadCodeKind[] = [
  "unused_method", "unreferenced_class", "orphaned_test", "unrouted_controller", "dangling_route",
];

const CONFIDENCE_ORDER = ["high", "medium", "low"] as const;

const KIND_DESCRIPTIONS: Record<DeadCodeKind, string> = {
  unused_method: "Methods with no incoming references, excluding common entry points",
  unreferenced_class: "Isolated classes/services/concerns or nodes with no incoming edges",
  orphaned_test: "Test nodes not linked to source via tested_by",
  unrouted_controller: "Controllers without an incoming routes_to edge",
  dangling_route: "Routes with no outgoing routes_to controller edge",
};

function kindLabel(kind: DeadCodeKind): string {
  if (kind === "unused_method") return "Unused method";
  if (kind === "unreferenced_class") return "Unreferenced class";
  if (kind === "orphaned_test") return "Orphaned test";
  if (kind === "unrouted_controller") return "Unrouted controller";
  return "Dangling route";
}

function countByConfidence(report: DeadCodeReport, confidence: string): number {
  return report.items.filter((item) => item.confidence === confidence).length;
}

function deadStats(report: DeadCodeReport): string {
  const cards = [
    metricCard({ label: "Candidates", value: String(report.deadCount), hint: "not every candidate is removable", tone: report.deadCount > 0 ? "warning" : "ok" }),
    metricCard({ label: "Nodes checked", value: String(report.totalNodes), hint: "feature graph nodes", tone: "magenta" }),
    metricCard({ label: "Unused methods", value: String(report.summary.unusedMethods), hint: "zero incoming references", tone: "copper" }),
    metricCard({ label: "Unreferenced classes", value: String(report.summary.unreferencedClasses), hint: "classes / services / concerns", tone: "iris" }),
    metricCard({ label: "Orphaned tests", value: String(report.summary.orphanedTests), hint: "no tested_by link", tone: "lime" }),
    metricCard({ label: "Unrouted controllers", value: String(report.summary.unroutedControllers), hint: "no routes_to edge", tone: "gold" }),
  ];
  return `<div class="metric-grid">${cards.join("")}</div>`;
}

function deadFilters(report: DeadCodeReport): string {
  const kinds = KIND_ORDER.filter((kind) => report.items.some((item) => item.kind === kind));
  const kindOptions = kinds.map((kind) => `<option value="${esc(kind)}">${esc(kindLabel(kind))}</option>`).join("");
  const confidences = CONFIDENCE_ORDER.filter((confidence) => countByConfidence(report, confidence) > 0);
  const confidenceOptions = confidences
    .map((confidence) => `<option value="${esc(confidence)}">${esc(confidenceLabel(confidence))}</option>`).join("");
  return `<div class="filter-bar"><label class="filter-field"><span>Kind</span>`
    + `<select class="select" data-filter-key="deadKind"><option value="">All kinds</option>${kindOptions}</select></label>`
    + `<label class="filter-field"><span>Confidence</span>`
    + `<select class="select" data-filter-key="deadConfidence"><option value="">All confidence levels</option>${confidenceOptions}</select></label>`
    + `<button type="button" class="btn btn-quiet" data-reset-filters>Reset filters</button></div>`;
}

function deadCard(item: DeadCodeItem, index: number): string {
  const tone = confidenceTone(item.confidence);
  const location = locationLabel(item.node.file, item.node.startLine);
  const search = searchAttr([
    item.kind, kindLabel(item.kind), item.confidence, item.reason, item.node.id,
    item.node.label, item.node.kind, item.node.file, "dead code",
  ]);
  return `<button type="button" class="item-card tone-${tone}" ${detailAttr(`dead-${index}`)} `
    + `data-filterable data-kind="${esc(item.kind)}" data-confidence="${esc(item.confidence)}" ${search}>`
    + `<span class="item-top">${badge(confidenceLabel(item.confidence), tone)}${badge(kindLabel(item.kind), "magenta")}`
    + `${badge(item.node.kind, "neutral")}<span class="spacer"></span>`
    + `<span class="item-loc mono">${esc(location || item.node.id)}</span></span>`
    + `<strong class="item-title">${esc(item.node.label)}</strong>`
    + `<span class="item-sub">${esc(item.reason)}</span>`
    + `<span class="item-foot mono">${esc(item.node.id)}</span></button>`;
}

const MAX_DEAD_ITEMS = 200;

function candidatesPanel(report: DeadCodeReport): string {
  if (report.items.length === 0) {
    return panel({
      title: "Dead code candidates",
      meta: "0 candidates",
      body: emptyBox("No dead code candidates were detected by the graph heuristics."),
    });
  }
  const shown = report.items.slice(0, limitItems(MAX_DEAD_ITEMS));
  const cards = shown.map((item, index) => deadCard(item, index)).join("");
  const capNote = report.items.length > shown.length
    ? `<p class="note-text">Showing the first ${shown.length} of ${report.items.length} candidates; all remain in the embedded report data.</p>` : "";
  return panel({
    title: "Dead code candidates",
    rawMeta: `<span data-filter-count="dead">Showing ${shown.length} of ${shown.length}</span>`,
    id: "dead-findings",
    body: `${deadFilters(report)}<div class="item-list">${cards}</div>${capNote}`
      + `<div class="empty-box view-empty-search" data-empty-for="dead_code" hidden>No dead-code candidates match the current search and filters.</div>`,
  });
}

function kindBreakdown(report: DeadCodeReport): string {
  const items = KIND_ORDER.map((kind) => ({
    label: kindLabel(kind),
    value: report.items.filter((item) => item.kind === kind).length,
    tone: "magenta" as const,
    valueLabel: String(report.items.filter((item) => item.kind === kind).length),
  }));
  const confidence = CONFIDENCE_ORDER.map((confidence) => ({
    label: confidenceLabel(confidence),
    value: countByConfidence(report, confidence),
    tone: confidenceTone(confidence),
  }));
  return `${barList(items)}<h3 class="subhead">By confidence</h3>${barList(confidence)}`;
}

function methodPanel(report: DeadCodeReport): string {
  const kindRows = KIND_ORDER.map((kind) =>
    `<div class="kv-row"><span>${esc(kindLabel(kind))}</span><code>${esc(String(report.items.filter((item) => item.kind === kind).length))}</code></div>`).join("");
  const body = `<p class="panel-note">Candidates come from graph connectivity only. Routes, framework callbacks/jobs/mailers, and common entry-point methods are excluded or treated specially.</p>`
    + `<div class="kv-grid">${kindRows}</div>`
    + `<p class="note-text">${esc(KIND_DESCRIPTIONS.dangling_route)}. Dangling routes are counted in the candidate list but not in the controller/method/class summary counters.</p>`
    + `<p class="note-text">Manual review is required: metaprogramming, dynamic dispatch, and framework conventions can hide real call sites from a static graph.</p>`;
  return panel({ title: "Breakdown", body: kindBreakdown(report) + body });
}

export function renderDeadCodeView(report: QualityOverviewReport): string {
  const dead = report.deadCode;
  const subtitle = "Graph reachability candidates, not a delete list. Isolated nodes, unrouted controllers, dangling routes and orphaned tests are reported with heuristic confidence.";
  const header = viewHead({ title: "Dead code", accent: "candidates", subtitle });
  return `<section class="view" data-view="dead_code" hidden>${header}${deadStats(dead)}`
    + `<div class="split-layout">${candidatesPanel(dead)}${methodPanel(dead)}</div></section>`;
}
