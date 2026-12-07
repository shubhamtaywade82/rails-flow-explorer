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
