import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";

export interface CouplingMetrics {
  afferent: number;
  efferent: number;
  instability: number;
  /** Whether the node is an abstraction (concern/module or explicitly marked abstract). */
  abstract: boolean;
}

export interface CouplingReport {
  nodes: Array<{ node: GraphNode; metrics: CouplingMetrics }>;
  summary: {
    totalNodes: number;
    avgInstability: number;
    abstractness: number;
    mostCoupled: Array<{ id: string; label: string; afferent: number; efferent: number }>;
  };
}

/**
 * Compute afferent (incoming) and efferent (outgoing) coupling for every node
 * in the graph. Instability = efferent / (afferent + efferent), ranging 0-1.
 * A node with 0 total coupling has instability 0 (maximally stable).
 */
export function computeCoupling(graph: FeatureGraph): CouplingReport {
  const afferentMap = new Map<string, number>();
  const efferentMap = new Map<string, number>();

  for (const node of graph.nodes) {
    afferentMap.set(node.id, 0);
    efferentMap.set(node.id, 0);
  }

  for (const edge of graph.edges) {
    if (afferentMap.has(edge.target)) {
      afferentMap.set(edge.target, (afferentMap.get(edge.target) ?? 0) + 1);
    }
    if (efferentMap.has(edge.source)) {
      efferentMap.set(edge.source, (efferentMap.get(edge.source) ?? 0) + 1);
    }
  }

  const nodes = graph.nodes.map((node) => {
    const afferent = afferentMap.get(node.id) ?? 0;
    const efferent = efferentMap.get(node.id) ?? 0;
    const total = afferent + efferent;
    const instability = total === 0 ? 0 : efferent / total;
    const abstract = node.kind === "concern" || node.metadata.abstract === true;
    return { node, metrics: { afferent, efferent, instability, abstract } };
  });

  const totalInstability = nodes.reduce((sum, n) => sum + n.metrics.instability, 0);
  const avgInstability = nodes.length > 0 ? totalInstability / nodes.length : 0;
  const abstractCount = nodes.filter((n) => n.metrics.abstract).length;
  const abstractness = nodes.length > 0 ? abstractCount / nodes.length : 0;

  const mostCoupled = nodes
    .map((n) => ({ id: n.node.id, label: n.node.label, afferent: n.metrics.afferent, efferent: n.metrics.efferent }))
    .sort((a, b) => (b.afferent + b.efferent) - (a.afferent + a.efferent))
    .slice(0, 10);

  return {
    nodes,
    summary: {
      totalNodes: nodes.length,
      avgInstability: Math.round(avgInstability * 1000) / 1000,
      abstractness: Math.round(abstractness * 1000) / 1000,
      mostCoupled,
    },
  };
}

/**
 * Find nodes with coupling above a threshold (default: afferent > 15).
 */
export function findHighCoupling(
  graph: FeatureGraph,
  afferentThreshold = 15,
): Array<{ node: GraphNode; metrics: CouplingMetrics; reason: string }> {
  const report = computeCoupling(graph);
  return report.nodes
    .filter((n) => n.metrics.afferent > afferentThreshold)
    .map((n) => ({
      node: n.node,
      metrics: n.metrics,
      reason: `Afferent coupling ${n.metrics.afferent} exceeds threshold ${afferentThreshold} — high fan-in, consider extracting interface`,
    }));
}