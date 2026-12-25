import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";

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

export interface PatternMatch {
  pattern: DesignPattern;
  node: GraphNode;
  confidence: "high" | "medium" | "low";
  evidence: string[];
}

export interface PatternReport {
  status: "ok";
  totalNodes: number;
  matches: PatternMatch[];
  summary: Record<DesignPattern, number>;
}

const PATTERN_KEYWORDS: Record<DesignPattern, string[]> = {
  service_object: ["service", "interactor", "use_case", "command", "action"],
  form_object: ["form", "input", "params"],
  query_object: ["query", "finder", "search", "filter"],
  value_object: ["value", "money", "amount", "currency", "email", "address"],
  repository: ["repository", "repo", "store", "gateway"],
  poro: [],
  strategy: ["strategy", "handler", "processor"],
  observer: ["observer", "listener", "subscriber", "notifier"],
  decorator: ["decorator", "wrapper", "presenter", "view"],
  factory: ["factory", "builder", "creator"],
};

function detectPatternsForNode(node: GraphNode): PatternMatch[] {
  const matches: PatternMatch[] = [];
  const label = node.label.toLowerCase();
  const file = (node.file ?? "").toLowerCase();
  const kind = node.kind;

  // Service Object: service kind, or name contains service keywords, single responsibility
  if (kind === "service" || PATTERN_KEYWORDS.service_object.some((k) => label.includes(k) || file.includes(k))) {
    matches.push({
      pattern: "service_object",
      node,
      confidence: kind === "service" ? "high" : "medium",
      evidence: [`kind=${kind}`, `label=${node.label}`],
    });
  }

  // Form Object: name contains form/input
  if (PATTERN_KEYWORDS.form_object.some((k) => label.includes(k) || file.includes(`/${k}`))) {
    matches.push({
      pattern: "form_object",
      node,
      confidence: "medium",
      evidence: [`label=${node.label}`],
    });
  }

  // Query Object
  if (PATTERN_KEYWORDS.query_object.some((k) => label.includes(k) || file.includes(`/${k}`))) {
    matches.push({
      pattern: "query_object",
      node,
      confidence: "medium",
      evidence: [`label=${node.label}`],
    });
  }

  // Value Object: model kind with value-like name, no database_table edge
  if (kind === "model" && PATTERN_KEYWORDS.value_object.some((k) => label.includes(k))) {
    matches.push({
      pattern: "value_object",
      node,
      confidence: "low",
      evidence: [`label=${node.label}`, "no table association detected"],
    });
  }

  // Repository
  if (PATTERN_KEYWORDS.repository.some((k) => label.includes(k) || file.includes(k))) {
    matches.push({
      pattern: "repository",
      node,
      confidence: "medium",
      evidence: [`label=${node.label}`],
    });
  }

  // PORO: any non-ActiveRecord, non-ActionController node
  if (kind === "service" || kind === "concern" || kind === "method") {
    // Check if it's not a Rails framework class
    const isRailsFramework = file.includes("app/controllers") || file.includes("app/models") ||
      file.includes("app/jobs") || file.includes("app/mailers");
    if (!isRailsFramework) {
      matches.push({
        pattern: "poro",
        node,
        confidence: "low",
        evidence: [`kind=${kind}`, `file=${node.file ?? "unknown"}`],
      });
    }
  }

  // Strategy
  if (PATTERN_KEYWORDS.strategy.some((k) => label.includes(k))) {
    matches.push({
      pattern: "strategy",
      node,
      confidence: "low",
      evidence: [`label=${node.label}`],
    });
  }

  // Observer
  if (PATTERN_KEYWORDS.observer.some((k) => label.includes(k))) {
    matches.push({
      pattern: "observer",
      node,
      confidence: "low",
      evidence: [`label=${node.label}`],
    });
  }

  // Decorator/Presenter
  if (PATTERN_KEYWORDS.decorator.some((k) => label.includes(k))) {
    matches.push({
      pattern: "decorator",
      node,
      confidence: "medium",
      evidence: [`label=${node.label}`],
    });
  }

  // Factory
  if (PATTERN_KEYWORDS.factory.some((k) => label.includes(k))) {
    matches.push({
      pattern: "factory",
      node,
      confidence: "low",
      evidence: [`label=${node.label}`],
    });
  }

  return matches;
}

export function detectPatterns(graph: FeatureGraph): PatternReport {
  const matches: PatternMatch[] = [];
  const summary: Record<DesignPattern, number> = {
    service_object: 0, form_object: 0, query_object: 0, value_object: 0,
    repository: 0, poro: 0, strategy: 0, observer: 0, decorator: 0, factory: 0,
  };

  for (const node of graph.nodes) {
    const nodeMatches = detectPatternsForNode(node);
    for (const m of nodeMatches) {
      matches.push(m);
      summary[m.pattern]++;
    }
  }

  return {
    status: "ok",
    totalNodes: graph.nodes.length,
    matches,
    summary,
  };
}