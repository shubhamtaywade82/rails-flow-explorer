import type { ComplexityReport, ComplexityViolation } from "../complexityReport.js";
import { limitItems } from "./limits.js";
import type { RfeQualityConfig } from "../configLoader.js";
import type { QualityOverviewReport } from "../qualityOverview.js";
import { barList, hotspotTreemap, type TreemapItem } from "./charts.js";
import {
  badge, detailAttr, emptyBox, esc, formatNumber, humanize, locationLabel, metricCard, panel, plural,
  searchAttr, unavailableNotice, viewHead,
} from "./format.js";

const MAX_TREEMAP_ITEMS = 20;
const MAX_HOTSPOT_ROWS = 12;
const MAX_VIOLATION_CARDS = 150;

const METRIC_ORDER = ["method_lines", "cyclomatic", "parameters", "nesting", "class_lines"];

function thresholdText(config: RfeQualityConfig): string {
  return `method_lines > ${config.maxMethodLines}, class_lines > ${config.maxClassLines}, `
    + `cyclomatic > ${config.maxCyclomatic}, parameters > ${config.maxParameters}, nesting > ${config.maxNesting}`;
}

function hotspotRatio(metrics: ComplexityReport["hotspots"][number]["metrics"], config: RfeQualityConfig): number {
  return Math.max(
    metrics.lines / config.maxMethodLines,
    metrics.cyclomatic / config.maxCyclomatic,
    metrics.parameters / config.maxParameters,
    metrics.nesting / config.maxNesting,
  );
}

function treemapItems(report: QualityOverviewReport, config: RfeQualityConfig): TreemapItem[] {
  return report.complexity.hotspots.slice(0, limitItems(MAX_TREEMAP_ITEMS)).map((hotspot, index) => {
    const metrics = hotspot.metrics;
    const meta = `${metrics.lines} LOC · cyc ${metrics.cyclomatic} · params ${metrics.parameters} · nest ${metrics.nesting}`;
    return {
      id: `${hotspot.className}#${hotspot.methodName}`,
      label: `${hotspot.className}#${hotspot.methodName}`,
      sublabel: hotspot.file,
      meta,
      lines: metrics.lines,
      ratio: hotspotRatio(metrics, config),
      detailId: `hotspot-${index}`,
    };
  });
}

function hotspotList(report: QualityOverviewReport, limit: number): string {
  const rows = report.complexity.hotspots.slice(0, limit).map((hotspot, index) => {
    const metrics = hotspot.metrics;
    const location = locationLabel(hotspot.file, metrics.startLine);
    return `<button type="button" class="mini-row" ${detailAttr(`hotspot-${index}`)}>`
      + `<span class="mini-main"><strong>${esc(hotspot.className)}#${esc(hotspot.methodName)}</strong>`
      + `<small class="mono">${esc(location)}</small></span>`
      + `<span class="mini-stats">${badge(`${metrics.lines} LOC`, "gold")}${badge(`cyc ${metrics.cyclomatic}`, "copper")}</span>`
      + `</button>`;
  }).join("");
  return `<div class="mini-list">${rows}</div>`;
}

function violationCard(violation: ComplexityViolation, index: number): string {
  const location = locationLabel(violation.file, violation.line);
  const name = violation.methodName === "<class>"
    ? violation.className
    : `${violation.className}#${violation.methodName}`;
  const search = searchAttr([
    violation.metric, violation.className, violation.methodName, violation.file, violation.line,
    violation.message, "complexity",
  ]);
  return `<button type="button" class="item-card tone-warning" ${detailAttr(`complexity-${index}`)} `
    + `data-filterable data-metric="${esc(violation.metric)}" ${search}>`
    + `<span class="item-top">${badge(humanize(violation.metric), "gold")}`
    + `${badge(`${formatNumber(violation.value)} > ${formatNumber(violation.threshold)}`, "warning")}`
    + `<span class="spacer"></span><span class="item-loc mono">${esc(location)}</span></span>`
    + `<strong class="item-title">${esc(name)}</strong>`
    + `<span class="item-sub">${esc(violation.message)}</span></button>`;
}

function metricChips(report: QualityOverviewReport): string {
  const present = METRIC_ORDER.filter((metric) =>
    report.complexity.violations.some((violation) => violation.metric === metric));
  const counts = new Map(present.map((metric) => [metric, report.complexity.violations.filter((v) => v.metric === metric).length]));
  const chips = [`<button type="button" class="chip is-on" data-chip-key="complexityMetric" data-chip-value="">All (${report.complexity.violations.length})</button>`];
  for (const metric of present) {
    chips.push(`<button type="button" class="chip" data-chip-key="complexityMetric" data-chip-value="${esc(metric)}">`
      + `${esc(humanize(metric))} (${counts.get(metric) ?? 0})</button>`);
  }
  return `<div class="chip-row filter-chips">${chips.join("")}</div>`;
}

function violationsPanel(report: QualityOverviewReport): string {
  const total = report.complexity.violations.length;
  if (total === 0) {
    return panel({
      title: "Complexity violations",
      meta: "0 violations",
      body: emptyBox("No method or class exceeded the configured complexity thresholds."),
    });
  }
  const shown = report.complexity.violations.slice(0, limitItems(MAX_VIOLATION_CARDS));
  const cards = shown.map((violation, index) => violationCard(violation, index)).join("");
  const capNote = total > MAX_VIOLATION_CARDS
    ? `<p class="note-text">Showing the first ${MAX_VIOLATION_CARDS} of ${total} violations in this view; all violations are embedded in the report data and SARIF export.</p>`
    : "";
  return panel({
    title: "Complexity violations",
    rawMeta: `<span data-filter-count="complexity">Showing ${shown.length} of ${total}</span>`,
    id: "complexity-violations",
    body: `${metricChips(report)}<div class="item-list">${cards}</div>${capNote}`
      + `<div class="empty-box view-empty-search" data-empty-for="complexity" hidden>No complexity violations match the current search and filters.</div>`,
  });
}

function complexityStats(report: QualityOverviewReport, config: RfeQualityConfig): string {
  const complexity = report.complexity;
  const cards = [
    metricCard({ label: "Violations", value: String(complexity.totalViolations), hint: "threshold breaches", tone: complexity.totalViolations > 0 ? "warning" : "ok" }),
    metricCard({ label: "Files scanned", value: String(complexity.filesScanned), hint: "Ruby source files", tone: "gold" }),
    metricCard({ label: "Methods analyzed", value: String(complexity.totalMethods), hint: "Prism AST scan", tone: "cyan" }),
    metricCard({ label: "Avg cyclomatic", value: formatNumber(complexity.summary.avgCyclomatic), hint: `threshold ${config.maxCyclomatic}`, tone: "copper" }),
    metricCard({ label: "Avg method lines", value: formatNumber(complexity.summary.avgLines), hint: `threshold ${config.maxMethodLines}`, tone: "iris" }),
    metricCard({ label: "Maximums", value: `${complexity.summary.maxCyclomatic} / ${complexity.summary.maxLines}`, hint: "cyclomatic / lines", tone: "warning" }),
  ];
  return `<div class="metric-grid">${cards.join("")}</div>`;
}

function metricBreakdown(report: QualityOverviewReport): string {
  const counts = METRIC_ORDER.map((metric) => ({
    label: humanize(metric),
    value: report.complexity.violations.filter((violation) => violation.metric === metric).length,
    tone: "gold" as const,
  }));
  return barList(counts);
}

function hotspotsPanel(report: QualityOverviewReport, config: RfeQualityConfig): string {
  const hotspots = report.complexity.hotspots;
  if (hotspots.length === 0) {
    return panel({
      title: "Hotspot map",
      meta: "no hotspots",
      body: emptyBox("No methods breached the configured thresholds, so there are no hotspots to map."),
    });
  }
  const items = treemapItems(report, config);
  const capNote = hotspots.length > items.length
    ? `Top ${items.length} of ${hotspots.length} hotspots by cyclomatic complexity; treemap area is lines of code.`
    : "Treemap area is lines of code; colour reflects the highest threshold ratio across lines, cyclomatic, parameters, and nesting.";
  const listCap = Math.min(hotspots.length, MAX_HOTSPOT_ROWS);
  const body = `<p class="panel-note">${esc(capNote)}</p>`
    + `<div class="legend-row"><span><i class="dot tone-amber"></i>≥ 1.0× threshold</span>`
    + `<span><i class="dot tone-copper"></i>≥ 1.25×</span><span><i class="dot tone-ruby"></i>≥ 1.75×</span></div>`
    + hotspotTreemap(items)
    + `<h3 class="subhead">Top hotspots</h3>${hotspotList(report, listCap)}`
    + `<p class="note-text">Hotspot metrics include lines, cyclomatic complexity, parameters, nesting, and assignments; click any tile or row for the evidence record.</p>`;
  return panel({ title: "Hotspot map", meta: `${hotspots.length} ${plural(hotspots.length, "hotspot")}`, body });
}

function complexitySide(report: QualityOverviewReport, config: RfeQualityConfig): string {
  const thresholds = [
    ["maxMethodLines", config.maxMethodLines],
    ["maxClassLines", config.maxClassLines],
    ["maxCyclomatic", config.maxCyclomatic],
    ["maxParameters", config.maxParameters],
    ["maxNesting", config.maxNesting],
  ].map(([label, value]) => `<div class="kv-row"><span>${esc(String(label))}</span><code>${esc(String(value))}</code></div>`).join("");
  const side = `<div class="panel-stack">`
    + panel({ title: "Violations by metric", body: metricBreakdown(report) })
    + panel({ title: "Captured thresholds", body: `<div class="kv-grid">${thresholds}</div><p class="note-text">Read from the repository configuration at generation time. This static report does not recompute verdicts when thresholds change.</p>` })
    + `</div>`;
  return side;
}

export function renderComplexityView(report: QualityOverviewReport, config: RfeQualityConfig): string {
  const subtitle = `Static Prism complexity scan for query <code>${esc(report.query)}</code>. `
    + `Thresholds in effect: <code>${esc(thresholdText(config))}</code>. Hotspots are capped at 50 methods by the analyzer.`;
  const header = viewHead({ title: "Complexity", accent: "hotspots", subtitle });
  const notice = unavailableNotice(report.complexity.status, report.complexity.reason);
  const statusOk = report.complexity.status === "ok";
  const content = statusOk
    ? `${complexityStats(report, config)}<div class="split-layout">${hotspotsPanel(report, config)}${complexitySide(report, config)}</div>${violationsPanel(report)}`
    : `${notice}${violationsPanel(report)}`;
  return `<section class="view" data-view="complexity" hidden>${header}${content}</section>`;
}
