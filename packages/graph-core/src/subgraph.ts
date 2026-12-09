import type { FeatureGraph, GraphEdge } from "./schema.js";

/** Keep only the given nodes, and the edges whose both endpoints are kept. */
export function filterGraph(graph: FeatureGraph, nodeIds: Set<string>, edges: GraphEdge[]): FeatureGraph {
  return {
    ...graph,
    nodes: graph.nodes.filter((node) => nodeIds.has(node.id)),
    edges: edges.filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target)),
  };
}
