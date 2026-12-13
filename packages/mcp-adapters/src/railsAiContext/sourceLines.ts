import type { FeatureGraph, GraphEvidence, GraphNode } from "@rails-flow-explorer/graph-core";

/** Reads one repository file by its Rails-relative path. Resolves null when the file is missing or refused. */
export type SourceReader = (relativePath: string) => Promise<string | null>;

export const ROUTES_FILE = "config/routes.rb";

/** Verbs whose declarations are recognised as `verb "path"` lines. Anything else is left unlocated. */
const ROUTE_VERBS = new Set(["get", "post", "put", "patch", "delete"]);

interface SourceLine {
  line: number;
  text: string;
}

function sourceLines(source: string): SourceLine[] {
  return source.split(/\r?\n/).map((text, index) => ({ line: index + 1, text }));
}

/** The line of the only match. Zero or several matches return undefined: an ambiguous line is never guessed. */
function singleLine(matches: SourceLine[]): number | undefined {
  return matches.length === 1 ? matches[0]!.line : undefined;
}

/** The line in config/routes.rb that declares `verb` for `path`, or undefined when zero or several lines do. */
export function findRouteLine(source: string, verb: string, path: string): number | undefined {
  const method = verb.toLowerCase();
  if (!ROUTE_VERBS.has(method)) return undefined;
  const bare = path.replace(/^\/+/, "");
  const quoted = bare ? [`"/${bare}"`, `"${bare}"`, `'/${bare}'`, `'${bare}'`] : [`"/"`, `'/'`];
  // `method` is drawn from ROUTE_VERBS, so it is safe to place in the pattern.
  const declares = new RegExp(`^\\s*${method}[\\s(]`);
  return singleLine(sourceLines(source).filter(({ text }) => declares.test(text) && quoted.some((q) => text.includes(q))));
}

const CONSTANT_PATH = /^[A-Z]\w*(?:::[A-Z]\w*)*$/;

/**
 * The line of the only `class` or `module` declaration of className in source. The last segment of a
 * namespaced name is what is matched, so `class SecretsController` inside `module Api::V1` is found.
 * A name declared twice, a name that only appears in a comment, or a file without it returns undefined.
 */
export function findDeclarationLine(source: string, className: string): number | undefined {
  if (!CONSTANT_PATH.test(className)) return undefined;
  const last = className.split("::").pop()!;
  // `last` is a constant segment (letters, digits, underscores), so it is safe to place in the pattern.
  const declares = new RegExp(`^\\s*(?:class|module)\\s+(?:[A-Z]\\w*::)*${last}(?![\\w:])`);
  return singleLine(sourceLines(source).filter(({ text }) => declares.test(text)));
}

/** The class that owns a node's evidence: the node itself, or the owner half of an `Owner#hook` callback. */
function ownerName(node: GraphNode): string {
  return node.kind === "callback" ? (node.label.split("#")[0] ?? node.label) : node.label;
}

function routeLineFor(node: GraphNode, file: string, source: string): number | undefined {
  const { verb, path } = node.metadata;
  if (file !== ROUTES_FILE || typeof verb !== "string" || typeof path !== "string") return undefined;
  return findRouteLine(source, verb, path);
}

/** A route is located by its declaration; every other node by the declaration of its owning class. */
function lineFor(node: GraphNode, file: string, source: string): number | undefined {
  if (node.kind === "route") return routeLineFor(node, file, source);
  return findDeclarationLine(source, ownerName(node));
}

async function locateNodeEvidence(
  node: GraphNode,
  read: (file: string) => Promise<string | null>
): Promise<GraphEvidence[]> {
  return Promise.all(
    node.evidence.map(async (record) => {
      if (record.kind !== "rails_metadata" || !record.file) return record;
      const source = await read(record.file);
      const startLine = source === null ? undefined : lineFor(node, record.file, source);
      return startLine === undefined ? record : { ...record, startLine };
    })
  );
}

/**
 * Set startLine on rails_metadata evidence whose line can be read from the repository. A record that cannot
 * be located keeps no startLine; this function never invents one. Each file is read once per call.
 */
export async function locateSourceLines(graph: FeatureGraph, readSource: SourceReader): Promise<FeatureGraph> {
  const reads = new Map<string, Promise<string | null>>();
  const read = (file: string): Promise<string | null> => {
    const known = reads.get(file);
    if (known) return known;
    const pending = readSource(file);
    reads.set(file, pending);
    return pending;
  };
  const nodes = await Promise.all(
    graph.nodes.map(async (node) => ({ ...node, evidence: await locateNodeEvidence(node, read) }))
  );
  return { ...graph, nodes };
}
