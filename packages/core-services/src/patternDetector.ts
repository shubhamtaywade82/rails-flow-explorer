import type { FeatureGraph, GraphEdge, GraphNode } from "@rails-flow-explorer/graph-core";

export type DesignPattern =
  | "service_object"
  | "form_object"
  | "query_object"
  | "value_object"
  | "repository"
  | "poro"
  | "strategy"
  | "observer"
  | "decorator"
  | "factory";

export interface PatternOptions {
  /** Include single-signal name/path matches with low confidence. */
  includeUndocumented?: boolean;
  /** Restrict detection to one pattern. */
  pattern?: string;
}

export interface PatternMatch {
  pattern: DesignPattern;
  node: GraphNode;
  confidence: "high" | "medium" | "low";
  evidence: string[];
  /** True when a graph kind, method, or edge backs the match, not only naming/path conventions. */
  structuralEvidence: boolean;
}

export interface PatternReport {
  status: "ok";
  totalNodes: number;
  matches: PatternMatch[];
  summary: Record<DesignPattern, number>;
}

const PATTERNS: DesignPattern[] = [
  "service_object", "form_object", "query_object", "value_object", "repository",
  "poro", "strategy", "observer", "decorator", "factory",
];

const CLASS_KINDS = new Set<GraphNode["kind"]>([
  "service", "model", "concern", "controller", "job", "mailer", "callback", "file",
]);

const PATH_RULES: Record<DesignPattern, string[]> = {
  service_object: ["app/services/", "app/interactors/", "app/operations/"],
  form_object: ["app/forms/"],
  query_object: ["app/queries/"],
  value_object: ["app/values/", "app/value_objects/"],
  repository: ["app/repositories/", "app/repos/"],
  poro: ["lib/", "app/poros/"],
  strategy: ["app/strategies/", "lib/strategies/"],
  observer: ["app/observers/", "app/subscribers/", "app/listeners/"],
  decorator: ["app/decorators/", "app/presenters/"],
  factory: ["app/factories/", "app/builders/"],
};

const NAME_RULES: Record<DesignPattern, RegExp | null> = {
  service_object: /(?:Service|Interactor|Operation|Command|Action)$/,
  form_object: /(?:Form|Input)$/,
  query_object: /(?:Query|Finder|Search|Filter)$/,
  value_object: /(?:Value|Money|Amount|Currency|Email|Address)$/,
  repository: /(?:Repository|Repo|Store|Gateway)$/,
  poro: null,
  strategy: /Strategy$/,
  observer: /(?:Observer|Listener|Subscriber)$/,
  decorator: /(?:Decorator|Presenter|Wrapper)$/,
  factory: /(?:Factory|Builder|Creator)$/,
};

const STRUCTURAL_KINDS: Record<DesignPattern, Set<GraphNode["kind"]>> = {
  service_object: new Set(["service"]),
  form_object: new Set(["service", "model"]),
  query_object: new Set(["service"]),
  value_object: new Set(["model", "service"]),
  repository: new Set(["service"]),
  poro: new Set(["service", "concern"]),
  strategy: new Set(["service", "concern"]),
  observer: new Set(["service", "concern"]),
  decorator: new Set(["service"]),
  factory: new Set(["service"]),
};

const METHOD_SIGNALS: Record<DesignPattern, string[]> = {
  service_object: ["call", "execute", "perform", "run"],
  form_object: ["valid?", "save", "validate", "persist"],
  query_object: ["resolve", "relation", "query"],
  value_object: [],
  repository: ["find", "fetch", "persist", "save", "delete", "where"],
  poro: [],
  strategy: ["apply", "execute", "perform", "run"],
  observer: ["handle", "notify", "on_event", "publish"],
  decorator: [],
  factory: ["build", "create", "construct"],
};

const CONVENTION_REQUIRED = new Set<DesignPattern>([
  "query_object", "repository", "poro", "strategy", "decorator", "factory",
]);

interface GraphIndex {
  nodeMap: Map<string, GraphNode>;
  outgoing: Map<string, GraphEdge[]>;
  incoming: Map<string, GraphEdge[]>;
  methodsByOwner: Map<string, Set<string>>;
  methodsByFile: Map<string, Set<string>>;
}

interface NodeContext {
  node: GraphNode;
  index: GraphIndex;
  methods: Set<string>;
  outgoing: GraphEdge[];
  incoming: GraphEdge[];
}

function addMethod(map: Map<string, Set<string>>, key: string, method: string): void {
  const set = map.get(key) ?? new Set<string>();
  set.add(method);
  map.set(key, set);
}

function ownerFromMethodId(id: string): string | undefined {
  const match = /^method:(.+?)[#.][^#.]+$/.exec(id);
  return match?.[1];
}

function buildMethodIndex(graph: FeatureGraph): Pick<GraphIndex, "methodsByOwner" | "methodsByFile"> {
  const methodsByOwner = new Map<string, Set<string>>();
  const methodsByFile = new Map<string, Set<string>>();
  for (const node of graph.nodes) {
    if (node.kind !== "method") continue;
    const owner = typeof node.metadata.owner === "string" ? node.metadata.owner : ownerFromMethodId(node.id);
    if (owner) addMethod(methodsByOwner, owner, node.label);
    else if (node.file) addMethod(methodsByFile, node.file, node.label);
  }
  return { methodsByOwner, methodsByFile };
}

function buildGraphIndex(graph: FeatureGraph): GraphIndex {
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const outgoing = new Map<string, GraphEdge[]>();
  const incoming = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge]);
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge]);
  }
  return { nodeMap, outgoing, incoming, ...buildMethodIndex(graph) };
}

function displayName(node: GraphNode): string {
  if (node.kind !== "file") return node.label;
  const relative = (node.file ?? node.label).replace(/^app\/[^/]+\//, "").replace(/\.rb$/, "");
  return relative.split("/").filter(Boolean).map((segment) =>
    segment.split("_").filter(Boolean)
      .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
      .join("")).join("::");
}

function buildContext(node: GraphNode, index: GraphIndex): NodeContext {
  const methods = new Set<string>([
    ...(index.methodsByOwner.get(node.label) ?? []),
    ...(node.file ? index.methodsByFile.get(node.file) ?? [] : []),
  ]);
  return {
    node,
    index,
    methods,
    outgoing: index.outgoing.get(node.id) ?? [],
    incoming: index.incoming.get(node.id) ?? [],
  };
}

function baseEvidence(
  pattern: DesignPattern,
  ctx: NodeContext,
): { evidence: string[]; pathMatched: boolean; structural: boolean } {
  const evidence: string[] = [];
  let structural = false;
  if (STRUCTURAL_KINDS[pattern].has(ctx.node.kind)) {
    evidence.push(`kind=${ctx.node.kind}`);
    structural = true;
  }
  const file = ctx.node.file ?? (ctx.node.kind === "file" ? ctx.node.label : "");
  const prefix = PATH_RULES[pattern].find((p) => file.startsWith(p));
  if (prefix) evidence.push(`path under ${prefix}`);
  const name = displayName(ctx.node);
  const nameRule = NAME_RULES[pattern];
  if (nameRule?.test(name)) evidence.push(`name ${name} matches ${pattern}`);
  return { evidence, pathMatched: prefix !== undefined, structural };
}

function methodEvidence(pattern: DesignPattern, methods: Set<string>): string[] {
  if (pattern === "value_object") {
    const found = ["==", "eql?", "hash"].filter((name) => methods.has(name));
    return found.length >= 2 ? [`defines ${found.join(", ")}`] : [];
  }
  const found = METHOD_SIGNALS[pattern].filter((name) => methods.has(name));
  return found.length > 0 ? [`methods ${found.join(", ")}`] : [];
}

function edgeEvidence(pattern: DesignPattern, ctx: NodeContext): string[] {
  const targets = ctx.outgoing
    .map((edge) => ctx.index.nodeMap.get(edge.target))
    .filter((node): node is GraphNode => node !== undefined);
  if (pattern === "form_object") {
    const included = targets.find((node) => /ActiveModel/.test(node.label));
    if (included) return [`includes ${included.label}`];
  }
  if (pattern === "observer") {
    const notifications = targets.find((node) => /ActiveSupport::Notifications|Event/.test(node.label));
    if (notifications) return [`calls ${notifications.label}`];
  }
  if (pattern === "query_object" || pattern === "repository") {
    const model = targets.find((node) => node.kind === "model");
    if (model) return [`calls model ${model.label}`];
  }
  return [];
}

function buildMatch(
  pattern: DesignPattern,
  ctx: NodeContext,
  options: PatternOptions,
): PatternMatch | null {
  const base = baseEvidence(pattern, ctx);
  const name = displayName(ctx.node);
  const hasConvention = base.pathMatched || Boolean(NAME_RULES[pattern]?.test(name));
  const methods = methodEvidence(pattern, ctx.methods);
  const edges = edgeEvidence(pattern, ctx);
  const special = pattern === "form_object" || pattern === "observer";
  if (CONVENTION_REQUIRED.has(pattern) && !hasConvention) return null;
  if (special && !hasConvention && edges.length === 0) return null;
  if (pattern === "value_object" && !hasConvention && methods.length === 0) return null;

  const customStructural = methods.length > 0 || edges.length > 0;
  if (!base.structural && !customStructural && base.evidence.length === 0) return null;
  const evidence = [...new Set([...base.evidence, ...methods, ...edges])];
  if (evidence.length < 2 && options.includeUndocumented !== true) return null;
  const structuralEvidence = base.structural || customStructural;
  const confidence = evidence.length >= 2
    ? (structuralEvidence ? "high" : "medium")
    : "low";
  return { pattern, node: ctx.node, confidence, evidence, structuralEvidence };
}

export function detectPatterns(graph: FeatureGraph, options: PatternOptions = {}): PatternReport {
  const index = buildGraphIndex(graph);
  const matches: PatternMatch[] = [];
  for (const node of graph.nodes) {
    if (!CLASS_KINDS.has(node.kind)) continue;
    const ctx = buildContext(node, index);
    for (const pattern of PATTERNS) {
      if (options.pattern && options.pattern !== pattern) continue;
      const match = buildMatch(pattern, ctx, options);
      if (match) matches.push(match);
    }
  }
  const summary = Object.fromEntries(PATTERNS.map((p) => [p, 0])) as Record<DesignPattern, number>;
  for (const match of matches) summary[match.pattern]++;
  return { status: "ok", totalNodes: graph.nodes.length, matches, summary };
}
