import { computeImpact, type FeatureGraph, type GraphNode, type ImpactReport } from "@rails-flow-explorer/graph-core";

export interface ChangedImpactReport {
  repository: string;
  revision: string;
  changedFiles: string[];
  matchedSymbols: GraphNode[];
  directCallers: GraphNode[];
  transitiveCallers: GraphNode[];
  mixinConsumers: GraphNode[];
  dataDependents: GraphNode[];
  relatedTests: GraphNode[];
  unverifiedNotes: string[];
}

/** The per-symbol impact of every changed symbol, before the lists are merged. */
export interface ChangedFocusImpacts {
  graph: FeatureGraph;
  changedFiles: string[];
  matchedSymbols: GraphNode[];
  focuses: Array<{ focus: GraphNode; impact: ImpactReport }>;
}

function dedupeNodes(lists: GraphNode[][], exclude: Set<string>): GraphNode[] {
  const seen = new Set<string>(exclude);
  const out: GraphNode[] = [];
  for (const list of lists) {
    for (const node of list) {
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      out.push(node);
    }
  }
  return out;
}

export function normalizeChangedPath(file: string): string {
  return file.replace(/\\/g, "/").replace(/^\/+/, "");
}

/** Map changed repository files to graph symbols and compute each symbol's impact. */
export function changedFocusImpacts(graph: FeatureGraph, changedFiles: string[]): ChangedFocusImpacts {
  const normalized = [...new Set(changedFiles.map(normalizeChangedPath))];
  const changed = new Set(normalized);
  const matchedSymbols = graph.nodes.filter((n) => n.file && changed.has(n.file.replace(/\\/g, "/")));
  return {
    graph,
    changedFiles: normalized,
    matchedSymbols,
    focuses: matchedSymbols.map((focus) => ({ focus, impact: computeImpact(graph, focus.id) })),
  };
}

/** Merge per-symbol impacts into the blast radius of the change. Changed symbols are never their own callers. */
export function assembleChangedImpact(changed: ChangedFocusImpacts): ChangedImpactReport {
  const reports = changed.focuses.map((entry) => entry.impact);
  const matchedIds = new Set(changed.matchedSymbols.map((n) => n.id));
  return {
    repository: changed.graph.repository,
    revision: changed.graph.revision,
    changedFiles: changed.changedFiles,
    matchedSymbols: changed.matchedSymbols,
    directCallers: dedupeNodes(reports.map((r) => r.directCallers), matchedIds),
    transitiveCallers: dedupeNodes(reports.map((r) => r.transitiveCallers), matchedIds),
    mixinConsumers: dedupeNodes(reports.map((r) => r.mixinConsumers ?? []), matchedIds),
    dataDependents: dedupeNodes(reports.map((r) => r.dataDependents ?? []), matchedIds),
    relatedTests: dedupeNodes(reports.map((r) => r.relatedTests), matchedIds),
    unverifiedNotes: [
      "Dynamic dispatch (public_send / send / metaprogramming) cannot be verified by static extraction alone.",
      "Runtime-only conditional callbacks and observed execution order require test or runtime trace verification.",
    ],
  };
}

export function computeChangedImpact(graph: FeatureGraph, changedFiles: string[]): ChangedImpactReport {
  return assembleChangedImpact(changedFocusImpacts(graph, changedFiles));
}

const RAILS_CLASS_FILE = /^app\/(models|services|controllers|jobs|policies|mailers)\/(.+)\.rb$/;

function camelSegment(segment: string): string {
  return segment.split("_").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");
}

/** Rails names a file's class after its path: app/services/billing/invoice_service.rb is Billing::InvoiceService. */
export function railsClassAnchors(files: readonly string[]): string[] {
  const names = files.flatMap((file) => {
    const match = RAILS_CLASS_FILE.exec(normalizeChangedPath(file));
    return match?.[2] ? [match[2].split("/").map(camelSegment).join("::")] : [];
  });
  return [...new Set(names)];
}

/** True when the graph holds at least one symbol defined in a changed file. */
export function graphCoversChange(graph: FeatureGraph, changedFiles: readonly string[]): boolean {
  const changed = new Set(changedFiles.map(normalizeChangedPath));
  return graph.nodes.some((n) => n.file !== undefined && changed.has(normalizeChangedPath(n.file)));
}

/** Union of graphs for one repository revision; every edge keeps both endpoints because each came from a valid graph. */
export function unionGraphs(first: FeatureGraph, rest: readonly FeatureGraph[]): FeatureGraph {
  const nodes = new Map(first.nodes.map((n) => [n.id, n]));
  const edges = new Map(first.edges.map((e) => [e.id, e]));
  for (const graph of rest) {
    for (const n of graph.nodes) if (!nodes.has(n.id)) nodes.set(n.id, n);
    for (const e of graph.edges) if (!edges.has(e.id)) edges.set(e.id, e);
  }
  return { ...first, nodes: [...nodes.values()], edges: [...edges.values()] };
}
