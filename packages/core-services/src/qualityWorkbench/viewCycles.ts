import type { QualityOverviewReport } from "../qualityOverview.js";
import { limitItems } from "./limits.js";
import {
  badge, detailAttr, emptyBox, esc, locationLabel, metricCard, panel, plural, searchAttr, viewHead,
} from "./format.js";

function cycleStats(report: QualityOverviewReport): string {
  const cycles = report.cycles;
  const cards = [
    metricCard({ label: "Cycles", value: String(cycles.cycleCount), hint: "strongly connected components", tone: cycles.cycleCount > 0 ? "error" : "ok" }),
    metricCard({ label: "Nodes in cycles", value: String(cycles.summary.nodesInCycles), hint: "members of cyclic SCCs", tone: "warning" }),
    metricCard({ label: "Largest cycle", value: String(cycles.summary.largestCycleSize), hint: "nodes in the largest SCC", tone: "copper" }),
    metricCard({ label: "Nodes analyzed", value: String(cycles.totalNodes), hint: "full graph", tone: "gold" }),
    metricCard({ label: "Edges analyzed", value: String(cycles.totalEdges), hint: "directed graph edges", tone: "iris" }),
  ];
  return `<div class="metric-grid">${cards.join("")}</div>`;
}

function cycleLabels(report: QualityOverviewReport, index: number): { labels: string[]; files: string[] } {
  const cycle = report.cycles.cycles[index];
  if (!cycle) return { labels: [], files: [] };
  const nodesById = new Map(cycle.nodes.map((node) => [node.id, node]));
  const labels = cycle.path.map((nodeId) => nodesById.get(nodeId)?.label ?? nodeId);
  const files = cycle.nodes
    .map((node) => locationLabel(node.file, node.startLine))
    .filter((value) => value.length > 0);
  return { labels, files };
}

function cycleCard(report: QualityOverviewReport, index: number): string {
  const cycle = report.cycles.cycles[index];
  if (!cycle) return "";
  const { labels, files } = cycleLabels(report, index);
  const pathText = labels.join(" → ");
  const search = searchAttr([pathText, cycle.nodes.map((node) => `${node.label} ${node.id} ${node.file ?? ""}`).join(" "), "cycle"]);
  const locations = files.slice(0, 3).map((file) => `<span class="mono">${esc(file)}</span>`).join("");
  const extra = files.length > 3 ? `<span class="note-text">+${files.length - 3} more locations</span>` : "";
  return `<button type="button" class="item-card cycle-card tone-error" ${detailAttr(`cycle-${index}`)} data-filterable ${search}>`
    + `<span class="item-top">${badge(`Cycle ${index + 1}`, "error")}${badge(`${cycle.size} ${plural(cycle.size, "node")}`, "copper")}`
    + `${badge(`${cycle.edges.length} ${plural(cycle.edges.length, "edge")}`, "neutral")}<span class="spacer"></span>`
    + `<span class="item-loc">${esc(files[0] ?? "")}</span></span>`
    + `<strong class="item-title mono">${esc(pathText)}</strong>`
    + `<span class="cycle-path">${cycle.nodes.map((node) => `<span class="path-chip">${esc(node.label)}</span>`).join("")}</span>`
    + `<span class="cycle-locations">${locations}${extra}</span></button>`;
}

const MAX_CYCLES = 200;

function cyclesPanel(report: QualityOverviewReport): string {
  const cycles = report.cycles.cycles;
  if (cycles.length === 0) {
    return panel({
      title: "Cyclic components",
      meta: "0 cycles",
      body: emptyBox("No circular dependencies were detected: no multi-node strongly connected component and no self-loop."),
    });
  }
  const shown = cycles.slice(0, limitItems(MAX_CYCLES));
  const cards = shown.map((_, index) => cycleCard(report, index)).join("");
  const capNote = cycles.length > shown.length
    ? `<p class="note-text">Showing the first ${shown.length} of ${cycles.length} cycles; all remain in the embedded report data.</p>` : "";
  const body = `<p class="panel-note">Each card is one strongly connected component. The path shows a detected cycle through that component; edges counts include all internal edges of the SCC.</p>`
    + `<div class="item-list">${cards}</div>${capNote}`
    + `<div class="empty-box view-empty-search" data-empty-for="cycles" hidden>No cycles match the current search.</div>`;
  return panel({ title: "Cyclic components", meta: `${cycles.length} ${plural(cycles.length, "cycle")}`, body, id: "cycle-list" });
}

export function renderCyclesView(report: QualityOverviewReport): string {
  const subtitle = "Circular dependencies detected with Tarjan's strongly connected components algorithm over the static feature graph. Cyclic SCCs become <code>circular_dependency</code> gate errors unless excluded by path.";
  const header = viewHead({ title: "Dependency", accent: "cycles", subtitle });
  return `<section class="view" data-view="cycles" hidden>${header}${cycleStats(report)}${cyclesPanel(report)}</section>`;
}
