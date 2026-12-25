import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";

/** SOLID principle letters accepted by the audit filter. */
export type SolidPrinciple = "S" | "O" | "L" | "I" | "D";

/** Principles RFE currently detects from the graph. SRP and a graph-based dependency-inversion heuristic are implemented. */
export const IMPLEMENTED_SOLID_PRINCIPLES: readonly SolidPrinciple[] = ["S", "D"];

export interface SolidOptions {
  /** Restrict findings to these principles. Defaults to all implemented principles. */
  principles?: SolidPrinciple[];
}

export interface SrViolation {
  principle: SolidPrinciple;
  node: GraphNode;
  responsibilityCount: number;
  responsibilities: string[];
  reason: string;
  severity: "error" | "warning";
}

export interface SolidReport {
  status: "ok";
  totalClasses: number;
  violationCount: number;
  violations: SrViolation[];
  implementedPrinciples: SolidPrinciple[];
  requestedPrinciples: SolidPrinciple[];
  summary: {
    avgResponsibilities: number;
    maxResponsibilities: number;
    classesWithMultipleResponsibilities: number;
    dipViolations: number;
  };
}

const SUSPICIOUS_NAME_PATTERNS = [
  /And/i, /Manager/i, /Handler/i, /Processor/i, /Coordinator/i,
  /Facade/i, /Helper/i, /Utility/i, /Utils/i, /Misc/i,
];

const METHOD_PREFIX_GROUPS: Record<string, string[]> = {
  persistence: ["save", "create", "update", "delete", "destroy", "insert", "persist", "store"],
  validation: ["validate", "check", "verify", "ensure", "assert"],
  notification: ["notify", "send", "email", "mail", "broadcast", "publish", "emit"],
  query: ["find", "get", "fetch", "load", "search", "list", "all", "where"],
  calculation: ["calculate", "compute", "sum", "total", "count", "measure"],
  formatting: ["format", "render", "display", "to_s", "to_json", "serialize"],
  transformation: ["transform", "convert", "map", "parse", "normalize"],
};

function inferResponsibility(methodLabel: string): string {
  const lower = methodLabel.toLowerCase();
  for (const [resp, prefixes] of Object.entries(METHOD_PREFIX_GROUPS)) {
    if (prefixes.some((p) => lower.startsWith(p) || lower.includes(`_${p}`))) {
      return resp;
    }
  }
  return "general";
}

function isSuspiciousName(label: string): boolean {
  return SUSPICIOUS_NAME_PATTERNS.some((p) => p.test(label));
}

/**
 * Analyze SRP violations from a FeatureGraph. Groups methods by their parent class
 * (derived from node id prefix or file), counts responsibilities, and flags
 * classes with multiple distinct responsibility clusters.
 */
export function analyzeSolid(graph: FeatureGraph, options: SolidOptions = {}): SolidReport {
  const requestedPrinciples = options.principles && options.principles.length > 0
    ? [...new Set(options.principles)]
    : [...IMPLEMENTED_SOLID_PRINCIPLES];
  const includeSrp = requestedPrinciples.includes("S");
  const includeDip = requestedPrinciples.includes("D");
  // Group nodes by class (using file as the class key, or node id prefix)
  const classMethods = new Map<string, GraphNode[]>();
  const classNodes = new Map<string, GraphNode>();
  const methodLabels = new Map<string, string[]>();

  for (const node of graph.nodes) {
    if (node.kind === "route" || node.kind === "test" || node.kind === "database_table") continue;

    // Determine class key: use file path or node id prefix
    const classKey = node.file ?? node.id.split(":")[0] ?? node.id;
    if (!classMethods.has(classKey)) {
      classMethods.set(classKey, []);
    }
    classMethods.get(classKey)!.push(node);

    const labels = node.kind === "method"
      ? [node.label]
      : (Array.isArray((node.metadata as { complexity?: { methods?: unknown } })?.complexity?.methods)
          ? ((node.metadata as { complexity: { methods: string[] } }).complexity.methods)
          : []);
    if (labels.length > 0) {
      methodLabels.set(classKey, [...(methodLabels.get(classKey) ?? []), ...labels]);
    }

    // Track the primary class node (first non-method node, or the node itself)
    if (!classNodes.has(classKey) && node.kind !== "method") {
      classNodes.set(classKey, node);
    }
  }

  const violations: SrViolation[] = [];
  let totalResponsibilities = 0;
  let dipViolations = 0;
  let maxResponsibilities = 0;
  let classesWithMultiple = 0;

  for (const [classKey, methods] of includeSrp ? classMethods : []) {
    const classNode = classNodes.get(classKey) ?? methods[0];
    if (!classNode) continue;

    // Count distinct responsibilities from method names
    const responsibilitySet = new Set<string>();
    const labels = methodLabels.get(classKey) ?? methods.map((m) => m.label);
    for (const label of labels) {
      responsibilitySet.add(inferResponsibility(label));
    }

    // Remove "general" if there are other responsibilities
    if (responsibilitySet.size > 1 && responsibilitySet.has("general")) {
      responsibilitySet.delete("general");
    }

    const responsibilityCount = responsibilitySet.size;
    totalResponsibilities += responsibilityCount;
    maxResponsibilities = Math.max(maxResponsibilities, responsibilityCount);

    const responsibilities = [...responsibilitySet];
    const suspicious = isSuspiciousName(classNode.label);

    // Flag if multiple distinct responsibilities or suspicious name
    if (responsibilityCount > 1 || suspicious || methods.length > 10) {
      const reasons: string[] = [];
      if (responsibilityCount > 1) {
        reasons.push(`${responsibilityCount} distinct responsibility clusters: ${responsibilities.join(", ")}`);
        classesWithMultiple++;
      }
      if (suspicious) {
        reasons.push(`Class name "${classNode.label}" suggests multiple responsibilities`);
      }
      if (labels.length > 10) {
        reasons.push(`${labels.length} methods — consider splitting`);
      }

      violations.push({
        principle: "S",
        node: classNode,
        responsibilityCount,
        responsibilities,
        reason: reasons.join("; "),
        severity: responsibilityCount > 2 || suspicious ? "error" : "warning",
      });
    }
  }

  // Dependency inversion: high-level modules depending on too many concrete components.
  if (includeDip) {
    const highLevelKinds = new Set(["controller", "service", "job", "mailer", "callback"]);
    const concreteKinds = new Set(["model", "service", "concern", "job", "mailer", "controller"]);
    const concreteDependencyCount = (node: GraphNode): number => {
      const targets = new Set<string>();
      for (const edge of graph.edges) {
        if (edge.source !== node.id) continue;
        if (!["calls", "writes", "reads", "depends_on", "enqueues", "renders"].includes(edge.kind)) continue;
        const target = graph.nodes.find((n) => n.id === edge.target);
        if (target && concreteKinds.has(target.kind) && target.id !== node.id) targets.add(target.id);
      }
      return targets.size;
    };
    const threshold = 3;
    for (const node of graph.nodes) {
      if (!highLevelKinds.has(node.kind)) continue;
      const count = concreteDependencyCount(node);
      if (count < threshold) continue;
      violations.push({
        principle: "D",
        node,
        responsibilityCount: 0,
        responsibilities: [],
        reason: `${node.label} depends directly on ${count} concrete components (threshold: ${threshold}) — depend on abstractions/interfaces instead of concrete implementations`,
        severity: count >= threshold + 2 ? "error" : "warning",
      });
      dipViolations++;
    }
  }

  const classCount = classMethods.size;
  return {
    status: "ok",
    totalClasses: classCount,
    violationCount: violations.length,
    violations,
    implementedPrinciples: [...IMPLEMENTED_SOLID_PRINCIPLES],
    requestedPrinciples,
    summary: {
      avgResponsibilities: classCount > 0 ? Math.round((totalResponsibilities / classCount) * 100) / 100 : 0,
      maxResponsibilities,
      classesWithMultipleResponsibilities: classesWithMultiple,
      dipViolations,
    },
  };
}