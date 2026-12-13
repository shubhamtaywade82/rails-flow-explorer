import { describe, expect, it } from "vitest";
import { FeatureGraphSchema, summarizeSourceLocations, type FeatureGraph, type GraphEvidence, type GraphNode } from "../src/index.js";

const PROVIDER = "rails-ai-context";

function record(overrides: Partial<GraphEvidence> & Pick<GraphEvidence, "kind">): GraphEvidence {
  return { provider: PROVIDER, description: "fixture", ...overrides };
}

function node(id: string, evidence: GraphEvidence[]): GraphNode {
  return { id, kind: "model", label: id, metadata: {}, evidence };
}

function graphOf(nodes: GraphNode[]): FeatureGraph {
  return {
    repository: "/repo",
    revision: "rev-1",
    query: "Secret",
    nodes,
    edges: [],
    generatedAt: "2026-01-01T00:00:00.000Z",
    providers: [PROVIDER],
  };
}

describe("summarizeSourceLocations", () => {
  it("counts a located and an unlocated rails_metadata record, so an unlocated record is reported", () => {
    const graph = graphOf([
      node("model:Secret", [record({ kind: "rails_metadata", file: "app/models/secret.rb", startLine: 1 })]),
      node("controller:SecretsController", [record({ kind: "rails_metadata", file: "app/controllers/secrets_controller.rb" })]),
    ]);
    expect(summarizeSourceLocations(graph)).toEqual({ located: 1, unlocated: 1 });
  });

  it("leaves out rails_metadata records that cite no file, since they cannot be located by definition", () => {
    const graph = graphOf([node("table:secrets", [record({ kind: "rails_metadata", description: "Table secrets" })])]);
    expect(summarizeSourceLocations(graph)).toEqual({ located: 0, unlocated: 0 });
  });

  it("counts only rails_metadata, so whole-file evidence does not inflate the unlocated count", () => {
    const graph = graphOf([
      node("test:spec", [record({ kind: "source_reference", file: "spec/models/secret_spec.rb" })]),
      node("service:Secrets::WriteVersion", [record({ kind: "static_analysis", file: "app/services/secrets/write_version.rb" })]),
    ]);
    expect(summarizeSourceLocations(graph)).toEqual({ located: 0, unlocated: 0 });
  });

  it("counts rails_metadata evidence on edges as well as nodes", () => {
    const graph: FeatureGraph = {
      ...graphOf([node("model:A", []), node("model:B", [])]),
      edges: [
        {
          id: "e1",
          source: "model:A",
          target: "model:B",
          kind: "calls",
          confidence: "explicit",
          evidence: [record({ kind: "rails_metadata", file: "app/models/a.rb" })],
        },
      ],
    };
    expect(summarizeSourceLocations(graph)).toEqual({ located: 0, unlocated: 1 });
  });
});

describe("FeatureGraphSchema sourceLocations", () => {
  it("accepts a summary and rejects a negative count", () => {
    const valid = { ...graphOf([]), sourceLocations: { located: 2, unlocated: 1 } };
    expect(FeatureGraphSchema.safeParse(valid).success).toBe(true);
    const negative = { ...graphOf([]), sourceLocations: { located: -1, unlocated: 0 } };
    expect(FeatureGraphSchema.safeParse(negative).success).toBe(false);
  });

  it("accepts a graph without a summary, which is the shape before this field existed", () => {
    expect(FeatureGraphSchema.safeParse(graphOf([])).success).toBe(true);
  });
});
