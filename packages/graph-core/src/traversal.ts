import type {
  ConfidenceLevel,
  EdgeKind,
  ExplorerMode,
  FeatureGraph,
  GraphEdge,
  GraphEvidence,
  GraphNode,
  ImpactReport,
  NodeKind,
  SequenceStep,
} from "./schema.js";

const DATA_NODE_KINDS = new Set<NodeKind>(["model", "database_table"]);
const DATA_EDGE_KINDS = new Set<EdgeKind>(["reads", "writes", "belongs_to", "has_many", "has_one", "depends_on"]);
const CONFIDENCE_RANK: Record<ConfidenceLevel, number> = { inferred: 1, explicit: 2, observed: 3 };
const CALL_EDGE_KINDS = new Set<EdgeKind>(["routes_to", "calls", "enqueues"]);
const FLOW_EDGE_KINDS = new Set<EdgeKind>(["routes_to", "calls", "enqueues"]);

function filterGraph(graph: FeatureGraph, nodeIds: Set<string>, edges: GraphEdge[]): FeatureGraph {
  return {
    ...graph,
    nodes: graph.nodes.filter((node) => nodeIds.has(node.id)),
    edges: edges.filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target)),
  };
}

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

/** Build ordered inferred static-flow steps from entry point using flow edges only. */
export function buildSequenceSteps(
  graph: FeatureGraph,
  startNodeId?: string
): SequenceStep[] {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const flowEdges = graph.edges.filter((edge) => FLOW_EDGE_KINDS.has(edge.kind));
  const rootId =
    startNodeId ?? graph.nodes.find((n) => n.kind === "route")?.id ?? graph.nodes[0]?.id;
  if (!rootId) return [];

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

  return orderedEdges.map((edge, idx) => ({
    order: idx + 1,
    edgeId: edge.id,
    fromNodeId: edge.source,
    fromLabel: nodeById.get(edge.source)?.label ?? edge.source,
    toNodeId: edge.target,
    toLabel: nodeById.get(edge.target)?.label ?? edge.target,
    edgeKind: edge.kind,
    confidence: edge.confidence,
    description: edge.evidence[0]?.description ?? `${edge.kind} ${edge.target}`,
  }));
}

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

/** Compute invocation callers, data/schema dependents, and related tests for focusNodeId. */
export function computeImpact(
  graph: FeatureGraph,
  focusNodeId: string,
  maxDepth = 4
): ImpactReport {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const visited = new Set<string>([focusNodeId]);
  const directIds = new Set<string>();
  const transitiveIds = new Set<string>();

  const mixinConsumers = collectMixinConsumers(graph, focusNodeId, visited, nodeById);
  for (const node of mixinConsumers) visited.add(node.id);

  let frontier = [focusNodeId];
  for (let depth = 1; depth <= maxDepth && frontier.length > 0; depth++) {
    frontier = collectCallersForTargets(graph.edges, frontier, visited);
    const bucket = depth === 1 ? directIds : transitiveIds;
    for (const id of frontier) bucket.add(id);
  }

  const dataDependents = collectDataDependents(graph, focusNodeId, visited, nodeById);
  const relatedTests = collectRelatedTests(graph, visited, nodeById);
  for (const node of [...dataDependents, ...relatedTests]) visited.add(node.id);

  return {
    focusNodeId,
    directCallers: [...directIds].map((id) => nodeById.get(id)!).filter(Boolean),
    transitiveCallers: [...transitiveIds].map((id) => nodeById.get(id)!).filter(Boolean),
    mixinConsumers,
    dataDependents,
    relatedTests,
    graph: filterGraph(graph, visited, graph.edges),
  };
}

function dedupeEvidence(evidence: GraphEvidence[]): GraphEvidence[] {
  const seen = new Set<string>();
  const unique: GraphEvidence[] = [];
  for (const item of evidence) {
    const key = `${item.provider}|${item.kind}|${item.file ?? ""}|${item.startLine ?? ""}|${item.description}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  return unique;
}

function mergeNodes(graphs: FeatureGraph[]): GraphNode[] {
  const map = new Map<string, GraphNode>();
  for (const graph of graphs) {
    for (const node of graph.nodes) {
      const existing = map.get(node.id);
      if (!existing) {
        map.set(node.id, { ...node, evidence: dedupeEvidence(node.evidence) });
        continue;
      }
      map.set(node.id, {
        ...existing,
        file: existing.file ?? node.file,
        startLine: existing.startLine ?? node.startLine,
        endLine: existing.endLine ?? node.endLine,
        metadata: { ...existing.metadata, ...node.metadata },
        evidence: dedupeEvidence([...existing.evidence, ...node.evidence]),
      });
    }
  }
  return [...map.values()];
}

function mergeEdges(graphs: FeatureGraph[]): GraphEdge[] {
  const map = new Map<string, GraphEdge>();
  for (const graph of graphs) {
    for (const edge of graph.edges) {
      const key = `${edge.source}|${edge.kind}|${edge.target}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, { ...edge, evidence: dedupeEvidence(edge.evidence) });
        continue;
      }
      const confidence = CONFIDENCE_RANK[edge.confidence] > CONFIDENCE_RANK[existing.confidence]
        ? edge.confidence
        : existing.confidence;
      map.set(key, { ...existing, confidence, evidence: dedupeEvidence([...existing.evidence, ...edge.evidence]) });
    }
  }
  return [...map.values()];
}

/** Merge multiple provider FeatureGraphs into one deduplicated graph with combined evidence. */
export function mergeFeatureGraphs(graphs: FeatureGraph[]): FeatureGraph {
  const first = graphs[0];
  if (!first) throw new Error("mergeFeatureGraphs requires at least one graph");
  for (const graph of graphs.slice(1)) {
    if (graph.repository !== first.repository) {
      throw new Error(`Repository mismatch during graph merge: ${graph.repository} !== ${first.repository}`);
    }
  }

  const providers = [...new Set(graphs.flatMap((g) => g.providers))];
  return {
    ...first,
    providers,
    nodes: mergeNodes(graphs),
    edges: mergeEdges(graphs),
    coverage: graphs.flatMap((g) => g.coverage ?? []),
  };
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
