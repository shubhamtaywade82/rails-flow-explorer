import { computeImpact, type FeatureGraph, type GraphNode } from "@rails-flow-explorer/graph-core";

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

/** Map changed repository files to graph symbols and compute combined blast radius. */
export function computeChangedImpact(
  graph: FeatureGraph,
  changedFiles: string[]
): ChangedImpactReport {
  const normalized = new Set(changedFiles.map((f) => f.replace(/\\/g, "/").replace(/^\/+/, "")));
  const matchedSymbols = graph.nodes.filter((n) => n.file && normalized.has(n.file.replace(/\\/g, "/")));
  const matchedIds = new Set(matchedSymbols.map((n) => n.id));
  const reports = matchedSymbols.map((sym) => computeImpact(graph, sym.id));

  return {
    repository: graph.repository,
    revision: graph.revision,
    changedFiles: [...normalized],
    matchedSymbols,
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
