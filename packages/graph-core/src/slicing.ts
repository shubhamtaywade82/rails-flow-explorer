import type { ExplorerMode, FeatureGraph, NodeKind } from "./schema.js";
import { CALL_EDGE_KINDS, DATA_EDGE_KINDS } from "./edgeKinds.js";
import { computeImpact } from "./impact.js";
import { filterGraph } from "./subgraph.js";

const DATA_NODE_KINDS = new Set<NodeKind>(["model", "database_table"]);

function collectCallNeighborhood(graph: FeatureGraph, focusNodeId?: string): FeatureGraph {
  const edges = graph.edges.filter((edge) => CALL_EDGE_KINDS.has(edge.kind));
  if (!focusNodeId) {
    const connected = new Set(edges.flatMap((e) => [e.source, e.target]));
    return filterGraph(graph, connected, edges);
  }
  const nearby = edges.filter((e) => e.source === focusNodeId || e.target === focusNodeId);
  const nodeIds = new Set([focusNodeId, ...nearby.flatMap((e) => [e.source, e.target])]);
  return filterGraph(graph, nodeIds, nearby);
}

function collectDataFlow(graph: FeatureGraph): FeatureGraph {
  const edges = graph.edges.filter((edge) => DATA_EDGE_KINDS.has(edge.kind));
  const nodeIds = new Set<string>();
  for (const node of graph.nodes) {
    if (DATA_NODE_KINDS.has(node.kind)) nodeIds.add(node.id);
  }
  for (const edge of edges) {
    nodeIds.add(edge.source);
    nodeIds.add(edge.target);
  }
  return filterGraph(graph, nodeIds, edges);
}

/** Slice a FeatureGraph into a focused subgraph for the requested workbench mode. */
export function sliceByMode(
  graph: FeatureGraph,
  mode: ExplorerMode,
  focusNodeId?: string
): FeatureGraph {
  if (mode === "feature_flow" || mode === "sequence_view") {
    return graph;
  }
  if (mode === "data_flow") {
    return collectDataFlow(graph);
  }
  if (mode === "call_graph") {
    return collectCallNeighborhood(graph, focusNodeId);
  }
  if (focusNodeId) {
    return computeImpact(graph, focusNodeId).graph;
  }
  return graph;
}
