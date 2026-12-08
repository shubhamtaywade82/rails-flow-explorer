import { mergeFeatureGraphs, type FeatureGraph } from "@rails-flow-explorer/graph-core";
import { connectStdioMcp, type McpCaller } from "../mcpClient.js";
import {
  parseAnalyzeFeatureOutput,
  parseDependencyGraphOutput,
  parseJobPatternOutput,
  parseTraceOutput,
} from "./parser.js";

export interface QueryOptions {
  repository: string;
  revision: string;
  query: string;
  caller?: McpCaller;
  /** Per connect and per tool call timeout in milliseconds; the adapter default when omitted. */
  timeoutMs?: number;
}

/**
 * The dependency and job tools describe the whole application, not the feature. Keep an edge only
 * when it touches a node of the feature analysis, and keep only the nodes those edges reach.
 */
function restrictToFeature(graph: FeatureGraph, featureIds: ReadonlySet<string>): FeatureGraph {
  const edges = graph.edges.filter((e) => featureIds.has(e.source) || featureIds.has(e.target));
  const reached = new Set(edges.flatMap((e) => [e.source, e.target]));
  return { ...graph, nodes: graph.nodes.filter((n) => reached.has(n.id)), edges };
}

/**
 * rails_analyze_feature resolves `Live::ExitEngine` to unrelated services and never finds the class itself,
 * while its last segment `ExitEngine` does. Same-named classes in other namespaces join the graph; their own
 * ids keep them apart.
 */
export function featureTerm(query: string): string {
  return query.split("::").filter(Boolean).pop() ?? query;
}

/** Query rails-ai-context over MCP stdio and return a merged normalized FeatureGraph. */
export async function exploreRailsFeature(options: QueryOptions): Promise<FeatureGraph> {
  const ownCaller = options.caller
    ? null
    : await connectStdioMcp(
        "rails-ai-context",
        ["serve", `--app-path=${options.repository}`],
        options.repository,
        options.timeoutMs
      );
  const caller = options.caller ?? ownCaller!;
  const ctx = {
    repository: options.repository,
    revision: options.revision,
    query: options.query,
  };

  try {
    const featureMd = await caller.callTool("rails_analyze_feature", { feature: featureTerm(options.query) });
    const secondary = await Promise.allSettled([
      caller.callTool("rails_dependency_graph", {}),
      caller.callTool("rails_get_job_pattern", { detail: "full" }),
      caller.callTool("rails_search_code", { pattern: options.query, match_type: "trace" }),
    ]);

    const feature = parseAnalyzeFeatureOutput(featureMd, ctx);
    const featureIds = new Set(feature.nodes.map((n) => n.id));
    const graphs: FeatureGraph[] = [feature];
    const [depsRes, jobsRes, traceRes] = secondary;
    if (depsRes?.status === "fulfilled") graphs.push(restrictToFeature(parseDependencyGraphOutput(depsRes.value, ctx), featureIds));
    if (jobsRes?.status === "fulfilled") graphs.push(restrictToFeature(parseJobPatternOutput(jobsRes.value, ctx), featureIds));
    if (traceRes?.status === "fulfilled") graphs.push(parseTraceOutput(traceRes.value, options.query, ctx));
    return mergeFeatureGraphs(graphs);
  } finally {
    if (ownCaller) await ownCaller.close();
  }
}
