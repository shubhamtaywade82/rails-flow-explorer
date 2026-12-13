import type { FeatureGraph, GraphEdge } from "./schema.js";

/** Find shortest directed path of node IDs between sourceId and targetId. */
export function findShortestPath(
  graph: FeatureGraph,
  sourceId: string,
  targetId: string
): string[] {
  if (sourceId === targetId) return [sourceId];
  const queue: string[][] = [[sourceId]];
  const visited = new Set<string>([sourceId]);

  while (queue.length > 0) {
    const path = queue.shift()!;
    const tail = path[path.length - 1]!;
    for (const edge of graph.edges) {
      if (edge.source !== tail || visited.has(edge.target)) continue;
      const nextPath = [...path, edge.target];
      if (edge.target === targetId) return nextPath;
      visited.add(edge.target);
      queue.push(nextPath);
    }
  }
  return [];
}

function collectReachable(edges: GraphEdge[], seedId: string, direction: "forward" | "backward"): Set<string> {
  const queue = [seedId];
  const visited = new Set<string>([seedId]);
  const reachable = new Set<string>();
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of edges) {
      const nextId = direction === "forward" && edge.source === current
        ? edge.target
        : direction === "backward" && edge.target === current ? edge.source : null;
      if (!nextId || visited.has(nextId)) continue;
      visited.add(nextId);
      reachable.add(nextId);
      queue.push(nextId);
    }
  }
  return reachable;
}

/** Find all node IDs reachable downstream via directed edges from startId (excluding startId). */
export function findReachableTargets(graph: Pick<FeatureGraph, "edges">, startId: string): Set<string> {
  return collectReachable(graph.edges, startId, "forward");
}

/** Find all node IDs that can reach targetId upstream via directed edges (excluding targetId). */
export function findReachableSources(graph: Pick<FeatureGraph, "edges">, targetId: string): Set<string> {
  return collectReachable(graph.edges, targetId, "backward");
}
