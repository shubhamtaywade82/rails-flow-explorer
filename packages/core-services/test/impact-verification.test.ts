import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { computeImpact, type FeatureGraph, type GraphNode } from "@rails-flow-explorer/graph-core";
import { describe, expect, it } from "vitest";
import type { ConstantReference } from "../src/constantReferences/scan.js";
import { applyReferenceVerification, computeVerifiedImpact } from "../src/impactVerification.js";

const FIXTURE = fileURLToPath(new URL("./fixtures/constant-refs", import.meta.url));
const RUBY_WITH_PRISM = spawnSync("ruby", ["-rprism", "-e", "exit 0"]).status === 0;

function node(id: string, kind: GraphNode["kind"], label: string, file?: string): GraphNode {
  return { id, kind, label, file, metadata: {}, evidence: [] };
}

function callEdge(source: string, target: string) {
  return { id: `${source}->${target}`, source, target, kind: "calls" as const, confidence: "inferred" as const, evidence: [] };
}

const focus = node("model:Budget", "model", "Budget", "app/models/budget.rb");
const graph: FeatureGraph = {
  repository: "/repo",
  revision: "abc1234",
  query: "Budget",
  generatedAt: "2026-12-07T00:00:00.000Z",
  providers: ["rails-ai-context"],
  nodes: [
    focus,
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

const refs: ConstantReference[] = [
  { file: "app/services/budget_service.rb", line: 3, raw: "Budget", resolved: "Budget", relation: "code" },
  { file: "app/controllers/api/v1/budgets_controller.rb", line: 5, raw: "Budget", resolved: "Budget", relation: "code" },
  { file: "test/models/budget_test.rb", line: 5, raw: "Budget", resolved: "Budget", relation: "test" },
  { file: "app/models/budget.rb", line: 2, raw: "Budget", resolved: "Budget", relation: "code" },
];

describe("applyReferenceVerification", () => {
  const impact = computeImpact(graph, "model:Budget");

  it("keeps non-Ruby matches out of callers and lists them as textual references", () => {
    const verified = applyReferenceVerification(impact, { status: "ok", scannedFiles: 4, parseErrors: [], references: refs }, focus);
    expect(verified.textualReferences.map((n) => n.file)).toEqual(["README.md"]);
    expect(verified.directCallers.some((c) => c.file === "README.md")).toBe(false);
  });

  it("confirms callers the source resolves, and marks provider callers without a source reference as unverified", () => {
    const verified = applyReferenceVerification(impact, { status: "ok", scannedFiles: 4, parseErrors: [], references: refs }, focus);
    const byFile = Object.fromEntries(verified.directCallers.map((c) => [c.file, c]));
    expect(byFile["app/services/budget_service.rb"]).toMatchObject({ verification: "confirmed", relation: "code", lines: [3] });
    expect(byFile["app/services/messages.rb"]).toMatchObject({ verification: "unverified" });
    expect(byFile["app/services/messages.rb"]?.relation).toBeUndefined();
  });

  it("adds files the source resolves that the provider did not report, and never the focus file itself", () => {
    const verified = applyReferenceVerification(impact, { status: "ok", scannedFiles: 4, parseErrors: [], references: refs }, focus);
    const added = verified.directCallers.filter((c) => c.id.startsWith("source-reference:"));
    expect(added.map((c) => [c.file, c.relation])).toEqual([
      ["app/controllers/api/v1/budgets_controller.rb", "code"],
      ["test/models/budget_test.rb", "test"],
    ]);
    expect(verified.directCallers.some((c) => c.file === "app/models/budget.rb")).toBe(false);
    expect(verified.relatedTests.map((t) => t.file)).toContain("test/models/budget_test.rb");
    expect(verified.verification).toMatchObject({ status: "ok", confirmed: 3, unverified: 1, addedFromSource: 2 });
  });

  it("deduplicates Prism test references against existing graph relatedTests", () => {
    const withGraphTest: FeatureGraph = {
      ...graph,
      nodes: [...graph.nodes, node("test:test/models/budget_test.rb", "test", "test/models/budget_test.rb", "test/models/budget_test.rb")],
      edges: [...graph.edges, { id: "t1", source: "model:Budget", target: "test:test/models/budget_test.rb", kind: "tested_by", confidence: "inferred", evidence: [] }],
    };
    const verified = applyReferenceVerification(computeImpact(withGraphTest, "model:Budget"), { status: "ok", scannedFiles: 4, parseErrors: [], references: refs }, focus);
    expect(verified.relatedTests.filter((t) => t.file === "test/models/budget_test.rb")).toHaveLength(1);
  });

  it("always states what static verification does not establish", () => {
    const verified = applyReferenceVerification(impact, { status: "ok", scannedFiles: 4, parseErrors: [], references: refs }, focus);
    expect(verified.verification.limitations.join(" ")).toMatch(/accessor/i);
    expect(verified.verification.limitations.join(" ")).toMatch(/dynamic dispatch/i);
    expect(verified.verification.limitations.join(" ")).toMatch(/static source analysis/i);
  });

  it("lists confirmed callers before unverified ones", () => {
    const verified = applyReferenceVerification(impact, { status: "ok", scannedFiles: 4, parseErrors: [], references: refs }, focus);
    const verdicts = verified.directCallers.map((c) => c.verification);
    expect(verdicts.lastIndexOf("confirmed")).toBeLessThan(verdicts.indexOf("unverified"));
  });

  it("reports an unavailable scan without confirming anything, and keeps textual references separate", () => {
    const verified = applyReferenceVerification(impact, { status: "unavailable", reason: "ruby is not runnable" }, focus);
    expect(verified.directCallers.every((c) => c.verification === "unverified")).toBe(true);
    expect(verified.textualReferences.map((n) => n.file)).toEqual(["README.md"]);
    expect(verified.verification).toMatchObject({
      status: "unavailable",
      reason: "ruby is not runnable",
      confirmed: 0,
      unverified: 2,
      addedFromSource: 0,
    });
  });

  it("states that verification was skipped when the focus is not a Ruby constant", () => {
    const verified = applyReferenceVerification(impact, { status: "skipped", reason: "focus is not a Ruby constant" }, focus);
    expect(verified.verification.status).toBe("skipped");
    expect(verified.directCallers.every((c) => c.verification === "unverified")).toBe(true);
  });
});

describe.skipIf(!RUBY_WITH_PRISM)("computeVerifiedImpact (requires ruby with prism)", () => {
  it("verifies provider callers against the fixture's Ruby source end to end", async () => {
    const verified = await computeVerifiedImpact(FIXTURE, graph, "model:Budget");
    expect(verified.verification.status).toBe("ok");
    const byFile = Object.fromEntries(verified.directCallers.map((c) => [c.file, c.verification]));
    expect(byFile["app/services/budget_service.rb"]).toBe("confirmed");
    expect(byFile["app/services/messages.rb"]).toBe("unverified");
    expect(byFile["app/controllers/api/v1/budgets_controller.rb"]).toBe("confirmed");
    expect(byFile["test/models/budget_test.rb"]).toBe("confirmed");
    expect(verified.textualReferences.map((n) => n.file)).toEqual(["README.md"]);
  });

  it("does not run the scan for a focus that is not a constant", async () => {
    const plain = { ...graph, nodes: [node("file:x", "file", "x.rb", "app/x.rb")] };
    const verified = await computeVerifiedImpact(FIXTURE, plain, "file:x");
    expect(verified.verification.status).toBe("skipped");
  });
});
