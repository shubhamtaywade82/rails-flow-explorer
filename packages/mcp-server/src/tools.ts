import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ComplexityThresholds, ExternalQualityReport, ExternalToolReport, QualityGateReport, QualityGateScopeOptions, RailsChecksReport, RepoService, RubyCriticAnalysis } from "@rails-flow-explorer/core-services";
import { isDirtyRevision, isRepositoryRelativePath, readRepositorySource } from "@rails-flow-explorer/core-services";
import { ExplorerModeSchema, type GraphEvidence } from "@rails-flow-explorer/graph-core";
// zod 4's own API publishes different input schemas and refusal texts to MCP clients (test/client-contract.test.ts).
import { z } from "zod/v3";
import { errorText } from "./doctor.js";
import {
  CAPABILITY_KINDS,
  DEFAULT_LIST_LIMIT,
  IMPACT_LIST_KEYS,
  capLists,
  MCP_SCHEMA_VERSION,
  RFE_MCP_VERSION,
  RFE_TOOL_NAMES,
  buildUiUrl,
  envelopeResult,
  errorResult,
  deriveQuery,
  pathQueryCandidates,
  filterAndBoundGraph,
  nodesWithinDepth,
  rankSearchMatches,
  findSymbolNode,
} from "./toolHelpers.js";

const RO = { readOnlyHint: true } as const;
const LIMIT = z.number().int().positive().max(250).optional();
const QUERY = z.string().min(1).optional().describe("Feature query scoping the graph; defaults to a term derived from the symbol, file, or edge when omitted.");

function capabilityManifest() {
  return {
    provider: "rails-flow-explorer",
    version: RFE_MCP_VERSION,
    schemaVersion: MCP_SCHEMA_VERSION,
    transports: ["stdio"],
    tools: [...RFE_TOOL_NAMES],
    ...CAPABILITY_KINDS,
    limits: {
      maxNodes: 250,
      maxDepth: 10,
      maxSearchMatches: 50,
      maxSourceLines: 400,
      maxSourceBytes: 512 * 1024,
    },
    readOnly: true,
  };
}

/** Injected so the health answer does not depend on the machine's own rails-ai-context install. */
export interface HealthOptions {
  /** Runs `rails-ai-context version`; rejects when the executable cannot run. */
  readonly probeRailsAiContext: () => Promise<string>;
  /** Runs `ruby -rprism`; rejects when Prism is unavailable for caller verification. */
  readonly probePrism?: () => Promise<string>;
}

async function railsAiContextStatus(
  health: HealthOptions,
): Promise<{ status: "reachable" | "unreachable"; version?: string; error?: string }> {
  try {
    return { status: "reachable", version: (await health.probeRailsAiContext()).trim() };
  } catch (err) {
    return { status: "unreachable", error: errorText(err) };
  }
}

async function callerVerificationStatus(
  health: HealthOptions,
): Promise<{ status: "available"; version: string } | { status: "unavailable"; reason: string }> {
  if (!health.probePrism) {
    return { status: "unavailable", reason: "Prism probe not configured" };
  }
  try {
    return { status: "available", version: (await health.probePrism()).trim() };
  } catch (err) {
    return { status: "unavailable", reason: errorText(err) };
  }
}

function revisionNotes(revision: string, notes: readonly string[] = []): string[] {
  const out = [...notes];
  if (isDirtyRevision(revision)) {
    out.unshift(`Working tree has uncommitted changes (revision ${revision}); static analysis reflects current disk state.`);
  }
  return out;
}

/** Ready only when the cache answers and rails-ai-context actually runs, not merely when it is configured. */
async function healthPayload(repoService: RepoService, health: HealthOptions) {
  let repositoryCount = 0;
  let cacheStatus: "ok" | "error" = "ok";
  let repositories: Awaited<ReturnType<RepoService["inspectFreshness"]>> = [];
  try {
    const listed = repoService.listRepos();
    repositoryCount = listed.length;
    repositories = typeof repoService.inspectFreshness === "function"
      ? await repoService.inspectFreshness()
      : listed.map((r) => ({
          id: r.id,
          name: r.name,
          branch: r.branch,
          recordedRevision: r.revision,
          currentRevision: r.revision,
          dirty: isDirtyRevision(r.revision),
          stale: false,
          missing: false,
        }));
  } catch {
    cacheStatus = "error";
  }
  const [provider, caller_verification] = await Promise.all([
    railsAiContextStatus(health),
    callerVerificationStatus(health),
  ]);
  const ready = cacheStatus === "ok" && provider.status === "reachable";
  return {
    status: ready ? "ok" : "degraded",
    server: { name: "rails-flow-explorer", version: RFE_MCP_VERSION },
    cache: { status: cacheStatus, repositoryCount },
    provider: { name: "rails-ai-context", ...provider },
    caller_verification,
    freshness: {
      dirtyCount: repositories.filter((r) => r.dirty).length,
      staleCount: repositories.filter((r) => r.stale).length,
      repositories,
    },
  };
}

function registerSystemTools(server: McpServer, repoService: RepoService, health: HealthOptions): void {
  server.registerTool("rfe_get_repository", {
    description: "Inspect one registered Rails repository's path, branch, revision, and freshness state.",
    inputSchema: { repoId: z.string().min(1) },
    annotations: RO,
  }, async ({ repoId }) => {
    try {
      const repo = repoService.getRepo(repoId);
      if (!repo) return errorResult(new Error(`Unknown repository id: ${repoId}`));
      const freshness = typeof repoService.inspectFreshness === "function"
        ? (await repoService.inspectFreshness()).find((item) => item.id === repoId)
        : undefined;
      return envelopeResult({
        id: repo.id,
        name: repo.name,
        path: repo.path,
        branch: freshness?.branch ?? repo.branch,
        revision: freshness?.currentRevision ?? repo.revision,
        recordedRevision: repo.revision,
        dirty: freshness?.dirty ?? isDirtyRevision(repo.revision),
        stale: freshness?.stale ?? false,
        missing: freshness?.missing ?? false,
      }, {
        repository: repo.id,
        revision: freshness?.currentRevision ?? repo.revision,
        unverifiedNotes: freshness?.unread ? [freshness.unread] : [],
      });
    } catch (err) {
      return errorResult(err);
    }
  });

  server.registerTool("rfe_get_capabilities", {
    description: "Report the RFE MCP provider version, supported tools, graph kinds, and limits.",
    inputSchema: {},
    annotations: RO,
  }, async () => envelopeResult(capabilityManifest()));

  server.registerTool("rfe_health", {
    description: "Report process, cache, and provider readiness without failing the request.",
    inputSchema: {},
    annotations: RO,
  }, async () => envelopeResult(await healthPayload(repoService, health)));
}

function registerListAndSearch(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_list_repositories", {
    description: "List registered Rails repositories and their Git branch/revision state.",
    inputSchema: {},
    annotations: RO,
  }, async () => {
    const freshnessList = typeof repoService.inspectFreshness === "function"
      ? await repoService.inspectFreshness()
      : [];
    const freshById = new Map(freshnessList.map((r) => [r.id, r]));
    const repos = repoService.listRepos().map((r) => {
      const f = freshById.get(r.id);
      return { ...r, revision: f?.currentRevision ?? r.revision, dirty: f?.dirty ?? isDirtyRevision(r.revision), stale: f?.stale ?? false, missing: f?.missing ?? false, ...(f?.unread ? { unread: f.unread } : {}) };
    });
    return envelopeResult({ repos });
  });

  server.registerTool("rfe_search_feature", {
    description: "Find relevant Rails entrypoints and matching symbols for a feature query, optionally filtered by node kind.",
    inputSchema: {
      repoId: z.string().min(1), query: z.string().min(1),
      kinds: z.array(z.string()).optional().describe("Node kinds to include, e.g. model, service, controller."),
      limit: z.number().int().positive().max(50).optional(),
      refresh: z.boolean().optional().describe("Force a fresh graph build instead of using the cache."),
    },
    annotations: RO,
  }, async ({ repoId, query, kinds, limit, refresh }) => {
    try {
      const explored = await repoService.exploreGraph({ repoId, query, mode: "feature_flow", ...(refresh ? { refresh: true } : {}) });
      const kindSet = kinds?.length ? new Set(kinds) : null;
      const scored = rankSearchMatches(explored.graph.nodes, query)
        .filter((node) => !kindSet || kindSet.has(node.kind));
      const matches = scored.slice(0, limit ?? 20);
      const notes = revisionNotes(explored.graph.revision, explored.graph.notes);
      if (explored.refreshed) notes.unshift("Repository revision changed during this call; cached graphs were rebuilt.");
      return envelopeResult({ matches }, {
        repository: repoId,
        revision: explored.graph.revision,
        providers: explored.graph.providers,
        truncated: scored.length > matches.length,
        unverifiedNotes: notes,
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerFeatureGraphTool(server: McpServer, repoService: RepoService, uiBaseUrl: string): void {
  server.registerTool("rfe_get_feature_graph", {
    description: "Retrieve a bounded, evidence-annotated FeatureGraph slice and UI deep link.",
    inputSchema: {
      repoId: z.string().min(1), query: z.string().min(1), mode: ExplorerModeSchema.default("feature_flow"),
      focus: z.string().optional().describe("Node id to center the graph on."),
      focusNodeId: z.string().optional().describe("Alias for focus."),
      kinds: z.array(z.string()).optional(), confidences: z.array(z.string()).optional(),
      includeEvidence: z.boolean().optional(), maxDepth: z.number().int().positive().max(10).optional(),
      refresh: z.boolean().optional().describe("Force a fresh graph build instead of using the cache."),
    },
    annotations: RO,
  }, async ({ repoId, query, mode, focus, focusNodeId, kinds, confidences, includeEvidence, maxDepth, refresh }) => {
    try {
      const focusId = focus ?? focusNodeId;
      const res = await repoService.exploreGraph({ repoId, query, mode, ...(focusId ? { focusNodeId: focusId } : {}), ...(refresh ? { refresh: true } : {}) });
      const bounded = filterAndBoundGraph(res.graph, {
        ...(kinds ? { kinds } : {}), ...(confidences ? { confidences } : {}),
        ...(includeEvidence !== undefined ? { includeEvidence } : {}),
        ...(focusId && maxDepth ? { nodeIds: nodesWithinDepth(res.graph, focusId, maxDepth) } : {}),
      });
      const notes = revisionNotes(res.graph.revision, res.graph.notes);
      if (res.refreshed) notes.unshift("Repository revision changed during this call; cached graphs were rebuilt.");
      const uiUrl = buildUiUrl(uiBaseUrl, { repoId, query, mode, ...(focusId ? { focus: focusId } : {}) });
      return envelopeResult({ cached: res.cached, refreshed: res.refreshed, uiUrl, graph: bounded.graph }, {
        repository: repoId,
        revision: res.graph.revision,
        providers: res.graph.providers,
        truncated: bounded.truncated,
        unverifiedNotes: notes,
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerSymbolTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_get_symbol", {
    description: "Inspect a single symbol node along with incoming/outgoing relationships and evidence; query defaults from the symbol.",
    inputSchema: {
      repoId: z.string().min(1), query: QUERY,
      symbol: z.string().min(1).optional().describe("Symbol id or label, e.g. model:Order."),
      symbolId: z.string().min(1).optional().describe("Alias for symbol."),
      limit: LIMIT,
      refresh: z.boolean().optional().describe("Force a fresh graph build instead of using the cache."),
    },
    annotations: RO,
  }, async ({ repoId, query, symbol, symbolId, limit, refresh }) => {
    try {
      const symbolRef = symbol ?? symbolId;
      if (!symbolRef) return errorResult(new Error("symbol (or alias symbolId) is required"));
      const scopedQuery = query ?? deriveQuery(symbolRef) ?? "routes";
      const { graph, refreshed } = await repoService.exploreGraph({ repoId, query: scopedQuery, mode: "feature_flow", ...(refresh ? { refresh: true } : {}) });
      const node = findSymbolNode(graph.nodes, symbolRef);
      if (!node) {
        return errorResult(new Error(`Symbol not found: ${symbolRef} for query "${scopedQuery}". Call rfe_search_feature with a broader query to confirm the symbol is in the graph.`));
      }
      const incoming = graph.edges.filter((e) => e.target === node.id);
      const outgoing = graph.edges.filter((e) => e.source === node.id);
      const capped = capLists({ node, incoming, outgoing }, ["incoming", "outgoing"], limit ?? DEFAULT_LIST_LIMIT);
      return envelopeResult(capped.data, {
        repository: repoId,
        revision: graph.revision,
        providers: graph.providers,
        truncated: capped.truncated,
        unverifiedNotes: (() => {
          const notes = revisionNotes(graph.revision, graph.notes);
          if (refreshed) notes.unshift("Repository revision changed during this call; cached graphs were rebuilt.");
          return notes;
        })(),
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerSourceTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_get_source", {
    description: "Read a bounded, secret-checked source range with line numbers from a registered Rails repository; file or symbol may be given, and symbol resolves the file and line range.",
    inputSchema: {
      repoId: z.string().min(1), query: QUERY,
      file: z.string().min(1).optional().describe("Repository-relative file path."),
      symbol: z.string().min(1).optional().describe("Symbol id or label; resolves file and line range when file is omitted."),
      symbolId: z.string().min(1).optional().describe("Alias for symbol."),
      startLine: z.number().int().positive().optional(), endLine: z.number().int().positive().optional(),
      refresh: z.boolean().optional().describe("Force a fresh graph build when resolving a symbol."),
    },
    annotations: RO,
  }, async ({ repoId, query, file, symbol, symbolId, startLine, endLine, refresh }) => {
    try {
      const repo = repoService.getRepo(repoId);
      if (!repo) return errorResult(new Error(`Unknown repository id: ${repoId}`));
      const symbolRef = symbol ?? symbolId;
      let refreshed = false;
      let resolvedFile = file;
      let resolvedStart = startLine;
      let resolvedEnd = endLine;
      if (symbolRef) {
        const scopedQuery = query ?? deriveQuery(symbolRef) ?? "routes";
        const explored = await repoService.exploreGraph({ repoId, query: scopedQuery, mode: "feature_flow", ...(refresh ? { refresh: true } : {}) });
        const { graph } = explored;
        refreshed = explored.refreshed;
        const node = findSymbolNode(graph.nodes, symbolRef);
        if (!node) {
          return errorResult(new Error(`Symbol not found: ${symbolRef} for query "${scopedQuery}". Call rfe_search_feature with a broader query.`));
        }
        if (!node.file) {
          return errorResult(new Error(`Symbol has no source file: ${symbolRef}`));
        }
        if (!resolvedFile) resolvedFile = node.file;
        if (resolvedStart === undefined && node.startLine) resolvedStart = node.startLine;
        if (resolvedEnd === undefined && node.endLine) resolvedEnd = node.endLine;
      }
      if (!resolvedFile) {
        return errorResult(new Error("file or symbol (symbolId) is required"));
      }
      const slice = await readRepositorySource(repo.path, resolvedFile, resolvedStart, resolvedEnd);
      const notes = revisionNotes(repo.revision, []);
      if (refreshed) notes.unshift("Repository revision changed during this call; cached graphs were rebuilt.");
      return envelopeResult(slice, { repository: repo.id, revision: repo.revision, unverifiedNotes: notes });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerPathTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_find_path", {
    description: "Find shortest directed relationship path between two symbols or labels; query defaults from the endpoints and retries alternate endpoint-derived queries when one graph lacks both symbols.",
    inputSchema: { repoId: z.string().min(1), query: QUERY, sourceId: z.string().min(1), targetId: z.string().min(1), refresh: z.boolean().optional().describe("Force a fresh graph build instead of using the cache.") },
    annotations: RO,
  }, async ({ repoId, query, sourceId, targetId, refresh }) => {
    try {
      const candidates = query ? [query] : pathQueryCandidates(sourceId, targetId);
      let resolved: { query: string; graph: Awaited<ReturnType<RepoService["exploreGraph"]>>["graph"]; refreshed: boolean; sourceNode?: NonNullable<ReturnType<typeof findSymbolNode>>; targetNode?: NonNullable<ReturnType<typeof findSymbolNode>> } | null = null;
      let refreshed = false;
      for (const candidate of candidates) {
        const explored = await repoService.exploreGraph({ repoId, query: candidate, mode: "feature_flow", ...(refresh ? { refresh: true } : {}) });
        refreshed = refreshed || explored.refreshed;
        const sourceNode = explored.graph.nodes.find((n) => n.id === sourceId) ?? findSymbolNode(explored.graph.nodes, sourceId);
        const targetNode = explored.graph.nodes.find((n) => n.id === targetId) ?? findSymbolNode(explored.graph.nodes, targetId);
        resolved = { query: candidate, graph: explored.graph, refreshed: explored.refreshed, ...(sourceNode ? { sourceNode } : {}), ...(targetNode ? { targetNode } : {}) };
        if (sourceNode && targetNode) break;
      }
      if (!resolved) return errorResult(new Error("No query candidate could be derived for rfe_find_path."));
      if (!resolved.sourceNode) {
        return errorResult(new Error(`Source symbol not found: ${sourceId} for queries ${JSON.stringify(candidates)}. Call rfe_search_feature with a broader query.`));
      }
      if (!resolved.targetNode) {
        return errorResult(new Error(`Target symbol not found: ${targetId} for queries ${JSON.stringify(candidates)}. Call rfe_search_feature with a broader query.`));
      }
      const found = await repoService.findPath(repoId, resolved.query, resolved.sourceNode.id, resolved.targetNode.id, refresh === true);
      const notes = revisionNotes(found.revision, found.notes);
      if (refreshed) notes.unshift("Repository revision changed during this call; cached graphs were rebuilt.");
      return envelopeResult({ path: found.path }, { repository: repoId, revision: found.revision, unverifiedNotes: notes });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("not in this feature graph")) {
        return errorResult(new Error(`${message}. Pass a broader query or call rfe_search_feature first to find a query covering both symbols.`));
      }
      return errorResult(err);
    }
  });
}

function registerImpactTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_impact_analysis", {
    description: "Analyze separated invocation callers, data/schema links, and related tests for a symbol; query defaults from focusNodeId.",
    inputSchema: { repoId: z.string().min(1), query: QUERY, limit: LIMIT, refresh: z.boolean().optional().describe("Force a fresh graph build instead of using the cache."), focusNodeId: z.string().min(1).optional().describe("Node id to analyze."), focus: z.string().min(1).optional().describe("Alias for focusNodeId.") },
    annotations: RO,
  }, async ({ repoId, query, focusNodeId, focus, limit, refresh }) => {
    try {
      const focusRef = focusNodeId ?? focus;
      if (!focusRef) return errorResult(new Error("focusNodeId (or alias focus) is required"));
      const scopedQuery = query ?? deriveQuery(focusRef) ?? "routes";
      const { graph: featureGraph } = await repoService.exploreGraph({ repoId, query: scopedQuery, mode: "feature_flow" });
      const focusNode = featureGraph.nodes.find((n) => n.id === focusRef) ?? findSymbolNode(featureGraph.nodes, focusRef);
      if (!focusNode) {
        return errorResult(new Error(`Focus symbol not found: ${focusRef} for query "${scopedQuery}". Call rfe_search_feature with a broader query.`));
      }
      const res = await repoService.exploreGraph({ repoId, query: scopedQuery, mode: "impact_analysis", focusNodeId: focusNode.id, ...(refresh ? { refresh: true } : {}) });
      if (!res.impact) return errorResult(new Error("Missing impact report"));
      const impact = res.impact;
      const capped = capLists({
        focusNodeId: impact.focusNodeId,
        directCallers: impact.directCallers,
        transitiveCallers: impact.transitiveCallers,
        mixinConsumers: impact.mixinConsumers ?? [],
        dataDependents: impact.dataDependents ?? [],
        relatedTests: impact.relatedTests,
        textualReferences: impact.textualReferences,
        verification: impact.verification,
      }, IMPACT_LIST_KEYS, limit ?? DEFAULT_LIST_LIMIT);
      const notes = revisionNotes(res.graph.revision, res.graph.notes);
      if (res.refreshed) notes.unshift("Repository revision changed during this call; cached graphs were rebuilt.");
      return envelopeResult(capped.data, {
        repository: repoId,
        revision: res.graph.revision,
        providers: res.graph.providers,
        truncated: capped.truncated,
        unverifiedNotes: notes,
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerExplainTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_explain_edge", {
    description: "Explain why two symbols are connected using stored confidence and provider evidence; edgeId or sourceId+targetId may be given, and query defaults from the source.",
    inputSchema: {
      repoId: z.string().min(1), query: QUERY,
      edgeId: z.string().min(1).optional().describe("Exact edge id, e.g. source->calls->target."),
      sourceId: z.string().min(1).optional().describe("Source node id when edgeId is omitted."),
      targetId: z.string().min(1).optional().describe("Target node id when edgeId is omitted."),
      kind: z.string().min(1).optional().describe("Edge kind filter when resolving by endpoints."),
      refresh: z.boolean().optional().describe("Force a fresh graph build instead of using the cache."),
    },
    annotations: RO,
  }, async ({ repoId, query, edgeId, sourceId, targetId, kind, refresh }) => {
    try {
      const edgeSource = (edgeId ?? sourceId)?.includes("->")
        ? (edgeId ?? sourceId)!.split("->")[0]
        : (edgeId ?? sourceId);
      const scopedQuery = query ?? deriveQuery(edgeSource) ?? "routes";
      const explored = await repoService.exploreGraph({ repoId, query: scopedQuery, mode: "feature_flow", ...(refresh ? { refresh: true } : {}) });
      const { graph } = explored;
      const refreshed = explored.refreshed;
      const edge = edgeId
        ? graph.edges.find((e) => e.id === edgeId)
        : graph.edges.find((e) => e.source === sourceId && e.target === targetId && (!kind || e.kind === kind));
      if (!edge) {
        const hint = edgeId
          ? `Edge not found: ${edgeId} for query "${scopedQuery}".`
          : `No edge found from ${sourceId} to ${targetId}${kind ? ` of kind ${kind}` : ""} for query "${scopedQuery}".`;
        return errorResult(new Error(`${hint} Edge ids are scoped to the feature graph; call rfe_get_feature_graph with a query covering the edge or use rfe_search_feature first.`));
      }
      const notes = revisionNotes(graph.revision, graph.notes);
      if (refreshed) notes.unshift("Repository revision changed during this call; cached graphs were rebuilt.");
      return envelopeResult({ edge }, {
        repository: repoId,
        revision: graph.revision,
        providers: graph.providers,
        evidence: edge.evidence,
        unverifiedNotes: notes,
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

const BASE_REF = z.string().min(1).optional().describe("Git ref to diff against when files is empty (default HEAD); origin/main covers committed work");

const SOURCE_ONLY = z.boolean().optional().describe("Answer from the Ruby source alone, without rails-ai-context: confirmed direct callers and tests in seconds. Lists it can't give are left out and named in notComputed. query and refresh don't apply.");

function registerChangedImpactTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_get_changed_impact", {
    description: "Compute blast radius for git-diffed or explicitly provided changed files; query defaults from the first changed file. sourceOnly gives a quick, partial answer after an edit.",
    inputSchema: { repoId: z.string().min(1), query: QUERY, files: z.array(z.string()).optional(), base: BASE_REF, limit: LIMIT, refresh: z.boolean().optional().describe("Force a fresh graph build instead of using the cache."), sourceOnly: SOURCE_ONLY },
    annotations: RO,
  }, async ({ repoId, query, files, base, limit, refresh, sourceOnly }) => {
    try {
      if (sourceOnly) {
        const source = await repoService.analyzeChangedSource(repoId, files, base);
        const cut = capLists(source, IMPACT_LIST_KEYS, limit ?? DEFAULT_LIST_LIMIT);
        return envelopeResult(cut.data, {
          repository: repoId,
          revision: source.revision,
          providers: ["rfe-constant-scan"],
          truncated: cut.truncated,
          unverifiedNotes: source.unverifiedNotes,
        });
      }
      const scopedQuery = query ?? deriveQuery(files?.[0]) ?? "routes";
      const report = await repoService.analyzeChangedImpact(repoId, scopedQuery, files, base, refresh === true);
      const capped = capLists(report, IMPACT_LIST_KEYS, limit ?? DEFAULT_LIST_LIMIT);
      return envelopeResult(capped.data, {
        repository: repoId,
        revision: report.revision,
        truncated: capped.truncated,
        unverifiedNotes: report.unverifiedNotes,
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerCycleTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_dependency_cycles", {
    description: "Detect circular dependencies in the feature graph using Tarjan's strongly connected components algorithm.",
    inputSchema: {
      repoId: z.string().min(1),
      query: z.string().min(1).optional().describe("Feature query scoping the graph; defaults to 'routes' (full app)."),
      refresh: z.boolean().optional().describe("Force a fresh graph build instead of using the cache."),
    },
    annotations: RO,
  }, async ({ repoId, query, refresh }) => {
    try {
      const report = await repoService.analyzeCycles(repoId, query, refresh);
      return envelopeResult(report, { repository: repoId, revision: null });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerSolidAuditTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_solid_audit", {
    description: "Audit SOLID principle violations derived from the graph (SRP implemented): classes with multiple responsibility clusters, suspicious names, too many methods. Use principles to filter by SOLID letter; implementedPrinciples reports what RFE can currently detect.",
    inputSchema: {
      repoId: z.string().min(1),
      query: z.string().min(1).optional().describe("Feature query scoping the graph; defaults to 'routes' (full app)."),
      principles: z.array(z.enum(["S", "O", "L", "I", "D"])).optional()
        .describe("Filter findings to these SOLID principles (only S/SRP is currently implemented)."),
      refresh: z.boolean().optional().describe("Force a fresh graph build instead of using the cache."),
    },
    annotations: RO,
  }, async ({ repoId, query, principles, refresh }) => {
    try {
      const report = await repoService.analyzeSolidAudit(repoId, query, refresh, principles);
      return envelopeResult(report, { repository: repoId, revision: null });
    } catch (err) {
      return errorResult(err);
    }
  });
}

const DESIGN_PATTERN_NAMES = [
  "service_object", "form_object", "query_object", "value_object", "repository",
  "poro", "strategy", "observer", "decorator", "factory",
] as const;

function registerDesignPatternsTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_design_patterns", {
    description: "Detect design patterns (service object, form object, query object, value object, repository, PORO, strategy, observer, decorator, factory) with confidence and multi-signal evidence. Single-signal naming matches are hidden unless includeUndocumented is true.",
    inputSchema: {
      repoId: z.string().min(1),
      query: z.string().min(1).optional().describe("Feature query scoping the graph; defaults to 'routes' (full app)."),
      pattern: z.enum(DESIGN_PATTERN_NAMES).optional().describe("Filter to a specific pattern name."),
      includeUndocumented: z.boolean().optional().describe("Include low-confidence matches backed by only one naming/path signal."),
      refresh: z.boolean().optional().describe("Force a fresh graph build instead of using the cache."),
    },
    annotations: RO,
  }, async ({ repoId, query, pattern, includeUndocumented, refresh }) => {
    try {
      const report = await repoService.detectDesignPatterns(repoId, query, refresh, {
        ...(pattern ? { pattern } : {}),
        ...(includeUndocumented !== undefined ? { includeUndocumented } : {}),
      });
      return envelopeResult(report, { repository: repoId, revision: null });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerDeadCodeTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_dead_code", {
    description: "Detect potentially unused methods, unreferenced classes, orphaned tests, and unrouted controllers from the feature graph.",
    inputSchema: {
      repoId: z.string().min(1),
      query: z.string().min(1).optional().describe("Feature query scoping the graph; defaults to 'routes' (full app)."),
      refresh: z.boolean().optional().describe("Force a fresh graph build instead of using the cache."),
    },
    annotations: RO,
  }, async ({ repoId, query, refresh }) => {
    try {
      const report = await repoService.analyzeDeadCode(repoId, query, refresh);
      return envelopeResult(report, { repository: repoId, revision: null });
    } catch (err) {
      return errorResult(err);
    }
  });
}

const COMPLEXITY_THRESHOLDS = z.object({
  maxMethodLines: z.number().int().positive().optional(),
  maxClassLines: z.number().int().positive().optional(),
  maxCyclomatic: z.number().int().positive().optional(),
  maxParameters: z.number().int().positive().optional(),
  maxNesting: z.number().int().positive().optional(),
});

type ThresholdOverrides = { [K in keyof ComplexityThresholds]?: number | undefined };
const THRESHOLD_KEYS: Array<keyof ComplexityThresholds> = [
  "maxMethodLines", "maxClassLines", "maxCyclomatic", "maxParameters", "maxNesting",
];

function mergeComplexityThresholds(
  base: ThresholdOverrides | undefined,
  top: ThresholdOverrides,
): Partial<ComplexityThresholds> {
  const merged: Partial<ComplexityThresholds> = {};
  for (const key of THRESHOLD_KEYS) {
    const value = top[key] ?? base?.[key];
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}

function registerComplexityTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_complexity_report", {
    description: "Report complexity hotspots: methods over 30 lines, cyclomatic > 10, params > 4, nesting > 3, classes over 300 lines. Sortable by metric.",
    inputSchema: {
      repoId: z.string().min(1),
      thresholds: COMPLEXITY_THRESHOLDS.optional().describe("Optional threshold overrides."),
      sortBy: z.enum(["cyclomatic", "lines", "parameters", "nesting"]).optional().describe("Hotspot sort metric (default cyclomatic)."),
      maxMethodLines: z.number().int().positive().optional(),
      maxClassLines: z.number().int().positive().optional(),
      maxCyclomatic: z.number().int().positive().optional(),
      maxParameters: z.number().int().positive().optional(),
      maxNesting: z.number().int().positive().optional(),
    },
    annotations: RO,
  }, async ({ repoId, thresholds, sortBy, maxMethodLines, maxClassLines, maxCyclomatic, maxParameters, maxNesting }) => {
    try {
      const merged = mergeComplexityThresholds(thresholds, {
        maxMethodLines, maxClassLines, maxCyclomatic, maxParameters, maxNesting,
      });
      const report = await repoService.analyzeComplexity(repoId, Object.keys(merged).length > 0 ? merged : undefined, sortBy);
      return envelopeResult(report, { repository: repoId, revision: null });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function gateScopeNotes(report: QualityGateReport): string[] {
  const notes: string[] = [];
  if (report.scope) {
    const kind = report.scope.mode === "changed" ? "Git-changed" : "explicitly listed";
    notes.push(`Quality gate was scoped to ${report.scope.files.length} ${kind} file(s); violations in other files are not reported.`);
  }
  if (report.baseline) {
    notes.push(`${report.baseline.suppressed} baseline violation(s) were suppressed; only new findings are reported.`);
    if (report.baseline.ratchet) {
      notes.push(`${report.baseline.stale ?? 0} stale baseline entrie(s) no longer match a finding${report.baseline.stale && report.baseline.stale > 0 ? "; regenerate the baseline to ratchet it down" : ""}.`);
    }
  }
  return notes;
}

const QUALITY_GATE_INPUT_SCHEMA = {
  repoId: z.string().min(1),
  query: z.string().min(1).optional().describe("Feature query scoping the graph; defaults to 'routes' (full app)."),
  refresh: z.boolean().optional().describe("Force a fresh graph build instead of using the cache."),
  configPath: z.string().min(1).optional().describe("Path to an RFE config file relative to the repository root."),
  changedOnly: z.boolean().optional().describe("Scope violations to files changed in Git (working tree, staged, untracked) against base (default HEAD)."),
  base: z.string().min(1).optional().describe("Git ref used with changedOnly; defaults to HEAD."),
  changedFiles: z.array(z.string().min(1)).optional().describe("Explicit repository-relative changed files to scope the gate to; overrides changedOnly."),
  baselinePath: z.string().min(1).optional().describe("Repository-relative path to a baseline JSON file whose known violations are suppressed."),
  ratchet: z.boolean().optional().describe("Ratchet mode: fail on any finding outside the baseline and report stale baseline entries."),
};

function registerQualityGateTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_quality_gate", {
    description: "Run all quality checks (complexity, dead code, cycles, SOLID, coupling) and return pass/fail with violations. Reads .rfe.yml config if present. Optional scope limits findings to changed files and suppresses baseline findings.",
    inputSchema: QUALITY_GATE_INPUT_SCHEMA,
    annotations: RO,
  }, async ({ repoId, query, refresh, configPath, changedOnly, base, changedFiles, baselinePath, ratchet }) => {
    try {
      if (baselinePath !== undefined && !isRepositoryRelativePath(baselinePath)) {
        throw new Error("baselinePath must be a repository-relative path without '..'");
      }
      if (base !== undefined && changedOnly !== true) {
        throw new Error("base requires changedOnly to be true");
      }
      const scope: QualityGateScopeOptions = {
        ...(changedOnly ? { changed: true } : {}),
        ...(base ? { base } : {}),
        ...(changedFiles ? { files: changedFiles } : {}),
        ...(baselinePath ? { baselinePath } : {}),
        ...(ratchet ? { ratchet: true } : {}),
      };
      const report = await repoService.runQualityGateScoped(repoId, {
        ...(query ? { query } : {}),
        ...(refresh !== undefined ? { refresh } : {}),
        ...(configPath ? { configPath } : {}),
        ...(Object.keys(scope).length > 0 ? { scope } : {}),
      });
      return envelopeResult(report, { repository: repoId, revision: null, unverifiedNotes: gateScopeNotes(report) });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerTestQualityTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_test_quality", {
    description: "Analyze test quality: test-to-code ratio, assertion density, untested sources, test smells. Optional focus narrows the report by test/source path or symbol name.",
    inputSchema: {
      repoId: z.string().min(1),
      query: z.string().min(1).optional().describe("Feature query scoping the graph; defaults to 'routes' (full app)."),
      focus: z.string().min(1).optional().describe("Path, file name, or symbol name to focus test metrics and coverage on."),
      refresh: z.boolean().optional().describe("Force a fresh graph build instead of using the cache."),
    },
    annotations: RO,
  }, async ({ repoId, query, focus, refresh }) => {
    try {
      const report = await repoService.analyzeTestQuality(repoId, query, refresh, focus);
      return envelopeResult(report, { repository: repoId, revision: null });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function rubyCriticEvidence(analysis: RubyCriticAnalysis): GraphEvidence[] {
  if (analysis.status !== "ok") return [];
  return [{
    provider: "rubycritic",
    kind: "static_analysis",
    description: `RubyCritic ${analysis.version} analyzed revision ${analysis.analyzedRevision}: score ${analysis.score} (${analysis.rating}), ${analysis.files.length} file(s), ${analysis.smells.length} smell(s).`,
  }];
}

function rubyCriticNotes(analysis: RubyCriticAnalysis): string[] {
  if (analysis.status === "ok") return revisionNotes(analysis.analyzedRevision);
  return revisionNotes(analysis.analyzedRevision, [
    `RubyCritic analysis ${analysis.status}: ${analysis.reason}`,
  ]);
}

function registerRubyCriticTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_rubycritic_report", {
    description: "Run RubyCritic independently of the quality gate and return normalized ratings, smells, duplication, complexity, churn, and source locations as versioned evidence.",
    inputSchema: {
      repoId: z.string().min(1),
      configPath: z.string().min(1).optional().describe("Path to an RFE config file relative to the repository root."),
    },
    annotations: RO,
  }, async ({ repoId, configPath }) => {
    try {
      const analysis = await repoService.analyzeRubyCritic(repoId, configPath);
      return envelopeResult(analysis, {
        repository: repoId,
        revision: analysis.analyzedRevision,
        providers: analysis.status === "ok" ? ["rubycritic"] : [],
        evidence: rubyCriticEvidence(analysis),
        unverifiedNotes: rubyCriticNotes(analysis),
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

const EXTERNAL_QUALITY_PROVIDERS: ReadonlyArray<{
  key: "rubocop" | "brakeman" | "bundlerAudit";
  tool: ExternalToolReport["tool"];
  label: string;
}> = [
  { key: "rubocop", tool: "rubocop", label: "RuboCop" },
  { key: "brakeman", tool: "brakeman", label: "Brakeman" },
  { key: "bundlerAudit", tool: "bundler-audit", label: "bundler-audit" },
];

function externalQualityRevision(report: ExternalQualityReport): string {
  return report.rubocop.analyzedRevision
    || report.brakeman.analyzedRevision
    || report.bundlerAudit.analyzedRevision;
}

function externalQualityEvidence(report: ExternalQualityReport): GraphEvidence[] {
  return EXTERNAL_QUALITY_PROVIDERS
    .map(({ key, label }) => ({ label, toolReport: report[key] }))
    .filter(({ toolReport }) => toolReport.status === "ok")
    .map(({ label, toolReport }) => ({
      provider: toolReport.tool,
      kind: "static_analysis" as const,
      description: `${label} ${toolReport.version ?? "unknown version"} analyzed revision ${toolReport.analyzedRevision}: ${toolReport.summary.total} finding(s) (${toolReport.summary.errors} error(s), ${toolReport.summary.warnings} warning(s)).`,
    }));
}

function externalQualityNotes(report: ExternalQualityReport): string[] {
  return EXTERNAL_QUALITY_PROVIDERS
    .map(({ key, label }) => ({ label, toolReport: report[key] }))
    .filter(({ toolReport }) => toolReport.status !== "ok")
    .map(({ label, toolReport }) =>
      `${label} analysis ${toolReport.status}: ${toolReport.reason ?? "no reason reported"}`);
}

function registerExternalQualityTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_external_quality_report", {
    description: "Run optional RuboCop, Brakeman, and bundler-audit providers independently of the quality gate and return normalized findings, statuses, versions, and diagnostics as versioned evidence.",
    inputSchema: {
      repoId: z.string().min(1),
      configPath: z.string().min(1).optional().describe("Path to an RFE config file relative to the repository root."),
    },
    annotations: RO,
  }, async ({ repoId, configPath }) => {
    try {
      const report = await repoService.analyzeExternalQuality(repoId, configPath);
      const revision = externalQualityRevision(report);
      return envelopeResult(report, {
        repository: repoId,
        revision,
        providers: EXTERNAL_QUALITY_PROVIDERS
          .filter(({ key }) => report[key].status === "ok")
          .map(({ tool }) => tool),
        evidence: externalQualityEvidence(report),
        unverifiedNotes: revisionNotes(revision, externalQualityNotes(report)),
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

const RAILS_CHECKS_PROVIDERS: ReadonlyArray<{ key: keyof RailsChecksReport; label: string; tool: string }> = [
  { key: "tests", label: "Tests", tool: "tests" },
  { key: "coverage", label: "Coverage", tool: "coverage" },
  { key: "zeitwerk", label: "Zeitwerk", tool: "zeitwerk" },
  { key: "migrations", label: "Migrations", tool: "migrations" },
  { key: "packwerk", label: "Packwerk", tool: "packwerk" },
];

function railsChecksRevision(report: RailsChecksReport): string {
  return report.tests.analyzedRevision
    || report.coverage.analyzedRevision
    || report.zeitwerk.analyzedRevision
    || report.migrations.analyzedRevision
    || report.packwerk.analyzedRevision;
}

function railsChecksEvidence(report: RailsChecksReport): GraphEvidence[] {
  return RAILS_CHECKS_PROVIDERS
    .map(({ key, label }) => ({ label, checkReport: report[key] }))
    .filter(({ checkReport }) => checkReport.status === "ok")
    .map(({ label, checkReport }) => ({
      provider: checkReport.check,
      kind: "runtime_observation" as const,
      description: `${label} check analyzed revision ${checkReport.analyzedRevision}: ${checkReport.summary.total} finding(s) (${checkReport.summary.errors} error(s), ${checkReport.summary.warnings} warning(s)).`,
    }));
}

function railsChecksNotes(report: RailsChecksReport): string[] {
  return RAILS_CHECKS_PROVIDERS
    .map(({ key, label }) => ({ label, checkReport: report[key] }))
    .filter(({ checkReport }) => checkReport.status !== "ok")
    .map(({ label, checkReport }) =>
      `${label} check ${checkReport.status}: ${checkReport.reason ?? "no reason reported"}`);
}

function registerRailsChecksTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_rails_checks_report", {
    description: "Run optional RSpec/Minitest, SimpleCov coverage, Zeitwerk, migration and Packwerk checks independently of the quality gate and return normalized findings, statuses, versions and diagnostics as versioned evidence.",
    inputSchema: {
      repoId: z.string().min(1),
      configPath: z.string().min(1).optional().describe("Path to an RFE config file relative to the repository root."),
    },
    annotations: RO,
  }, async ({ repoId, configPath }) => {
    try {
      const report = await repoService.analyzeRailsChecks(repoId, configPath);
      const revision = railsChecksRevision(report);
      return envelopeResult(report, {
        repository: repoId,
        revision,
        providers: RAILS_CHECKS_PROVIDERS
          .filter(({ key }) => report[key].status === "ok")
          .map(({ tool }) => tool),
        evidence: railsChecksEvidence(report),
        unverifiedNotes: revisionNotes(revision, railsChecksNotes(report)),
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerRefreshTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_refresh_graph", {
    description: "Refresh repository Git SHA/dirty fingerprint and invalidate stale graph cache entries. Writes only the RFE cache, never repository files.",
    inputSchema: { repoId: z.string().min(1) },
    // Not read-only: it writes RFE's cache, so the annotation must not claim otherwise.
    annotations: { readOnlyHint: false, idempotentHint: true },
  }, async ({ repoId }) => {
    try {
      const updated = await repoService.reindexRepo(repoId);
      return envelopeResult({ status: "refreshed", repoId: updated.id, branch: updated.branch }, {
        repository: repoId,
        revision: updated.revision,
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

/** Register the bounded RFE tools. Repository source is never written; the cache may be. */
export function registerRfeTools(server: McpServer, repoService: RepoService, uiBaseUrl: string, health: HealthOptions): void {
  registerListAndSearch(server, repoService);
  registerFeatureGraphTool(server, repoService, uiBaseUrl);
  registerSymbolTool(server, repoService);
  registerSourceTool(server, repoService);
  registerPathTool(server, repoService);
  registerImpactTool(server, repoService);
  registerExplainTool(server, repoService);
  registerChangedImpactTool(server, repoService);
  registerComplexityTool(server, repoService);
  registerDeadCodeTool(server, repoService);
  registerCycleTool(server, repoService);
  registerSolidAuditTool(server, repoService);
  registerQualityGateTool(server, repoService);
  registerRubyCriticTool(server, repoService);
  registerExternalQualityTool(server, repoService);
  registerRailsChecksTool(server, repoService);
  registerDesignPatternsTool(server, repoService);
  registerTestQualityTool(server, repoService);
  registerRefreshTool(server, repoService);
  registerSystemTools(server, repoService, health);
}
