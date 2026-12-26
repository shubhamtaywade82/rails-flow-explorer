import { detailAttr, esc, formatPercent, toneClass, type Tone } from "./format.js";

export interface TreemapItem {
  id: string;
  label: string;
  sublabel: string;
  meta: string;
  lines: number;
  ratio: number;
  detailId: string;
}

export interface ScatterNode {
  id: string;
  label: string;
  kind: string;
  afferent: number;
  efferent: number;
  instability: number;
  abstract: boolean;
  detailId: string;
}

export interface BarItem {
  label: string;
  value: number;
  max?: number;
  tone?: Tone;
  valueLabel?: string;
}

function ratioTone(ratio: number): "amber" | "copper" | "ruby" {
  if (ratio >= 1.75) return "ruby";
  if (ratio >= 1.25) return "copper";
  return "amber";
}

export function donutRing(options: { errors: number; warnings: number; total: number }): string {
  const total = Math.max(options.errors + options.warnings, 1);
  const errorEnd = (options.errors / total) * 100;
  const warningEnd = Math.min(100, errorEnd + (options.warnings / total) * 100);
  const ringStyle = `--ring-error:${errorEnd.toFixed(1)}%;--ring-warning:${warningEnd.toFixed(1)}%`;
  return `<div class="ring" style="${ringStyle}" role="img" aria-label="${esc(`${options.errors} errors and ${options.warnings} warnings`)}">`
    + `<div class="ring-inner"><strong>${options.total}</strong><span>violations</span></div></div>`;
}

export function barList(items: BarItem[]): string {
  if (items.length === 0) return "";
  const peak = Math.max(1, ...items.map((item) => item.max ?? item.value));
  const rows = items.map((item) => {
    const width = item.value > 0 ? Math.max(2, Math.round((item.value / peak) * 100)) : 0;
    const valueText = item.valueLabel ?? String(item.value);
    const tone = item.tone ?? "neutral";
    return `<div class="bar-row"><span class="bar-label">${esc(item.label)}</span>`
      + `<span class="bar-track"><span class="bar-fill ${toneClass(tone)}" style="width:${width}%"></span></span>`
      + `<span class="bar-value">${esc(valueText)}</span></div>`;
  });
  return `<div class="bar-list">${rows.join("")}</div>`;
}

function partitionRows(items: TreemapItem[]): TreemapItem[][] {
  const total = items.reduce((sum, item) => sum + Math.max(item.lines, 1), 0);
  const rowCount = Math.max(1, Math.min(4, Math.ceil(items.length / 2)));
  const target = total / rowCount;
  const rows: TreemapItem[][] = [];
  let current: TreemapItem[] = [];
  let weight = 0;
  for (const item of items) {
    current.push(item);
    weight += Math.max(item.lines, 1);
    if (weight >= target && rows.length < rowCount - 1) {
      rows.push(current);
      current = [];
      weight = 0;
    }
  }
  if (current.length > 0) rows.push(current);
  return rows;
}

function treemapTile(item: TreemapItem): string {
  const tone = ratioTone(item.ratio);
  const title = `${item.label} · ${item.sublabel} · ${item.meta}`;
  return `<button type="button" class="tile ratio-${tone}" style="flex:${Math.max(item.lines, 1)} 1 0" `
    + `${detailAttr(item.detailId)} title="${esc(title)}">`
    + `<span class="tile-title">${esc(item.label)}</span>`
    + `<span class="tile-sub">${esc(item.sublabel)}</span>`
    + `<span class="tile-meta">${esc(item.meta)}</span></button>`;
}

export function hotspotTreemap(items: TreemapItem[]): string {
  if (items.length === 0) return "";
  const rows = partitionRows(items).map((row) => {
    const rowWeight = row.reduce((sum, item) => sum + Math.max(item.lines, 1), 0);
    const tiles = row.map(treemapTile).join("");
    return `<div class="treemap-row" style="flex:${rowWeight} 1 0">${tiles}</div>`;
  }).join("");
  return `<div class="treemap">${rows}</div>`;
}

function niceMax(value: number): number {
  if (value <= 5) return 5;
  return Math.ceil(value / 5) * 5;
}

function scatterPoints(nodes: ScatterNode[], maxAfferent: number, maxEfferent: number): string {
  const width = 500;
  const height = 260;
  const pad = { left: 42, right: 14, top: 14, bottom: 36 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  return nodes.map((node) => {
    const x = pad.left + (node.afferent / maxAfferent) * plotW;
    const y = height - pad.bottom - (node.efferent / maxEfferent) * plotH;
    const radius = Math.min(10, 3.5 + Math.sqrt(node.afferent + node.efferent) * 0.7);
    const title = `${node.label} · ${node.kind} · afferent ${node.afferent} · efferent ${node.efferent} · instability ${node.instability.toFixed(2)}`;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius.toFixed(1)}" `
      + `class="scatter-dot${node.abstract ? " is-abstract" : ""}" data-kind="${esc(node.kind)}" `
      + `${detailAttr(node.detailId)}><title>${esc(title)}</title></circle>`;
  }).join("");
}

export function couplingScatter(nodes: ScatterNode[]): string {
  const maxAfferent = niceMax(Math.max(1, ...nodes.map((node) => node.afferent)));
  const maxEfferent = niceMax(Math.max(1, ...nodes.map((node) => node.efferent)));
  const width = 500;
  const height = 260;
  const pad = { left: 42, right: 14, top: 14, bottom: 36 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const midX = pad.left + plotW / 2;
  const midY = pad.top + plotH / 2;
  const grid = `<line x1="${pad.left}" y1="${height - pad.bottom}" x2="${width - pad.right}" y2="${height - pad.bottom}" class="scatter-axis"/>`
    + `<line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${height - pad.bottom}" class="scatter-axis"/>`
    + `<line x1="${midX}" y1="${pad.top}" x2="${midX}" y2="${height - pad.bottom}" class="scatter-grid"/>`
    + `<line x1="${pad.left}" y1="${midY}" x2="${width - pad.right}" y2="${midY}" class="scatter-grid"/>`;
  const labels = `<text x="${pad.left}" y="${height - 10}" class="scatter-label">afferent (fan-in) →</text>`
    + `<text x="${pad.left - 8}" y="${pad.top + 4}" class="scatter-label" transform="rotate(-90 ${pad.left - 8} ${pad.top + 4})">efferent (fan-out) →</text>`
    + `<text x="${width - pad.right}" y="${height - 10}" text-anchor="end" class="scatter-tick">${maxAfferent}</text>`
    + `<text x="${pad.left - 6}" y="${pad.top + 8}" text-anchor="end" class="scatter-tick">${maxEfferent}</text>`;
  return `<svg class="scatter" viewBox="0 0 ${width} ${height}" role="img" aria-label="Afferent versus efferent coupling scatter plot">`
    + `${grid}${labels}${scatterPoints(nodes, maxAfferent, maxEfferent)}</svg>`;
}

export function coverageBar(options: { tested: number; untested: number }): string {
  const total = options.tested + options.untested;
  const ratio = total > 0 ? options.tested / total : 0;
  const width = Math.round(ratio * 100);
  return `<div class="coverage-bar" role="img" aria-label="${esc(`${formatPercent(ratio)} of sources linked to tests`)}">`
    + `<div class="coverage-track"><span style="width:${width}%"></span></div>`
    + `<div class="coverage-legend"><span><i class="dot is-ok"></i>${options.tested} tested</span>`
    + `<span><i class="dot is-neutral"></i>${options.untested} untested</span></div></div>`;
}
