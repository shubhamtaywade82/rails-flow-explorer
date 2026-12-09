import { beforeEach, describe, expect, it, vi } from "vitest";
import { FeatureGraphSchema, type FeatureGraph, type GraphNode } from "@rails-flow-explorer/graph-core";
import { enrichGraphWithYard, type YardOptions } from "../src/yardDocs/enrich.js";
import {
  scanYardDocs,
  YARD_DID_NOT_COMPLETE,
  YARD_NOT_RUNNABLE,
  type YardObject,
} from "../src/yardDocs/scan.js";

vi.mock("../src/yardDocs/scan.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/yardDocs/scan.js")>()),
  scanYardDocs: vi.fn(),
}));

const OPTIONS: YardOptions = { mode: "auto", stateRoot: "/unused" };

const GRAPH: FeatureGraph = {
  repository: "shop",
  revision: "r1",
  query: "checkout",
  generatedAt: "2026-12-09T00:00:00.000Z",
  providers: ["rails-ai-context"],
  nodes: [
    {
      id: "service:CheckoutService",
      kind: "service",
      label: "CheckoutService",
      file: "app/services/checkout_service.rb",
      metadata: {},
      evidence: [{ provider: "rails-ai-context", kind: "rails_metadata", description: "Service CheckoutService" }],
    },
    { id: "model:Order", kind: "model", label: "Order", file: "app/models/order.rb", metadata: {}, evidence: [] },
    { id: "model:Ghost", kind: "model", label: "Ghost", file: "app/models/order.rb", metadata: {}, evidence: [] },
  ],
  edges: [
    {
      id: "e1",
      source: "service:CheckoutService",
      target: "model:Order",
      kind: "writes",
      confidence: "inferred",
      evidence: [{ provider: "rails-ai-context", kind: "rails_metadata", description: "writes Order" }],
    },
  ],
};

const CHECKOUT: YardObject = {
  path: "CheckoutService",
  file: "app/services/checkout_service.rb",
  line: 5,
  summary: "Orchestrates the checkout transaction.",
};
const UNDOCUMENTED_ORDER: YardObject = { path: "Order", file: "app/models/order.rb", line: 1, summary: "" };
/** Same constant name as Ghost, but in another file: must not match Ghost. */
const GHOST_ELSEWHERE: YardObject = { path: "Ghost", file: "app/models/other.rb", line: 2, summary: "Elsewhere." };

function nodeById(graph: FeatureGraph, id: string): GraphNode {
  const node = graph.nodes.find((candidate) => candidate.id === id);
  if (!node) throw new Error(`missing node ${id}`);
  return node;
}

describe("enrichGraphWithYard", () => {
  beforeEach(() => {
    vi.mocked(scanYardDocs).mockReset();
  });

  it("never scans, and records unavailable with the disabled reason, when RFE_YARD is off", async () => {
    const result = await enrichGraphWithYard("/repo", GRAPH, { mode: "off", stateRoot: "/unused" });
    expect(scanYardDocs).not.toHaveBeenCalled();
    expect(result.nodes).toEqual(GRAPH.nodes);
    expect(result.coverage).toEqual([
      { provider: "rfe-yard", capability: "yard_docs", status: "unavailable", edges: 0, withdrawnEdges: 0, reason: "disabled by RFE_YARD=off" },
    ]);
  });

  it.each([
    ["unavailable", YARD_NOT_RUNNABLE],
    ["failed", YARD_DID_NOT_COMPLETE],
  ] as const)("records %s coverage with its fixed reason and makes no documentation claim", async (status, reason) => {
    vi.mocked(scanYardDocs).mockResolvedValue({ status, reason });
    const result = await enrichGraphWithYard("/repo", GRAPH, OPTIONS);
    expect(result.nodes).toEqual(GRAPH.nodes);
    expect(result.coverage).toEqual([
      { provider: "rfe-yard", capability: "yard_docs", status: "unavailable", edges: 0, withdrawnEdges: 0, reason },
    ]);
  });

  it("attaches yard_doc evidence only to a documented object matched by both file and constant name", async () => {
    vi.mocked(scanYardDocs).mockResolvedValue({ status: "ok", objects: [CHECKOUT, UNDOCUMENTED_ORDER, GHOST_ELSEWHERE] });
    const result = await enrichGraphWithYard("/repo", GRAPH, OPTIONS);
    expect(nodeById(result, "service:CheckoutService").evidence.at(-1)).toEqual({
      provider: "rfe-yard",
      kind: "yard_doc",
      file: "app/services/checkout_service.rb",
      startLine: 5,
      description: "YARD: Orchestrates the checkout transaction.",
    });
    expect(nodeById(result, "model:Order").evidence).toEqual([]);
    expect(nodeById(result, "model:Ghost").evidence).toEqual([]);
  });

  it("keeps the edges and earlier coverage records, and adds one available record", async () => {
    const prior = { provider: "rfe-prism", capability: "constant_references", status: "available" as const, edges: 1, withdrawnEdges: 0 };
    vi.mocked(scanYardDocs).mockResolvedValue({ status: "ok", objects: [CHECKOUT] });
    const result = await enrichGraphWithYard("/repo", { ...GRAPH, coverage: [prior] }, OPTIONS);
    expect(result.edges).toEqual(GRAPH.edges);
    expect(result.coverage).toEqual([
      prior,
      { provider: "rfe-yard", capability: "yard_docs", status: "available", edges: 0, withdrawnEdges: 0 },
    ]);
  });

  it("omits startLine when YARD reports no line for the object", async () => {
    vi.mocked(scanYardDocs).mockResolvedValue({ status: "ok", objects: [{ ...CHECKOUT, line: null }] });
    const result = await enrichGraphWithYard("/repo", GRAPH, OPTIONS);
    expect(nodeById(result, "service:CheckoutService").evidence.at(-1)).not.toHaveProperty("startLine");
  });

  it("produces a graph that still satisfies the FeatureGraph contract", async () => {
    vi.mocked(scanYardDocs).mockResolvedValue({ status: "ok", objects: [CHECKOUT] });
    const result = await enrichGraphWithYard("/repo", GRAPH, OPTIONS);
    expect(() => FeatureGraphSchema.parse(result)).not.toThrow();
  });

  it("skips the scan for an empty graph", async () => {
    const empty: FeatureGraph = { ...GRAPH, nodes: [], edges: [] };
    expect(await enrichGraphWithYard("/repo", empty, OPTIONS)).toEqual(empty);
    expect(scanYardDocs).not.toHaveBeenCalled();
  });
});
