import { describe, expect, it } from "vitest";
import type { GraphNode } from "@rails-flow-explorer/graph-core";
import { deriveQuery, pathQueryCandidates, rankSearchMatches as rankMatches } from "../src/toolHelpers.js";

const node = (id: string, kind: string, label: string, file?: string): GraphNode => ({
  id, kind, label, ...(file ? { file } : {}), metadata: {}, evidence: [],
}) as GraphNode;

describe("rankMatches", () => {
  it("returns query matches first, labelled by the reason they matched", () => {
    const ranked = rankMatches(
      [
        node("service:Other", "service", "OtherService", "app/services/other.rb"),
        node("service:Billing", "service", "Billing::SubscriptionService", "app/services/billing.rb"),
        node("model:Plan", "model", "Plan", "app/models/subscription_plan.rb"),
        node("controller:Orders", "controller", "OrdersController", "app/controllers/orders_controller.rb"),
      ],
      "Subscription",
    );
    expect(ranked.map((n) => [n.id, n.matchedBy])).toEqual([
      ["service:Billing", "label"],
      ["model:Plan", "file"],
      ["service:Other", "entrypoint"],
      ["controller:Orders", "entrypoint"],
    ]);
  });

  it("never returns non-entrypoint symbols that do not match the query", () => {
    const ranked = rankMatches([node("model:User", "model", "User", "app/models/user.rb")], "invoice");
    expect(ranked).toEqual([]);
  });
});

describe("deriveQuery", () => {
  it("derives a feature query from symbol ids, file paths, and edge sources", () => {
    expect(deriveQuery("model:Order")).toBe("Order");
    expect(deriveQuery("service:Mcp::Tools::PlaceOrder")).toBe("PlaceOrder");
    expect(deriveQuery("route:POST:/orders")).toBe("orders");
    expect(deriveQuery("app/models/order.rb")).toBe("order");
    expect(deriveQuery(undefined, "", "spec/services/checkout_spec.rb")).toBe("checkout_spec");
    expect(deriveQuery()).toBeUndefined();
  });
});

describe("pathQueryCandidates", () => {
  it("tries each endpoint-derived query once, then falls back to routes", () => {
    expect(pathQueryCandidates("service:Mcp::Tools::PlaceOrder", "model:Order")).toEqual(["PlaceOrder", "Order"]);
    expect(pathQueryCandidates("model:Order", "model:Order")).toEqual(["Order"]);
    expect(pathQueryCandidates("", "")).toEqual(["routes"]);
  });
});
