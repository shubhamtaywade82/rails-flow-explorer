import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { RepoService } from "@rails-flow-explorer/core-services";
import { readRepositorySource } from "@rails-flow-explorer/core-services";
import { ExplorerModeSchema } from "@rails-flow-explorer/graph-core";
import { z } from "zod";
import { buildUiUrl, errorResult, filterAndBoundGraph, findSymbolNode, jsonResult } from "./toolHelpers.js";

const RO = { readOnlyHint: true } as const;

function registerListAndSearch(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_list_repositories", {
    description: "List registered Rails repositories and their Git branch/revision state.",
    inputSchema: {},
    annotations: RO,
  }, async () => jsonResult({ repos: repoService.listRepos() }));

  server.registerTool("rfe_search_feature", {
    description: "Find relevant Rails entrypoints and matching symbols for a feature query.",
    inputSchema: { repoId: z.string().min(1), query: z.string().min(1), limit: z.number().int().positive().max(50).optional() },
    annotations: RO,
  }, async ({ repoId, query, limit }) => {
    try {
      const explored = await repoService.exploreGraph({ repoId, query, mode: "feature_flow" });
      const needle = query.toLowerCase();
      const scored = explored.graph.nodes.filter((n) =>
        n.label.toLowerCase().includes(needle) || (n.file ?? "").toLowerCase().includes(needle) || ["route", "controller", "service", "job"].includes(n.kind)
      );
      return jsonResult({ repository: explored.graph.repository, revision: explored.graph.revision, matches: scored.slice(0, limit ?? 20) });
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
  }, async ({ repoId, query, mode, focus, kinds, confidences, includeEvidence }) => {
    try {
      const res = await repoService.exploreGraph({ repoId, query, mode, ...(focus ? { focusNodeId: focus } : {}) });
      const bounded = filterAndBoundGraph(res.graph, {
        ...(kinds ? { kinds } : {}), ...(confidences ? { confidences } : {}),
        ...(includeEvidence !== undefined ? { includeEvidence } : {}),
      });
      const uiUrl = buildUiUrl(uiBaseUrl, { repoId, query, mode, ...(focus ? { focus } : {}) });
      return jsonResult({ cached: res.cached, truncated: bounded.truncated, uiUrl, graph: bounded.graph });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerSymbolTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_get_symbol", {
    description: "Inspect a single symbol node along with incoming/outgoing relationships and evidence.",
    inputSchema: { repoId: z.string().min(1), query: z.string().min(1), symbol: z.string().min(1) },
    annotations: RO,
  }, async ({ repoId, query, symbol }) => {
    try {
      const { graph } = await repoService.exploreGraph({ repoId, query, mode: "feature_flow" });
      const node = findSymbolNode(graph.nodes, symbol);
      if (!node) return errorResult(new Error(`Symbol not found: ${symbol}`));
      return jsonResult({
        repository: graph.repository, revision: graph.revision, node,
        incoming: graph.edges.filter((e) => e.target === node.id),
        outgoing: graph.edges.filter((e) => e.source === node.id),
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
      return jsonResult(await readRepositorySource(repo.path, file, startLine, endLine));
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerPathAndImpact(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_find_path", {
    description: "Find shortest directed relationship path between two symbols.",
    inputSchema: { repoId: z.string().min(1), query: z.string().min(1), sourceId: z.string().min(1), targetId: z.string().min(1) },
    annotations: RO,
  }, async ({ repoId, query, sourceId, targetId }) => {
    try {
      const path = await repoService.findPath(repoId, query, sourceId, targetId);
      return jsonResult({ path });
    } catch (err) {
      return errorResult(err);
    }
  });

  server.registerTool("rfe_impact_analysis", {
    description: "Analyze separated invocation callers, data/schema links, and related tests for a symbol.",
    inputSchema: { repoId: z.string().min(1), query: z.string().min(1), focusNodeId: z.string().min(1) },
    annotations: RO,
  }, async ({ repoId, query, focusNodeId }) => {
    try {
      const res = await repoService.exploreGraph({ repoId, query, mode: "impact_analysis", focusNodeId });
      if (!res.impact) return errorResult(new Error("Missing impact report"));
      return jsonResult({
        repository: res.graph.repository, revision: res.graph.revision,
        focusNodeId: res.impact.focusNodeId, directCallers: res.impact.directCallers,
        transitiveCallers: res.impact.transitiveCallers, dataDependents: res.impact.dataDependents ?? [],
        relatedTests: res.impact.relatedTests,
      });
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerExplainAndChanged(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_explain_edge", {
    description: "Explain why two symbols are connected using stored confidence and provider evidence.",
    inputSchema: { repoId: z.string().min(1), query: z.string().min(1), edgeId: z.string().min(1) },
    annotations: RO,
  }, async ({ repoId, query, edgeId }) => {
    try {
      const { graph } = await repoService.exploreGraph({ repoId, query, mode: "feature_flow" });
      const edge = graph.edges.find((e) => e.id === edgeId);
      if (!edge) return errorResult(new Error(`Edge not found: ${edgeId}`));
      return jsonResult({ edge, confidence: edge.confidence, evidence: edge.evidence });
    } catch (err) {
      return errorResult(err);
    }
  });

  server.registerTool("rfe_get_changed_impact", {
    description: "Compute blast radius for git-diffed or explicitly provided changed files.",
    inputSchema: { repoId: z.string().min(1), query: z.string().min(1), files: z.array(z.string()).optional() },
    annotations: RO,
  }, async ({ repoId, query, files }) => {
    try {
      return jsonResult(await repoService.analyzeChangedImpact(repoId, query, files));
    } catch (err) {
      return errorResult(err);
    }
  });
}

function registerRefreshTool(server: McpServer, repoService: RepoService): void {
  server.registerTool("rfe_refresh_graph", {
    description: "Refresh repository Git SHA/dirty fingerprint and invalidate stale graph cache entries.",
    inputSchema: { repoId: z.string().min(1) },
    annotations: RO,
  }, async ({ repoId }) => {
    try {
      const updated = await repoService.reindexRepo(repoId);
      return jsonResult({ status: "refreshed", repoId: updated.id, branch: updated.branch, revision: updated.revision });
    } catch (err) {
      return errorResult(err);
    }
  });
}

/** Register all 10 bounded read-only RFE tools on the MCP server instance. */
export function registerRfeTools(server: McpServer, repoService: RepoService, uiBaseUrl: string): void {
  registerListAndSearch(server, repoService);
  registerFeatureGraphTool(server, repoService, uiBaseUrl);
  registerSymbolTool(server, repoService);
  registerSourceTool(server, repoService);
  registerPathAndImpact(server, repoService);
  registerExplainAndChanged(server, repoService);
  registerRefreshTool(server, repoService);
}
