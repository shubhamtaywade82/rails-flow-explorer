import { readFileSync } from "node:fs";
import type { FeatureGraph, GraphEvidence, GraphNode } from "@rails-flow-explorer/graph-core";
import { CONFIDENCE_LEVELS, EDGE_KINDS, NODE_KINDS } from "@rails-flow-explorer/graph-core";

export const MCP_SCHEMA_VERSION = "1.0" as const;
const DEFAULT_PACKAGE_JSON = new URL("../package.json", import.meta.url);

/** Read the package version from package.json so server metadata tracks release bumps automatically. */
export function readPackageVersion(packageJsonUrl: URL = DEFAULT_PACKAGE_JSON): string {
  const raw = readFileSync(packageJsonUrl, "utf8");
  const parsed = JSON.parse(raw) as { version?: unknown };
  if (typeof parsed.version !== "string" || parsed.version.trim() === "") {
    throw new Error(`Missing version in ${packageJsonUrl.href}`);
  }
  return parsed.version;
}

export const RFE_MCP_VERSION = readPackageVersion();

export const RFE_TOOL_NAMES = [
  "rfe_list_repositories",
  "rfe_get_repository",
  "rfe_search_feature",
  "rfe_get_feature_graph",
  "rfe_get_symbol",
  "rfe_get_source",
  "rfe_find_path",
  "rfe_impact_analysis",
  "rfe_explain_edge",
  "rfe_get_changed_impact",
  "rfe_complexity_report",
  "rfe_dead_code",
  "rfe_quality_gate",
  "rfe_rubycritic_report",
  "rfe_external_quality_report",
  "rfe_rails_checks_report",
  "rfe_design_patterns",
  "rfe_dependency_cycles",
  "rfe_refresh_graph",
  "rfe_solid_audit",
  "rfe_test_quality",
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
  return { content: [{ type: "text" as const, text: JSON.stringify(payload) }] };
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

export const DEFAULT_LIST_LIMIT = 50;
export const IMPACT_LIST_KEYS = ["matchedSymbols", "directCallers", "transitiveCallers", "mixinConsumers", "dataDependents", "relatedTests", "textualReferences"];

/** Slice the named array fields of `data` to `limit`; report whether any was cut. */
export function capLists<T extends object>(data: T, keys: string[], limit: number): { data: T; truncated: boolean } {
  const capped = { ...data } as Record<string, unknown>;
  let truncated = false;
  for (const key of keys) {
    const list = capped[key];
    if (!Array.isArray(list) || list.length <= limit) continue;
    capped[key] = list.slice(0, limit);
    truncated = true;
  }
  return { data: capped as T, truncated };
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
  opts: { kinds?: string[]; confidences?: string[]; includeEvidence?: boolean; maxNodes?: number; nodeIds?: Set<string> }
): { graph: FeatureGraph; truncated: boolean } {
  const kindSet = opts.kinds?.length ? new Set(opts.kinds) : null;
  const confSet = opts.confidences?.length ? new Set(opts.confidences) : null;
  const limit = Math.max(1, Math.min(opts.maxNodes ?? 120, 250));
  const filteredNodes = graph.nodes.filter((n) => (!kindSet || kindSet.has(n.kind)) && (!opts.nodeIds || opts.nodeIds.has(n.id)));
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

/** Node ids within `maxDepth` hops of `focusId`, following edges in either direction. */
export function nodesWithinDepth(graph: FeatureGraph, focusId: string, maxDepth: number): Set<string> {
  const reached = new Set([focusId]);
  let frontier = new Set([focusId]);
  for (let depth = 0; depth < maxDepth && frontier.size > 0; depth++) {
    const neighbors = graph.edges.flatMap((e) =>
      frontier.has(e.source) ? [e.target] : frontier.has(e.target) ? [e.source] : []
    );
    frontier = new Set(neighbors.filter((id) => !reached.has(id)));
    frontier.forEach((id) => reached.add(id));
  }
  return reached;
}

const ENTRYPOINT_KINDS = new Set(["route", "controller", "service", "job"]);

/** Nodes matching `query` by label or file first, then the remaining entrypoint nodes. */
export type MatchReason = "label" | "file" | "entrypoint";

/**
 * Search matches for a feature query: symbols whose label or file contains the query first, then Rails
 * entrypoints as context. Each match says why it was returned, so a reader can weigh a weak one.
 */
export function rankSearchMatches(nodes: GraphNode[], query: string): Array<GraphNode & { matchedBy: MatchReason }> {
  const needle = query.toLowerCase();
  const reasonOf = (n: GraphNode): MatchReason | null => {
    if (n.label.toLowerCase().includes(needle)) return "label";
    if ((n.file ?? "").toLowerCase().includes(needle)) return "file";
    return null;
  };
  const hits: Array<GraphNode & { matchedBy: MatchReason }> = [];
  const entrypoints: Array<GraphNode & { matchedBy: MatchReason }> = [];
  for (const node of nodes) {
    const reason = reasonOf(node);
    if (reason) hits.push({ ...node, matchedBy: reason });
    else if (ENTRYPOINT_KINDS.has(node.kind)) entrypoints.push({ ...node, matchedBy: "entrypoint" });
  }
  return [...hits, ...entrypoints];
}

export function findSymbolNode(nodes: GraphNode[], symbol: string): GraphNode | undefined {
  const needle = symbol.toLowerCase();
  return nodes.find((n) => n.id === symbol) ?? nodes.find((n) => n.label.toLowerCase() === needle)
    ?? nodes.find((n) => n.label.toLowerCase().includes(needle));
}

/**
 * Default feature query when the caller passes a symbol, file, or edge id instead of a query: the last
 * constant segment of that reference, so `model:Admin::Order` -> `Order` and `app/models/order.rb` -> `order`.
 */
export function deriveQuery(...candidates: Array<string | undefined>): string | undefined {
  const source = candidates.find((candidate) => candidate && candidate.trim() !== "");
  if (!source) return undefined;
  const withoutKind = source.replace(/^[a-z_]+:/, "");
  const leaf = withoutKind.split(/::|\//).filter(Boolean).pop() ?? withoutKind;
  const term = leaf.replace(/\.[a-z0-9]+$/i, "");
  return term || undefined;
}

/** Ordered queries to try for a path lookup: each endpoint's derived term, then the base graph. */
export function pathQueryCandidates(sourceId: string, targetId: string): string[] {
  const derived = [deriveQuery(sourceId), deriveQuery(targetId)]
    .filter((query): query is string => Boolean(query));
  return [...new Set(derived.length > 0 ? derived : ["routes"])];
}

export const CAPABILITY_KINDS = {
  nodeKinds: [...NODE_KINDS],
  edgeKinds: [...EDGE_KINDS],
  confidenceLevels: [...CONFIDENCE_LEVELS],
} as const;
