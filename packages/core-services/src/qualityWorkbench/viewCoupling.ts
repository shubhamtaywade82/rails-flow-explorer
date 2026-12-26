import type { RfeQualityConfig } from "../configLoader.js";
import { limitItems } from "./limits.js";
import type { CouplingReport } from "../couplingAnalyzer.js";
import type { QualityOverviewReport } from "../qualityOverview.js";
import { couplingScatter, type ScatterNode } from "./charts.js";
import {
  badge, detailAttr, emptyBox, esc, formatNumber, formatPercent, humanize, locationLabel,
  metricCard, panel, plural, searchAttr, viewHead,
} from "./format.js";

const MAX_SCATTER_NODES = 120;
const MAX_TABLE_ROWS = 150;

type CouplingEntry = CouplingReport["nodes"][number];

interface IndexedEntry {
  entry: CouplingEntry;
  index: number;
  total: number;
}

function rankedNodes(report: CouplingReport): IndexedEntry[] {
  return report.nodes
    .map((entry, index) => ({
      entry,
      index,
      total: entry.metrics.afferent + entry.metrics.efferent,
    }))
    .sort((a, b) =>
      b.total - a.total
      || b.entry.metrics.afferent - a.entry.metrics.afferent
      || a.entry.node.label.localeCompare(b.entry.node.label));
}

function toScatterNode(item: IndexedEntry): ScatterNode {
  const { node, metrics } = item.entry;
  return {
    id: node.id,
    label: node.label,
    kind: node.kind,
    afferent: metrics.afferent,
    efferent: metrics.efferent,
    instability: metrics.instability,
    abstract: metrics.abstract,
    detailId: `coupling-${item.index}`,
  };
}

function couplingStats(report: QualityOverviewReport, config: RfeQualityConfig): string {
  const coupling = report.coupling;
  const above = coupling.nodes.filter(({ metrics }) => metrics.afferent > config.maxCouplingAfferent).length;
  const abstractCount = coupling.nodes.filter(({ metrics }) => metrics.abstract).length;
  const cards = [
    metricCard({ label: "Nodes analyzed", value: String(coupling.summary.totalNodes), hint: "every graph node", tone: "copper" }),
    metricCard({ label: "Avg instability", value: formatNumber(coupling.summary.avgInstability, 3), hint: "efferent / (afferent + efferent)", tone: "cyan" }),
    metricCard({ label: "Abstractness", value: formatPercent(coupling.summary.abstractness, 1), hint: `${abstractCount} abstract ${plural(abstractCount, "node")}`, tone: "iris" }),
    metricCard({ label: "Above afferent ceiling", value: String(above), hint: `afferent > ${config.maxCouplingAfferent}`, tone: above > 0 ? "warning" : "ok" }),
    metricCard({ label: "Gate coupling findings", value: String(report.gate.summary.couplingViolations), hint: "high_coupling rule", tone: report.gate.summary.couplingViolations > 0 ? "warning" : "ok" }),
    metricCard({ label: "Most coupled", value: coupling.summary.mostCoupled[0]?.label ?? "—", hint: coupling.summary.mostCoupled[0] ? `${coupling.summary.mostCoupled[0].afferent} in / ${coupling.summary.mostCoupled[0].efferent} out` : "no nodes", tone: "gold" }),
  ];
  return `<div class="metric-grid">${cards.join("")}</div>`;
}

function scatterPanel(report: CouplingReport): string {
  const ranked = rankedNodes(report);
  const shown = ranked.slice(0, limitItems(MAX_SCATTER_NODES));
  const note = ranked.length > shown.length
    ? `Showing the top ${shown.length} of ${ranked.length} nodes by total coupling (afferent + efferent). All nodes remain embedded in the report data.`
    : `All ${ranked.length} graph ${plural(ranked.length, "node")} plotted.`;
  const body = `<p class="panel-note">Each circle is a graph node; larger circles have more total edges, hollow circles are abstract (concern or marked abstract). Click a circle for its record.</p>`
    + couplingScatter(shown.map(toScatterNode))
    + `<div class="legend-row"><span><i class="dot tone-copper"></i>concrete node</span>`
    + `<span><i class="dot is-hollow"></i>abstract node</span><span>X = afferent (fan-in)</span><span>Y = efferent (fan-out)</span></div>`
    + `<p class="note-text">${esc(note)}</p>`;
  return panel({ title: "Afferent vs efferent", meta: `${report.summary.totalNodes} nodes`, body });
}

function indexById(report: CouplingReport): Map<string, number> {
  return new Map(report.nodes.map(({ node }, index) => [node.id, index]));
}

function mostCoupledPanel(report: CouplingReport): string {
  if (report.summary.mostCoupled.length === 0) {
    return panel({ title: "Most coupled", body: emptyBox("No coupling records were computed.") });
  }
  const byId = indexById(report);
  const rows = report.summary.mostCoupled.map((item) => {
    const detailIndex = byId.get(item.id);
    const tag = detailIndex !== undefined ? "button type=\"button\"" : "div";
    const closeTag = detailIndex !== undefined ? "button" : "div";
    const action = detailIndex !== undefined ? ` ${detailAttr(`coupling-${detailIndex}`)}` : "";
    return `<${tag} class="mini-row"${action}>`
      + `<span class="mini-main"><strong>${esc(item.label)}</strong><small class="mono">${esc(item.id)}</small></span>`
      + `<span class="mini-stats">${badge(`${item.afferent} in`, "cyan")}${badge(`${item.efferent} out`, "copper")}</span>`
      + `</${closeTag}>`;
  }).join("");
  return panel({
    title: "Most coupled",
    meta: "top 10",
    body: `<div class="mini-list">${rows}</div>`
      + `<p class="note-text">Sorted by total coupling (afferent + efferent). Afferent measures incoming edges; efferent measures outgoing edges.</p>`,
  });
}

function howPanel(config: RfeQualityConfig): string {
  const body = `<p class="panel-note">Instability = efferent / (afferent + efferent); a node with no edges has instability 0. Abstractness is the share of abstract nodes in the graph.</p>`
    + `<p class="note-text">The gate raises a <code>high_coupling</code> warning when a node's afferent coupling exceeds <code>${config.maxCouplingAfferent}</code>. Coupling is node-level static edge counting, not package or component aggregation.</p>`;
  return panel({ title: "How it is computed", body });
}

function couplingRow(item: IndexedEntry): string {
  const { node, metrics } = item.entry;
  const search = searchAttr([node.label, node.id, node.kind, node.file, "coupling", metrics.abstract ? "abstract" : "concrete"]);
  return `<button type="button" class="table-row" ${detailAttr(`coupling-${item.index}`)} data-filterable `
    + `data-kind="${esc(node.kind)}" ${search}>`
    + `<span class="tr-name"><strong>${esc(node.label)}</strong><small class="mono">${esc(locationLabel(node.file, node.startLine) || node.id)}</small></span>`
    + `<span class="tr-cell">${badge(node.kind, "copper")}</span>`
    + `<span class="tr-num">${metrics.afferent}</span><span class="tr-num">${metrics.efferent}</span>`
    + `<span class="tr-num">${formatNumber(metrics.instability, 3)}</span>`
    + `<span class="tr-cell">${metrics.abstract ? "yes" : "no"}</span></button>`;
}

function tablePanel(report: CouplingReport): string {
  const ranked = rankedNodes(report);
  const shown = ranked.slice(0, limitItems(MAX_TABLE_ROWS));
  const kinds = [...new Set(report.nodes.map(({ node }) => node.kind))].sort();
  const kindOptions = kinds.map((kind) => `<option value="${esc(kind)}">${esc(humanize(kind))}</option>`).join("");
  const rows = shown.map(couplingRow).join("");
  const capNote = ranked.length > shown.length
    ? `<p class="note-text">Showing the top ${shown.length} of ${ranked.length} nodes by total coupling; use search or filters to narrow the table.</p>`
    : "";
  const headerRow = `<div class="table-head"><span>Node</span><span>Kind</span><span class="tr-num">Afferent</span>`
    + `<span class="tr-num">Efferent</span><span class="tr-num">Instability</span><span>Abstract</span></div>`;
  const body = `<div class="filter-bar"><label class="filter-field"><span>Node kind</span>`
    + `<select class="select" data-filter-key="couplingKind"><option value="">All kinds</option>${kindOptions}</select></label>`
    + `<button type="button" class="btn btn-quiet" data-reset-filters>Reset filters</button>`
    + `<span class="filter-count" data-filter-count="coupling">Showing ${shown.length} of ${report.summary.totalNodes}</span></div>`
    + `<div class="table-scroll"><div class="table-head-wrap">${headerRow}</div><div class="table-body">${rows}</div></div>`
    + `${capNote}<div class="empty-box view-empty-search" data-empty-for="coupling" hidden>No coupling nodes match the current search and filters.</div>`;
  return `<section class="panel" id="coupling-table"><div class="panel-head"><h2>Node coupling table</h2>`
    + `<span class="meta">${report.summary.totalNodes} ${plural(report.summary.totalNodes, "node")}</span></div>${body}</section>`;
}

export function renderCouplingView(report: QualityOverviewReport, config: RfeQualityConfig): string {
  const threshold = `<code>${esc(String(config.maxCouplingAfferent))}</code>`;
  const subtitle = `Afferent (fan-in) and efferent (fan-out) from static graph edges. A gate warning fires when afferent coupling exceeds ${threshold}.`;
  const header = viewHead({ title: "Coupling", accent: "& instability", subtitle });
  return `<section class="view" data-view="coupling" hidden>${header}${couplingStats(report, config)}`
    + `<div class="split-layout">${scatterPanel(report.coupling)}`
    + `<div class="panel-stack">${mostCoupledPanel(report.coupling)}${howPanel(config)}</div></div>`
    + `${tablePanel(report.coupling)}</section>`;
}
