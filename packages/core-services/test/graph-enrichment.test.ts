import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { scanConstantReferences } from "../src/constantReferences/scan.js";
import { enrichGraphFromRubySource } from "../src/graphEnrichment.js";

vi.mock("../src/constantReferences/scan.js", () => ({ scanConstantReferences: vi.fn() }));

const GRAPH: FeatureGraph = {
  repository: "sample-rails",
  revision: "abc123",
  query: "Order",
  generatedAt: "2026-12-08T00:00:00.000Z",
  providers: ["rails-ai-context"],
  nodes: [
    {
      id: "model:Order",
      kind: "model",
      label: "Order",
      file: "app/models/order.rb",
      metadata: {},
      evidence: [{ provider: "rails-ai-context", kind: "rails_metadata", description: "Model Order" }],
    },
  ],
  edges: [],
};

describe("enrichGraphFromRubySource capability coverage", () => {
  beforeEach(() => {
    vi.mocked(scanConstantReferences).mockReset();
  });

  it("records Prism as unavailable with a fixed reason when the scan does not complete", async () => {
    vi.mocked(scanConstantReferences).mockResolvedValueOnce({
      status: "unavailable",
      reason: "ruby is not runnable: spawn ruby ENOENT",
    });

    const out = await enrichGraphFromRubySource("/repo", GRAPH);

    expect(out.coverage).toEqual([
      {
        provider: "rfe-prism",
        capability: "constant_references",
        status: "unavailable",
        edges: 0,
        withdrawnEdges: 0,
        reason: "constant scan did not complete",
      },
    ]);
    expect(JSON.stringify(out)).not.toContain("ENOENT");
    expect(out.nodes).toEqual(GRAPH.nodes);
    expect(out.edges).toEqual([]);
  });

  it("records Prism as available when the scan completes with nothing to add", async () => {
    vi.mocked(scanConstantReferences).mockResolvedValueOnce({
      status: "ok",
      scannedFiles: 0,
      parseErrors: [],
      references: [],
      definitions: [],
    });

    const out = await enrichGraphFromRubySource("/repo", GRAPH);

    expect(out.coverage).toEqual([
      { provider: "rfe-prism", capability: "constant_references", status: "available", edges: 0, withdrawnEdges: 0 },
    ]);
    expect(out.nodes).toEqual(GRAPH.nodes);
  });
});
