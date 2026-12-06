import { describe, expect, it } from "vitest";
import type { GraphNode } from "@rails-flow-explorer/graph-core";
import { rankSearchMatches as rankMatches } from "../src/toolHelpers.js";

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
