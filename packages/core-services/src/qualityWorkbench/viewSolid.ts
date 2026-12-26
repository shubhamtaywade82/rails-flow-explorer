import type { QualityOverviewReport } from "../qualityOverview.js";
import { limitItems } from "./limits.js";
import type { SolidPrinciple, SrViolation } from "../solidAnalyzer.js";
import {
  badge, detailAttr, emptyBox, esc, formatNumber, locationLabel, metricCard, panel, plural,
  searchAttr, severityTone, toneClass, viewHead,
} from "./format.js";

interface PrincipleInfo {
  letter: SolidPrinciple;
  name: string;
  focus: string;
  tone: "gold" | "iris" | "neutral";
  detail: string;
}

const PRINCIPLES: readonly PrincipleInfo[] = [
  { letter: "S", name: "Single Responsibility", focus: "One reason to change", tone: "gold", detail: "Heuristic from responsibility clusters inferred from method-name prefixes and suspicious class names." },
  { letter: "O", name: "Open / Closed", focus: "Extend without editing", tone: "neutral", detail: "Not implemented in the current RFE SOLID audit." },
  { letter: "L", name: "Liskov Substitution", focus: "Subtypes honour contracts", tone: "neutral", detail: "Not implemented in the current RFE SOLID audit." },
  { letter: "I", name: "Interface Segregation", focus: "No unused dependencies", tone: "neutral", detail: "Not implemented in the current RFE SOLID audit." },
  { letter: "D", name: "Dependency Inversion", focus: "Depend on abstractions", tone: "iris", detail: "Heuristic: high-level nodes with direct edges to 3+ concrete components." },
];

function principleCount(report: QualityOverviewReport, letter: SolidPrinciple): number {
  return report.solid.violations.filter((violation) => violation.principle === letter).length;
}

function principleStatus(report: QualityOverviewReport, info: PrincipleInfo): { text: string; tone: "ok" | "warning" | "neutral" } {
  const implemented = report.solid.implementedPrinciples.includes(info.letter);
  const requested = report.solid.requestedPrinciples.includes(info.letter);
  if (!implemented) return { text: "not implemented", tone: "neutral" };
  if (!requested) return { text: "not requested", tone: "neutral" };
  const count = principleCount(report, info.letter);
  return count > 0 ? { text: `${count} ${plural(count, "violation")}`, tone: "warning" } : { text: "no findings", tone: "ok" };
}

function principleTile(report: QualityOverviewReport, info: PrincipleInfo): string {
  const status = principleStatus(report, info);
  const implemented = report.solid.implementedPrinciples.includes(info.letter);
  const count = principleCount(report, info.letter);
  const value = implemented && report.solid.requestedPrinciples.includes(info.letter) ? String(count) : "—";
  return `<article class="principle-tile ${implemented ? "is-implemented" : "is-unimplemented"} ${toneClass(info.tone)}">`
    + `<div class="principle-top"><span class="principle-letter">${esc(info.letter)}</span>${badge(status.text, status.tone)}</div>`
    + `<h3>${esc(info.name)}</h3><p class="principle-focus">${esc(info.focus)}</p>`
    + `<div class="principle-value">${esc(value)}<small>${implemented ? plural(count, "finding") : "not analyzed"}</small></div>`
    + `<p class="principle-detail">${esc(info.detail)}</p></article>`;
}

function solidStats(report: QualityOverviewReport): string {
  const solid = report.solid;
  const cards = [
    metricCard({ label: "Classes grouped", value: String(solid.totalClasses), hint: "grouped by file or node prefix", tone: "gold" }),
    metricCard({ label: "Findings", value: String(solid.violationCount), hint: "requested principles", tone: solid.violationCount > 0 ? "warning" : "ok" }),
    metricCard({ label: "Multiple responsibilities", value: String(solid.summary.classesWithMultipleResponsibilities), hint: "classes with >1 cluster", tone: "copper" }),
    metricCard({ label: "Avg responsibilities", value: formatNumber(solid.summary.avgResponsibilities), hint: "per grouped class", tone: "iris" }),
    metricCard({ label: "Max responsibilities", value: String(solid.summary.maxResponsibilities), hint: "most clusters on one class", tone: "warning" }),
    metricCard({ label: "DIP violations", value: String(solid.summary.dipViolations), hint: "concrete dependency heuristic", tone: "cyan" }),
  ];
  return `<div class="metric-grid">${cards.join("")}</div>`;
}

function principleChips(report: QualityOverviewReport): string {
  const letters = [...new Set(report.solid.violations.map((violation) => violation.principle))];
  const chips = [`<button type="button" class="chip is-on" data-chip-key="solidPrinciple" data-chip-value="">All (${report.solid.violations.length})</button>`];
  for (const letter of letters) {
    chips.push(`<button type="button" class="chip" data-chip-key="solidPrinciple" data-chip-value="${esc(letter)}">`
      + `Principle ${esc(letter)} (${principleCount(report, letter)})</button>`);
  }
  return `<div class="chip-row filter-chips">${chips.join("")}</div>`;
}

function solidCard(violation: SrViolation, index: number): string {
  const location = locationLabel(violation.node.file, violation.node.startLine);
  const search = searchAttr([
    violation.principle, violation.node.label, violation.node.id, violation.node.kind,
    violation.node.file, violation.reason, violation.responsibilities.join(" "), "solid",
  ]);
  const responsibilities = violation.responsibilities.length > 0
    ? `<span class="item-sub">clusters: ${esc(violation.responsibilities.join(", "))}</span>` : "";
  return `<button type="button" class="item-card ${toneClass(severityTone(violation.severity))}" `
    + `${detailAttr(`solid-${index}`)} data-filterable data-principle="${esc(violation.principle)}" ${search}>`
    + `<span class="item-top">${badge(`Principle ${violation.principle}`, "iris")}${badge(violation.severity, severityTone(violation.severity))}`
    + `${violation.responsibilityCount > 0 ? badge(`${violation.responsibilityCount} responsibilities`, "gold") : ""}`
    + `<span class="spacer"></span><span class="item-loc mono">${esc(location)}</span></span>`
    + `<strong class="item-title">${esc(violation.node.label)}</strong>`
    + `<span class="item-sub">${esc(violation.reason)}</span>${responsibilities}`
    + `<span class="item-foot mono">${esc(violation.node.kind)} · ${esc(violation.node.id)}</span></button>`;
}

const MAX_SOLID_FINDINGS = 200;

function findingsPanel(report: QualityOverviewReport): string {
  const total = report.solid.violations.length;
  if (total === 0) {
    return panel({
      title: "SOLID findings",
      meta: "0 findings",
      body: emptyBox("No SOLID findings were reported for the implemented and requested principles."),
    });
  }
  const shown = report.solid.violations.slice(0, limitItems(MAX_SOLID_FINDINGS));
  const cards = shown.map((violation, index) => solidCard(violation, index)).join("");
  const capNote = total > shown.length
    ? `<p class="note-text">Showing the first ${shown.length} of ${total} findings; all remain in the embedded report data.</p>` : "";
  const body = `${principleChips(report)}<div class="item-list">${cards}</div>${capNote}`
    + `<div class="empty-box view-empty-search" data-empty-for="solid" hidden>No SOLID findings match the current search and filters.</div>`;
  return panel({
    title: "SOLID findings",
    rawMeta: `<span data-filter-count="solid">Showing ${shown.length} of ${shown.length}</span>`,
    id: "solid-findings",
    body,
  });
}

function scopePanel(report: QualityOverviewReport): string {
  const implemented = report.solid.implementedPrinciples.join(", ") || "none";
  const requested = report.solid.requestedPrinciples.join(", ") || "none";
  const body = `<div class="kv-grid">`
    + `<div class="kv-row"><span>Implemented principles</span><code>${esc(implemented)}</code></div>`
    + `<div class="kv-row"><span>Requested principles</span><code>${esc(requested)}</code></div>`
    + `</div><ul class="scope-list">`
    + `<li><strong>SRP is heuristic.</strong> Responsibilities are inferred from method-name prefixes (persistence, validation, notification, query, calculation, formatting, transformation) and class names such as Manager, Handler or Facade.</li>`
    + `<li><strong>DIP is graph-based.</strong> High-level nodes (controller, service, job, mailer, callback) are flagged when they depend directly on 3 or more concrete components.</li>`
    + `<li><strong>O, L and I are not detected.</strong> RFE exposes them as unimplemented rather than reporting inferred scores.</li>`
    + `</ul><p class="note-text">Severity: SRP findings are errors when a class has more than two clusters or a suspicious name; DIP findings are errors at 5+ concrete dependencies. These findings do not constitute a complete SOLID certification.</p>`;
  return panel({ title: "Scope & limits", body });
}

export function renderSolidView(report: QualityOverviewReport): string {
  const subtitle = `Implemented principles: <code>${esc(report.solid.implementedPrinciples.join(", ") || "none")}</code>. `
    + "Findings are structural heuristics from the feature graph and method names, not a complete SOLID certification.";
  const header = viewHead({ title: "SOLID", accent: "audit", subtitle });
  const tiles = PRINCIPLES.map((info) => principleTile(report, info)).join("");
  return `<section class="view" data-view="solid" hidden>${header}${solidStats(report)}`
    + `<div class="principle-grid">${tiles}</div>`
    + `<div class="split-layout">${findingsPanel(report)}${scopePanel(report)}</div></section>`;
}
