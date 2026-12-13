import type { FeatureGraph, SourceLocationSummary } from "./schema.js";

/**
 * Count the rails_metadata evidence records that cite a file. A record with a line is located; one without
 * is unlocated and stays in the count, so a missing line is reported rather than dropped.
 */
export function summarizeSourceLocations(graph: Pick<FeatureGraph, "nodes" | "edges">): SourceLocationSummary {
  const records = [...graph.nodes.flatMap((node) => node.evidence), ...graph.edges.flatMap((edge) => edge.evidence)];
  let located = 0;
  let unlocated = 0;
  for (const record of records) {
    if (record.kind !== "rails_metadata" || !record.file) continue;
    if (record.startLine === undefined) unlocated += 1;
    else located += 1;
  }
  return { located, unlocated };
}
