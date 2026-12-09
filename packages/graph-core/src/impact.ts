import type { FeatureGraph, GraphEdge, GraphNode, ImpactReport } from "./schema.js";
import { CALL_EDGE_KINDS, DATA_EDGE_KINDS } from "./edgeKinds.js";
import { filterGraph } from "./subgraph.js";

function collectRelatedTests(
  graph: FeatureGraph,
  nodeIds: Set<string>,
  nodeById: Map<string, GraphNode>
): GraphNode[] {
  const tests: GraphNode[] = [];
  for (const edge of graph.edges) {
    if (edge.kind !== "tested_by" || !nodeIds.has(edge.source)) continue;
    const testNode = nodeById.get(edge.target);
    if (testNode && !tests.some((t) => t.id === testNode.id)) tests.push(testNode);
  }
  return tests;
}

function collectDataDependents(
  graph: FeatureGraph,
  focusNodeId: string,
  excludeIds: Set<string>,
  nodeById: Map<string, GraphNode>
): GraphNode[] {
  const items: GraphNode[] = [];
  const seen = new Set<string>();
  for (const edge of graph.edges) {
    if (!DATA_EDGE_KINDS.has(edge.kind)) continue;
    const peerId = edge.source === focusNodeId ? edge.target : edge.target === focusNodeId ? edge.source : null;
    if (!peerId || excludeIds.has(peerId) || seen.has(peerId)) continue;
    seen.add(peerId);
    const node = nodeById.get(peerId);
    if (node) items.push(node);
  }
  return items;
}

function collectCallersForTargets(
  edges: GraphEdge[],
  targets: string[],
  visited: Set<string>
): string[] {
  const next: string[] = [];
  for (const edge of edges) {
    if (!CALL_EDGE_KINDS.has(edge.kind)) continue;
    if (!targets.includes(edge.target) || visited.has(edge.source)) continue;
    visited.add(edge.source);
    next.push(edge.source);
  }
  return next;
}

function collectMixinConsumers(graph: FeatureGraph, focusNodeId: string, excludeIds: Set<string>, nodeById: Map<string, GraphNode>): GraphNode[] {
  const seen = new Set<string>();
  return graph.edges.flatMap((edge) => {
    if (edge.kind !== "includes" || edge.target !== focusNodeId) return [];
    if (excludeIds.has(edge.source) || seen.has(edge.source)) return [];
    seen.add(edge.source);
    const node = nodeById.get(edge.source);
    return node ? [node] : [];
  });
}

/** Callers of focusNodeId up to maxDepth hops: depth 1 is direct, deeper levels are transitive. */
function collectCallers(
  graph: FeatureGraph,
  focusNodeId: string,
  maxDepth: number,
  visited: Set<string>
): { direct: Set<string>; transitive: Set<string> } {
  const direct = new Set<string>();
  const transitive = new Set<string>();
  let frontier = [focusNodeId];
  for (let depth = 1; depth <= maxDepth && frontier.length > 0; depth++) {
    frontier = collectCallersForTargets(graph.edges, frontier, visited);
    const bucket = depth === 1 ? direct : transitive;
    for (const id of frontier) bucket.add(id);
  }
  return { direct, transitive };
}

/** Compute invocation callers, data/schema dependents, and related tests for focusNodeId. */
export function computeImpact(
  graph: FeatureGraph,
  focusNodeId: string,
  maxDepth = 4
): ImpactReport {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const visited = new Set<string>([focusNodeId]);

  const mixinConsumers = collectMixinConsumers(graph, focusNodeId, visited, nodeById);
  for (const node of mixinConsumers) visited.add(node.id);

  const { direct, transitive } = collectCallers(graph, focusNodeId, maxDepth, visited);

  const dataDependents = collectDataDependents(graph, focusNodeId, visited, nodeById);
  const relatedTests = collectRelatedTests(graph, visited, nodeById);
  for (const node of [...dataDependents, ...relatedTests]) visited.add(node.id);

  return {
    focusNodeId,
    directCallers: [...direct].map((id) => nodeById.get(id)!).filter(Boolean),
    transitiveCallers: [...transitive].map((id) => nodeById.get(id)!).filter(Boolean),
    mixinConsumers,
    dataDependents,
    relatedTests,
    graph: filterGraph(graph, visited, graph.edges),
  };
}
