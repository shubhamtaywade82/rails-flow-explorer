import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";
import { describe, expect, it } from "vitest";
import { computeVerifiedChangedImpact } from "../src/changedImpactVerification.js";

const FIXTURE = fileURLToPath(new URL("./fixtures/constant-refs", import.meta.url));
const RUBY_WITH_PRISM = spawnSync("ruby", ["-rprism", "-e", "exit 0"]).status === 0;

function node(id: string, kind: GraphNode["kind"], label: string, file?: string): GraphNode {
  return { id, kind, label, file, metadata: {}, evidence: [] };
}

function callEdge(source: string, target: string) {
  return { id: `${source}->${target}`, source, target, kind: "calls" as const, confidence: "inferred" as const, evidence: [] };
}

// Budget and BudgetService are both changed. BudgetService calls Budget, so it must not appear as Budget's caller.
const graph: FeatureGraph = {
  repository: "/repo",
  revision: "abc1234",
  query: "budget",
  generatedAt: "2026-12-07T00:00:00.000Z",
  providers: ["rails-ai-context"],
  nodes: [
    node("model:Budget", "model", "Budget", "app/models/budget.rb"),
    node("service:BudgetService", "service", "BudgetService", "app/services/budget_service.rb"),
    node("service:Messages", "service", "Messages", "app/services/messages.rb"),
    node("file:README.md", "file", "README.md", "README.md"),
  ],
  edges: [
    callEdge("service:BudgetService", "model:Budget"),
    callEdge("service:Messages", "model:Budget"),
    callEdge("file:README.md", "model:Budget"),
  ],
};

describe.skipIf(!RUBY_WITH_PRISM)("computeVerifiedChangedImpact (requires ruby with prism)", () => {
  it("excludes changed symbols and changed files from callers, and verifies the rest against source", async () => {
    const report = await computeVerifiedChangedImpact(FIXTURE, graph, [
      "app/models/budget.rb",
      "app/services/budget_service.rb",
    ]);
    expect(report.matchedSymbols.map((n) => n.id).sort()).toEqual(["model:Budget", "service:BudgetService"]);

    const callers = Object.fromEntries(report.directCallers.map((c) => [c.id, c]));
    // budget_service.rb references Budget but is itself changed, so it is not a caller of the change.
    expect(Object.keys(callers).sort()).toEqual([
      "service:Messages",
      "source-reference:app/controllers/api/v1/budgets_controller.rb",
      "source-reference:app/models/user.rb",
      "source-reference:db/migrate/20260101000000_backfill_budgets.rb",
      "source-reference:lib/tasks/budgets.rake",
      "source-reference:test/models/budget_test.rb",
    ]);
    expect(callers["source-reference:app/models/user.rb"]).toMatchObject({ verification: "confirmed", relation: "association_class_name" });
    expect(callers["service:Messages"]?.verification).toBe("unverified");
    expect(callers["source-reference:app/controllers/api/v1/budgets_controller.rb"]).toMatchObject({
      verification: "confirmed",
      relation: "code",
    });
    expect(callers["source-reference:test/models/budget_test.rb"]).toMatchObject({ verification: "confirmed", relation: "test" });
    expect(report.relatedTests.map((t) => t.file)).toContain("test/models/budget_test.rb");
  });

  it("marks the callers that the source check added, not those the provider reported", async () => {
    const report = await computeVerifiedChangedImpact(FIXTURE, graph, ["app/models/budget.rb", "app/services/budget_service.rb"]);
    const marked = report.directCallers.filter((c) => c.addedFromSource === true).map((c) => c.id);
    expect(marked).toHaveLength(report.verification.addedFromSource);
    expect(marked.every((id) => id.startsWith("source-reference:"))).toBe(true);
    expect(report.directCallers.find((c) => c.id === "service:Messages")).not.toHaveProperty("addedFromSource");
  });

  it("keeps non-Ruby matches out of callers and reports the verification summary", async () => {
    const report = await computeVerifiedChangedImpact(FIXTURE, graph, ["app/models/budget.rb", "app/services/budget_service.rb"]);
    expect(report.textualReferences.map((n) => n.file)).toEqual(["README.md"]);
    expect(report.verification).toMatchObject({ status: "ok", confirmed: 5, unverified: 1, addedFromSource: 5 });
    expect(report.verification.limitations.length).toBeGreaterThan(0);
  });

  it("states skipped verification, not an empty confirmed list, when no changed symbol is a Ruby constant", async () => {
    const report = await computeVerifiedChangedImpact(FIXTURE, graph, ["README.md"]);
    expect(report.verification.status).toBe("skipped");
    expect(report.directCallers).toEqual([]);
  });
});
