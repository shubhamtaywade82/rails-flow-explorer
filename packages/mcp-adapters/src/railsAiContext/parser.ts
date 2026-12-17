import type {
  FeatureGraph,
  GraphEdge,
  GraphNode,
} from "@rails-flow-explorer/graph-core";
import { RAILS_AI_CONTEXT_PROVIDER, makeRailsEdge } from "./edgeFactory.js";
import {
  controllerNameFromRoute,
  fileFromClassName,
  nodeIdentityFromPath,
  splitMarkdownSections,
} from "./naming.js";

export interface ParseContext {
  repository: string;
  revision: string;
  query: string;
}

function parseModelsSection(body: string, nodes: GraphNode[], edges: GraphEdge[]): void {
  const blocks = body.split(/^###\s+/m).filter((b) => b.trim().length > 0);
  for (const block of blocks) {
    const name = block.split("\n")[0]?.trim();
    if (!name) continue;
    const table = /\*\*Table:\*\*\s*`([^`]+)`/.exec(block)?.[1];
    const modelId = `model:${name}`;
    const file = fileFromClassName("model", name);
    nodes.push({
      id: modelId,
      kind: "model",
      label: name,
      file,
      metadata: { table },
      evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "rails_metadata", file, description: `Model ${name}` }],
    });
    if (!table) continue;
    const tableId = `table:${table}`;
    nodes.push({
      id: tableId,
      kind: "database_table",
      label: table,
      file: "db/schema.rb",
      metadata: {},
      evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "rails_metadata", description: `Table ${table}` }],
    });
    edges.push(makeRailsEdge({ source: modelId, target: tableId, kind: "depends_on", confidence: "explicit", description: `${name} backed by ${table}` }));
  }
}

function parseControllersSection(body: string, nodes: GraphNode[]): void {
  const blocks = body.split(/^###\s+/m).filter((b) => b.trim().length > 0);
  for (const block of blocks) {
    const name = block.split("\n")[0]?.trim();
    if (!name) continue;
    const actions = /\*\*Actions:\*\*\s*(.+)/.exec(block)?.[1] ?? "";
    const file = fileFromClassName("controller", name);
    nodes.push({
      id: `controller:${name}`,
      kind: "controller",
      label: name,
      file,
      metadata: { actions },
      evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "rails_metadata", file, description: `Controller ${name}` }],
    });
  }
}

function parseRoutesSection(body: string, nodes: GraphNode[], edges: GraphEdge[]): void {
  const routeRe = /^-\s*`([A-Z]+)`\s*`([^`]+)`\s*→\s*([^\s`]+)/gm;
  let match: RegExpExecArray | null;
  while ((match = routeRe.exec(body)) !== null) {
    const [, verb, path, target] = match;
    if (!verb || !path || !target) continue;
    const routeId = `route:${verb}:${path}`;
    const controllerName = controllerNameFromRoute(target);
    const controllerId = `controller:${controllerName}`;
    nodes.push({
      id: controllerId,
      kind: "controller",
      label: controllerName,
      file: fileFromClassName("controller", controllerName),
      metadata: {},
      evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "rails_metadata", file: "config/routes.rb", description: `Route target ${target}` }],
    });
    nodes.push({
      id: routeId,
      kind: "route",
      label: `${verb} ${path}`,
      file: "config/routes.rb",
      metadata: { verb, path, target },
      evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "rails_metadata", file: "config/routes.rb", description: `${verb} ${path}` }],
    });
    edges.push(makeRailsEdge({ source: routeId, target: controllerId, kind: "routes_to", confidence: "explicit", description: `${verb} ${path} -> ${target}` }));
  }
}

function parseServicesSection(body: string, nodes: GraphNode[], edges: GraphEdge[]): void {
  const blocks = body.split(/^-\s*`([^`]+)`/m);
  for (let i = 1; i < blocks.length; i += 2) {
    const file = blocks[i]?.trim();
    const detail = blocks[i + 1] ?? "";
    if (!file) continue;
    const target = nodeIdentityFromPath(file);
    nodes.push({
      ...target,
      file,
      metadata: {},
      evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "static_analysis", file, description: `${target.kind} ${target.label}` }],
    });
    const calledByLine = /Called by:\s*(.+)/.exec(detail)?.[1] ?? "";
    for (const callerMatch of calledByLine.matchAll(/`([^`]+)`/g)) {
      const callerFile = callerMatch[1]!;
      const caller = nodeIdentityFromPath(callerFile);
      nodes.push({
        ...caller,
        file: callerFile,
        metadata: {},
        evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "static_analysis", file: callerFile, description: `Caller ${caller.label}` }],
      });
      edges.push(makeRailsEdge({ source: caller.id, target: target.id, kind: "calls", confidence: "inferred", description: `${caller.label} calls ${target.label}` }));
    }
  }
}

/**
 * The class a test file is named for: its basename without the RSpec or Minitest suffix. A match on
 * the last constant of a label wins; a substring match is only the fallback. Minitest files live under
 * test/ and are named like expenses_controller_test.rb, so the directory is not part of the name.
 */
function findMatchingSubject(testFile: string, nodes: GraphNode[]): GraphNode | undefined {
  const base = (testFile.split("/").pop() ?? testFile)
    .replace(/_(spec|test)\.rb$/, "")
    .replace(/[_\s]/g, "")
    .toLowerCase();
  const subjects = nodes.filter((n) => n.kind !== "test");
  const lastConstant = (label: string): string => (label.split("::").pop() ?? label).replace(/[_\s]/g, "").toLowerCase();
  return (
    subjects.find((n) => lastConstant(n.label) === base) ??
    subjects.find((n) => n.label.replace(/[:_\s]/g, "").toLowerCase().includes(base))
  );
}

function parseTestsSection(body: string, nodes: GraphNode[], edges: GraphEdge[]): void {
  const testRe = /^-\s*`([^`]+)`/gm;
  let match: RegExpExecArray | null;
  while ((match = testRe.exec(body)) !== null) {
    const file = match[1]!;
    const testId = `test:${file}`;
    nodes.push({
      id: testId,
      kind: "test",
      label: file,
      file,
      metadata: {},
      evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "source_reference", file, description: `Test file ${file}` }],
    });
    const target = findMatchingSubject(file, nodes);
    if (target) {
      edges.push(makeRailsEdge({ source: target.id, target: testId, kind: "tested_by", confidence: "inferred", description: `${target.label} tested by ${file}` }));
    }
  }
}

function parseCallbacksSection(body: string, nodes: GraphNode[], edges: GraphEdge[]): void {
  const cbRe = /^-\s*([A-Z]\w*(?:::[A-Z]\w*)*)\s*:\s*(\w+)(?:\s*\[([^\]]+)\])?/gm;
  let match: RegExpExecArray | null;
  while ((match = cbRe.exec(body)) !== null) {
    const [, owner, hook, mode] = match;
    if (!owner || !hook) continue;
    const ownerId = owner.endsWith("Controller") ? `controller:${owner}` : `model:${owner}`;
    const cbId = `callback:${owner}:${hook}`;
    const ownerFile = fileFromClassName(owner.endsWith("Controller") ? "controller" : "model", owner);
    nodes.push({
      id: ownerId,
      kind: owner.endsWith("Controller") ? "controller" : "model",
      label: owner,
      file: ownerFile,
      metadata: {},
      evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "rails_metadata", file: ownerFile, description: `Owner ${owner}` }],
    });
    nodes.push({
      id: cbId,
      kind: "callback",
      label: `${owner}#${hook}`,
      file: ownerFile,
      metadata: mode ? { mode } : {},
      evidence: [{ provider: RAILS_AI_CONTEXT_PROVIDER, kind: "rails_metadata", file: ownerFile, description: `Callback ${hook}` }],
    });
    edges.push(makeRailsEdge({ source: ownerId, target: cbId, kind: "calls", confidence: "inferred", description: `${owner} triggers ${hook}` }));
  }
}

function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of items) {
    if (!map.has(item.id)) map.set(item.id, item);
  }
  return [...map.values()];
}

function controllerRank(node: GraphNode): number {
  const hasActions = Boolean(node.metadata && typeof node.metadata.actions === "string");
  const acronyms = node.label.match(/[A-Z]{2,}/g)?.length ?? 0;
  return (hasActions ? 1000 : 0) + acronyms * 10 + node.evidence.length;
}

function selectCanonicalControllers(nodes: GraphNode[]): {
  aliasToCanonical: Map<string, string>;
  mergedById: Map<string, GraphNode>;
} {
  const bestByFile = new Map<string, GraphNode>();
  for (const node of nodes) {
    if (node.kind !== "controller" || !node.file) continue;
    const key = node.file.toLowerCase();
    const prior = bestByFile.get(key);
    if (!prior || controllerRank(node) > controllerRank(prior)) bestByFile.set(key, node);
  }
  const aliasToCanonical = new Map<string, string>();
  const mergedById = new Map<string, GraphNode>([...bestByFile.values()].map((n) => [n.id, { ...n }]));
  for (const node of nodes) {
    if (node.kind !== "controller" || !node.file) continue;
    const canonical = bestByFile.get(node.file.toLowerCase());
    if (!canonical || canonical.id === node.id) continue;
    aliasToCanonical.set(node.id, canonical.id);
    const cur = mergedById.get(canonical.id)!;
    mergedById.set(canonical.id, {
      ...cur,
      metadata: { ...node.metadata, ...cur.metadata },
      startLine: cur.startLine ?? node.startLine,
      endLine: cur.endLine ?? node.endLine,
      evidence: [...cur.evidence, ...node.evidence],
    });
  }
  return { aliasToCanonical, mergedById };
}

function mergeMappedEdges(edges: GraphEdge[], aliasToCanonical: Map<string, string>): GraphEdge[] {
  const rank = { inferred: 1, explicit: 2, observed: 3 } as const;
  const byId = new Map<string, GraphEdge>();
  for (const edge of edges) {
    const source = aliasToCanonical.get(edge.source) ?? edge.source;
    const target = aliasToCanonical.get(edge.target) ?? edge.target;
    const mapped = source === edge.source && target === edge.target
      ? edge
      : { ...edge, id: `${source}->${edge.kind}->${target}`, source, target };
    const prior = byId.get(mapped.id);
    if (!prior) {
      byId.set(mapped.id, mapped);
      continue;
    }
    const confidence = rank[mapped.confidence] > rank[prior.confidence] ? mapped.confidence : prior.confidence;
    byId.set(mapped.id, { ...prior, confidence, evidence: [...prior.evidence, ...mapped.evidence] });
  }
  return [...byId.values()];
}

/** Merge controller nodes that share the same source file (e.g. Api::MCP vs route-inflected Api::Mcp). */
export function reconcileControllerAcronyms(graph: FeatureGraph): FeatureGraph {
  const { aliasToCanonical, mergedById } = selectCanonicalControllers(graph.nodes);
  if (aliasToCanonical.size === 0) return graph;
  const nodes = dedupeById(
    graph.nodes.filter((n) => !aliasToCanonical.has(n.id)).map((n) => mergedById.get(n.id) ?? n)
  );
  return { ...graph, nodes, edges: mergeMappedEdges(graph.edges, aliasToCanonical) };
}

/** rails-ai-context states, in its own output, when it could not boot the app and served static analysis. */
function analysisNotes(markdown: string): string[] {
  const line = /App boot failed[^\n]*/.exec(markdown)?.[0];
  if (!line) return [];
  const reason = line.replace(/[_*`]+/g, "").trim().slice(0, 300);
  return [`Static analysis only: rails-ai-context could not boot the application. ${reason}`];
}

/** Parse rails_analyze_feature Markdown output into a normalized FeatureGraph. */
export function parseAnalyzeFeatureOutput(markdown: string, ctx: ParseContext): FeatureGraph {
  const sections = splitMarkdownSections(markdown);
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];

  parseModelsSection(sections.get("Models") ?? "", nodes, edges);
  parseControllersSection(sections.get("Controllers") ?? "", nodes);
  parseRoutesSection(sections.get("Routes") ?? "", nodes, edges);
  parseServicesSection(sections.get("Services") ?? "", nodes, edges);
  parseCallbacksSection(sections.get("Callbacks") ?? "", nodes, edges);
  parseTestsSection(sections.get("Tests") ?? "", nodes, edges);
  const notes = analysisNotes(markdown);

  return reconcileControllerAcronyms({
    repository: ctx.repository,
    revision: ctx.revision,
    query: ctx.query,
    nodes: dedupeById(nodes),
    edges: dedupeById(edges),
    generatedAt: new Date().toISOString(),
    providers: [RAILS_AI_CONTEXT_PROVIDER],
    ...(notes.length > 0 ? { notes } : {}),
  });
}

export {
  parseDependencyGraphOutput,
  parseJobPatternOutput,
  parseTraceOutput,
} from "./traceParser.js";
