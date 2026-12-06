import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";

export function jsonResult(payload: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }] };
}

export function errorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

export function buildUiUrl(
  baseUrl: string,
  params: { repoId: string; query?: string; focus?: string; mode?: string }
): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const search = new URLSearchParams({ repo: params.repoId });
  if (params.query) search.set("query", params.query);
  if (params.focus) search.set("focus", params.focus);
  if (params.mode) search.set("mode", params.mode);
  return `${cleanBase}/?${search.toString()}`;
}

export function filterAndBoundGraph(
  graph: FeatureGraph,
  opts: { kinds?: string[]; confidences?: string[]; includeEvidence?: boolean; maxNodes?: number }
): { graph: FeatureGraph; truncated: boolean } {
  const kindSet = opts.kinds?.length ? new Set(opts.kinds) : null;
  const confSet = opts.confidences?.length ? new Set(opts.confidences) : null;
  const limit = Math.max(1, Math.min(opts.maxNodes ?? 120, 250));
  const filteredNodes = graph.nodes.filter((n) => !kindSet || kindSet.has(n.kind));
  const truncated = filteredNodes.length > limit;
  const keptNodes = filteredNodes.slice(0, limit).map((n) =>
    opts.includeEvidence === false ? { ...n, evidence: [] } : n
  );
  const keptIds = new Set(keptNodes.map((n) => n.id));
  const keptEdges = graph.edges
    .filter((e) => keptIds.has(e.source) && keptIds.has(e.target) && (!confSet || confSet.has(e.confidence)))
    .map((e) => (opts.includeEvidence === false ? { ...e, evidence: [] } : e));
  return { graph: { ...graph, nodes: keptNodes, edges: keptEdges }, truncated };
}

export function findSymbolNode(nodes: GraphNode[], symbol: string): GraphNode | undefined {
  const needle = symbol.toLowerCase();
  return nodes.find((n) => n.id === symbol) ?? nodes.find((n) => n.label.toLowerCase() === needle)
    ?? nodes.find((n) => n.label.toLowerCase().includes(needle));
}

const ENTRYPOINT_KINDS = new Set(["route", "controller", "service", "job"]);

export type MatchReason = "label" | "file" | "entrypoint";

/**
 * Search matches for a feature query, most specific first: symbols whose label or file contains
 * the query, then Rails entrypoints as context. Each match states why it was returned.
 */
export function rankMatches(nodes: GraphNode[], query: string): Array<GraphNode & { matchedBy: MatchReason }> {
  const needle = query.toLowerCase();
  const reasonOf = (n: GraphNode): MatchReason | null => {
    if (n.label.toLowerCase().includes(needle)) return "label";
    if ((n.file ?? "").toLowerCase().includes(needle)) return "file";
    return null;
  };
  const hits: Array<GraphNode & { matchedBy: MatchReason }> = [];
  const entrypoints: Array<GraphNode & { matchedBy: MatchReason }> = [];
  for (const node of nodes) {
    const reason = reasonOf(node);
    if (reason) hits.push({ ...node, matchedBy: reason });
    else if (ENTRYPOINT_KINDS.has(node.kind)) entrypoints.push({ ...node, matchedBy: "entrypoint" });
  }
  return [...hits, ...entrypoints];
}
