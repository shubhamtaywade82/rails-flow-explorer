import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";

export type DeadCodeKind = "unused_method" | "unreferenced_class" | "orphaned_test" | "unrouted_controller" | "dangling_route";

export interface DeadCodeItem {
  kind: DeadCodeKind;
  node: GraphNode;
  reason: string;
  confidence: "high" | "medium" | "low";
}

export interface DeadCodeReport {
  status: "ok";
  totalNodes: number;
  deadCount: number;
  items: DeadCodeItem[];
  summary: {
    unusedMethods: number;
    unreferencedClasses: number;
    orphanedTests: number;
    unroutedControllers: number;
    danglingRoutes: number;
  };
}

const ENTRY_POINT_METHODS = new Set([
  "initialize", "call", "perform", "run", "execute", "process",
  "index", "show", "create", "update", "destroy", "new", "edit",
  "to_s", "to_str", "inspect", "hash", "eql?", "==", "<=>",
  "valid?", "save", "save!", "destroy!", "update!", "create!",
]);

const FRAMEWORK_TRIGGERED_KINDS = new Set(["callback", "job", "mailer"]);

/**
 * Detect dead code from a FeatureGraph. A node is "dead" when no other node
 * references it via any edge, and it is not an entry point or framework-triggered.
 */
export function detectDeadCode(graph: FeatureGraph): DeadCodeReport {
  const incomingCount = new Map<string, number>();
  const outgoingCount = new Map<string, number>();

  for (const node of graph.nodes) {
    incomingCount.set(node.id, 0);
    outgoingCount.set(node.id, 0);
  }

  for (const edge of graph.edges) {
    if (incomingCount.has(edge.target)) {
      incomingCount.set(edge.target, (incomingCount.get(edge.target) ?? 0) + 1);
    }
    if (outgoingCount.has(edge.source)) {
      outgoingCount.set(edge.source, (outgoingCount.get(edge.source) ?? 0) + 1);
    }
  }

  const items: DeadCodeItem[] = [];
  let unusedMethods = 0;
  let unreferencedClasses = 0;
  let orphanedTests = 0;
  let unroutedControllers = 0;
  let danglingRoutes = 0;

  for (const node of graph.nodes) {
    const incoming = incomingCount.get(node.id) ?? 0;

    // Routes are entry points, but each should still target a controller
    if (node.kind === "route") {
      const hasTarget = graph.edges.some((e) => e.source === node.id && e.kind === "routes_to");
      if (!hasTarget) {
        items.push({
          kind: "dangling_route",
          node,
          reason: `Route ${node.label} has no routes_to controller edge — may be dead or unresolved`,
          confidence: "medium",
        });
        danglingRoutes++;
      }
      continue;
    }

    // Skip framework-triggered nodes
    if (FRAMEWORK_TRIGGERED_KINDS.has(node.kind)) continue;

    // Skip methods that are common entry points
    if (node.kind === "method" && ENTRY_POINT_METHODS.has(node.label)) continue;

    // Skip nodes that are route targets (controllers referenced by routes)
    if (node.kind === "controller") {
      const isRouted = graph.edges.some(
        (e) => e.target === node.id && e.kind === "routes_to",
      );
      if (isRouted) continue;
      // Controller with no route is potentially dead
      if (incoming === 0) {
        items.push({
          kind: "unrouted_controller",
          node,
          reason: `Controller ${node.label} has no incoming route edge — may be unused`,
          confidence: "medium",
        });
        unroutedControllers++;
      }
      continue;
    }

    // Test nodes with no incoming tested_by edge
    if (node.kind === "test") {
      const hasTestEdge = graph.edges.some(
        (e) => e.target === node.id && e.kind === "tested_by",
      );
      if (!hasTestEdge) {
        items.push({
          kind: "orphaned_test",
          node,
          reason: `Test ${node.label} is not linked to any source symbol via tested_by`,
          confidence: "medium",
        });
        orphanedTests++;
      }
      continue;
    }

    // Methods/services/models with zero incoming edges
    if (incoming === 0 && outgoingCount.get(node.id) === 0) {
      // Completely isolated node
      items.push({
        kind: node.kind === "method" ? "unused_method" : "unreferenced_class",
        node,
        reason: `${node.kind} ${node.label} has no incoming or outgoing edges — completely isolated`,
        confidence: "high",
      });
      if (node.kind === "method") unusedMethods++;
      else unreferencedClasses++;
      continue;
    }

    if (incoming === 0 && (node.kind === "method" || node.kind === "service" || node.kind === "concern")) {
      // Node exists but nothing references it
      const confidence = node.kind === "method" ? "high" : "medium";
      items.push({
        kind: node.kind === "method" ? "unused_method" : "unreferenced_class",
        node,
        reason: `${node.kind} ${node.label} has no incoming references — possibly unused`,
        confidence,
      });
      if (node.kind === "method") unusedMethods++;
      else unreferencedClasses++;
    }
  }

  return {
    status: "ok",
    totalNodes: graph.nodes.length,
    deadCount: items.length,
    items,
    summary: {
      unusedMethods,
      unreferencedClasses,
      orphanedTests,
      unroutedControllers,
      danglingRoutes,
    },
  };
}