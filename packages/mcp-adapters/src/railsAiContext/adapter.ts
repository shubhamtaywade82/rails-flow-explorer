import {
  mergeFeatureGraphs,
  type CapabilityCoverage,
  type FeatureGraph,
} from "@rails-flow-explorer/graph-core";
import { connectStdioMcp, type McpCaller } from "../mcpClient.js";
import {
  parseAnalyzeFeatureOutput,
  parseDependencyGraphOutput,
  parseJobPatternOutput,
  parseTraceOutput,
  reconcileControllerAcronyms,
} from "./parser.js";
import { bootsApplications, NOT_BOOTED_NOTE } from "./boot.js";
import { locateSourceLines, type SourceReader } from "./sourceLines.js";

export interface QueryOptions {
  repository: string;
  revision: string;
  query: string;
  caller?: McpCaller;
  /** Per connect and per tool call timeout in milliseconds; the adapter default when omitted. */
  timeoutMs?: number;
  /** Reads repository files so evidence can carry a line. Without it, no evidence gets a line. */
  readSource?: SourceReader;
}

interface QueryContext {
  repository: string;
  revision: string;
  query: string;
}

type SecondaryAnswers = [
  PromiseSettledResult<string>,
  PromiseSettledResult<string>,
  PromiseSettledResult<string>,
];

/** The graph slice one secondary capability contributes, or null when it did not answer, plus its coverage record. */
interface Slice {
  graph: FeatureGraph | null;
  coverage: CapabilityCoverage;
}

/** The part of an answer kept for the feature, and the edges withdrawn from it. */
interface KeptAnswer {
  graph: FeatureGraph;
  withdrawnEdges: number;
}

const PROVIDER = "rails-ai-context";
/** Fixed reason for a capability that did not answer. The tool's error text never reaches the graph. */
const CALL_FAILED = "tool call failed";

/**
 * The dependency and job tools describe the whole application, not the feature. Keep an edge only
 * when it touches a node of the feature analysis, and keep only the nodes those edges reach. Edges
 * dropped here are withdrawn from this feature and counted in the coverage record.
 */
function restrictToFeature(graph: FeatureGraph, featureIds: ReadonlySet<string>): KeptAnswer {
  const edges = graph.edges.filter((e) => featureIds.has(e.source) || featureIds.has(e.target));
  const reached = new Set(edges.flatMap((e) => [e.source, e.target]));
  return {
    graph: { ...graph, nodes: graph.nodes.filter((n) => reached.has(n.id)), edges },
    withdrawnEdges: graph.edges.length - edges.length,
  };
}

function coverageRecord(
  capability: string,
  answer: { edges: number; withdrawnEdges: number } | null
): CapabilityCoverage {
  if (!answer) {
    return { provider: PROVIDER, capability, status: "unavailable", edges: 0, withdrawnEdges: 0, reason: CALL_FAILED };
  }
  return { provider: PROVIDER, capability, status: "available", edges: answer.edges, withdrawnEdges: answer.withdrawnEdges };
}

function sliceOf(
  capability: string,
  settled: PromiseSettledResult<string>,
  keep: (markdown: string) => KeptAnswer
): Slice {
  if (settled.status !== "fulfilled") return { graph: null, coverage: coverageRecord(capability, null) };
  const kept = keep(settled.value);
  return {
    graph: kept.graph,
    coverage: coverageRecord(capability, { edges: kept.graph.edges.length, withdrawnEdges: kept.withdrawnEdges }),
  };
}

/**
 * rails_analyze_feature resolves `Live::ExitEngine` to unrelated services and never finds the class itself,
 * while its last segment `ExitEngine` does. Same-named classes in other namespaces join the graph; their own
 * ids keep them apart.
 */
export function featureTerm(query: string): string {
  return query.split("::").filter(Boolean).pop() ?? query;
}

/** Merge the feature analysis with each secondary answer, recording what each capability contributed or withdrew. */
function assembleFeature(featureMd: string, secondary: SecondaryAnswers, ctx: QueryContext): FeatureGraph {
  const feature = parseAnalyzeFeatureOutput(featureMd, ctx);
  const featureIds = new Set(feature.nodes.map((n) => n.id));
  const [depsRes, jobsRes, traceRes] = secondary;
  const slices = [
    sliceOf("rails_dependency_graph", depsRes, (md) => restrictToFeature(parseDependencyGraphOutput(md, ctx), featureIds)),
    sliceOf("rails_get_job_pattern", jobsRes, (md) => restrictToFeature(parseJobPatternOutput(md, ctx), featureIds)),
    sliceOf("rails_search_code", traceRes, (md) => ({ graph: parseTraceOutput(md, ctx.query, ctx), withdrawnEdges: 0 })),
  ];
  const graphs = [feature, ...slices.flatMap((s) => (s.graph ? [s.graph] : []))];
  const featureCoverage = coverageRecord("rails_analyze_feature", { edges: feature.edges.length, withdrawnEdges: 0 });
  return reconcileControllerAcronyms({
    ...mergeFeatureGraphs(graphs),
    coverage: [featureCoverage, ...slices.map((s) => s.coverage)],
  });
}

/** Query rails-ai-context over MCP stdio and return a merged normalized FeatureGraph. */
export async function exploreRailsFeature(options: QueryOptions): Promise<FeatureGraph> {
  // A caller handed in was started by someone else, so whether it booted is not ours to say.
  const unbooted = !options.caller && !bootsApplications();
  const ownCaller = options.caller
    ? null
    : await connectStdioMcp(
        "rails-ai-context",
        ["serve", `--app-path=${options.repository}`, ...(unbooted ? ["--no-boot"] : [])],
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
    const assembled = assembleFeature(featureMd, secondary, ctx);
    const graph = unbooted ? { ...assembled, notes: [NOT_BOOTED_NOTE, ...(assembled.notes ?? [])] } : assembled;
    return options.readSource ? locateSourceLines(graph, options.readSource) : graph;
  } finally {
    if (ownCaller) await ownCaller.close();
  }
}
