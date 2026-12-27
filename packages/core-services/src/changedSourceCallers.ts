/**
 * The application graph holds what rails-ai-context reports for a query, which leaves out classes outside its own
 * folders and the callers of a caller. This reads both from the Ruby source for the classes of the changed files.
 */
import { mergeFeatureGraphs, type FeatureGraph, type GraphEdge, type GraphNode } from "@rails-flow-explorer/graph-core";
import { normalizeChangedPath } from "./changedImpact.js";
import { scanConstantReferences, type ConstantDefinition, type ConstantReference, type ConstantScan } from "./constantReferences/scan.js";
import { CONSTANT_NAME } from "./impactVerification.js";
import { definitionNamedByPath, symbolOf, unreadNotes } from "./sourceChangedImpact.js";

export interface SourceCallers {
  graph: FeatureGraph;
  /** The scan of every reference, when one ran and finished. */
  scan?: ConstantScan;
  notes: string[];
}

/** As deep as computeImpact looks. */
const MAX_DEPTH = 4;
const PROVIDER = "rfe-constant-scan";
const RUBY_FILE = /\.(rb|rake)$/;
const TEST_FILE = /^(spec|test)\//;

/** A class in the graph and the name that references to it resolve to. */
interface Target {
  name: string;
  node: GraphNode;
}

interface Source {
  refsByName: Map<string, ConstantReference[]>;
  definitions: ConstantDefinition[];
  nodeByFile: Map<string, GraphNode>;
  added: Map<string, GraphNode>;
  edges: GraphEdge[];
  /** Caller files that define a class their path does not name, so their own callers cannot be followed. */
  unfollowed: Set<string>;
}

/** The classes that +file+ changes: those the graph already holds, else the one the file's path names. */
function targetsFor(graph: FeatureGraph, file: string, definitions: readonly ConstantDefinition[]): Target[] {
  const held = graph.nodes.filter((node) => node.file === file && CONSTANT_NAME.test(node.label));
  if (held.length > 0) return held.map((node) => ({ name: node.label, node }));
  const definition = definitionNamedByPath(file, definitions);
  return definition ? [{ name: definition.name, node: symbolOf(definition) }] : [];
}

function indexSource(graph: FeatureGraph, scan: Extract<ConstantScan, { status: "ok" }>, targets: readonly Target[]): Source {
  const refsByName = new Map<string, ConstantReference[]>();
  for (const ref of scan.references) refsByName.set(ref.resolved, [...(refsByName.get(ref.resolved) ?? []), ref]);
  const nodeByFile = new Map<string, GraphNode>();
  for (const node of [...targets.map((target) => target.node), ...graph.nodes]) {
    if (node.file && node.kind !== "database_table" && !nodeByFile.has(node.file)) nodeByFile.set(node.file, node);
  }
  const added = new Map(targets.map((target) => [target.node.id, target.node]));
  return { refsByName, definitions: scan.definitions ?? [], nodeByFile, added, edges: [], unfollowed: new Set() };
}

function fileNode(file: string, line: number): GraphNode {
  const test = TEST_FILE.test(file);
  return {
    id: `${test ? "test" : "file"}:${file}`,
    kind: test ? "test" : "file",
    label: file,
    file,
    startLine: line,
    metadata: {},
    evidence: [{ provider: PROVIDER, kind: "source_reference", file, startLine: line, description: `References a changed class or its caller` }],
  };
}

/** The node for the file that holds +ref+, and its class when the file's path names one. */
function callerOf(source: Source, ref: ConstantReference): { node: GraphNode; name: string | undefined } {
  const definition = definitionNamedByPath(ref.file, source.definitions);
  const node = source.nodeByFile.get(ref.file) ?? (definition ? symbolOf(definition) : fileNode(ref.file, ref.line));
  if (!source.nodeByFile.has(ref.file)) {
    source.nodeByFile.set(ref.file, node);
    source.added.set(node.id, node);
  }
  const name = definition?.name ?? (CONSTANT_NAME.test(node.label) ? node.label : undefined);
  if (!name && source.definitions.some((def) => def.file === ref.file)) source.unfollowed.add(ref.file);
  return { node, name };
}

function addEdge(source: Source, link: Pick<GraphEdge, "source" | "target" | "kind">, ref: ConstantReference): void {
  const { source: from, target: to, kind } = link;
  source.edges.push({
    id: `${from}->${kind}->${to}`,
    source: from,
    target: to,
    kind,
    confidence: kind === "tested_by" ? "inferred" : "explicit",
    evidence: [{ provider: PROVIDER, kind: "source_reference", file: ref.file, startLine: ref.line, description: `References ${ref.resolved} at line ${ref.line}` }],
  });
}

/** Records one reference to +target+ and returns the caller whose own callers are worth following. */
function follow(source: Source, target: Target, ref: ConstantReference, depth: number): Target | undefined {
  if (ref.file === target.node.file || ref.relation === "migration") return undefined;
  const { node, name } = callerOf(source, ref);
  if (node.id === target.node.id) return undefined;
  if (ref.relation === "test") {
    addEdge(source, { source: target.node.id, target: node.id, kind: "tested_by" }, ref);
    return undefined;
  }
  // computeImpact lists who includes a changed module, and follows callers through "calls" only.
  const mixedIn = ref.mixin === true && depth === 0;
  addEdge(source, { source: node.id, target: target.node.id, kind: mixedIn ? "includes" : "calls" }, ref);
  return !mixedIn && name ? { name, node } : undefined;
}

/** One level up: the references to each of +frontier+, and the callers not seen before. */
function nextCallers(source: Source, frontier: readonly Target[], depth: number, seen: Set<string>): Target[] {
  const next: Target[] = [];
  const refs = frontier.flatMap((target) => (source.refsByName.get(target.name) ?? []).map((ref) => ({ target, ref })));
  for (const { target, ref } of refs) {
    const caller = follow(source, target, ref, depth);
    if (!caller || seen.has(caller.name)) continue;
    seen.add(caller.name);
    next.push(caller);
  }
  return next;
}

function walkCallers(source: Source, targets: readonly Target[]): void {
  const seen = new Set(targets.map((target) => target.name));
  let frontier = [...targets];
  for (let depth = 0; depth < MAX_DEPTH && frontier.length > 0; depth++) {
    frontier = nextCallers(source, frontier, depth, seen);
  }
}

/** +graph+ with the added nodes and edges. A changed class replaces a bare file node that stood for its file. */
function mergeSource(graph: FeatureGraph, source: Source, targets: readonly Target[]): FeatureGraph {
  const replaced = new Set(targets.map((target) => target.node.id));
  const base = { ...graph, nodes: graph.nodes.filter((node) => !replaced.has(node.id)) };
  const patch: FeatureGraph = { ...graph, providers: [PROVIDER], nodes: [...source.added.values()], edges: source.edges, coverage: [] };
  return mergeFeatureGraphs([base, patch]);
}

function sourceNotes(source: Source, files: readonly string[], targets: readonly Target[], parseErrors: readonly string[]): string[] {
  const notes = unreadNotes(files, targets.map((target) => target.node), parseErrors);
  if (targets.length > 0) {
    notes.push("Indirect callers were also read from source, file by file, so some may not reach the changed code. Callers known only to the running app, such as routes, can be missing.");
  }
  if (source.unfollowed.size > 0) {
    notes.push(`Callers of ${[...source.unfollowed].sort().join(", ")} were not followed: the path names no class there.`);
  }
  return notes;
}

/** Adds to +graph+ the classes of the changed files and, from source, their direct and indirect callers and tests. */
export async function addSourceCallers(repoPath: string, graph: FeatureGraph, changedFiles: readonly string[]): Promise<SourceCallers> {
  const files = [...new Set(changedFiles.map(normalizeChangedPath))].filter((file) => RUBY_FILE.test(file) && !TEST_FILE.test(file));
  if (files.length === 0) return { graph, notes: [] };
  const scan = await scanConstantReferences(repoPath, []);
  if (scan.status !== "ok") {
    return { graph, notes: [`The source scan did not finish (${scan.reason}), so callers of ${files.join(", ")} may be missing.`] };
  }
  const targets = files.flatMap((file) => targetsFor(graph, file, scan.definitions ?? []));
  const source = indexSource(graph, scan, targets);
  walkCallers(source, targets);
  return { graph: mergeSource(graph, source, targets), scan, notes: sourceNotes(source, files, targets, scan.parseErrors) };
}
