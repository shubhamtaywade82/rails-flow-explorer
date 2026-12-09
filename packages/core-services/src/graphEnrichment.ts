import {
  mergeFeatureGraphs,
  type CapabilityCoverage,
  type EdgeKind,
  type FeatureGraph,
  type GraphEdge,
  type GraphNode,
} from "@rails-flow-explorer/graph-core";
import { nodeIdentityFromPath } from "@rails-flow-explorer/mcp-adapters";
import {
  scanConstantReferences,
  type ConstantDefinition,
  type ConstantReference,
} from "./constantReferences/scan.js";
import { CONSTANT_NAME } from "./impactVerification.js";

const PRISM_PROVIDER = "rfe-prism";
const MAX_ADDED_PEERS = 30;
const SMALL_GRAPH_LIMIT = 40;

interface ScanIndexes {
  defByName: Map<string, ConstantDefinition>;
  defsByFile: Map<string, ConstantDefinition[]>;
  existingById: Map<string, GraphNode>;
  existingByFile: Map<string, GraphNode>;
  subjectsByName: Map<string, GraphNode[]>;
  isolatedIds: Set<string>;
  allowExpandAll: boolean;
}

function pickPrimaryDef(file: string, defs: ConstantDefinition[] | undefined): ConstantDefinition | undefined {
  if (!defs || defs.length === 0) return undefined;
  const expected = nodeIdentityFromPath(file).label;
  return defs.find((d) => d.name === expected) ?? defs[defs.length - 1];
}

function buildIndexes(graph: FeatureGraph, definitions: ConstantDefinition[]): ScanIndexes {
  const defByName = new Map<string, ConstantDefinition>();
  const defsByFile = new Map<string, ConstantDefinition[]>();
  for (const def of definitions) {
    if (!defByName.has(def.name)) defByName.set(def.name, def);
    defsByFile.set(def.file, [...(defsByFile.get(def.file) ?? []), def]);
  }
  const existingById = new Map(graph.nodes.map((n) => [n.id, n]));
  const existingByFile = new Map<string, GraphNode>();
  const subjectsByName = new Map<string, GraphNode[]>();
  const connected = new Set(graph.edges.flatMap((e) => [e.source, e.target]));
  const isolatedIds = new Set<string>();
  for (const node of graph.nodes) {
    if (node.file && !existingByFile.has(node.file)) existingByFile.set(node.file, node);
    if (!connected.has(node.id)) isolatedIds.add(node.id);
    const primary = node.file ? pickPrimaryDef(node.file, defsByFile.get(node.file)) : undefined;
    const constName = primary?.name ?? (CONSTANT_NAME.test(node.label) ? node.label : undefined);
    if (constName) subjectsByName.set(constName, [...(subjectsByName.get(constName) ?? []), node]);
  }
  return { defByName, defsByFile, existingById, existingByFile, subjectsByName, isolatedIds, allowExpandAll: graph.nodes.length <= SMALL_GRAPH_LIMIT };
}

function buildPeerNode(file: string, def: ConstantDefinition | undefined): GraphNode {
  const identity = nodeIdentityFromPath(file);
  const label = def && identity.kind !== "test" && identity.kind !== "file" ? def.name : identity.label;
  const id = identity.kind === "test" || identity.kind === "file" ? identity.id : `${identity.kind}:${label}`;
  return {
    id,
    kind: identity.kind,
    label,
    file,
    ...(def ? { startLine: def.startLine, endLine: def.endLine } : {}),
    metadata: {},
    evidence: [{ provider: PRISM_PROVIDER, kind: "source_reference", file, ...(def ? { startLine: def.startLine, endLine: def.endLine } : {}), description: `Defined in ${file}` }],
  };
}

function resolveOrAddPeer(options: {
  file: string;
  def: ConstantDefinition | undefined;
  anchorId: string;
  idx: ScanIndexes;
  addedNodes: Map<string, GraphNode>;
}): GraphNode | null {
  const { file, def, anchorId, idx, addedNodes } = options;
  const existing = idx.existingByFile.get(file);
  if (existing) return existing;
  const peer = buildPeerNode(file, def);
  if (idx.existingById.has(peer.id)) return idx.existingById.get(peer.id)!;
  if (addedNodes.has(peer.id)) return addedNodes.get(peer.id)!;
  const canAdd = idx.allowExpandAll || idx.isolatedIds.has(anchorId);
  if (!canAdd || addedNodes.size >= MAX_ADDED_PEERS) return null;
  addedNodes.set(peer.id, peer);
  return peer;
}

function makeEdge(source: string, target: string, kind: EdgeKind, ref: ConstantReference): GraphEdge {
  const verb = kind === "includes" ? "Includes" : kind === "tested_by" ? "Tests" : "References";
  return {
    id: `${PRISM_PROVIDER}:${source}:${kind}:${target}`,
    source,
    target,
    kind,
    confidence: kind === "tested_by" ? "inferred" : "explicit",
    evidence: [{
      provider: PRISM_PROVIDER,
      kind: "source_reference",
      file: ref.file,
      startLine: ref.line,
      description: `${verb} ${ref.resolved} at line ${ref.line}`,
    }],
  };
}

function collectIncoming(ref: ConstantReference, idx: ScanIndexes, addedNodes: Map<string, GraphNode>, edges: GraphEdge[]): void {
  const targets = idx.subjectsByName.get(ref.resolved) ?? [];
  for (const target of targets) {
    if (ref.file === target.file || ref.relation === "migration") continue;
    const peer = resolveOrAddPeer({ file: ref.file, def: pickPrimaryDef(ref.file, idx.defsByFile.get(ref.file)), anchorId: target.id, idx, addedNodes });
    if (!peer || peer.id === target.id) continue;
    if (ref.relation === "test") {
      edges.push(makeEdge(target.id, peer.id, "tested_by", ref));
    } else {
      edges.push(makeEdge(peer.id, target.id, ref.mixin ? "includes" : "calls", ref));
    }
  }
}

function collectOutgoing(ref: ConstantReference, idx: ScanIndexes, addedNodes: Map<string, GraphNode>, edges: GraphEdge[]): void {
  if (ref.relation !== "code" && ref.relation !== "association_class_name") return;
  const source = idx.existingByFile.get(ref.file);
  const targetDef = idx.defByName.get(ref.resolved);
  if (!source || !targetDef || targetDef.file === ref.file) return;
  const peer = resolveOrAddPeer({ file: targetDef.file, def: targetDef, anchorId: source.id, idx, addedNodes });
  if (!peer || peer.id === source.id) return;
  edges.push(makeEdge(source.id, peer.id, ref.mixin ? "includes" : "calls", ref));
}

function enrichNodeSpans(graph: FeatureGraph, idx: ScanIndexes): GraphNode[] {
  const updated: GraphNode[] = [];
  for (const node of graph.nodes) {
    const def = (node.file ? pickPrimaryDef(node.file, idx.defsByFile.get(node.file)) : undefined) ?? idx.defByName.get(node.label);
    if (!def || (node.startLine !== undefined && node.endLine !== undefined)) continue;
    updated.push({ ...node, startLine: def.startLine, endLine: def.endLine });
  }
  return updated;
}

const PRISM_CAPABILITY = "constant_references";
const SCAN_DID_NOT_COMPLETE = "constant scan did not complete";

/** Record one Prism capability outcome on the graph. Nodes and edges are left as they are. */
function withCoverage(graph: FeatureGraph, record: CapabilityCoverage): FeatureGraph {
  return { ...graph, coverage: [...(graph.coverage ?? []), record] };
}

/** Enrich a FeatureGraph with Prism-verified Ruby includes, callers, dependencies, tests, and line spans. */
export async function enrichGraphFromRubySource(repoPath: string, graph: FeatureGraph): Promise<FeatureGraph> {
  if (graph.nodes.length === 0) return graph;
  const scan = await scanConstantReferences(repoPath, []);
  if (scan.status !== "ok" || !scan.definitions) {
    return withCoverage(graph, {
      provider: PRISM_PROVIDER, capability: PRISM_CAPABILITY, status: "unavailable",
      edges: 0, withdrawnEdges: 0, reason: SCAN_DID_NOT_COMPLETE,
    });
  }
  const idx = buildIndexes(graph, scan.definitions);
  const addedNodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  for (const ref of scan.references) {
    collectIncoming(ref, idx, addedNodes, edges);
    collectOutgoing(ref, idx, addedNodes, edges);
  }
  const spanNodes = enrichNodeSpans(graph, idx);
  const record: CapabilityCoverage = {
    provider: PRISM_PROVIDER, capability: PRISM_CAPABILITY, status: "available", edges: edges.length, withdrawnEdges: 0,
  };
  if (edges.length === 0 && addedNodes.size === 0 && spanNodes.length === 0) return withCoverage(graph, record);
  const patch: FeatureGraph = {
    ...graph,
    providers: [PRISM_PROVIDER],
    nodes: [...spanNodes, ...addedNodes.values()],
    edges,
    coverage: [record],
  };
  return mergeFeatureGraphs([graph, patch]);
}
