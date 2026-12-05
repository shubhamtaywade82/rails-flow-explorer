import type { FeatureGraph, GraphEvidence, GraphNode } from "@rails-flow-explorer/graph-core";
import { CONFIDENCE_LEVELS, EDGE_KINDS, NODE_KINDS } from "@rails-flow-explorer/graph-core";

export const MCP_SCHEMA_VERSION = "1.0" as const;
export const RFE_MCP_VERSION = "0.1.0";

export const RFE_TOOL_NAMES = [
  "rfe_list_repositories",
  "rfe_search_feature",
  "rfe_get_feature_graph",
  "rfe_get_symbol",
  "rfe_get_source",
  "rfe_find_path",
  "rfe_impact_analysis",
  "rfe_explain_edge",
  "rfe_get_changed_impact",
  "rfe_refresh_graph",
  "rfe_get_capabilities",
  "rfe_health",
] as const;

export interface ContextEnvelope<T> {
  schemaVersion: typeof MCP_SCHEMA_VERSION;
  repository: string | null;
  revision: string | null;
  generatedAt: string;
  providers: string[];
  truncated: boolean;
  data: T;
  evidence: GraphEvidence[];
  unverifiedNotes: string[];
}

export interface EnvelopeOptions {
  repository?: string | null;
  revision?: string | null;
  providers?: string[];
  truncated?: boolean;
  evidence?: GraphEvidence[];
  unverifiedNotes?: string[];
}

export function jsonResult(payload: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }] };
}

export function errorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

export function envelope<T>(data: T, options: EnvelopeOptions = {}): ContextEnvelope<T> {
  return {
    schemaVersion: MCP_SCHEMA_VERSION,
    repository: options.repository ?? null,
    revision: options.revision ?? null,
    generatedAt: new Date().toISOString(),
    providers: options.providers ?? [],
    truncated: options.truncated ?? false,
    data,
    evidence: options.evidence ?? [],
    unverifiedNotes: options.unverifiedNotes ?? [],
  };
}

export function envelopeResult<T>(data: T, options: EnvelopeOptions = {}) {
  return jsonResult(envelope(data, options));
}

export function collectEvidence(items: Array<{ evidence: GraphEvidence[] }>): GraphEvidence[] {
  const seen = new Set<string>();
  const collected: GraphEvidence[] = [];
  for (const item of items) {
    for (const evidence of item.evidence) {
      const key = `${evidence.provider}|${evidence.kind}|${evidence.file ?? ""}|${evidence.startLine ?? ""}|${evidence.endLine ?? ""}|${evidence.description}`;
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push(evidence);
    }
  }
  return collected;
}

export function buildUiUrl(
  baseUrl: string,
  params: { repoId: string; query?: string; focus?: string; mode?: string }
): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const search = new URLSearchParams({ repo: params.repoId });
  if (params.query) search.set("query", params.query);
  if (params.focus) search.set("focus", params.focus);
  if (params.mode) search.set("mode", params.mode);
  return `${cleanBase}/?${search.toString()}`;
}

export function filterAndBoundGraph(
  graph: FeatureGraph,
  opts: { kinds?: string[]; confidences?: string[]; includeEvidence?: boolean; maxNodes?: number }
): { graph: FeatureGraph; truncated: boolean } {
  const kindSet = opts.kinds?.length ? new Set(opts.kinds) : null;
  const confSet = opts.confidences?.length ? new Set(opts.confidences) : null;
  const limit = Math.max(1, Math.min(opts.maxNodes ?? 120, 250));
  const filteredNodes = graph.nodes.filter((n) => !kindSet || kindSet.has(n.kind));
  const truncated = filteredNodes.length > limit;
  const keptNodes = filteredNodes.slice(0, limit).map((n) =>
    opts.includeEvidence === false ? { ...n, evidence: [] } : n
  );
  const keptIds = new Set(keptNodes.map((n) => n.id));
  const keptEdges = graph.edges
    .filter((e) => keptIds.has(e.source) && keptIds.has(e.target) && (!confSet || confSet.has(e.confidence)))
    .map((e) => (opts.includeEvidence === false ? { ...e, evidence: [] } : e));
  return { graph: { ...graph, nodes: keptNodes, edges: keptEdges }, truncated };
}

export function findSymbolNode(nodes: GraphNode[], symbol: string): GraphNode | undefined {
  const needle = symbol.toLowerCase();
  return nodes.find((n) => n.id === symbol) ?? nodes.find((n) => n.label.toLowerCase() === needle)
    ?? nodes.find((n) => n.label.toLowerCase().includes(needle));
}

export const CAPABILITY_KINDS = {
  nodeKinds: [...NODE_KINDS],
  edgeKinds: [...EDGE_KINDS],
  confidenceLevels: [...CONFIDENCE_LEVELS],
} as const;
