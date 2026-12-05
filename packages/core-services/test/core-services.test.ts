import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { CacheStore, computeChangedImpact } from "../src/index.js";

describe("@rails-flow-explorer/core-services", () => {
  it("computes changed impact and persists repositories in CacheStore", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-cs-"));
    const cache = new CacheStore(path.join(tmp, "cache.db"));
    try {
      cache.upsertRepo({
        id: "r1",
        name: "app",
        path: "/tmp/app",
        branch: "main",
        revision: "abc1234",
        updatedAt: "2026-12-04T00:00:00.000Z",
      });
      expect(cache.getRepo("r1")?.name).toBe("app");

      const graph: FeatureGraph = {
        repository: "/tmp/app",
        revision: "abc1234",
        query: "checkout",
        generatedAt: "2026-12-04T00:00:00.000Z",
        providers: ["rails-ai-context"],
        nodes: [
          { id: "controller:OrdersController", kind: "controller", label: "OrdersController", file: "app/controllers/orders_controller.rb", metadata: {}, evidence: [] },
          { id: "service:Orders::Create", kind: "service", label: "Orders::Create", file: "app/services/orders/create.rb", metadata: {}, evidence: [] },
        ],
        edges: [
          { id: "e1", source: "controller:OrdersController", target: "service:Orders::Create", kind: "calls", confidence: "inferred", evidence: [] },
        ],
      };
      const changed = computeChangedImpact(graph, ["app/services/orders/create.rb"]);
      expect(changed.matchedSymbols.map((n) => n.id)).toEqual(["service:Orders::Create"]);
      expect(changed.directCallers.map((n) => n.id)).toEqual(["controller:OrdersController"]);
    } finally {
      cache.close();
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
