import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { RepoService } from "@rails-flow-explorer/core-services";
import { isDirtyRevision, readRepositorySource } from "@rails-flow-explorer/core-services";
import { ExplorerModeSchema } from "@rails-flow-explorer/graph-core";
import { z } from "zod";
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
  filterAndBoundGraph,
  nodesWithinDepth,
  rankSearchMatches,
  findSymbolNode,
} from "./toolHelpers.js";

const RO = { readOnlyHint: true } as const;
const LIMIT = z.number().int().positive().max(250).optional();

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
      return { ...r, revision: f?.currentRevision ?? r.revision, dirty: f?.dirty ?? isDirtyRevision(r.revision), stale: f?.stale ?? false };
    });
    return envelopeResult({ repos });
  });

  server.registerTool("rfe_search_feature", {
    description: "Find relevant Rails entrypoints and matching symbols for a feature query.",
    inputSchema: { repoId: z.string().min(1), query: z.string().min(1), limit: z.number().int().positive().max(50).optional() },
    annotations: RO,
  }, async ({ repoId, query, limit }) => {
    try {
      const explored = await repoService.exploreGraph({ repoId, query, mode: "feature_flow" });
      const scored = rankSearchMatches(explored.graph.nodes, query);
      const matches = scored.slice(0, limit ?? 20);
      return envelopeResult({ matches }, {
        repository: repoId,
        revision: explored.graph.revision,
        providers: explored.graph.providers,
        truncated: scored.length > matches.length,
        unverifiedNotes: revisionNotes(explored.graph.revision, explored.graph.notes),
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
      focus: z.string().optional(), kinds: z.array(z.string()).optional(), confidences: z.array(z.string()).optional(),
      includeEvidence: z.boolean().optional(), maxDepth: z.number().int().positive().max(10).optional(),
    },
    annotations: RO,
  }, async ({ repoId, query, mode, focus, kinds, confidences, includeEvidence, maxDepth }) => {
    try {
      const res = await repoService.exploreGraph({ repoId, query, mode, ...(focus ? { focusNodeId: focus } : {}) });
      const bounded = filterAndBoundGraph(res.graph, {
        ...(kinds ? { kinds } : {}), ...(confidences ? { confidences } : {}),
        ...(includeEvidence !== undefined ? { includeEvidence } : {}),
        ...(focus && maxDepth ? { nodeIds: nodesWithinDepth(res.graph, focus, maxDepth) } : {}),
      });
      const uiUrl = buildUiUrl(uiBaseUrl, { repoId, query, mode, ...(focus ? { focus } : {}) });
      return envelopeResult({ cached: res.cached, uiUrl, graph: bounded.graph }, {
        repository: repoId,
        revision: res.graph.revision,
        providers: res.graph.providers,
        truncated: bounded.truncated,
        unverifiedNotes: revisionNotes(res.graph.revision, res.graph.notes),
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerSymbolTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_get_symbol", {
    description: "Inspect a single symbol node along with incoming/outgoing relationships and evidence.",
    inputSchema: { repoId: z.string().min(1), query: z.string().min(1), symbol: z.string().min(1), limit: LIMIT },
    annotations: RO,
  }, async ({ repoId, query, symbol, limit }) => {
    try {
      const { graph } = await repoService.exploreGraph({ repoId, query, mode: "feature_flow" });
      const node = findSymbolNode(graph.nodes, symbol);
      if (!node) return errorResult(new Error(`Symbol not found: ${symbol}`));
      const incoming = graph.edges.filter((e) => e.target === node.id);
      const outgoing = graph.edges.filter((e) => e.source === node.id);
      const capped = capLists({ node, incoming, outgoing }, ["incoming", "outgoing"], limit ?? DEFAULT_LIST_LIMIT);
      return envelopeResult(capped.data, {
        repository: repoId,
        revision: graph.revision,
        providers: graph.providers,
        truncated: capped.truncated,
        unverifiedNotes: revisionNotes(graph.revision, graph.notes),
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerSourceTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_get_source", {
    description: "Read a bounded, secret-checked source range with line numbers from a registered Rails repository.",
    inputSchema: {
      repoId: z.string().min(1), file: z.string().min(1),
      startLine: z.number().int().positive().optional(), endLine: z.number().int().positive().optional(),
    },
    annotations: RO,
  }, async ({ repoId, file, startLine, endLine }) => {
    try {
      const repo = repoService.getRepo(repoId);
      if (!repo) return errorResult(new Error(`Unknown repository id: ${repoId}`));
      const slice = await readRepositorySource(repo.path, file, startLine, endLine);
      return envelopeResult(slice, { repository: repo.id, revision: repo.revision });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerPathTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_find_path", {
    description: "Find shortest directed relationship path between two symbols.",
    inputSchema: { repoId: z.string().min(1), query: z.string().min(1), sourceId: z.string().min(1), targetId: z.string().min(1) },
    annotations: RO,
  }, async ({ repoId, query, sourceId, targetId }) => {
    try {
      const found = await repoService.findPath(repoId, query, sourceId, targetId);
      return envelopeResult({ path: found.path }, { repository: repoId, revision: found.revision });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerImpactTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_impact_analysis", {
    description: "Analyze separated invocation callers, data/schema links, and related tests for a symbol.",
    inputSchema: { repoId: z.string().min(1), query: z.string().min(1), focusNodeId: z.string().min(1), limit: LIMIT },
    annotations: RO,
  }, async ({ repoId, query, focusNodeId, limit }) => {
    try {
      const res = await repoService.exploreGraph({ repoId, query, mode: "impact_analysis", focusNodeId });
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
      return envelopeResult(capped.data, {
        repository: repoId,
        revision: res.graph.revision,
        providers: res.graph.providers,
        truncated: capped.truncated,
        unverifiedNotes: revisionNotes(res.graph.revision, res.graph.notes),
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerExplainTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_explain_edge", {
    description: "Explain why two symbols are connected using stored confidence and provider evidence.",
    inputSchema: { repoId: z.string().min(1), query: z.string().min(1), edgeId: z.string().min(1) },
    annotations: RO,
  }, async ({ repoId, query, edgeId }) => {
    try {
      const { graph } = await repoService.exploreGraph({ repoId, query, mode: "feature_flow" });
      const edge = graph.edges.find((e) => e.id === edgeId);
      if (!edge) return errorResult(new Error(`Edge not found: ${edgeId}`));
      return envelopeResult({ edge }, {
        repository: repoId,
        revision: graph.revision,
        providers: graph.providers,
        evidence: edge.evidence,
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

const BASE_REF = z.string().min(1).optional().describe("Git ref to diff against when files is empty (default HEAD); origin/main covers committed work");

function registerChangedImpactTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_get_changed_impact", {
    description: "Compute blast radius for git-diffed or explicitly provided changed files.",
    inputSchema: { repoId: z.string().min(1), query: z.string().min(1), files: z.array(z.string()).optional(), base: BASE_REF, limit: LIMIT },
    annotations: RO,
  }, async ({ repoId, query, files, base, limit }) => {
    try {
      const report = await repoService.analyzeChangedImpact(repoId, query, files, base);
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
  registerRefreshTool(server, repoService);
  registerSystemTools(server, repoService, health);
}
