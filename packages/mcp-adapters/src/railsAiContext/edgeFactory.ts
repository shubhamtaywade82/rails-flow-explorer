import type { EdgeKind, GraphEdge } from "@rails-flow-explorer/graph-core";

export const RAILS_AI_CONTEXT_PROVIDER = "rails-ai-context";

export interface EdgeSpec {
  source: string;
  target: string;
  kind: EdgeKind;
  confidence: "explicit" | "inferred";
  description: string;
}

/** Construct a normalized GraphEdge attributed to rails-ai-context. */
export function makeRailsEdge(spec: EdgeSpec): GraphEdge {
  return {
    id: `${spec.source}->${spec.kind}->${spec.target}`,
    source: spec.source,
    target: spec.target,
    kind: spec.kind,
    confidence: spec.confidence,
    evidence: [
      {
        provider: RAILS_AI_CONTEXT_PROVIDER,
        kind: spec.confidence === "explicit" ? "rails_metadata" : "static_analysis",
        description: spec.description,
      },
    ],
  };
}
