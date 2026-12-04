import dagre from "@dagrejs/dagre";
import type {
  ConfidenceLevel,
  FeatureGraph,
  GraphEdge,
  GraphNode,
  NodeKind,
} from "@rails-flow-explorer/graph-core";
import { MarkerType, type Edge, type Node } from "@xyflow/react";

export interface RailsNodeData extends Record<string, unknown> {
  node: GraphNode;
  isHighlighted: boolean;
  isSelected: boolean;
}

const NODE_WIDTH = 230;
const NODE_HEIGHT = 72;

const EDGE_COLORS: Record<ConfidenceLevel, string> = {
  explicit: "#60a5fa",
  inferred: "#f59e0b",
  observed: "#34d399",
};

function makeDagreGraph(nodes: GraphNode[], edges: GraphEdge[]): dagre.graphlib.Graph {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "LR", nodesep: 42, ranksep: 90 });
  for (const node of nodes) g.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  for (const edge of edges) g.setEdge(edge.source, edge.target);
  dagre.layout(g);
  return g;
}

function toFlowNode(
  node: GraphNode,
  layout: dagre.graphlib.Graph,
  highlighted: Set<string>,
  selectedNodeId?: string
): Node<RailsNodeData> {
  const pos = layout.node(node.id);
  return {
    id: node.id,
    type: "railsNode",
    position: { x: (pos?.x ?? 0) - NODE_WIDTH / 2, y: (pos?.y ?? 0) - NODE_HEIGHT / 2 },
    data: {
      node,
      isHighlighted: highlighted.has(node.id),
      isSelected: selectedNodeId === node.id,
    },
  };
}

function toFlowEdge(edge: GraphEdge, highlighted: Set<string>): Edge {
  const stroke = EDGE_COLORS[edge.confidence];
  const inPath = highlighted.has(edge.source) && highlighted.has(edge.target);
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    label: edge.kind,
    animated: edge.confidence === "observed" || inPath,
    markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
    style: {
      stroke: inPath ? "#f43f5e" : stroke,
      strokeWidth: inPath ? 2.8 : 1.7,
      strokeDasharray: edge.confidence === "inferred" ? "6 4" : undefined,
    },
    data: { edge },
  };
}

/** Convert a filtered FeatureGraph into positioned React Flow nodes and styled edges. */
export function buildFlowLayout(options: {
  graph: FeatureGraph;
  visibleKinds: Set<NodeKind>;
  visibleConfidence: Set<ConfidenceLevel>;
  highlightedNodeIds: Set<string>;
  selectedNodeId?: string;
}): { nodes: Node<RailsNodeData>[]; edges: Edge[] } {
  const visibleNodes = options.graph.nodes.filter((n) => options.visibleKinds.has(n.kind));
  const nodeIds = new Set(visibleNodes.map((n) => n.id));
  const visibleEdges = options.graph.edges.filter(
    (e) =>
      nodeIds.has(e.source) &&
      nodeIds.has(e.target) &&
      options.visibleConfidence.has(e.confidence)
  );
  const layout = makeDagreGraph(visibleNodes, visibleEdges);
  return {
    nodes: visibleNodes.map((n) =>
      toFlowNode(n, layout, options.highlightedNodeIds, options.selectedNodeId)
    ),
    edges: visibleEdges.map((e) => toFlowEdge(e, options.highlightedNodeIds)),
  };
}
