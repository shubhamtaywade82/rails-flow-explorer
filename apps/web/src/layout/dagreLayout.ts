import dagre from "@dagrejs/dagre";
import type {
  ConfidenceLevel,
  FeatureGraph,
  GraphEdge,
  GraphNode,
  NodeKind,
} from "@rails-flow-explorer/graph-core";
import { MarkerType, type Edge, type Node } from "@xyflow/react";

export type LayoutDirection = "LR" | "TB";

export interface RailsNodeData extends Record<string, unknown> {
  node: GraphNode;
  isHighlighted: boolean;
  isSelected: boolean;
  isDimmed: boolean;
  direction: LayoutDirection;
}

export const NODE_KIND_META: Record<NodeKind, { label: string; color: string }> = {
  route: { label: "Route", color: "#38bdf8" },
  middleware: { label: "Middleware", color: "#64748b" },
  controller: { label: "Controller", color: "#818cf8" },
  callback: { label: "Callback", color: "#fb923c" },
  service: { label: "Service", color: "#f59e0b" },
  concern: { label: "Concern", color: "#2dd4bf" },
  model: { label: "Model", color: "#34d399" },
  job: { label: "Job", color: "#c084fc" },
  mailer: { label: "Mailer", color: "#f472b6" },
  event: { label: "Event", color: "#0ea5e9" },
  external_api: { label: "External API", color: "#fb7185" },
  database_table: { label: "Database Table", color: "#10b981" },
  test: { label: "Test", color: "#94a3b8" },
  method: { label: "Method", color: "#60a5fa" },
  file: { label: "File", color: "#cbd5e1" },
};

export const EDGE_COLORS: Record<ConfidenceLevel, string> = {
  explicit: "#2bb8a6",
  inferred: "#e09b3d",
  observed: "#38bdf8",
};

const NODE_WIDTH = 248;

function hasMetadataTags(node: GraphNode): boolean {
  return Boolean(
    node.metadata.table || node.metadata.actions || node.metadata.verb
    || node.metadata.complexity || (Array.isArray(node.metadata.patterns) && node.metadata.patterns.length > 0)
  );
}

function estimateNodeHeight(node: GraphNode): number {
  let height = 58;
  if (node.file) height += 18;
  if (hasMetadataTags(node)) height += 22;
  if (node.evidence.length > 0) height += 18;
  return height;
}

function collectFocusSet(
  edges: GraphEdge[],
  highlighted: Set<string>,
  selectedNodeId?: string
): Set<string> | null {
  if (highlighted.size > 0) return highlighted;
  if (!selectedNodeId) return null;
  const set = new Set<string>([selectedNodeId]);
  for (const edge of edges) {
    if (edge.source === selectedNodeId) set.add(edge.target);
    if (edge.target === selectedNodeId) set.add(edge.source);
  }
  return set;
}

function makeDagreGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
  direction: LayoutDirection
): dagre.graphlib.Graph {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: direction, nodesep: 40, ranksep: 86 });
  for (const node of nodes) {
    g.setNode(node.id, { width: NODE_WIDTH, height: estimateNodeHeight(node) });
  }
  for (const edge of edges) g.setEdge(edge.source, edge.target);
  dagre.layout(g);
  return g;
}

function toFlowNode(options: {
  node: GraphNode;
  layout: dagre.graphlib.Graph;
  highlighted: Set<string>;
  focusSet: Set<string> | null;
  direction: LayoutDirection;
  selectedNodeId?: string;
}): Node<RailsNodeData> {
  const { node, layout, highlighted, focusSet, direction, selectedNodeId } = options;
  const pos = layout.node(node.id);
  const height = estimateNodeHeight(node);
  const isHighlighted = highlighted.has(node.id);
  const isSelected = selectedNodeId === node.id;
  const isDimmed = Boolean(focusSet && !focusSet.has(node.id) && !isSelected);
  return {
    id: node.id,
    type: "railsNode",
    position: { x: (pos?.x ?? 0) - NODE_WIDTH / 2, y: (pos?.y ?? 0) - height / 2 },
    data: { node, isHighlighted, isSelected, isDimmed, direction },
  };
}

function toFlowEdge(
  edge: GraphEdge,
  highlighted: Set<string>,
  focusSet: Set<string> | null,
  selectedNodeId?: string
): Edge {
  const stroke = EDGE_COLORS[edge.confidence];
  const inPath = highlighted.has(edge.source) && highlighted.has(edge.target);
  const isConnected = Boolean(selectedNodeId && (edge.source === selectedNodeId || edge.target === selectedNodeId));
  const dimmed = Boolean(focusSet && (!focusSet.has(edge.source) || !focusSet.has(edge.target)));
  const activeStroke = inPath ? "#a91d3a" : isConnected ? "#2bb8a6" : stroke;
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    label: edge.kind,
    animated: edge.confidence === "observed" || inPath || isConnected,
    markerEnd: { type: MarkerType.ArrowClosed, color: activeStroke },
    style: {
      stroke: activeStroke,
      strokeWidth: inPath ? 2.6 : isConnected ? 2.3 : 1.7,
      opacity: dimmed && !inPath && !isConnected ? 0.25 : 1,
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
  direction?: LayoutDirection;
}): { nodes: Node<RailsNodeData>[]; edges: Edge[] } {
  const direction = options.direction ?? "LR";
  const visibleNodes = options.graph.nodes.filter((n) => options.visibleKinds.has(n.kind));
  const nodeIds = new Set(visibleNodes.map((n) => n.id));
  const visibleEdges = options.graph.edges.filter(
    (e) =>
      nodeIds.has(e.source) &&
      nodeIds.has(e.target) &&
      options.visibleConfidence.has(e.confidence)
  );
  const focusSet = collectFocusSet(visibleEdges, options.highlightedNodeIds, options.selectedNodeId);
  const layout = makeDagreGraph(visibleNodes, visibleEdges, direction);
  return {
    nodes: visibleNodes.map((node) =>
      toFlowNode({
        node,
        layout,
        highlighted: options.highlightedNodeIds,
        focusSet,
        direction,
        ...(options.selectedNodeId ? { selectedNodeId: options.selectedNodeId } : {}),
      })
    ),
    edges: visibleEdges.map((e) => toFlowEdge(e, options.highlightedNodeIds, focusSet, options.selectedNodeId)),
  };
}
