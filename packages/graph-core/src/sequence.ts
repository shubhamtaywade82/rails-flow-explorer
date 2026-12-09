import type { FeatureGraph, GraphEdge, GraphNode, SequenceStep } from "./schema.js";
import { FLOW_EDGE_KINDS } from "./edgeKinds.js";

/** Breadth-first walk over flow edges from rootId, recording each edge once in discovery order. */
function collectFlowEdges(flowEdges: GraphEdge[], rootId: string): GraphEdge[] {
  const queue = [rootId];
  const visited = new Set<string>([rootId]);
  const orderedEdges: GraphEdge[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of flowEdges) {
      if (edge.source !== current || orderedEdges.some((e) => e.id === edge.id)) continue;
      orderedEdges.push(edge);
      if (!visited.has(edge.target)) {
        visited.add(edge.target);
        queue.push(edge.target);
      }
    }
  }
  return orderedEdges;
}

function toSequenceStep(edge: GraphEdge, index: number, nodeById: Map<string, GraphNode>): SequenceStep {
  return {
    order: index + 1,
    edgeId: edge.id,
    fromNodeId: edge.source,
    fromLabel: nodeById.get(edge.source)?.label ?? edge.source,
    toNodeId: edge.target,
    toLabel: nodeById.get(edge.target)?.label ?? edge.target,
    edgeKind: edge.kind,
    confidence: edge.confidence,
    description: edge.evidence[0]?.description ?? `${edge.kind} ${edge.target}`,
  };
}

/** Build ordered inferred static-flow steps from entry point using flow edges only. */
export function buildSequenceSteps(graph: FeatureGraph, startNodeId?: string): SequenceStep[] {
  const rootId = startNodeId ?? graph.nodes.find((n) => n.kind === "route")?.id ?? graph.nodes[0]?.id;
  if (!rootId) return [];
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const flowEdges = graph.edges.filter((edge) => FLOW_EDGE_KINDS.has(edge.kind));
  return collectFlowEdges(flowEdges, rootId).map((edge, index) => toSequenceStep(edge, index, nodeById));
}
