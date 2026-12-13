import type { ConfidenceLevel, FeatureGraph, GraphEdge, GraphEvidence, GraphNode } from "./schema.js";

const CONFIDENCE_RANK: Record<ConfidenceLevel, number> = { inferred: 1, explicit: 2, observed: 3 };

function dedupeEvidence(evidence: GraphEvidence[]): GraphEvidence[] {
  const seen = new Set<string>();
  const unique: GraphEvidence[] = [];
  for (const item of evidence) {
    const key = `${item.provider}|${item.kind}|${item.file ?? ""}|${item.startLine ?? ""}|${item.description}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  return unique;
}

function mergeNodes(graphs: FeatureGraph[]): GraphNode[] {
  const map = new Map<string, GraphNode>();
  for (const graph of graphs) {
    for (const node of graph.nodes) {
      const existing = map.get(node.id);
      if (!existing) {
        map.set(node.id, { ...node, evidence: dedupeEvidence(node.evidence) });
        continue;
      }
      map.set(node.id, {
        ...existing,
        file: existing.file ?? node.file,
        startLine: existing.startLine ?? node.startLine,
        endLine: existing.endLine ?? node.endLine,
        metadata: { ...existing.metadata, ...node.metadata },
        evidence: dedupeEvidence([...existing.evidence, ...node.evidence]),
      });
    }
  }
  return [...map.values()];
}

function mergeEdges(graphs: FeatureGraph[]): GraphEdge[] {
  const map = new Map<string, GraphEdge>();
  for (const graph of graphs) {
    for (const edge of graph.edges) {
      const key = `${edge.source}|${edge.kind}|${edge.target}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, { ...edge, evidence: dedupeEvidence(edge.evidence) });
        continue;
      }
      const confidence = CONFIDENCE_RANK[edge.confidence] > CONFIDENCE_RANK[existing.confidence]
        ? edge.confidence
        : existing.confidence;
      map.set(key, { ...existing, confidence, evidence: dedupeEvidence([...existing.evidence, ...edge.evidence]) });
    }
  }
  return [...map.values()];
}

/** Merge multiple provider FeatureGraphs into one deduplicated graph with combined evidence. */
export function mergeFeatureGraphs(graphs: FeatureGraph[]): FeatureGraph {
  const first = graphs[0];
  if (!first) throw new Error("mergeFeatureGraphs requires at least one graph");
  for (const graph of graphs.slice(1)) {
    if (graph.repository !== first.repository) {
      throw new Error(`Repository mismatch during graph merge: ${graph.repository} !== ${first.repository}`);
    }
  }

  const providers = [...new Set(graphs.flatMap((g) => g.providers))];
  return {
    ...first,
    providers,
    nodes: mergeNodes(graphs),
    edges: mergeEdges(graphs),
    coverage: graphs.flatMap((g) => g.coverage ?? []),
  };
}
