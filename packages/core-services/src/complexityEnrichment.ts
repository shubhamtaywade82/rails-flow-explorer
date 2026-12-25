import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";
import { scanComplexity } from "./complexityAnalyzer.js";

/**
 * Attach Prism-derived complexity metadata to graph nodes whose file and label
 * match a scanned class or method. Best-effort: a failed or unavailable scan
 * leaves the graph untouched.
 */
export async function enrichGraphWithComplexity(repoPath: string, graph: FeatureGraph): Promise<FeatureGraph> {
  const scan = await scanComplexity(repoPath);
  if (scan.status !== "ok") return graph;

  const nodes = graph.nodes.map((node) => {
    if (!node.file) return node;
    const fileData = scan.files[node.file];
    if (!fileData) return node;

    const classData = fileData.classes[node.label];
    if (classData) {
      const methodMetrics = Object.values(classData.methods);
      const maxCyclomatic = methodMetrics.reduce((max, metrics) => Math.max(max, metrics.cyclomatic), 0);
      return {
        ...node,
        metadata: {
          ...node.metadata,
          complexity: {
            lines: classData.lines,
            methodCount: methodMetrics.length,
            methods: Object.keys(classData.methods),
            maxCyclomatic,
            instanceVariables: classData.instanceVariables,
            ...(classData.startLine !== undefined ? { startLine: classData.startLine } : {}),
          },
        },
      };
    }

    for (const candidate of Object.values(fileData.classes)) {
      const metrics = candidate.methods[node.label];
      if (!metrics) continue;
      return {
        ...node,
        metadata: {
          ...node.metadata,
          complexity: {
            lines: metrics.lines,
            cyclomatic: metrics.cyclomatic,
            parameters: metrics.parameters,
            nesting: metrics.nesting,
            assignments: metrics.assignments,
            ...(metrics.startLine !== undefined ? { startLine: metrics.startLine } : {}),
          },
        },
      };
    }

    return node;
  });

  return { ...graph, nodes };
}
