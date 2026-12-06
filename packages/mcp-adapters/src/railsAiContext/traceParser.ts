import type {
  EdgeKind,
  FeatureGraph,
  GraphEdge,
  GraphNode,
  NodeKind,
} from "@rails-flow-explorer/graph-core";
import { RAILS_AI_CONTEXT_PROVIDER, makeRailsEdge } from "./edgeFactory.js";
import { nodeIdentityFromPath, splitMarkdownSections } from "./naming.js";
import type { ParseContext } from "./parser.js";

function dedupeItems<T extends { id: string }>(items: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of items) {
    if (!map.has(item.id)) map.set(item.id, item);
  }
  return [...map.values()];
}

function baseGraph(ctx: ParseContext, nodes: GraphNode[], edges: GraphEdge[]): FeatureGraph {
  return {
    repository: ctx.repository,
    revision: ctx.revision,
    query: ctx.query,
    nodes: dedupeItems(nodes),
    edges: dedupeItems(edges),
    generatedAt: new Date().toISOString(),
    providers: [RAILS_AI_CONTEXT_PROVIDER],
  };
}

/** Parse rails_dependency_graph Mermaid output into model association nodes and edges. */
export function parseDependencyGraphOutput(markdown: string, ctx: ParseContext): FeatureGraph {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const edgeRe = /^\s*([A-Z]\w*(?:::[A-Z]\w*)*)\s*-->\|(belongs_to|has_many|has_one)\|\s*([A-Z]\w*(?:::[A-Z]\w*)*)/gm;
  let match: RegExpExecArray | null;

  while ((match = edgeRe.exec(markdown)) !== null) {
    const [, sourceModel, assoc, targetModel] = match;
    if (!sourceModel || !assoc || !targetModel) continue;
    const kind = assoc as EdgeKind;
    for (const modelName of [sourceModel, targetModel]) {
      nodes.push({
        id: `model:${modelName}`,
        kind: "model",
        label: modelName,
        metadata: {},
        evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "rails_metadata", description: `Model ${modelName}` }],
      });
    }
    edges.push(
      makeRailsEdge({
        source: `model:${sourceModel}`,
        target: `model:${targetModel}`,
        kind,
        confidence: "explicit",
        description: `${sourceModel} ${assoc} ${targetModel}`,
      })
    );
  }
  return baseGraph(ctx, nodes, edges);
}

function makeTargetIdentity(symbolName: string): {
  id: string;
  kind: NodeKind;
  label: string;
  file?: string;
} {
  if (symbolName.endsWith("Job")) return { id: `job:${symbolName}`, kind: "job", label: symbolName };
  if (symbolName.endsWith("Controller")) return { id: `controller:${symbolName}`, kind: "controller", label: symbolName };
  return { id: `service:${symbolName}`, kind: "service", label: symbolName };
}

function extractTraceSubject(
  markdown: string,
  fallbackSymbol: string
): { id: string; kind: NodeKind; label: string; file?: string } {
  const normalized = fallbackSymbol.toLowerCase();
  for (const match of markdown.matchAll(/^###\s+(app\/[^\s(]+)/gm)) {
    const filePath = match[1]!;
    const identity = nodeIdentityFromPath(filePath);
    if (identity.label.toLowerCase().endsWith(normalized)) {
      return { ...identity, file: filePath };
    }
  }
  return makeTargetIdentity(fallbackSymbol);
}

function collectTraceCallers(
  calledFrom: string,
  target: { id: string; label: string; file?: string },
  nodes: GraphNode[],
  edges: GraphEdge[]
): void {
  for (const match of calledFrom.matchAll(/^###\s+([^\s(]+)/gm)) {
    const filePath = match[1]!;
    if (filePath === target.file || filePath === "db/seeds.rb") continue;
    const caller = nodeIdentityFromPath(filePath);
    nodes.push({
      ...caller,
      file: filePath,
      metadata: {},
      evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "static_analysis", file: filePath, description: `Calls ${target.label}` }],
    });
    edges.push(makeRailsEdge({ source: caller.id, target: target.id, kind: "calls", confidence: "inferred", description: `${caller.label} calls ${target.label}` }));
  }
}

function collectTraceTests(
  testedBy: string,
  target: { id: string; label: string },
  nodes: GraphNode[],
  edges: GraphEdge[]
): void {
  for (const match of testedBy.matchAll(/^-\s*`([^`]+)`/gm)) {
    const file = match[1]!;
    const testId = `test:${file}`;
    nodes.push({
      id: testId,
      kind: "test",
      label: file,
      file,
      metadata: {},
      evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "source_reference", file, description: `Tests ${target.label}` }],
    });
    edges.push(makeRailsEdge({ source: target.id, target: testId, kind: "tested_by", confidence: "inferred", description: `${target.label} tested by ${file}` }));
  }
}

/** Parse rails_search_code (match_type: trace) output into caller and test edges. */
export function parseTraceOutput(markdown: string, symbolName: string, ctx: ParseContext): FeatureGraph {
  const sections = splitMarkdownSections(markdown);
  const target = extractTraceSubject(markdown, symbolName);
  // No source file matched the query, so the trace has no subject to attach callers to. Creating a
  // node from the query text would present a name as a project symbol, so nothing is emitted.
  if (!target.file) return baseGraph(ctx, [], []);
  const nodes: GraphNode[] = [
    {
      id: target.id,
      kind: target.kind,
      label: target.label,
      ...(target.file ? { file: target.file } : {}),
      metadata: {},
      evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "static_analysis", description: `Traced ${target.label}` }],
    },
  ];
  const edges: GraphEdge[] = [];
  collectTraceCallers(sections.get("Called from") ?? "", target, nodes, edges);
  collectTraceTests(sections.get("Tested by") ?? "", target, nodes, edges);
  return baseGraph(ctx, nodes, edges);
}

const CLASS_REFERENCE = /^[A-Z][A-Za-z0-9_]*(?:::[A-Z][A-Za-z0-9_]*)*$/;

/**
 * Class names from a job's "Calls:" line. "Billing::Sweep.call, User.find" yields ["Billing::Sweep"]:
 * a `.call` or `.new` suffix names the class, and any other method call is not a service.
 */
function classReferences(calls: string): string[] {
  const names = calls.split(",").map((c) => c.trim().replace(/\.(call|new)$/, ""));
  return [...new Set(names.filter((n) => CLASS_REFERENCE.test(n)))];
}

/** Parse rails_get_job_pattern output into job nodes and service call edges. */
export function parseJobPatternOutput(markdown: string, ctx: ParseContext): FeatureGraph {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  for (const [title, body] of splitMarkdownSections(markdown).entries()) {
    if (title === "Recurring Tasks") continue;
    const file = /\*\*File:\*\*\s*`([^`]+)`/.exec(body)?.[1];
    if (!file) continue;
    const jobId = `job:${title}`;
    nodes.push({ id: jobId, kind: "job", label: title, file, metadata: {}, evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "rails_metadata", file, description: `Job ${title}` }] });
    const calls = /\*\*Calls:\*\*\s*(.+)/.exec(body)?.[1];
    if (!calls) continue;
    for (const serviceName of classReferences(calls)) {
      const serviceId = `service:${serviceName}`;
      nodes.push({ id: serviceId, kind: "service", label: serviceName, metadata: {}, evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "static_analysis", description: `Called by ${title}` }] });
      edges.push(makeRailsEdge({ source: jobId, target: serviceId, kind: "calls", confidence: "inferred", description: `${title} calls ${serviceName}` }));
    }
  }
  return baseGraph(ctx, nodes, edges);
}
