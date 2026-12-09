import { describe, expect, it } from "vitest";
import {
  FeatureGraphSchema,
  buildSequenceSteps,
  computeImpact,
  findReachableSources,
  findReachableTargets,
  findShortestPath,
  mergeFeatureGraphs,
  sliceByMode,
  type FeatureGraph,
} from "../src/index.js";

function makeSampleGraph(): FeatureGraph {
  return {
    repository: "/repos/sentinel-vault",
    revision: "abc1234",
    query: "secret",
    generatedAt: "2026-12-04T00:00:00.000Z",
    providers: ["rails-ai-context"],
    nodes: [
      {
        id: "route:POST:/api/v1/secrets",
        kind: "route",
        label: "POST /api/v1/secrets",
        file: "config/routes.rb",
        metadata: { path: "/api/v1/secrets", verb: "POST" },
        evidence: [
          {
            provider: "rails-ai-context",
            kind: "rails_metadata",
            file: "config/routes.rb",
            description: "Matched route entry",
          },
        ],
      },
      {
        id: "controller:Api::V1::SecretsController#create",
        kind: "controller",
        label: "Api::V1::SecretsController#create",
        file: "app/controllers/api/v1/secrets_controller.rb",
        startLine: 15,
        endLine: 30,
        metadata: { action: "create" },
        evidence: [
          {
            provider: "rails-ai-context",
            kind: "rails_metadata",
            file: "app/controllers/api/v1/secrets_controller.rb",
            startLine: 15,
            description: "Controller action",
          },
        ],
      },
      {
        id: "service:Secrets::WriteVersion",
        kind: "service",
        label: "Secrets::WriteVersion.call",
        file: "app/services/secrets/write_version.rb",
        startLine: 4,
        endLine: 38,
        metadata: {},
        evidence: [
          {
            provider: "rails-ai-context",
            kind: "static_analysis",
            file: "app/services/secrets/write_version.rb",
            description: "Service object",
          },
        ],
      },
      {
        id: "model:VaultSecret",
        kind: "model",
        label: "VaultSecret",
        file: "app/models/vault_secret.rb",
        metadata: { table: "vault_secrets" },
        evidence: [
          {
            provider: "rails-ai-context",
            kind: "rails_metadata",
            description: "ActiveRecord model",
          },
        ],
      },
      {
        id: "table:vault_secrets",
        kind: "database_table",
        label: "vault_secrets",
        file: "db/schema.rb",
        metadata: {},
        evidence: [
          {
            provider: "rails-ai-context",
            kind: "rails_metadata",
            description: "Schema table",
          },
        ],
      },
      {
        id: "test:spec/requests/secrets_spec.rb",
        kind: "test",
        label: "spec/requests/secrets_spec.rb",
        file: "spec/requests/secrets_spec.rb",
        metadata: {},
        evidence: [
          {
            provider: "rails-ai-context",
            kind: "source_reference",
            file: "spec/requests/secrets_spec.rb",
            description: "Request spec",
          },
        ],
      },
    ],
    edges: [
      {
        id: "e1",
        source: "route:POST:/api/v1/secrets",
        target: "controller:Api::V1::SecretsController#create",
        kind: "routes_to",
        confidence: "explicit",
        evidence: [
          {
            provider: "rails-ai-context",
            kind: "rails_metadata",
            description: "Route maps to SecretsController#create",
          },
        ],
      },
      {
        id: "e2",
        source: "controller:Api::V1::SecretsController#create",
        target: "service:Secrets::WriteVersion",
        kind: "calls",
        confidence: "inferred",
        evidence: [
          {
            provider: "rails-ai-context",
            kind: "static_analysis",
            file: "app/controllers/api/v1/secrets_controller.rb",
            description: "Controller calls WriteVersion",
          },
        ],
      },
      {
        id: "e3",
        source: "service:Secrets::WriteVersion",
        target: "model:VaultSecret",
        kind: "writes",
        confidence: "inferred",
        evidence: [
          {
            provider: "rails-ai-context",
            kind: "static_analysis",
            description: "Service writes VaultSecret",
          },
        ],
      },
      {
        id: "e4",
        source: "model:VaultSecret",
        target: "table:vault_secrets",
        kind: "depends_on",
        confidence: "explicit",
        evidence: [
          {
            provider: "rails-ai-context",
            kind: "rails_metadata",
            description: "Model backed by vault_secrets",
          },
        ],
      },
      {
        id: "e5",
        source: "controller:Api::V1::SecretsController#create",
        target: "test:spec/requests/secrets_spec.rb",
        kind: "tested_by",
        confidence: "inferred",
        evidence: [
          {
            provider: "rails-ai-context",
            kind: "source_reference",
            description: "Covered by request spec",
          },
        ],
      },
    ],
  };
}

describe("graph-core", () => {
  it("validates normalized FeatureGraph payloads", () => {
    const graph = makeSampleGraph();
    expect(() => FeatureGraphSchema.parse(graph)).not.toThrow();
    expect(() =>
      FeatureGraphSchema.parse({
        ...graph,
        edges: [{ ...graph.edges[0], confidence: "guessed" }],
      })
    ).toThrow();
  });

  it("rejects edges that carry no evidence record", () => {
    const graph = makeSampleGraph();
    expect(() =>
      FeatureGraphSchema.parse({
        ...graph,
        edges: [{ ...graph.edges[0], evidence: [] }],
      })
    ).toThrow(/at least one evidence record/i);
  });

  it("validates capability coverage and merges it across provider graphs", () => {
    const base = makeSampleGraph();
    const record = {
      provider: "rails-ai-context",
      capability: "rails_dependency_graph",
      status: "available" as const,
      edges: 2,
      withdrawnEdges: 1,
    };
    expect(() => FeatureGraphSchema.parse({ ...base, coverage: [record] })).not.toThrow();
    expect(() =>
      FeatureGraphSchema.parse({ ...base, coverage: [{ ...record, status: "partial" }] })
    ).toThrow();

    const merged = mergeFeatureGraphs([
      { ...base, coverage: [record] },
      { ...base, coverage: [{ ...record, capability: "rails_get_job_pattern" }] },
    ]);
    expect(merged.coverage?.map((c) => c.capability)).toEqual(["rails_dependency_graph", "rails_get_job_pattern"]);
  });

  it("slices graph by explorer mode", () => {
    const graph = makeSampleGraph();
    const dataFlow = sliceByMode(graph, "data_flow");
    expect(dataFlow.nodes.map((n) => n.id)).toEqual([
      "service:Secrets::WriteVersion",
      "model:VaultSecret",
      "table:vault_secrets",
    ]);

    const featureFlow = sliceByMode(graph, "feature_flow");
    expect(featureFlow.nodes).toHaveLength(6);
  });

  it("finds shortest path between two symbols", () => {
    const graph = makeSampleGraph();
    const path = findShortestPath(
      graph,
      "route:POST:/api/v1/secrets",
      "model:VaultSecret"
    );
    expect(path).toEqual([
      "route:POST:/api/v1/secrets",
      "controller:Api::V1::SecretsController#create",
      "service:Secrets::WriteVersion",
      "model:VaultSecret",
    ]);
  });

  it("separates invocation callers from data/association/test impact", () => {
    const base = makeSampleGraph();
    const graph: FeatureGraph = {
      ...base,
      nodes: [
        ...base.nodes,
        {
          id: "model:AuditLog",
          kind: "model",
          label: "AuditLog",
          metadata: {},
          evidence: [],
        },
      ],
      edges: [
        ...base.edges,
        {
          id: "e6",
          source: "model:AuditLog",
          target: "model:VaultSecret",
          kind: "belongs_to",
          confidence: "explicit",
          evidence: [{ provider: "rails-ai-context", kind: "rails_metadata", description: "belongs_to" }],
        },
      ],
    };

    const serviceImpact = computeImpact(graph, "service:Secrets::WriteVersion");
    expect(serviceImpact.directCallers.map((n) => n.id)).toEqual([
      "controller:Api::V1::SecretsController#create",
    ]);
    expect(serviceImpact.transitiveCallers.map((n) => n.id)).toEqual([
      "route:POST:/api/v1/secrets",
    ]);
    expect(serviceImpact.relatedTests.map((n) => n.id)).toEqual([
      "test:spec/requests/secrets_spec.rb",
    ]);
    expect(serviceImpact.dataDependents?.map((n) => n.id)).toEqual([
      "model:VaultSecret",
    ]);

    const modelImpact = computeImpact(graph, "model:VaultSecret");
    expect(modelImpact.directCallers).toEqual([]);
    expect(modelImpact.transitiveCallers).toEqual([]);
    expect(modelImpact.dataDependents?.map((n) => n.id).sort()).toEqual([
      "model:AuditLog",
      "service:Secrets::WriteVersion",
      "table:vault_secrets",
    ]);
  });

  it("reports mixin includes as consumers, not invocation callers", () => {
    const base = makeSampleGraph();
    const graph: FeatureGraph = {
      ...base,
      nodes: [
        ...base.nodes,
        { id: "concern:Auditable", kind: "concern", label: "Auditable", file: "app/controllers/concerns/auditable.rb", metadata: {}, evidence: [] },
        { id: "controller:ReportsController", kind: "controller", label: "ReportsController", file: "app/controllers/reports_controller.rb", metadata: {}, evidence: [] },
        { id: "controller:AdminController", kind: "controller", label: "AdminController", file: "app/controllers/admin_controller.rb", metadata: {}, evidence: [] },
        { id: "controller:BothController", kind: "controller", label: "BothController", file: "app/controllers/both_controller.rb", metadata: {}, evidence: [] },
        { id: "service:Audit::Record", kind: "service", label: "Audit::Record", file: "app/services/audit/record.rb", metadata: {}, evidence: [] },
      ],
      edges: [
        ...base.edges,
        { id: "m1", source: "controller:ReportsController", target: "concern:Auditable", kind: "includes", confidence: "explicit", evidence: [] },
        { id: "m2", source: "controller:AdminController", target: "concern:Auditable", kind: "includes", confidence: "inferred", evidence: [] },
        { id: "m3", source: "controller:BothController", target: "concern:Auditable", kind: "includes", confidence: "explicit", evidence: [] },
        { id: "m4", source: "controller:BothController", target: "concern:Auditable", kind: "calls", confidence: "explicit", evidence: [] },
        { id: "m5", source: "service:Audit::Record", target: "concern:Auditable", kind: "calls", confidence: "explicit", evidence: [] },
      ],
    };

    const impact = computeImpact(graph, "concern:Auditable");
    expect(impact.directCallers.map((n) => n.id)).toEqual(["service:Audit::Record"]);
    expect(impact.mixinConsumers?.map((n) => n.id).sort()).toEqual([
      "controller:AdminController",
      "controller:BothController",
      "controller:ReportsController",
    ]);

    const includingImpact = computeImpact(graph, "controller:ReportsController");
    expect(includingImpact.mixinConsumers).toEqual([]);
  });

  it("builds sequence steps over flow edges only and excludes data/schema links", () => {
    const graph = makeSampleGraph();
    const steps = buildSequenceSteps(graph, "route:POST:/api/v1/secrets");
    expect(steps.map((s) => s.edgeId)).toEqual(["e1", "e2"]);
    expect(steps[0]?.order).toBe(1);
  });

  it("merges multi-provider graphs and combines evidence", () => {
    const g1 = makeSampleGraph();
    const g2: FeatureGraph = {
      ...makeSampleGraph(),
      providers: ["codegraph"],
      edges: [
        {
          id: "e2",
          source: "controller:Api::V1::SecretsController#create",
          target: "service:Secrets::WriteVersion",
          kind: "calls",
          confidence: "inferred",
          evidence: [
            {
              provider: "codegraph",
              kind: "static_analysis",
              description: "Call graph confirmed",
            },
          ],
        },
      ],
    };

    const merged = mergeFeatureGraphs([g1, g2]);
    expect(merged.providers).toEqual(["rails-ai-context", "codegraph"]);
    const edge = merged.edges.find((e) => e.id === "e2");
    expect(edge?.evidence).toHaveLength(2);
  });

  it("computes directed reachable targets and sources for smart path filtering", () => {
    const graph = makeSampleGraph();
    const targetsFromService = findReachableTargets(graph, "service:Secrets::WriteVersion");
    expect([...targetsFromService].sort()).toEqual(["model:VaultSecret", "table:vault_secrets"]);
    expect(targetsFromService.has("route:POST:/api/v1/secrets")).toBe(false);

    const sourcesToService = findReachableSources(graph, "service:Secrets::WriteVersion");
    expect([...sourcesToService].sort()).toEqual([
      "controller:Api::V1::SecretsController#create",
      "route:POST:/api/v1/secrets",
    ]);
    expect(sourcesToService.has("model:VaultSecret")).toBe(false);
  });

  it("enforces graph integrity invariants, has_one edges, and deterministic merge precedence", () => {
    const base = makeSampleGraph();
    expect(() =>
      FeatureGraphSchema.parse({
        ...base,
        edges: [{ ...base.edges[0], kind: "has_one" }],
      })
    ).not.toThrow();

    expect(() =>
      FeatureGraphSchema.parse({
        ...base,
        nodes: [...base.nodes, { ...base.nodes[0] }],
      })
    ).toThrow(/duplicate node/i);

    expect(() =>
      FeatureGraphSchema.parse({
        ...base,
        edges: [{ ...base.edges[0], target: "missing:Node" }],
      })
    ).toThrow(/missing.*target/i);

    expect(() =>
      FeatureGraphSchema.parse({
        ...base,
        nodes: [{ ...base.nodes[1]!, startLine: 30, endLine: 10 }],
      })
    ).toThrow(/line range/i);

    const gObserved: FeatureGraph = {
      ...base,
      providers: ["runtime"],
      edges: [
        {
          ...base.edges[1]!,
          confidence: "observed",
          evidence: [...base.edges[1]!.evidence],
        },
      ],
    };
    const merged = mergeFeatureGraphs([base, gObserved]);
    const e2 = merged.edges.find((e) => e.id === "e2");
    expect(e2?.confidence).toBe("observed");
    expect(e2?.evidence).toHaveLength(1);

    expect(() =>
      mergeFeatureGraphs([base, { ...base, repository: "/repos/other-app" }])
    ).toThrow(/repository mismatch/i);
  });
});
