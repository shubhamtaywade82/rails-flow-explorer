import type { QualityOverviewReport } from "../qualityOverview.js";
import { toSarif } from "../sarifExporter.js";
import { WORKBENCH_SCRIPT } from "./clientScript.js";
import { buildWorkbenchDetails } from "./details.js";
import { configureMaxItems } from "./limits.js";
import { esc, safeJson } from "./format.js";
import {
  renderFooter, renderInspector, renderSidebar, renderTabbar, renderTopbar,
} from "./shell.js";
import { INSPECTOR_CSS } from "./stylesInspector.js";
import { SHELL_CSS } from "./stylesShell.js";
import { VIEWS_CSS } from "./stylesViews.js";
import type { QualityWorkbenchMetadata, ResolvedWorkbenchMeta } from "./types.js";
import { renderComplexityView } from "./viewComplexity.js";
import { renderCouplingView } from "./viewCoupling.js";
import { renderCyclesView } from "./viewCycles.js";
import { renderDeadCodeView } from "./viewDead.js";
import { renderGateView } from "./viewGate.js";
import { renderPatternsView } from "./viewPatterns.js";
import { renderSarifView } from "./viewSarif.js";
import { renderSolidView } from "./viewSolid.js";
import { renderTestsView } from "./viewTests.js";
import { renderRubyCriticView } from "./viewRubyCritic.js";

export const WORKBENCH_VIEW_IDS = ["gate", "complexity", "solid", "dead_code", "coupling", "patterns", "tests", "cycles", "sarif", "rubycritic"] as const;

export type { QualityWorkbenchMetadata } from "./types.js";

const DEFAULT_TOOL_VERSION = "0.6.0";

function resolveMeta(metadata: QualityWorkbenchMetadata): ResolvedWorkbenchMeta {
  const requested = metadata.views && metadata.views.length > 0 ? metadata.views : [...WORKBENCH_VIEW_IDS];
  const views = requested.filter((view) => (WORKBENCH_VIEW_IDS as readonly string[]).includes(view));
  configureMaxItems(metadata.maxItems);
  return {
    repository: metadata.repository,
    config: metadata.config,
    toolVersion: metadata.toolVersion ?? DEFAULT_TOOL_VERSION,
    includeUndocumentedPatterns: metadata.includeUndocumentedPatterns === true,
    views: views.length > 0 ? views : [...WORKBENCH_VIEW_IDS],
    ...(metadata.maxItems !== undefined ? { maxItems: metadata.maxItems } : {}),
  };
}

interface RenderedView { id: string; html: string; }

function renderViews(report: QualityOverviewReport, meta: ResolvedWorkbenchMeta, sarif: ReturnType<typeof toSarif>): RenderedView[] {
  const selected = new Set(meta.views ?? [...WORKBENCH_VIEW_IDS]);
  const all = [
    { id: "gate", html: renderGateView(report) },
    { id: "complexity", html: renderComplexityView(report, meta.config) },
    { id: "solid", html: renderSolidView(report) },
    { id: "dead_code", html: renderDeadCodeView(report) },
    { id: "coupling", html: renderCouplingView(report, meta.config) },
    { id: "patterns", html: renderPatternsView(report, meta.includeUndocumentedPatterns) },
    { id: "tests", html: renderTestsView(report) },
    { id: "cycles", html: renderCyclesView(report) },
    { id: "sarif", html: renderSarifView(sarif, meta.toolVersion, meta.repository) },
    { id: "rubycritic", html: renderRubyCriticView(report) },
  ];
  return all.filter((view) => selected.has(view.id));
}

function workbenchPayload(report: QualityOverviewReport, meta: ResolvedWorkbenchMeta) {
  return {
    repository: meta.repository,
    revision: report.revision,
    generatedAt: report.generatedAt,
    toolVersion: meta.toolVersion,
    details: null,
    sarif: null,
  };
}

function renderDocument(options: {
  report: QualityOverviewReport;
  meta: ResolvedWorkbenchMeta;
  sarif: ReturnType<typeof toSarif>;
  details: ReturnType<typeof buildWorkbenchDetails>;
  rawDetails: Record<string, unknown>;
  detailsData: ReturnType<typeof buildWorkbenchDetails>;
  sarifData: ReturnType<typeof toSarif>;
  views: RenderedView[];
}): string {
  const { report, meta, sarif, rawDetails, detailsData, sarifData } = options;
  const views = options.views as RenderedView[];
  const initial = (views.find((view) => view.id === "gate") ?? views[0]!).html;
  const deferred = views
    .filter((view) => view.id !== "gate")
    .map((view) => `<template data-deferred-view="${view.id}">${view.html}</template>`)
    .join("");
  const css = `${SHELL_CSS}\n${VIEWS_CSS}\n${INSPECTOR_CSS}`;
  const title = `RFE Quality Workbench — ${esc(meta.repository)} @ ${esc(report.revision)}`;
  const payload = workbenchPayload(report, meta);
  return `<!doctype html>
<html lang="en" data-theme="noir">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="generator" content="rails-flow-explorer ${esc(meta.toolVersion)}">
<title>${title}</title>
<style>${css}</style>
</head>
<body>
<div class="chrome">${renderTopbar(report, meta)}${renderTabbar(report, sarif, meta.views)}</div>
<div class="workspace">${renderSidebar(report, meta, meta.views)}<main class="main" id="main">${initial}${deferred}</main>${renderInspector()}</div>
${renderFooter(report, meta)}
<script id="rfe-workbench-data" type="application/json">${safeJson(payload)}</script>
<script id="rfe-workbench-details" type="application/json">${safeJson(detailsData)}</script>
<script id="rfe-workbench-raw" type="application/json">${safeJson(rawDetails)}</script>
<script id="rfe-workbench-sarif" type="application/json">${safeJson(sarifData)}</script>
<script>${WORKBENCH_SCRIPT}</script>
</body>
</html>
`;
}

/**
 * Render a self-contained offline HTML quality workbench from a real overview report.
 * The returned document has no external assets and does not recompute analysis in the browser.
 */
export function renderQualityWorkbenchHtml(
  report: QualityOverviewReport,
  metadata: QualityWorkbenchMetadata,
): string {
  const meta = resolveMeta(metadata);
  const sarif = toSarif(report.gate, meta.toolVersion);
  const details = buildWorkbenchDetails(report);
  const rawDetails = Object.fromEntries(Object.entries(details).map(([id, detail]) => [id, (detail as { raw: unknown }).raw]));
  const lightDetails = Object.fromEntries(Object.entries(details).map(([id, detail]) => {
    const { raw: _raw, ...rest } = detail as unknown as { raw: unknown } & Record<string, unknown>;
    void _raw;
    return [id, { ...rest, raw: null }];
  }));
  const views = renderViews(report, meta, sarif);
  return renderDocument({ report, meta, sarif, details: lightDetails as ReturnType<typeof buildWorkbenchDetails>, rawDetails, detailsData: lightDetails as ReturnType<typeof buildWorkbenchDetails>, sarifData: sarif, views });
}
