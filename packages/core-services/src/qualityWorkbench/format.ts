export type Tone =
  | "error" | "warning" | "high" | "medium" | "low" | "info" | "ok"
  | "neutral" | "gold" | "amber" | "copper" | "cyan" | "iris" | "lime" | "magenta" | "ruby";

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escape untrusted text for HTML text nodes and quoted attributes. */
export function esc(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

/** Escape JSON so it can live inside a script element without terminating it. */
export function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function slugify(value: string): string {
  const slug = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug || "repository";
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function formatNumber(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "—";
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(digits)));
}

export function formatPercent(ratio: number, digits = 0): string {
  if (!Number.isFinite(ratio)) return "—";
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function humanize(value: string): string {
  const words = value.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function plural(count: number, singular: string, pluralForm?: string): string {
  return count === 1 ? singular : pluralForm ?? `${singular}s`;
}

export function locationLabel(file: string | undefined, line?: number): string {
  if (!file) return "";
  return line !== undefined ? `${file}:${line}` : file;
}

export function detailAttr(id: string): string {
  return `data-detail="${esc(id)}"`;
}

export function searchAttr(parts: Array<string | number | undefined>): string {
  const text = parts.filter((part) => part !== undefined && part !== "").join(" ").toLowerCase();
  return `data-search="${esc(text)}"`;
}

export function toneClass(tone: Tone): string {
  return `tone-${tone}`;
}

export function badge(text: string, tone: Tone = "neutral", extraClass = ""): string {
  const cls = `pill ${toneClass(tone)}${extraClass ? ` ${extraClass}` : ""}`;
  return `<span class="${cls}">${esc(text)}</span>`;
}

export function metricCard(options: {
  label: string; value: string; hint?: string; tone?: Tone; goto?: string; detail?: string;
}): string {
  const interactive = options.goto !== undefined || options.detail !== undefined;
  const tag = interactive ? "button" : "div";
  const typeAttr = interactive ? ' type="button"' : "";
  const actionAttr = options.goto !== undefined
    ? ` data-goto="${esc(options.goto)}"`
    : options.detail !== undefined ? ` ${detailAttr(options.detail)}` : "";
  const hint = options.hint ? `<span class="mcard-hint">${esc(options.hint)}</span>` : "";
  return `<${tag}${typeAttr} class="mcard ${toneClass(options.tone ?? "neutral")}"${actionAttr}>`
    + `<span class="mcard-label">${esc(options.label)}</span>`
    + `<span class="mcard-value">${esc(options.value)}</span>${hint}</${tag}>`;
}

export function viewHead(options: { title: string; accent?: string; subtitle: string; actions?: string }): string {
  const title = options.accent
    ? `${esc(options.title)} <em>${esc(options.accent)}</em>`
    : esc(options.title);
  const actions = options.actions ? `<div class="view-actions">${options.actions}</div>` : "";
  return `<header class="view-head"><div><h1>${title}</h1><p>${options.subtitle}</p></div>${actions}</header>`;
}

export function panel(options: {
  title?: string; meta?: string; rawMeta?: string; body: string; className?: string; id?: string;
}): string {
  const metaHtml = options.rawMeta ?? (options.meta ? esc(options.meta) : "");
  const head = options.title
    ? `<div class="panel-head"><h2>${esc(options.title)}</h2>${metaHtml ? `<span class="meta">${metaHtml}</span>` : ""}</div>`
    : "";
  const idAttr = options.id ? ` id="${esc(options.id)}"` : "";
  const cls = `panel${options.className ? ` ${options.className}` : ""}`;
  return `<section class="${cls}"${idAttr}>${head}<div class="panel-body">${options.body}</div></section>`;
}

export function emptyBox(messageHtml: string): string {
  return `<div class="empty-box">${messageHtml}</div>`;
}

export function noticeBox(title: string, bodyHtml: string, tone: Tone = "warning"): string {
  return `<div class="notice-box ${toneClass(tone)}"><strong>${esc(title)}</strong><span>${bodyHtml}</span></div>`;
}

export function unavailableNotice(status: string, reason?: string): string {
  if (status === "ok") return "";
  const detail = reason ? esc(reason) : "This analyzer could not complete for the repository.";
  return noticeBox(`Analysis ${status}`, detail);
}

export function keyValueRows(rows: Array<[string, string]>): string {
  const cells = rows.map(([label, value]) =>
    `<div class="kv-row"><span>${esc(label)}</span><code>${esc(value)}</code></div>`).join("");
  return `<div class="kv-grid">${cells}</div>`;
}

export const PATTERN_LABELS: Record<string, string> = {
  service_object: "Service object",
  form_object: "Form object",
  query_object: "Query object",
  value_object: "Value object",
  repository: "Repository",
  poro: "PORO",
  strategy: "Strategy",
  observer: "Observer",
  decorator: "Decorator",
  factory: "Factory",
};

export function patternLabel(pattern: string): string {
  return PATTERN_LABELS[pattern] ?? humanize(pattern);
}

export function patternTone(pattern: string): Tone {
  const tones: Tone[] = ["cyan", "lime", "gold", "copper", "iris", "magenta", "ruby"];
  let hash = 0;
  for (const char of pattern) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return tones[hash % tones.length] ?? "cyan";
}

export function confidenceTone(confidence: string): Tone {
  if (confidence === "high") return "ruby";
  if (confidence === "medium") return "warning";
  return "info";
}

export function confidenceLabel(confidence: string): string {
  if (confidence === "high") return "high confidence";
  if (confidence === "medium") return "medium confidence";
  return "low confidence";
}

export function severityTone(severity: string): Tone {
  return severity === "error" ? "error" : "warning";
}
