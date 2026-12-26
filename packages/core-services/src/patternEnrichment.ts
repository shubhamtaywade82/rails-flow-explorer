import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { detectPatterns } from "./patternDetector.js";

/**
 * Attach detected design-pattern labels and evidence to matching graph nodes.
 * Only multi-signal matches are attached; low-confidence naming-only matches
 * remain available through rfe_design_patterns with includeUndocumented.
 */
export function enrichGraphWithPatterns(graph: FeatureGraph): FeatureGraph {
  const report = detectPatterns(graph);
  const byNode = new Map<string, { patterns: string[]; evidence: string[] }>();
  for (const match of report.matches) {
    const existing = byNode.get(match.node.id) ?? { patterns: [], evidence: [] };
    existing.patterns.push(match.pattern);
    existing.evidence.push(...match.evidence);
    byNode.set(match.node.id, existing);
  }

  const nodes = graph.nodes.map((node) => {
    const found = byNode.get(node.id);
    if (!found) return node;
    return {
      ...node,
      metadata: {
        ...node.metadata,
        patterns: [...new Set(found.patterns)],
        patternEvidence: [...new Set(found.evidence)],
      },
    };
  });

  return { ...graph, nodes };
}
