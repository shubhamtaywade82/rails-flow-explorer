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
}

/** Query rails-ai-context over MCP stdio and return a merged normalized FeatureGraph. */
export async function exploreRailsFeature(options: QueryOptions): Promise<FeatureGraph> {
  const ownCaller = options.caller
    ? null
    : await connectStdioMcp(
        "rails-ai-context",
        ["serve", `--app-path=${options.repository}`],
        options.repository
      );
  const caller = options.caller ?? ownCaller!;
  const ctx = {
    repository: options.repository,
    revision: options.revision,
    query: options.query,
  };

  try {
    const featureMd = await caller.callTool("rails_analyze_feature", { feature: options.query });
    const secondary = await Promise.allSettled([
      caller.callTool("rails_dependency_graph", {}),
      caller.callTool("rails_get_job_pattern", { detail: "full" }),
      caller.callTool("rails_search_code", { pattern: options.query, match_type: "trace" }),
    ]);

    const graphs: FeatureGraph[] = [parseAnalyzeFeatureOutput(featureMd, ctx)];
    const [depsRes, jobsRes, traceRes] = secondary;
    if (depsRes?.status === "fulfilled") graphs.push(parseDependencyGraphOutput(depsRes.value, ctx));
    if (jobsRes?.status === "fulfilled") graphs.push(parseJobPatternOutput(jobsRes.value, ctx));
    if (traceRes?.status === "fulfilled") graphs.push(parseTraceOutput(traceRes.value, options.query, ctx));
    return mergeFeatureGraphs(graphs);
  } finally {
    if (ownCaller) await ownCaller.close();
  }
}
