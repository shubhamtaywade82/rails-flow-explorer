import type { SarifLog, SarifResult, SarifRule } from "../sarifExporter.js";
import { limitItems } from "./limits.js";
import {
  badge, detailAttr, emptyBox, esc, formatNumber, metricCard, panel, plural, searchAttr,
  severityTone, viewHead,
} from "./format.js";

const MAX_RESULT_ROWS = 200;

function sarifStats(sarif: SarifLog, toolVersion: string): string {
  const run = sarif.runs[0];
  const rules = run?.tool.driver.rules ?? [];
  const results = run?.results ?? [];
  const errors = results.filter((result) => result.level === "error").length;
  const warnings = results.filter((result) => result.level === "warning").length;
  const cards = [
    metricCard({ label: "SARIF version", value: sarif.version, hint: "OASIS SARIF schema", tone: "cyan" }),
    metricCard({ label: "Results", value: String(results.length), hint: "gate violations exported", tone: "gold" }),
    metricCard({ label: "Rules", value: String(rules.length), hint: "distinct rule ids", tone: "iris" }),
    metricCard({ label: "Errors", value: String(errors), hint: "level=error", tone: errors > 0 ? "error" : "ok" }),
    metricCard({ label: "Warnings", value: String(warnings), hint: "level=warning", tone: warnings > 0 ? "warning" : "ok" }),
    metricCard({ label: "Tool version", value: toolVersion, hint: "rails-flow-explorer", tone: "copper" }),
  ];
  return `<div class="metric-grid">${cards.join("")}</div>`;
}

function ruleRow(rule: SarifRule): string {
  return `<div class="sarif-rule-row"><code>${esc(rule.id)}</code><span>${esc(rule.name)}</span>`
    + `${badge(rule.defaultConfiguration.level, severityTone(rule.defaultConfiguration.level))}`
    + `<span class="rule-desc">${esc(rule.shortDescription.text)}</span></div>`;
}

function rulesPanel(sarif: SarifLog): string {
  const rules = sarif.runs[0]?.tool.driver.rules ?? [];
  if (rules.length === 0) {
    return panel({ title: "Rules", meta: "0 rules", body: emptyBox("No SARIF rules were emitted because the gate reported no violations.") });
  }
  const body = `<div class="sarif-rules"><div class="sarif-rule-row sarif-rule-head"><span>Rule</span><span>Name</span>`
    + `<span>Default level</span><span>Description</span></div>${rules.map(ruleRow).join("")}</div>`;
  return panel({ title: "Rules", meta: `${rules.length} ${plural(rules.length, "rule")}`, body, id: "sarif-rules" });
}

function resultRow(result: SarifResult, index: number): string {
  const location = result.locations[0]?.physicalLocation;
  const file = location?.artifactLocation.uri ?? "";
  const line = location?.region?.startLine;
  const loc = line !== undefined ? `${file}:${line}` : file;
  const search = searchAttr([result.ruleId, result.level, result.message.text, loc, "sarif"]);
  return `<button type="button" class="sarif-result-row" ${detailAttr(`gate-${index}`)} data-filterable ${search}>`
    + `${badge(result.level, severityTone(result.level))}<code>${esc(result.ruleId)}</code>`
    + `<span class="mono result-loc">${esc(loc)}</span><span class="result-msg">${esc(result.message.text)}</span></button>`;
}

function resultsPanel(sarif: SarifLog): string {
  const results = sarif.runs[0]?.results ?? [];
  if (results.length === 0) {
    return panel({ title: "Results", meta: "0 results", body: emptyBox("No SARIF results were emitted because the gate reported no violations.") });
  }
  const shown = results.slice(0, limitItems(MAX_RESULT_ROWS));
  const rows = shown.map((result, index) => resultRow(result, index)).join("");
  const note = results.length > shown.length
    ? `<p class="note-text">Showing the first ${shown.length} of ${results.length} results; the raw SARIF below contains all results.</p>` : "";
  return panel({
    title: "Results",
    rawMeta: `<span data-filter-count="sarif">Showing ${shown.length} of ${results.length}</span>`,
    body: `<p class="panel-note">Rows mirror the gate violations one-for-one; click a row to open the same inspector record.</p>`
      + `<div class="sarif-results">${rows}</div>${note}`
      + `<div class="empty-box view-empty-search" data-empty-for="sarif" hidden>No SARIF results match the current search.</div>`,
    id: "sarif-results",
  });
}

function rawPanel(sarif: SarifLog, repository: string): string {
  const slug = repository.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "repo";
  const actions = `<button type="button" class="btn btn-quiet" data-copy-sarif>Copy JSON</button>`
    + `<button type="button" class="btn btn-accent" data-download-sarif data-filename="${esc(slug)}-quality.sarif">Download .sarif</button>`;
  const body = `<p class="panel-note">This is the exact SARIF 2.1.0 log produced from the quality gate report (${formatNumber(sarif.runs[0]?.results.length ?? 0)} results, ${formatNumber(sarif.runs[0]?.tool.driver.rules.length ?? 0)} rules).</p>`
    + `<pre class="json-view" id="sarif-json" tabindex="0">${esc(JSON.stringify(sarif, null, 2))}</pre>`;
  return `<section class="panel" id="sarif-raw"><div class="panel-head"><h2>Raw SARIF</h2>`
    + `<span class="panel-actions">${actions}</span></div><div class="panel-body">${body}</div></section>`;
}

export function renderSarifView(sarif: SarifLog, toolVersion: string, repository: string): string {
  const subtitle = "Portable SARIF 2.1.0 export of the quality gate findings, generated from the same gate report shown in the other tabs. Upload it to GitHub code scanning or feed it to any SARIF consumer.";
  const header = viewHead({ title: "SARIF", accent: "export", subtitle });
  return `<section class="view" data-view="sarif" hidden>${header}${sarifStats(sarif, toolVersion)}`
    + `<div class="split-layout">${rulesPanel(sarif)}${resultsPanel(sarif)}</div>${rawPanel(sarif, repository)}</section>`;
}
