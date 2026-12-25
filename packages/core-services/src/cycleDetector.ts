import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";

export interface Cycle {
  nodes: GraphNode[];
  edges: string[];
  size: number;
}

export interface CycleReport {
  status: "ok";
  totalNodes: number;
  totalEdges: number;
  cycleCount: number;
  cycles: Cycle[];
  summary: {
    largestCycleSize: number;
    nodesInCycles: number;
  };
}

/**
 * Detect circular dependencies using Tarjan's strongly connected components algorithm.
 * A cycle is an SCC with > 1 node, or a single node with a self-loop edge.
 */
export function detectCycles(graph: FeatureGraph): CycleReport {
  const adjacency = new Map<string, string[]>();
  const nodeMap = new Map<string, GraphNode>();

  for (const node of graph.nodes) {
    adjacency.set(node.id, []);
    nodeMap.set(node.id, node);
  }

  for (const edge of graph.edges) {
    if (adjacency.has(edge.source) && adjacency.has(edge.target)) {
      adjacency.get(edge.source)!.push(edge.target);
    }
  }

  // Tarjan's SCC
  let index = 0;
  const indices = new Map<string, number>();
  const lowlinks = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const sccs: string[][] = [];

  function strongConnect(v: string): void {
    indices.set(v, index);
    lowlinks.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);

    for (const w of adjacency.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlinks.set(v, Math.min(lowlinks.get(v)!, lowlinks.get(w)!));
      } else if (onStack.has(w)) {
        lowlinks.set(v, Math.min(lowlinks.get(v)!, indices.get(w)!));
      }
    }

    if (lowlinks.get(v) === indices.get(v)) {
      const scc: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
      } while (w !== v);
      sccs.push(scc);
    }
  }

  for (const node of graph.nodes) {
    if (!indices.has(node.id)) {
      strongConnect(node.id);
    }
  }

  // Filter to actual cycles: SCC size > 1, or single node with self-loop
  const cycles: Cycle[] = [];
  const nodesInCycles = new Set<string>();

  for (const scc of sccs) {
    if (scc.length > 1) {
      const cycleEdges = graph.edges
        .filter((e) => scc.includes(e.source) && scc.includes(e.target))
        .map((e) => e.id);
      cycles.push({
        nodes: scc.map((id) => nodeMap.get(id)!).filter(Boolean),
        edges: cycleEdges,
        size: scc.length,
      });
      for (const id of scc) nodesInCycles.add(id);
    } else if (scc.length === 1) {
      const id = scc[0]!;
      // Check for self-loop
      const selfLoop = graph.edges.find((e) => e.source === id && e.target === id);
      if (selfLoop) {
        cycles.push({
          nodes: [nodeMap.get(id)!].filter(Boolean),
          edges: [selfLoop.id],
          size: 1,
        });
        nodesInCycles.add(id);
      }
    }
  }

  // Sort cycles by size descending
  cycles.sort((a, b) => b.size - a.size);

  return {
    status: "ok",
    totalNodes: graph.nodes.length,
    totalEdges: graph.edges.length,
    cycleCount: cycles.length,
    cycles,
    summary: {
      largestCycleSize: cycles.length > 0 ? cycles[0]!.size : 0,
      nodesInCycles: nodesInCycles.size,
    },
  };
}