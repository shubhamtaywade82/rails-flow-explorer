import type { McpCaller } from "../src/mcpClient.js";
import { describe, expect, it } from "vitest";
import { exploreRailsFeature } from "../src/railsAiContext/adapter.js";
import { findRouteLine, ROUTES_FILE } from "../src/railsAiContext/sourceLines.js";

const ROUTES_ONE = [
  "Rails.application.routes.draw do",
  '  post "/orders", to: "orders#create"',
  "end",
].join("\n");

const ROUTES_TWO = [
  "Rails.application.routes.draw do",
  '  post "/orders", to: "orders#create"',
  '  post "/orders", to: "orders#create"',
  "end",
].join("\n");

const ANALYZE = ["## Routes", "", "- `POST` `/orders` → orders#create", ""].join("\n");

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

  it("leaves the route unlocated when the routes file cannot be read", async () => {
    const graph = await exploreRailsFeature({ ...CTX, caller: fakeCaller(ANALYZE), readSource: readerFor({}) });
    const route = graph.nodes.find((n) => n.id === "route:POST:/orders");
    expect(route?.evidence.find((e) => e.kind === "rails_metadata")?.startLine).toBeUndefined();
    expect(route?.evidence.find((e) => e.kind === "rails_metadata")?.file).toBe(ROUTES_FILE);
  });

  it("keeps the graph unchanged when no reader is supplied", async () => {
    const graph = await exploreRailsFeature({ ...CTX, caller: fakeCaller(ANALYZE) });
    const route = graph.nodes.find((n) => n.id === "route:POST:/orders");
    expect(route?.evidence.every((e) => e.startLine === undefined)).toBe(true);
  });
});
