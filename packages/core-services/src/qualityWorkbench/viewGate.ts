import type { QualityOverviewReport } from "../qualityOverview.js";
import { limitItems } from "./limits.js";
import { barList, donutRing } from "./charts.js";
import { GATE_CATEGORIES, gateCategory, type AnalyzerMeta, type GateCategoryId } from "./details.js";
import {
  badge, detailAttr, emptyBox, esc, formatPercent, humanize, locationLabel, metricCard, panel, plural,
  searchAttr, severityTone, toneClass, viewHead,
} from "./format.js";

function gateCounts(report: QualityOverviewReport): Record<GateCategoryId, number> {
  const counts: Record<GateCategoryId, number> = {
    complexity: 0, solid: 0, dead_code: 0, cycles: 0, coupling: 0, patterns: 0,
  };
  for (const violation of report.gate.violations) {
    const category = gateCategory(violation.rule);
    counts[category.id as GateCategoryId] += 1;
  }
  return counts;
}

function gateHero(report: QualityOverviewReport): string {
  const gate = report.gate;
  const failed = !gate.passed;
  const message = gate.passed
    ? (gate.errors > 0
      ? `The configured gate passed with fail_on_error disabled; ${gate.errors} error-level ${plural(gate.errors, "finding")} remain.`
      : "No error-level findings were reported for the current threshold configuration.")
    : `${gate.errors} error-level ${plural(gate.errors, "finding")} ${gate.errors === 1 ? "blocks" : "block"} the gate across ${gate.totalViolations} total ${plural(gate.totalViolations, "violation")}.`;
  return `<div class="gate-hero ${failed ? "is-failed" : "is-passed"}">`
    + `${donutRing({ errors: gate.errors, warnings: gate.warnings, total: gate.totalViolations })}`
    + `<div class="gate-copy"><div class="eyebrow">RFE QUALITY GATE · ${esc(report.revision)}</div>`
    + `<h1 class="display">${gate.passed ? "PASS" : "FAIL"}</h1>`
    + `<p class="lede">${esc(message)}</p>`
    + `<div class="chip-row"><span class="stat-chip"><b>${gate.totalViolations}</b> total violations</span>`
    + `<span class="stat-chip"><b>${gate.errors}</b> errors</span><span class="stat-chip"><b>${gate.warnings}</b> warnings</span>`
    + `<span class="stat-chip"><b>${report.cycles.cycleCount}</b> ${plural(report.cycles.cycleCount, "cycle")}</span>`
    + `<span class="stat-chip"><b>${report.deadCode.deadCount}</b> dead-code candidates</span></div>`
    + `</div></div>`;
}

function gateDimensionCards(report: QualityOverviewReport): string {
  const cards = [
    metricCard({
      label: "Complexity", value: String(report.gate.summary.complexityViolations),
      hint: `${report.complexity.filesScanned} files scanned`, tone: report.gate.summary.complexityViolations > 0 ? "warning" : "ok",
      goto: "complexity",
    }),
    metricCard({
      label: "SOLID", value: String(report.gate.summary.solidViolations),
      hint: `${report.solid.totalClasses} classes grouped`, tone: report.gate.summary.solidViolations > 0 ? "warning" : "ok",
      goto: "solid",
    }),
    metricCard({
      label: "Dead code", value: String(report.gate.summary.deadCodeItems),
      hint: `${report.deadCode.totalNodes} graph nodes checked`, tone: report.gate.summary.deadCodeItems > 0 ? "warning" : "ok",
      goto: "dead_code",
    }),
    metricCard({
      label: "Coupling", value: String(report.gate.summary.couplingViolations),
      hint: `${report.coupling.summary.totalNodes} nodes · avg instability ${report.coupling.summary.avgInstability}`,
      tone: report.gate.summary.couplingViolations > 0 ? "warning" : "ok", goto: "coupling",
    }),
    metricCard({
      label: "Test quality", value: String(report.testQuality.summary.smellCount),
      hint: `${formatPercent(report.testQuality.coverage.ratio)} graph coverage`, tone: report.testQuality.summary.smellCount > 0 ? "warning" : "ok",
      goto: "tests",
    }),
    metricCard({
      label: "Patterns", value: String(report.patterns.matches.length),
      hint: `${Object.values(report.patterns.summary).filter((count) => count > 0).length} pattern types matched`,
      tone: "cyan", goto: "patterns",
    }),
  ];
  return `<div class="metric-grid">${cards.join("")}</div>`;
}

function gateFindingCard(report: QualityOverviewReport, index: number): string {
  const violation = report.gate.violations[index];
  if (!violation) return "";
  const category = gateCategory(violation.rule);
  const tone = severityTone(violation.severity);
  const location = locationLabel(violation.file, violation.line);
  const search = searchAttr([
    violation.rule, violation.node, violation.file, violation.line, violation.message,
    violation.severity, category.label, category.tool,
  ]);
  const searchAttrs = `${search} data-filterable data-severity="${esc(violation.severity)}" data-category="${esc(category.id)}"`;
  return `<button type="button" class="item-card gate-card ${toneClass(tone)}" ${detailAttr(`gate-${index}`)} ${searchAttrs}>`
    + `<span class="item-top">${badge(violation.severity, tone)}${badge(violation.rule, "neutral")}`
    + `${badge(category.label, category.tone)}<span class="spacer"></span><span class="item-loc mono">${esc(location)}</span></span>`
    + `<strong class="item-title">${esc(violation.message)}</strong>`
    + `<span class="item-sub">${violation.node ? `node ${esc(violation.node)}` : esc(category.tool)}</span></button>`;
}

function gateFilterBar(): string {
  const severityOptions = ["error", "warning"]
    .map((value) => `<option value="${value}">${humanize(value)}</option>`).join("");
  const categoryOptions = GATE_CATEGORIES
    .map((category) => `<option value="${esc(category.id)}">${esc(category.label)}</option>`).join("");
  return `<div class="filter-bar"><label class="filter-field"><span>Severity</span>`
    + `<select class="select" data-filter-key="gateSeverity"><option value="">All severities</option>${severityOptions}</select></label>`
    + `<label class="filter-field"><span>Analyzer</span>`
    + `<select class="select" data-filter-key="gateCategory"><option value="">All analyzers</option>${categoryOptions}</select></label>`
    + `<button type="button" class="btn btn-quiet" data-reset-filters>Reset filters</button></div>`;
}

const MAX_GATE_FINDINGS = 200;

function gateFindingsPanel(report: QualityOverviewReport): string {
  const total = report.gate.violations.length;
  if (total === 0) {
    return `<section class="panel gate-findings" id="gate-findings"><div class="panel-head"><h2>Gate violations</h2><span class="meta">0 findings</span></div>`
      + `<div class="panel-body">${emptyBox("No gate violations were reported. The gate passed with the current thresholds.")}</div></section>`;
  }
  const shown = report.gate.violations.slice(0, limitItems(MAX_GATE_FINDINGS));
  const cards = shown.map((_, index) => gateFindingCard(report, index)).join("");
  const capNote = total > shown.length
    ? `<p class="note-text">Showing the first ${shown.length} of ${total} gate findings in this view; all findings remain in the embedded report data and SARIF export.</p>` : "";
  const body = `<div class="item-list" data-filter-list="gate">${cards}</div>${capNote}`
    + `<div class="empty-box view-empty-search" data-empty-for="gate" hidden>No findings match the current search and filters.</div>`;
  return `<section class="panel gate-findings" id="gate-findings">`
    + `<div class="panel-head"><h2>Gate violations</h2><span class="meta"><span data-filter-count="gate">Showing ${shown.length} of ${shown.length}</span></span></div>`
    + `${gateFilterBar()}${body}</section>`;
}

function categoryBreakdown(report: QualityOverviewReport): string {
  const counts = gateCounts(report);
  const items = GATE_CATEGORIES.map((category: AnalyzerMeta) => ({
    label: category.label,
    value: counts[category.id as GateCategoryId],
    tone: category.tone,
  }));
  return barList(items);
}

function gateSide(report: QualityOverviewReport): string {
  const severity = barList([
    { label: "error", value: report.gate.errors, tone: "error" },
    { label: "warning", value: report.gate.warnings, tone: "warning" },
  ]);
  const severityBody = `${severity}<p class="note-text">RFE gate findings use two severities: error findings block the gate by default; warnings are reported without blocking it.</p>`;
  const breakdownBody = `${categoryBreakdown(report)}<p class="note-text">Gate counts are derived from the same analyzer runs as the overview; <code>excluded_paths</code> from <code>.rfe.yml</code> filter gate findings. Test quality is reported alongside the gate but is not part of gate pass/fail.</p>`;
  return `<div class="side-stack">${panel({ title: "Findings by severity", body: severityBody })}`
    + `${panel({ title: "Gate categories", body: breakdownBody })}</div>`;
}

export function renderGateView(report: QualityOverviewReport): string {
  const subtitle = `Whole-app static analysis at revision <code>${esc(report.revision)}</code> for query <code>${esc(report.query)}</code>. `
    + "The gate is derived from the same analyzer runs shown in every tab.";
  const header = viewHead({ title: "Quality", accent: "gate", subtitle });
  return `<section class="view is-active" data-view="gate">${header}${gateHero(report)}${gateDimensionCards(report)}`
    + `<div class="gate-layout">${gateFindingsPanel(report)}${gateSide(report)}</div></section>`;
}
