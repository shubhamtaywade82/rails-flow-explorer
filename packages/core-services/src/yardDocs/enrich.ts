import type { CapabilityCoverage, FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";
import type { YardMode } from "../runtime.js";
import { scanYardDocs, type YardObject } from "./scan.js";

export const YARD_PROVIDER = "rfe-yard";
const YARD_CAPABILITY = "yard_docs";
const YARD_DISABLED = "disabled by RFE_YARD=off";

export interface YardOptions {
  mode: YardMode;
  /** Directory under which each scan creates, and then removes, its own registry. */
  stateRoot: string;
}

/** Cache variant for graphs enriched under these options; a graph is served only for the variant it was built with. */
export function yardVariant(options: YardOptions): string {
  return `yard=${options.mode}`;
}

function coverageRecord(status: "available" | "unavailable", reason?: string): CapabilityCoverage {
  return {
    provider: YARD_PROVIDER,
    capability: YARD_CAPABILITY,
    status,
    edges: 0,
    withdrawnEdges: 0,
    ...(reason ? { reason } : {}),
  };
}

function withCoverage(graph: FeatureGraph, record: CapabilityCoverage): FeatureGraph {
  return { ...graph, coverage: [...(graph.coverage ?? []), record] };
}

function locationKey(file: string, label: string): string {
  return `${file}\u0000${label}`;
}

/** Only objects with a docstring are indexed: an undocumented class gets no evidence rather than a placeholder. */
function indexDocumented(objects: YardObject[]): Map<string, YardObject> {
  const index = new Map<string, YardObject>();
  for (const obj of objects) {
    if (obj.summary) index.set(locationKey(obj.file, obj.path), obj);
  }
  return index;
}

function documentNode(node: GraphNode, index: Map<string, YardObject>): GraphNode {
  const obj = node.file ? index.get(locationKey(node.file, node.label)) : undefined;
  if (!obj) return node;
  return {
    ...node,
    evidence: [
      ...node.evidence,
      {
        provider: YARD_PROVIDER,
        kind: "yard_doc",
        file: obj.file,
        ...(obj.line !== null ? { startLine: obj.line } : {}),
        description: `YARD: ${obj.summary}`,
      },
    ],
  };
}

/**
 * Attach YARD docstring evidence to class and module nodes whose file and constant name match a documented object.
 * Edges are never added: documentation is not a relationship, so it cannot change the graph's topology.
 * When YARD is off or cannot run, the graph carries an `unavailable` record and no documentation claim at all.
 */
export async function enrichGraphWithYard(repoPath: string, graph: FeatureGraph, options: YardOptions): Promise<FeatureGraph> {
  if (graph.nodes.length === 0) return graph;
  if (options.mode === "off") return withCoverage(graph, coverageRecord("unavailable", YARD_DISABLED));
  const scan = await scanYardDocs(repoPath, options.stateRoot);
  if (scan.status !== "ok") return withCoverage(graph, coverageRecord("unavailable", scan.reason));
  const index = indexDocumented(scan.objects);
  const documented = { ...graph, nodes: graph.nodes.map((node) => documentNode(node, index)) };
  return withCoverage(documented, coverageRecord("available"));
}
