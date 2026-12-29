import type { SarifLog } from "../sarifExporter.js";
import type { QualityOverviewReport } from "../qualityOverview.js";
import { ANALYZERS, type AnalyzerId } from "./details.js";
import {
  esc, formatDate, plural, toneClass, type Tone,
} from "./format.js";
import type { ResolvedWorkbenchMeta } from "./types.js";

interface TabItem {
  id: string;
  label: string;
  count: number;
  tone: Tone;
}

function tabItems(report: QualityOverviewReport, sarif: SarifLog): TabItem[] {
  const results = sarif.runs[0]?.results.length ?? report.gate.totalViolations;
  return [
    { id: "gate", label: "Quality Gate", count: report.gate.totalViolations, tone: "ruby" },
    { id: "complexity", label: "Complexity", count: report.complexity.totalViolations, tone: "gold" },
    { id: "solid", label: "SOLID", count: report.solid.violationCount, tone: "iris" },
    { id: "dead_code", label: "Dead Code", count: report.deadCode.deadCount, tone: "magenta" },
    { id: "coupling", label: "Coupling", count: report.gate.summary.couplingViolations, tone: "copper" },
    { id: "patterns", label: "Patterns", count: report.patterns.matches.length, tone: "cyan" },
    { id: "tests", label: "Tests", count: report.testQuality.summary.smellCount, tone: "lime" },
    { id: "cycles", label: "Cycles", count: report.cycles.cycleCount, tone: "error" },
    { id: "sarif", label: "SARIF", count: results, tone: "info" },
    { id: "rubycritic", label: "RubyCritic", count: report.rubyCritic.status === "ok" ? report.rubyCritic.smells.length : 0, tone: "ruby" },
  ];
}

function tabButton(item: TabItem, active: boolean): string {
  return `<button type="button" class="tab${active ? " is-active" : ""}" role="tab" aria-selected="${active}" `
    + `data-tab="${esc(item.id)}" title="${esc(`${item.label}: ${item.count}`)}">`
    + `<i class="dot ${toneClass(item.tone)}"></i><span>${esc(item.label)}</span>`
    + `<span class="tab-count">${item.count}</span></button>`;
}

export function renderTopbar(report: QualityOverviewReport, meta: ResolvedWorkbenchMeta): string {
  const gate = report.gate;
  return `<header class="topbar"><div class="brand">`
    + `<span class="brand-mark" aria-hidden="true"><i></i></span>`
    + `<span class="brand-text"><span class="brand-name">RFE <em>Quality</em></span>`
    + `<span class="brand-sub">RAILS FLOW EXPLORER · STATIC WORKBENCH</span></span></div>`
    + `<div class="top-chips"><span class="top-chip"><small>REPO</small><strong>${esc(meta.repository)}</strong></span>`
    + `<span class="top-chip"><small>REV</small><code>${esc(report.revision)}</code></span>`
    + `<span class="gate-pill ${gate.passed ? "is-passed" : "is-failed"}"><i class="dot"></i>${gate.passed ? "PASS" : "FAIL"} · ${gate.totalViolations}</span></div>`
    + `<div class="top-actions"><div class="theme-switch" role="group" aria-label="Theme">`
    + `<button type="button" data-theme-set="noir">Noir</button>`
    + `<button type="button" data-theme-set="parchment">Parchment</button>`
    + `<button type="button" data-theme-set="carbon">Carbon</button></div>`
    + `<button type="button" class="btn btn-accent top-export" data-goto="sarif">SARIF export</button></div></header>`;
}

export function renderTabbar(report: QualityOverviewReport, sarif: SarifLog, viewIds?: readonly string[]): string {
  const ids = viewIds && viewIds.length > 0 ? [...viewIds] : tabItems(report, sarif).map((item) => item.id);
  const tabs = tabItems(report, sarif)
    .filter((item) => ids.includes(item.id))
    .map((item, index) => tabButton(item, index === 0)).join("");
  return `<div class="tabbar"><label class="search-box"><span class="search-icon" aria-hidden="true">⌕</span>`
    + `<input id="global-search" type="search" autocomplete="off" spellcheck="false" placeholder="Search findings, rules, files, symbols…" aria-label="Search findings, rules, files, symbols">`
    + `<kbd>⌘K</kbd></label><nav class="tabs" role="tablist" aria-label="Quality views">${tabs}</nav></div>`;
}

function analyzerCount(report: QualityOverviewReport, id: AnalyzerId): number {
  if (id === "complexity") return report.complexity.totalViolations;
  if (id === "solid") return report.solid.violationCount;
  if (id === "dead_code") return report.deadCode.deadCount;
  if (id === "coupling") return report.gate.summary.couplingViolations;
  if (id === "patterns") return report.patterns.matches.length;
  if (id === "tests") return report.testQuality.summary.smellCount;
  if (id === "cycles") return report.cycles.cycleCount;
  if (id === "rubycritic") return report.rubyCritic.status === "ok" ? report.rubyCritic.smells.length : 0;
  return report.gate.totalViolations;
}

function analyzerList(report: QualityOverviewReport, viewIds?: readonly string[]): string {
  const visible = viewIds && viewIds.length > 0 ? ANALYZERS.filter((analyzer) => viewIds.includes(analyzer.id)) : [...ANALYZERS];
  const rows = visible.map((analyzer) => {
    const count = analyzerCount(report, analyzer.id);
    return `<button type="button" class="analyzer-row ${toneClass(analyzer.tone)}" data-goto="${esc(analyzer.id)}" title="Open ${esc(analyzer.label)}">`
      + `<i class="dot"></i><span class="analyzer-copy"><code>${esc(analyzer.tool)}</code>`
      + `<small>${esc(analyzer.description)}</small></span><span class="analyzer-count">${count}</span></button>`;
  }).join("");
  return `<nav class="analyzer-list" aria-label="Analyzers">${rows}</nav>`;
}

function snapshotCard(report: QualityOverviewReport, meta: ResolvedWorkbenchMeta): string {
  const gate = report.gate;
  const statusTone = gate.passed ? "ok" : "error";
  const config = meta.config;
  return `<div class="side-card"><div class="side-status"><span class="pill ${toneClass(statusTone)}"><i class="dot"></i>${gate.passed ? "Gate passed" : "Gate failed"}</span>`
    + `<span class="meta">${gate.errors} ${plural(gate.errors, "error")} · ${gate.warnings} ${plural(gate.warnings, "warning")}</span></div>`
    + `<div class="kv-grid compact">`
    + `<div class="kv-row"><span>Repository</span><code>${esc(meta.repository)}</code></div>`
    + `<div class="kv-row"><span>Revision</span><code>${esc(report.revision)}</code></div>`
    + `<div class="kv-row"><span>Query</span><code>${esc(report.query)}</code></div>`
    + `<div class="kv-row"><span>Generated</span><code>${esc(formatDate(report.generatedAt))}</code></div>`
    + `<div class="kv-row"><span>Tool</span><code>v${esc(meta.toolVersion)}</code></div>`
    + `</div><p class="note-text">Captured thresholds: method lines ${config.maxMethodLines}, class lines ${config.maxClassLines}, cyclomatic ${config.maxCyclomatic}, parameters ${config.maxParameters}, nesting ${config.maxNesting}; afferent ceiling ${config.maxCouplingAfferent}; ${config.excludedPaths.length} ${plural(config.excludedPaths.length, "excluded path pattern")}.</p></div>`;
}

function scopeNotes(meta: ResolvedWorkbenchMeta): string {
  const patternNote = meta.includeUndocumentedPatterns
    ? "Low-confidence single-signal pattern matches were included for this run."
    : "Low-confidence single-signal pattern matches were omitted (default).";
  return `<ul class="scope-list side-scope"><li>Static snapshot from stored analyzer outputs; nothing re-runs in the browser and thresholds cannot be changed live.</li>`
    + `<li>Test coverage means graph <code>tested_by</code> links, not executable line coverage.</li>`
    + `<li>SOLID audit implements heuristics for S and D only; O, L and I are reported as unimplemented.</li>`
    + `<li>${esc(patternNote)}</li>`
    + `<li>Source excerpts are not embedded; evidence records link to repository-relative file and line locations.</li></ul>`;
}

export function renderSidebar(report: QualityOverviewReport, meta: ResolvedWorkbenchMeta, viewIds?: readonly string[]): string {
  return `<aside class="sidebar" aria-label="Workbench overview"><section class="side-section"><div class="side-heading"><span>Snapshot</span><span class="meta">STATIC</span></div>`
    + `${snapshotCard(report, meta)}</section>`
    + `<section class="side-section"><div class="side-heading"><span>Analyzers</span><span class="meta">${(viewIds && viewIds.length > 0 ? viewIds.length : ANALYZERS.length)} SELECTED</span></div>${analyzerList(report, viewIds)}</section>`
    + `<section class="side-section"><div class="side-heading"><span>Scope notes</span></div>${scopeNotes(meta)}`
    + `<button type="button" class="btn btn-quiet btn-block" data-reset-filters>Reset search & filters</button></section></aside>`;
}

function inspectorEmpty(): string {
  return `<div class="inspector-empty" data-inspector-empty><span class="inspector-glyph" aria-hidden="true">◇</span>`
    + `<h2>Nothing selected</h2><p>Select any finding, hotspot, node, cycle or SARIF result to inspect its evidence, rule, and raw record.</p>`
    + `<p class="inspector-hint">The inspector is populated from the same embedded report that rendered the views — no extra requests.</p></div>`;
}

function inspectorBody(): string {
  return `<div class="inspector-body" data-inspector-body hidden><div class="inspector-head"><span class="eyebrow" id="inspector-category"></span>`
    + `<button type="button" class="icon-btn" data-close-inspector aria-label="Close inspector">×</button></div>`
    + `<h2 id="inspector-title"></h2><p id="inspector-subtitle" class="inspector-subtitle"></p>`
    + `<div class="chip-row" id="inspector-badges"></div>`
    + `<div class="inspector-tabs" role="tablist" aria-label="Inspector panes">`
    + `<button type="button" class="insp-tab is-on" data-insp-tab="detail" role="tab" aria-selected="true">Detail</button>`
    + `<button type="button" class="insp-tab" data-insp-tab="evidence" role="tab" aria-selected="false">Evidence</button>`
    + `<button type="button" class="insp-tab" data-insp-tab="raw" role="tab" aria-selected="false">Raw JSON</button></div>`
    + `<div class="inspector-pane" data-insp-pane="detail"><p id="inspector-summary" class="inspector-summary"></p>`
    + `<div id="inspector-location"></div><div id="inspector-metrics" class="kv-grid"></div>`
    + `<p class="note-text" id="inspector-tool"></p></div>`
    + `<div class="inspector-pane" data-insp-pane="evidence" hidden><ul id="inspector-evidence" class="evidence-list"></ul>`
    + `<p class="note-text" id="inspector-source-note"></p></div>`
    + `<div class="inspector-pane" data-insp-pane="raw" hidden><pre id="inspector-raw" class="json-view" tabindex="0"></pre></div></div>`;
}

export function renderInspector(): string {
  return `<aside class="inspector" id="inspector" aria-label="Finding inspector">${inspectorEmpty()}${inspectorBody()}</aside>`;
}

export function renderFooter(report: QualityOverviewReport, meta: ResolvedWorkbenchMeta): string {
  const resultCount = report.gate.totalViolations;
  return `<footer class="footerbar"><div class="footer-left"><strong>REPORT SNAPSHOT</strong>`
    + `<span>static analysis · <code>${esc(meta.repository)}</code> @ <code>${esc(report.revision)}</code> · generated ${esc(formatDate(report.generatedAt))} · v${esc(meta.toolVersion)}</span></div>`
    + `<div class="footer-right"><span>Quality overview + SARIF 2.1.0 · ${resultCount} ${plural(resultCount, "gate result")} · offline HTML</span></div></footer>`;
}
