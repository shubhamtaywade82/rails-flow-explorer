import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";
import { describe, expect, it } from "vitest";
import type { McpCaller } from "../src/mcpClient.js";
import { exploreRailsFeature } from "../src/railsAiContext/adapter.js";
import {
  findDeclarationLine,
  findRouteLine,
  locateSourceLines,
  ROUTES_FILE,
} from "../src/railsAiContext/sourceLines.js";

const ROUTES_ONE = ["Rails.application.routes.draw do", '  post "/orders", to: "orders#create"', "end"].join("\n");

const ROUTES_TWO = [
  "Rails.application.routes.draw do",
  '  post "/orders", to: "orders#create"',
  '  post "/orders", to: "orders#create"',
  "end",
].join("\n");

const ANALYZE = [
  "## Models",
  "",
  "### Secret",
  "",
  "**Table:** `secrets`",
  "",
  "## Controllers",
  "",
  "### Api::V1::SecretsController",
  "",
  "**Actions:** create",
  "",
  "## Callbacks",
  "",
  "- Secret: before_save",
  "",
  "## Routes",
  "",
  "- `POST` `/orders` → orders#create",
  "",
].join("\n");

/** A fake caller that answers only rails_analyze_feature; every other tool returns no content. */
function fakeCaller(featureMarkdown: string): McpCaller {
  return {
    async callTool(name) {
      return name === "rails_analyze_feature" ? featureMarkdown : "";
    },
    async listTools() {
      return ["rails_analyze_feature"];
    },
    async close() {},
  };
}

function readerFor(files: Record<string, string>): (file: string) => Promise<string | null> {
  return async (file) => files[file] ?? null;
}

function node(overrides: Partial<GraphNode> & Pick<GraphNode, "id" | "kind" | "label" | "file">): GraphNode {
  return {
    metadata: {},
    evidence: [{ provider: "rails-ai-context", kind: "rails_metadata", file: overrides.file, description: overrides.label }],
    ...overrides,
  };
}

function graphOf(nodes: GraphNode[]): FeatureGraph {
  return {
    repository: "/repo",
    revision: "rev-1",
    query: "Secret",
    nodes,
    edges: [],
    generatedAt: "2026-01-01T00:00:00.000Z",
    providers: ["rails-ai-context"],
  };
}

const CTX = { repository: "/repo", revision: "rev-1", query: "Orders" };

describe("findRouteLine", () => {
  it("returns the line that declares the verb and path once", () => {
    expect(findRouteLine(ROUTES_ONE, "POST", "/orders")).toBe(2);
  });

  it("refuses to choose when two lines declare the same verb and path", () => {
    expect(findRouteLine(ROUTES_TWO, "POST", "/orders")).toBeUndefined();
  });

  it("matches the path with or without its leading slash, and single or double quotes", () => {
    expect(findRouteLine("  get 'orders'", "GET", "/orders")).toBe(1);
    expect(findRouteLine('  get "/orders"', "get", "/orders")).toBe(1);
  });

  it("does not match a different verb for the same path", () => {
    expect(findRouteLine('  get "/orders"', "POST", "/orders")).toBeUndefined();
  });

  it("leaves verbs it does not recognise unlocated", () => {
    expect(findRouteLine('  match "/orders", via: :all', "MATCH", "/orders")).toBeUndefined();
  });

  it("leaves resource routes unlocated, since they declare no literal path", () => {
    expect(findRouteLine("  resources :orders", "POST", "/orders")).toBeUndefined();
  });

  it("ignores a commented-out declaration", () => {
    expect(findRouteLine('  # post "/orders", to: "orders#create"', "POST", "/orders")).toBeUndefined();
  });
});

describe("findDeclarationLine", () => {
  it("returns the line of a class declared once", () => {
    expect(findDeclarationLine("class Secret < ApplicationRecord\nend\n", "Secret")).toBe(1);
  });

  it("matches the last segment of a namespaced controller declared inside its modules", () => {
    const source = "module Api\n  module V1\n    class SecretsController < ApplicationController\n    end\n  end\nend\n";
    expect(findDeclarationLine(source, "Api::V1::SecretsController")).toBe(3);
  });

  it("matches a module declaration, as concerns are", () => {
    expect(findDeclarationLine("module Trackable\nend\n", "Trackable")).toBe(1);
  });

  it("refuses a class declared twice in the same file", () => {
    expect(findDeclarationLine("class Secret\nend\nclass Secret\nend\n", "Secret")).toBeUndefined();
  });

  it("ignores a name that appears only in a comment", () => {
    expect(findDeclarationLine("# class Secret\n", "Secret")).toBeUndefined();
  });

  it("does not match a longer name that shares the prefix", () => {
    expect(findDeclarationLine("class SecretsControllerExtra\nend\n", "SecretsController")).toBeUndefined();
  });

  it("does not match a nested constant of the same name", () => {
    expect(findDeclarationLine("class Secret::Helper\nend\n", "Secret")).toBeUndefined();
  });

  it("refuses a label that is not a Ruby constant path", () => {
    expect(findDeclarationLine("class secret\nend\n", "secret")).toBeUndefined();
    expect(findDeclarationLine("class Secret Thing\nend\n", "Secret Thing")).toBeUndefined();
  });
});

describe("locateSourceLines owner rules", () => {
  it("locates models, controllers, jobs, and callback owners by their declaration", async () => {
    const graph = graphOf([
      node({ id: "model:Secret", kind: "model", label: "Secret", file: "app/models/secret.rb" }),
      node({
        id: "controller:Api::V1::SecretsController",
        kind: "controller",
        label: "Api::V1::SecretsController",
        file: "app/controllers/api/v1/secrets_controller.rb",
      }),
      node({ id: "job:SecretSweepJob", kind: "job", label: "SecretSweepJob", file: "app/jobs/secret_sweep_job.rb" }),
      node({ id: "callback:Secret:before_save", kind: "callback", label: "Secret#before_save", file: "app/models/secret.rb" }),
    ]);
    const located = await locateSourceLines(
      graph,
      readerFor({
        "app/models/secret.rb": "class Secret < ApplicationRecord\nend\n",
        "app/controllers/api/v1/secrets_controller.rb":
          "module Api\n  module V1\n    class SecretsController < ApplicationController\n    end\n  end\nend\n",
        "app/jobs/secret_sweep_job.rb": "\n\nclass SecretSweepJob < ApplicationJob\nend\n",
      })
    );
    const line = (id: string) => located.nodes.find((n) => n.id === id)?.evidence[0]?.startLine;
    expect(line("model:Secret")).toBe(1);
    expect(line("controller:Api::V1::SecretsController")).toBe(3);
    expect(line("job:SecretSweepJob")).toBe(3);
    expect(line("callback:Secret:before_save")).toBe(1);
  });

  it("leaves a record unlocated when its owner is declared twice, or its file is missing", async () => {
    const graph = graphOf([
      node({ id: "model:Dup", kind: "model", label: "Dup", file: "app/models/dup.rb" }),
      node({ id: "model:Missing", kind: "model", label: "Missing", file: "app/models/missing.rb" }),
    ]);
    const located = await locateSourceLines(
      graph,
      readerFor({ "app/models/dup.rb": "class Dup\nend\nclass Dup\nend\n" })
    );
    expect(located.nodes.find((n) => n.id === "model:Dup")?.evidence[0]?.startLine).toBeUndefined();
    expect(located.nodes.find((n) => n.id === "model:Missing")?.evidence[0]?.startLine).toBeUndefined();
  });

  it("reads each file once per call, however many records cite it", async () => {
    const graph = graphOf([
      node({ id: "model:Secret", kind: "model", label: "Secret", file: "app/models/secret.rb" }),
      node({ id: "callback:Secret:before_save", kind: "callback", label: "Secret#before_save", file: "app/models/secret.rb" }),
      node({ id: "callback:Secret:after_save", kind: "callback", label: "Secret#after_save", file: "app/models/secret.rb" }),
    ]);
    let reads = 0;
    await locateSourceLines(graph, async (file) => {
      reads += 1;
      return file === "app/models/secret.rb" ? "class Secret\nend\n" : null;
    });
    expect(reads).toBe(1);
  });

  it("never sets a line on evidence that carries no file or is not rails_metadata", async () => {
    const graph = graphOf([
      {
        id: "table:secrets",
        kind: "database_table",
        label: "secrets",
        metadata: {},
        evidence: [{ provider: "rails-ai-context", kind: "rails_metadata", description: "Table secrets" }],
      },
      {
        id: "service:Secrets::WriteVersion",
        kind: "service",
        label: "Secrets::WriteVersion",
        file: "app/services/secrets/write_version.rb",
        metadata: {},
        evidence: [
          {
            provider: "rails-ai-context",
            kind: "static_analysis",
            file: "app/services/secrets/write_version.rb",
            description: "service",
          },
        ],
      },
    ]);
    const located = await locateSourceLines(graph, readerFor({ "app/services/secrets/write_version.rb": "class WriteVersion\nend\n" }));
    expect(located.nodes.every((n) => n.evidence.every((e) => e.startLine === undefined))).toBe(true);
  });
});

describe("exploreRailsFeature line resolution", () => {
  it("sets startLine on the route's rails_metadata evidence when the declaration is unique", async () => {
    const graph = await exploreRailsFeature({
      ...CTX,
      caller: fakeCaller(ANALYZE),
      readSource: readerFor({ [ROUTES_FILE]: ROUTES_ONE }),
    });
    const route = graph.nodes.find((n) => n.id === "route:POST:/orders");
    expect(route?.evidence.find((e) => e.kind === "rails_metadata")?.startLine).toBe(2);
  });

  it("leaves the route unlocated when its declaration is ambiguous", async () => {
    const graph = await exploreRailsFeature({
      ...CTX,
      caller: fakeCaller(ANALYZE),
      readSource: readerFor({ [ROUTES_FILE]: ROUTES_TWO }),
    });
    const route = graph.nodes.find((n) => n.id === "route:POST:/orders");
    expect(route?.evidence.find((e) => e.kind === "rails_metadata")?.startLine).toBeUndefined();
  });

  it("locates the model and controller the feature analysis names, from their own files", async () => {
    const graph = await exploreRailsFeature({
      ...CTX,
      caller: fakeCaller(ANALYZE),
      readSource: readerFor({
        "app/models/secret.rb": "class Secret < ApplicationRecord\nend\n",
        "app/controllers/api/v1/secrets_controller.rb":
          "module Api\n  module V1\n    class SecretsController < ApplicationController\n    end\n  end\nend\n",
      }),
    });
    const startLineOf = (id: string) => graph.nodes.find((n) => n.id === id)?.evidence.find((e) => e.kind === "rails_metadata" && e.file)?.startLine;
    expect(startLineOf("model:Secret")).toBe(1);
    expect(startLineOf("controller:Api::V1::SecretsController")).toBe(3);
  });

  it("leaves the route unlocated when the routes file cannot be read", async () => {
    const graph = await exploreRailsFeature({ ...CTX, caller: fakeCaller(ANALYZE), readSource: readerFor({}) });
    const route = graph.nodes.find((n) => n.id === "route:POST:/orders");
    expect(route?.evidence.find((e) => e.kind === "rails_metadata")?.startLine).toBeUndefined();
    expect(route?.evidence.find((e) => e.kind === "rails_metadata")?.file).toBe(ROUTES_FILE);
  });

  it("keeps the graph unchanged when no reader is supplied", async () => {
    const graph = await exploreRailsFeature({ ...CTX, caller: fakeCaller(ANALYZE) });
    expect(graph.nodes.every((n) => n.evidence.every((e) => e.startLine === undefined))).toBe(true);
  });
});
