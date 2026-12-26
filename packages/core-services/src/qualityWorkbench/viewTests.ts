import type { TestQualityMetric, TestQualityReport, TestSmellFinding } from "../testQualityAnalyzer.js";
import { limitItems } from "./limits.js";
import type { QualityOverviewReport } from "../qualityOverview.js";
import { coverageBar } from "./charts.js";
import {
  badge, detailAttr, emptyBox, esc, formatNumber, formatPercent, metricCard, panel, plural,
  searchAttr, unavailableNotice, viewHead,
} from "./format.js";

const MAX_TEST_FILES = 200;
const MAX_SOURCE_PATHS = 60;

function testStats(report: TestQualityReport): string {
  const cards = [
    metricCard({ label: "Test files", value: String(report.totalTestFiles), hint: "scanned static test files", tone: "lime" }),
    metricCard({ label: "Source files", value: String(report.totalSourceFiles), hint: "graph source nodes", tone: "cyan" }),
    metricCard({ label: "Test-to-code ratio", value: formatNumber(report.testToCodeRatio), hint: "test files / source files", tone: "iris" }),
    metricCard({ label: "Graph coverage", value: formatPercent(report.coverage.ratio), hint: "source paths with tested_by edge", tone: "gold" }),
    metricCard({ label: "Files with smells", value: String(report.summary.testsWithSmells), hint: `${report.summary.smellCount} ${plural(report.summary.smellCount, "smell finding")}`, tone: report.summary.smellCount > 0 ? "warning" : "ok" }),
    metricCard({ label: "Untested sources", value: String(report.summary.untestedCount), hint: "no tested_by link", tone: report.summary.untestedCount > 0 ? "warning" : "ok" }),
  ];
  return `<div class="metric-grid">${cards.join("")}</div>`;
}

function pathList(paths: string[], limit: number): string {
  const shown = paths.slice(0, limit);
  const rows = shown.map((file) => `<li class="mono">${esc(file)}</li>`).join("");
  const note = paths.length > limit
    ? `<p class="note-text">Showing first ${limit} of ${paths.length} paths.</p>` : "";
  return `<ul class="path-list">${rows}</ul>${note}`;
}

function coveragePanel(report: TestQualityReport): string {
  const summaryChips = `<div class="chip-row stat-row">`
    + `<span class="stat-chip"><b>${report.summary.totalTests}</b> tests</span>`
    + `<span class="stat-chip"><b>${report.summary.totalAssertions}</b> assertions</span>`
    + `<span class="stat-chip"><b>${report.summary.totalMocks}</b> mocks</span>`
    + `<span class="stat-chip"><b>${formatNumber(report.summary.avgAssertionDensity)}</b> avg assertion density</span>`
    + `</div>`;
  const untested = report.coverage.untested.length > 0
    ? `<h3 class="subhead">Untested source paths (${report.coverage.untested.length})</h3>${pathList(report.coverage.untested, MAX_SOURCE_PATHS)}`
    : `<p class="note-text">Every source path reported by the graph has a <code>tested_by</code> link.</p>`;
  const tested = report.coverage.tested.length > 0
    ? `<details class="details-block"><summary>Tested source paths (${report.coverage.tested.length})</summary>${pathList(report.coverage.tested, MAX_SOURCE_PATHS)}</details>`
    : "";
  const note = "Coverage is the share of graph source paths linked to tests through <code>tested_by</code> edges. It is not executable line or branch coverage.";
  const body = `${coverageBar({ tested: report.coverage.tested.length, untested: report.coverage.untested.length })}`
    + `<p class="note-text">${note}</p>${summaryChips}${untested}${tested}`;
  return panel({ title: "Coverage & summary", meta: formatPercent(report.coverage.ratio), body, id: "test-coverage" });
}

function smellCard(finding: TestSmellFinding, index: number): string {
  const search = searchAttr([finding.smell, finding.testFile, finding.message, finding.suggestion, "test smell"]);
  return `<button type="button" class="item-card tone-warning" ${detailAttr(`smell-${index}`)} data-filterable `
    + `data-kind="test-smell" ${search}>`
    + `<span class="item-top">${badge(finding.smell, "warning")}${badge("test smell", "lime")}</span>`
    + `<strong class="item-title">${esc(finding.testFile)}</strong>`
    + `<span class="item-sub">${esc(finding.message)}</span>`
    + `<span class="item-foot">${esc(finding.suggestion)}</span></button>`;
}

const MAX_TEST_SMELLS = 200;

function smellsPanel(report: TestQualityReport): string {
  const body = report.smells.length === 0
    ? emptyBox("No heuristic test smells were detected in the scanned test files.")
    : `<div class="item-list">${report.smells.slice(0, limitItems(MAX_TEST_SMELLS)).map((finding, index) => smellCard(finding, index)).join("")}</div>`
      + (report.smells.length > MAX_TEST_SMELLS ? `<p class="note-text">Showing the first ${MAX_TEST_SMELLS} of ${report.smells.length} smell findings.</p>` : "")
      + `<p class="note-text">Smells are heuristic thresholds: zero assertions, density below 1, more than 5 mocks, global/class variable writes, shared <code>before(:all)</code>/<code>after(:all)</code> hooks, or more than 20 tests per file.</p>`;
  const suggestions = report.suggestions.length > 0
    ? `<h3 class="subhead">Suggestions</h3><ul class="scope-list">${report.suggestions.map((text) => `<li>${esc(text)}</li>`).join("")}</ul>`
    : "";
  return panel({ title: "Test smells", meta: `${report.smells.length} ${plural(report.smells.length, "finding")}`, body: body + suggestions, id: "test-smells" });
}

function testModeChips(report: TestQualityReport): string {
  const withSmells = report.metrics.filter((metric) => metric.smells.length > 0).length;
  const total = report.metrics.length;
  return `<div class="chip-row filter-chips">`
    + `<button type="button" class="chip is-on" data-chip-key="testMode" data-chip-value="">All files (${total})</button>`
    + `<button type="button" class="chip" data-chip-key="testMode" data-chip-value="yes">With smells (${withSmells})</button>`
    + `<button type="button" class="chip" data-chip-key="testMode" data-chip-value="no">Without smells (${total - withSmells})</button>`
    + `</div>`;
}

function testFileCard(metric: TestQualityMetric, index: number): string {
  const hasSmells = metric.smells.length > 0;
  const tone = hasSmells ? "warning" : "ok";
  const search = searchAttr([
    metric.testFile, metric.smells.join(" "), "test file", metric.testMethodCount, metric.assertionCount,
    metric.mockCount, metric.assertionDensity,
  ]);
  const smells = hasSmells
    ? `<span class="item-foot">${esc(metric.smells.join(" · "))}</span>`
    : `<span class="item-foot">no heuristic smells</span>`;
  return `<button type="button" class="item-card ${hasSmells ? "tone-warning" : "tone-ok"}" ${detailAttr(`test-${index}`)} `
    + `data-filterable data-kind="test-file" data-smells="${hasSmells ? "yes" : "no"}" ${search}>`
    + `<span class="item-top">${badge(`${metric.testMethodCount} tests`, "lime")}${badge(`${metric.assertionCount} assertions`, "cyan")}`
    + `${badge(`${metric.mockCount} mocks`, "iris")}${badge(`density ${formatNumber(metric.assertionDensity)}`, tone)}`
    + `<span class="spacer"></span><span class="item-loc">${metric.hasSetup ? "setup" : "no setup"} · ${metric.hasTeardown ? "teardown" : "no teardown"}</span></span>`
    + `<strong class="item-title">${esc(metric.testFile)}</strong>${smells}</button>`;
}

function fileListPanel(report: TestQualityReport): string {
  if (report.metrics.length === 0) {
    return panel({ title: "Test files", meta: "0 files", body: emptyBox("No test files were scanned for this repository."), id: "test-files" });
  }
  const shown = report.metrics.slice(0, limitItems(MAX_TEST_FILES));
  const rows = shown.map((metric) => testFileCard(metric, report.metrics.indexOf(metric))).join("");
  const capNote = report.metrics.length > shown.length
    ? `<p class="note-text">Showing the first ${shown.length} of ${report.metrics.length} test files; all files are embedded in the report data.</p>` : "";
  const body = `${testModeChips(report)}<div class="item-list">${rows}</div>${capNote}`
    + `<div class="empty-box view-empty-search" data-empty-for="tests" hidden>No test files or smells match the current search and filters.</div>`;
  return panel({
    title: "Test files",
    rawMeta: `<span data-filter-count="tests">Showing ${shown.length} of ${report.metrics.length}</span>`,
    id: "test-files",
    body,
  });
}

export function renderTestsView(report: QualityOverviewReport): string {
  const tests = report.testQuality;
  const focusNote = tests.focus ? ` Focus filter in effect: <code>${esc(tests.focus)}</code>.` : "";
  const subtitle = "Static test signals plus graph <code>tested_by</code> links. Coverage is link presence, not executable line or branch coverage; smells are heuristics."
    + focusNote;
  const header = viewHead({ title: "Test", accent: "quality", subtitle });
  const notice = unavailableNotice(tests.status, tests.reason);
  return `<section class="view" data-view="tests" hidden>${header}${notice}${testStats(tests)}`
    + `<div class="split-layout">${coveragePanel(tests)}${smellsPanel(tests)}</div>`
    + `${fileListPanel(tests)}</section>`;
}
