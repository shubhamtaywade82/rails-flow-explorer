import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CacheStore, RepoService } from "@rails-flow-explorer/core-services";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { createRfeMcpServer } from "../src/index.js";

const execFileAsync = promisify(execFile);

interface Envelope<T> {
  schemaVersion: string;
  repository: string | null;
  revision: string | null;
  generatedAt: string;
  providers: string[];
  truncated: boolean;
  data: T;
  evidence: Array<{ description: string }>;
  unverifiedNotes: string[];
}

function makeFixtureGraph(repository: string, revision: string, query: string): FeatureGraph {
  return {
    repository,
    revision,
    query,
    generatedAt: "2026-12-04T00:00:00.000Z",
    providers: ["rails-ai-context"],
    nodes: [
      { id: "route:POST:/orders", kind: "route", label: "POST /orders", file: "config/routes.rb", metadata: {}, evidence: [{ provider: "rails-ai-context", kind: "rails_metadata", description: "Route" }] },
      { id: "service:CheckoutService", kind: "service", label: "CheckoutService", file: "app/services/checkout_service.rb", startLine: 1, endLine: 4, metadata: {}, evidence: [{ provider: "rails-ai-context", kind: "static_analysis", description: "Service" }] },
      { id: "model:Order", kind: "model", label: "Order", file: "app/models/order.rb", metadata: {}, evidence: [{ provider: "rails-ai-context", kind: "rails_metadata", description: "Model" }] },
      { id: "test:spec/services/checkout_spec.rb", kind: "test", label: "spec/services/checkout_spec.rb", file: "spec/services/checkout_spec.rb", metadata: {}, evidence: [] },
    ],
    edges: [
      { id: "e1", source: "route:POST:/orders", target: "service:CheckoutService", kind: "calls", confidence: "inferred", evidence: [{ provider: "rails-ai-context", kind: "static_analysis", description: "Route invokes service" }] },
      { id: "e2", source: "service:CheckoutService", target: "model:Order", kind: "writes", confidence: "inferred", evidence: [{ provider: "rails-ai-context", kind: "static_analysis", description: "Writes Order" }] },
      { id: "e3", source: "service:CheckoutService", target: "test:spec/services/checkout_spec.rb", kind: "tested_by", confidence: "inferred", evidence: [] },
    ],
  };
}

// A second route calling CheckoutService gives impact lists more than one entry.
function makeWideFixtureGraph(repository: string, revision: string, query: string): FeatureGraph {
  const graph = makeFixtureGraph(repository, revision, query);
  const route = { id: "route:GET:/orders", kind: "route" as const, label: "GET /orders", file: "config/routes.rb", metadata: {}, evidence: [] };
  const edge = { id: "e4", source: route.id, target: "service:CheckoutService", kind: "calls" as const, confidence: "inferred" as const, evidence: [] };
  return { ...graph, nodes: [...graph.nodes, route], edges: [...graph.edges, edge] };
}

function parseJsonResult<T>(result: { content: Array<{ type: string; text?: string }> }): T {
  const text = result.content.find((c) => c.type === "text")?.text ?? "{}";
  return JSON.parse(text) as T;
}

describe("@rails-flow-explorer/mcp-server", () => {
  let tempDir: string;
  let repoDir: string;
  let cache: CacheStore;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "rfe-mcp-test-"));
    repoDir = path.join(tempDir, "shop");
    await mkdir(path.join(repoDir, "config"), { recursive: true });
    await mkdir(path.join(repoDir, "app/services"), { recursive: true });
    await writeFile(path.join(repoDir, "Gemfile"), 'source "https://rubygems.org"\n');
    await writeFile(path.join(repoDir, "config/routes.rb"), "Rails.application.routes.draw {}\n");
    await writeFile(path.join(repoDir, "app/services/checkout_service.rb"), "class CheckoutService\n  def self.call\n    :ok\n  end\nend\n");
    await writeFile(path.join(repoDir, ".env"), "SECRET_KEY=no\n");
    await execFileAsync("git", ["init"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.email", "test@example.com"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.name", "Test"], { cwd: repoDir });
    await writeFile(path.join(repoDir, ".gitignore"), ".env\n");
    await execFileAsync("git", ["add", "Gemfile", "config/routes.rb", "app/services/checkout_service.rb", ".gitignore"], { cwd: repoDir });
    await execFileAsync("git", ["commit", "-m", "init"], { cwd: repoDir });
    cache = new CacheStore(path.join(tempDir, "cache.db"));
  });

  afterEach(async () => {
    cache.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  it("exposes all 23 rfe_* tools (22 read-only) over MCP with versioned envelopes and bounds", async () => {
    const repoService = new RepoService(cache, async ({ repository, revision, query }) => makeFixtureGraph(repository, revision, query));
    const registered = await repoService.registerRepo(repoDir, "shop");
    const mcpServer = createRfeMcpServer({ repoService, uiBaseUrl: "http://127.0.0.1:5173", probeRailsAiContext: async () => "rails-ai-context test" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test-agent", version: "0.1.0" });
    await Promise.all([mcpServer.connect(serverTransport), client.connect(clientTransport)]);

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "rfe_complexity_report",
      "rfe_dead_code",
      "rfe_dependency_cycles",
      "rfe_design_patterns",
      "rfe_explain_edge",
      "rfe_external_quality_report",
      "rfe_find_path",
      "rfe_get_capabilities",
      "rfe_get_changed_impact",
      "rfe_get_feature_graph",
      "rfe_get_repository",
      "rfe_get_source",
      "rfe_get_symbol",
      "rfe_health",
      "rfe_impact_analysis",
      "rfe_list_repositories",
      "rfe_quality_gate",
      "rfe_rails_checks_report",
      "rfe_refresh_graph",
      "rfe_rubycritic_report",
      "rfe_search_feature",
      "rfe_solid_audit",
      "rfe_test_quality",
    ]);
    // rfe_refresh_graph writes the RFE cache, so it is not read-only; no tool writes repository files.
    expect(tools.find((t) => t.name === "rfe_refresh_graph")?.annotations?.readOnlyHint).toBe(false);
    expect(tools.filter((t) => t.name !== "rfe_refresh_graph").every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
    const gateProps = (tools.find((t) => t.name === "rfe_quality_gate")?.inputSchema as { properties?: Record<string, unknown> })?.properties ?? {};
    expect(Object.keys(gateProps)).toEqual(expect.arrayContaining(["changedOnly", "base", "changedFiles", "baselinePath"]));
    const rubyCriticProps = (tools.find((t) => t.name === "rfe_rubycritic_report")?.inputSchema as { properties?: Record<string, unknown> })?.properties ?? {};
    expect(Object.keys(rubyCriticProps)).toEqual(expect.arrayContaining(["repoId", "configPath"]));
    const externalQualityProps = (tools.find((t) => t.name === "rfe_external_quality_report")?.inputSchema as { properties?: Record<string, unknown> })?.properties ?? {};
    expect(Object.keys(externalQualityProps)).toEqual(expect.arrayContaining(["repoId", "configPath"]));
    const railsChecksProps = (tools.find((t) => t.name === "rfe_rails_checks_report")?.inputSchema as { properties?: Record<string, unknown> })?.properties ?? {};
    expect(Object.keys(railsChecksProps)).toEqual(expect.arrayContaining(["repoId", "configPath"]));

    const capabilities = parseJsonResult<Envelope<{
      provider: string;
      version: string;
      schemaVersion: string;
      transports: string[];
      tools: string[];
      limits: { maxNodes: number; maxDepth: number; maxSourceLines: number };
      readOnly: boolean;
    }>>(await client.callTool({ name: "rfe_get_capabilities", arguments: {} }) as never);
    expect(capabilities.schemaVersion).toBe("1.0");
    expect(capabilities.repository).toBeNull();
    expect(capabilities.revision).toBeNull();
    expect(capabilities.data.provider).toBe("rails-flow-explorer");
    expect(capabilities.data.readOnly).toBe(true);
    expect([...capabilities.data.tools].sort()).toEqual(tools.map((t) => t.name).sort());
    expect(capabilities.data.limits.maxNodes).toBe(250);
    expect(capabilities.data.limits.maxDepth).toBe(10);

    const health = parseJsonResult<Envelope<{
      status: string;
      cache: { status: string; repositoryCount: number };
      provider: { name: string; status: string };
    }>>(await client.callTool({ name: "rfe_health", arguments: {} }) as never);
    expect(health.schemaVersion).toBe("1.0");
    expect(health.repository).toBeNull();
    expect(health.revision).toBeNull();
    expect(health.data.status).toBe("ok");
    expect(health.data.cache.repositoryCount).toBeGreaterThanOrEqual(1);
    expect(health.data.provider.name).toBe("rails-ai-context");

    const listRes = parseJsonResult<Envelope<{ repos: Array<{ id: string }> }>>(await client.callTool({ name: "rfe_list_repositories", arguments: {} }) as never);
    expect(listRes.schemaVersion).toBe("1.0");
    expect(listRes.repository).toBeNull();
    expect(listRes.revision).toBeNull();
    expect(listRes.data.repos[0]?.id).toBe(registered.id);

    const searchRes = parseJsonResult<Envelope<{ matches: Array<{ id: string }> }>>(await client.callTool({ name: "rfe_search_feature", arguments: { repoId: registered.id, query: "checkout" } }) as never);
    expect(searchRes.schemaVersion).toBe("1.0");
    expect(searchRes.repository).toBe(registered.id);
    expect(searchRes.revision).toBeTruthy();
    expect(searchRes.data.matches.some((m) => m.id === "service:CheckoutService")).toBe(true);

    const graphRes = parseJsonResult<Envelope<{ graph: FeatureGraph; uiUrl: string }>>(await client.callTool({ name: "rfe_get_feature_graph", arguments: { repoId: registered.id, query: "checkout", maxDepth: 2 } }) as never);
    expect(graphRes.schemaVersion).toBe("1.0");
    expect(graphRes.repository).toBe(registered.id);
    expect(graphRes.revision).toBeTruthy();
    expect(graphRes.truncated).toBe(false);
    expect(graphRes.data.graph.nodes.length).toBeGreaterThan(0);
    expect(graphRes.data.uiUrl).toContain(`repo=${registered.id}`);

    const symRes = parseJsonResult<Envelope<{ node: { id: string }; incoming: unknown[]; outgoing: unknown[] }>>(await client.callTool({ name: "rfe_get_symbol", arguments: { repoId: registered.id, query: "checkout", symbol: "service:CheckoutService" } }) as never);
    expect(symRes.schemaVersion).toBe("1.0");
    expect(symRes.repository).toBe(registered.id);
    expect(symRes.data.node.id).toBe("service:CheckoutService");
    expect(symRes.data.incoming).toHaveLength(1);

    const srcOk = parseJsonResult<Envelope<{ lines: Array<{ number: number; content: string }> }>>(await client.callTool({ name: "rfe_get_source", arguments: { repoId: registered.id, file: "app/services/checkout_service.rb", startLine: 1, endLine: 2 } }) as never);
    expect(srcOk.schemaVersion).toBe("1.0");
    expect(srcOk.repository).toBe(registered.id);
    expect(srcOk.revision).toBeTruthy();
    expect(srcOk.data.lines).toHaveLength(2);
    const srcBlocked = await client.callTool({ name: "rfe_get_source", arguments: { repoId: registered.id, file: ".env" } });
    expect(srcBlocked.isError).toBe(true);

    const pathRes = parseJsonResult<Envelope<{ path: string[] }>>(await client.callTool({ name: "rfe_find_path", arguments: { repoId: registered.id, query: "checkout", sourceId: "route:POST:/orders", targetId: "model:Order" } }) as never);
    expect(pathRes.schemaVersion).toBe("1.0");
    expect(pathRes.repository).toBe(registered.id);
    expect(pathRes.data.path).toEqual(["route:POST:/orders", "service:CheckoutService", "model:Order"]);

    const impactRes = parseJsonResult<Envelope<{ directCallers: Array<{ id: string }>; mixinConsumers: Array<{ id: string }>; dataDependents: Array<{ id: string }> }>>(await client.callTool({ name: "rfe_impact_analysis", arguments: { repoId: registered.id, query: "checkout", focusNodeId: "service:CheckoutService" } }) as never);
    expect(impactRes.schemaVersion).toBe("1.0");
    expect(impactRes.repository).toBe(registered.id);
    expect(impactRes.data.directCallers.map((n) => n.id)).toEqual(["route:POST:/orders"]);
    expect(impactRes.data.mixinConsumers).toEqual([]);
    expect(impactRes.data.dataDependents.map((n) => n.id)).toEqual(["model:Order"]);

    const explainRes = parseJsonResult<Envelope<{ edge: { id: string } }>>(await client.callTool({ name: "rfe_explain_edge", arguments: { repoId: registered.id, query: "checkout", edgeId: "e1" } }) as never);
    expect(explainRes.schemaVersion).toBe("1.0");
    expect(explainRes.data.edge.id).toBe("e1");
    expect(explainRes.evidence[0]?.description).toBe("Route invokes service");

    const changedRes = parseJsonResult<Envelope<{ matchedSymbols: Array<{ id: string }>; mixinConsumers: Array<{ id: string }>; unverifiedNotes: string[] }>>(await client.callTool({ name: "rfe_get_changed_impact", arguments: { repoId: registered.id, query: "checkout", files: ["app/services/checkout_service.rb"] } }) as never);
    expect(changedRes.schemaVersion).toBe("1.0");
    expect(changedRes.repository).toBe(registered.id);
    expect(changedRes.data.matchedSymbols.map((n) => n.id)).toEqual(["service:CheckoutService"]);
    expect(changedRes.data.mixinConsumers).toEqual([]);
    expect(changedRes.data.unverifiedNotes.length).toBeGreaterThan(0);

    await writeFile(path.join(repoDir, "app/services/checkout_service.rb"), "# changed\n");
    const refreshRes = parseJsonResult<Envelope<{ status: string; repoId: string; branch: string }>>(await client.callTool({ name: "rfe_refresh_graph", arguments: { repoId: registered.id } }) as never);
    expect(refreshRes.schemaVersion).toBe("1.0");
    expect(refreshRes.repository).toBe(registered.id);
    expect(refreshRes.revision).toContain("+dirty.");
    expect(refreshRes.data.status).toBe("refreshed");

    await Promise.all([client.close(), mcpServer.close()]);
  }, 30_000);

  async function connectClient(buildGraph = makeFixtureGraph) {
    const repoService = new RepoService(cache, async ({ repository, revision, query }) => buildGraph(repository, revision, query));
    const registered = await repoService.registerRepo(repoDir, "shop");
    const mcpServer = createRfeMcpServer({ repoService, uiBaseUrl: "http://127.0.0.1:5173", probeRailsAiContext: async () => "rails-ai-context test" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test-agent", version: "0.1.0" });
    await Promise.all([mcpServer.connect(serverTransport), client.connect(clientTransport)]);
    const callRaw = async (name: string, args: Record<string, unknown>) =>
      (await client.callTool({ name, arguments: { repoId: registered.id, ...args } })) as { content: Array<{ type: string; text?: string }>; isError?: boolean };
    const call = async (name: string, args: Record<string, unknown>) =>
      callRaw(name, { query: "checkout", ...args });
    const close = () => Promise.all([client.close(), mcpServer.close()]);
    return { call, callRaw, close };
  }

  it("returns compact JSON without duplicating per-item evidence at the top level", async () => {
    const { call, close } = await connectClient();
    const graphRaw = await call("rfe_get_feature_graph", {});
    expect(graphRaw.content[0]?.text).not.toContain("\n  ");
    const graph = parseJsonResult<Envelope<{ graph: FeatureGraph }>>(graphRaw);
    expect(graph.evidence).toEqual([]);
    expect(graph.data.graph.nodes[0]?.evidence.length).toBeGreaterThan(0);
    for (const [tool, args] of [
      ["rfe_search_feature", {}],
      ["rfe_get_symbol", { symbol: "service:CheckoutService" }],
      ["rfe_impact_analysis", { focusNodeId: "service:CheckoutService" }],
      ["rfe_get_changed_impact", { files: ["app/services/checkout_service.rb"] }],
    ] as const) {
      expect(parseJsonResult<Envelope<unknown>>(await call(tool, args)).evidence).toEqual([]);
    }
    const explain = parseJsonResult<Envelope<unknown>>(await call("rfe_explain_edge", { edgeId: "e1" }));
    expect(explain.evidence[0]?.description).toBe("Route invokes service");
    await close();
  });

  it("scopes rfe_quality_gate to explicit files and rejects baseline path traversal", async () => {
    const { call, close } = await connectClient();
    const scoped = parseJsonResult<Envelope<{
      scope?: { mode: string; files: string[] };
      violations: unknown[];
      baseline?: { suppressed: number };
    }>>(await call("rfe_quality_gate", { changedFiles: ["app/services/checkout_service.rb"] }));
    expect(scoped.schemaVersion).toBe("1.0");
    expect(scoped.data.scope).toEqual({ mode: "explicit", files: ["app/services/checkout_service.rb"] });
    expect(scoped.unverifiedNotes.some((note) => note.includes("scoped to 1"))).toBe(true);
    const escaped = await call("rfe_quality_gate", { baselinePath: "../outside.json" });
    expect(escaped.isError).toBe(true);
    const baseOnly = await call("rfe_quality_gate", { base: "main" });
    expect(baseOnly.isError).toBe(true);
    await close();
  });

  it("returns a test quality report via rfe_test_quality", async () => {
    const { call, close } = await connectClient();
    const res = parseJsonResult<Envelope<{ status: string; summary: { untestedCount: number } }>>(await call("rfe_test_quality", {}));
    expect(res.schemaVersion).toBe("1.0");
    expect(res.repository).toBeTruthy();
    expect(["ok", "failed", "unavailable"]).toContain(res.data.status);
    expect(typeof res.data.summary.untestedCount).toBe("number");
    await close();
  });

  it("passes SOLID principle, pattern, and test-quality focus filters through the tools", async () => {
    const { call, close } = await connectClient();
    const solid = parseJsonResult<Envelope<{
      solid: { violations: unknown[]; requestedPrinciples: string[]; implementedPrinciples: string[] };
    }>>(await call("rfe_solid_audit", { principles: ["O", "D"] }));
    expect(solid.data.solid.violations).toEqual([]);
    expect(solid.data.solid.requestedPrinciples).toEqual(["O", "D"]);
    expect(solid.data.solid.implementedPrinciples).toEqual(["S", "D"]);

    const patterns = parseJsonResult<Envelope<{
      summary: Record<string, number>;
      matches: Array<{ pattern: string }>;
    }>>(await call("rfe_design_patterns", { pattern: "service_object", includeUndocumented: true }));
    expect(patterns.data.matches.length).toBeGreaterThanOrEqual(1);
    expect(patterns.data.matches.every((m) => m.pattern === "service_object")).toBe(true);
    expect(patterns.data.summary.service_object).toBeGreaterThanOrEqual(1);
    expect(patterns.data.summary.form_object).toBe(0);

    const testQuality = parseJsonResult<Envelope<{
      status: string;
      focus?: string;
    }>>(await call("rfe_test_quality", { focus: "checkout" }));
    if (testQuality.data.status === "ok") expect(testQuality.data.focus).toBe("checkout");
    await close();
  });

  it("finds a path without a prior graph exploration", async () => {
    const { call, close } = await connectClient();
    const res = parseJsonResult<Envelope<{ path: string[] }>>(await call("rfe_find_path", { sourceId: "route:POST:/orders", targetId: "model:Order" }));
    expect(res.data.path).toEqual(["route:POST:/orders", "service:CheckoutService", "model:Order"]);
    await close();
  });

  it("retries the alternate endpoint-derived query when the first graph lacks both symbols", async () => {
    const buildGraph = (repository: string, revision: string, query: string): FeatureGraph => {
      const base = makeFixtureGraph(repository, revision, query);
      if (query !== "Order") {
        return { ...base, nodes: base.nodes.filter((n) => n.id !== "model:Order"), edges: base.edges.filter((e) => e.target !== "model:Order") };
      }
      const placeOrder = { id: "service:Mcp::Tools::PlaceOrder", kind: "service" as const, label: "Mcp::Tools::PlaceOrder", file: "app/services/mcp/tools/place_order.rb", metadata: {}, evidence: [] };
      const edge = { id: "p1", source: placeOrder.id, target: "model:Order", kind: "calls" as const, confidence: "explicit" as const, evidence: [] };
      return { ...base, nodes: [...base.nodes, placeOrder], edges: [...base.edges, edge] };
    };
    const { callRaw, close } = await connectClient(buildGraph);
    const res = parseJsonResult<Envelope<{ path: string[] }>>(await callRaw("rfe_find_path", { sourceId: "service:Mcp::Tools::PlaceOrder", targetId: "model:Order" }));
    expect(res.data.path).toEqual(["service:Mcp::Tools::PlaceOrder", "model:Order"]);
    await close();
  });

  it("derives query defaults and accepts focus/symbol aliases when omitted", async () => {
    const { callRaw, close } = await connectClient();
    const sym = parseJsonResult<Envelope<{ node: { id: string } }>>(await callRaw("rfe_get_symbol", { symbol: "service:CheckoutService" }));
    expect(sym.data.node.id).toBe("service:CheckoutService");
    const symAlias = parseJsonResult<Envelope<{ node: { id: string } }>>(await callRaw("rfe_get_symbol", { symbolId: "service:CheckoutService" }));
    expect(symAlias.data.node.id).toBe("service:CheckoutService");
    const path = parseJsonResult<Envelope<{ path: string[] }>>(await callRaw("rfe_find_path", { sourceId: "route:POST:/orders", targetId: "model:Order" }));
    expect(path.data.path).toHaveLength(3);
    const impact = parseJsonResult<Envelope<{ directCallers: Array<{ id: string }> }>>(await callRaw("rfe_impact_analysis", { focus: "service:CheckoutService" }));
    expect(impact.data.directCallers.map((n) => n.id)).toEqual(["route:POST:/orders"]);
    const graph = parseJsonResult<Envelope<{ graph: FeatureGraph }>>(await callRaw("rfe_get_feature_graph", { query: "checkout", focusNodeId: "route:POST:/orders", maxDepth: 1 }));
    expect(graph.data.graph.nodes.map((n) => n.id).sort()).toEqual(["route:POST:/orders", "service:CheckoutService"]);
    const edge = parseJsonResult<Envelope<{ edge: { id: string } }>>(await callRaw("rfe_explain_edge", { edgeId: "e1" }));
    expect(edge.data.edge.id).toBe("e1");
    const changed = parseJsonResult<Envelope<{ matchedSymbols: Array<{ id: string }> }>>(await callRaw("rfe_get_changed_impact", { files: ["app/services/checkout_service.rb"] }));
    expect(changed.data.matchedSymbols.map((n) => n.id)).toEqual(["service:CheckoutService"]);
    await close();
  }, 15000);

  it("returns actionable errors for missing focus/symbol and unknown graph ids", async () => {
    const { callRaw, close } = await connectClient();
    const noFocus = await callRaw("rfe_impact_analysis", {});
    expect(noFocus.isError).toBe(true);
    expect(noFocus.content[0]?.text).toContain("focusNodeId");
    const noSymbol = await callRaw("rfe_get_symbol", {});
    expect(noSymbol.isError).toBe(true);
    expect(noSymbol.content[0]?.text).toContain("symbol");
    const unknownSymbol = await callRaw("rfe_get_symbol", { symbol: "service:Missing" });
    expect(unknownSymbol.isError).toBe(true);
    expect(unknownSymbol.content[0]?.text).toContain("rfe_search_feature");
    const unknownPath = await callRaw("rfe_find_path", { sourceId: "service:Missing", targetId: "model:Order" });
    expect(unknownPath.isError).toBe(true);
    expect(unknownPath.content[0]?.text).toContain("rfe_search_feature");
    const unknownEdge = await callRaw("rfe_explain_edge", { edgeId: "e-missing" });
    expect(unknownEdge.isError).toBe(true);
    expect(unknownEdge.content[0]?.text).toContain("rfe_get_feature_graph");
    await close();
  });

  it("ranks query matches ahead of kind-only entrypoints in search", async () => {
    const { call, close } = await connectClient();
    const res = parseJsonResult<Envelope<{ matches: Array<{ id: string }> }>>(await call("rfe_search_feature", { limit: 1 }));
    expect(res.data.matches.map((m) => m.id)).toEqual(["service:CheckoutService"]);
    expect(res.truncated).toBe(true);
    await close();
  });

  it("bounds the feature graph to maxDepth hops around focus", async () => {
    const { call, close } = await connectClient();
    const res = parseJsonResult<Envelope<{ graph: FeatureGraph }>>(await call("rfe_get_feature_graph", { focus: "route:POST:/orders", maxDepth: 1 }));
    expect(res.data.graph.nodes.map((n) => n.id).sort()).toEqual(["route:POST:/orders", "service:CheckoutService"]);
    expect(res.data.graph.edges.map((e) => e.id)).toEqual(["e1"]);
    await close();
  });

  it("caps symbol and impact lists at limit and flags truncation", async () => {
    const { call, close } = await connectClient(makeWideFixtureGraph);
    const uncappedKeys = new Set(["changedFiles", "unverifiedNotes"]);
    const listsWithin = (data: Record<string, unknown>) =>
      Object.entries(data).filter(([key, list]) => !uncappedKeys.has(key) && Array.isArray(list)).every(([, list]) => (list as unknown[]).length <= 1);
    for (const [tool, args] of [
      ["rfe_get_symbol", { symbol: "service:CheckoutService" }],
      ["rfe_impact_analysis", { focusNodeId: "service:CheckoutService" }],
      ["rfe_get_changed_impact", { files: ["app/services/checkout_service.rb"] }],
    ] as const) {
      const res = parseJsonResult<Envelope<Record<string, unknown>>>(await call(tool, { ...args, limit: 1 }));
      expect({ tool, truncated: res.truncated, within: listsWithin(res.data) }).toEqual({ tool, truncated: true, within: true });
    }
    await close();
  });

  it("RFE-4: reports caller_verification status in rfe_health", async () => {
    const repoService = new RepoService(cache, async ({ repository, revision, query }) => makeFixtureGraph(repository, revision, query));
    const okServer = createRfeMcpServer({
      repoService,
      probeRailsAiContext: async () => "rails-ai-context 5.39.1",
      probePrism: async () => "2.1.0",
    });
    const [okClientT, okServerT] = InMemoryTransport.createLinkedPair();
    const okClient = new Client({ name: "health-ok", version: "0.1.0" });
    await Promise.all([okServer.connect(okServerT), okClient.connect(okClientT)]);
    const okHealth = parseJsonResult<Envelope<{ caller_verification: { status: string; version?: string; reason?: string } }>>(
      (await okClient.callTool({ name: "rfe_health", arguments: {} })) as never,
    );
    expect(okHealth.data.caller_verification).toEqual({ status: "available", version: "2.1.0" });
    await Promise.all([okClient.close(), okServer.close()]);

    const downServer = createRfeMcpServer({
      repoService,
      probeRailsAiContext: async () => "rails-ai-context 5.39.1",
      probePrism: async () => {
        throw new Error("prism missing");
      },
    });
    const [downClientT, downServerT] = InMemoryTransport.createLinkedPair();
    const downClient = new Client({ name: "health-down", version: "0.1.0" });
    await Promise.all([downServer.connect(downServerT), downClient.connect(downClientT)]);
    const downHealth = parseJsonResult<Envelope<{ status: string; caller_verification: { status: string; reason?: string } }>>(
      (await downClient.callTool({ name: "rfe_health", arguments: {} })) as never,
    );
    expect(downHealth.data.status).toBe("ok");
    expect(downHealth.data.caller_verification.status).toBe("unavailable");
    expect(downHealth.data.caller_verification.reason).toContain("prism missing");
    await Promise.all([downClient.close(), downServer.close()]);
  });

  it("RFE-1: isolates parallel queries across two registered repositories", async () => {
    const repoTwo = path.join(tempDir, "billing");
    await mkdir(path.join(repoTwo, "config"), { recursive: true });
    await mkdir(path.join(repoTwo, "app/services"), { recursive: true });
    await writeFile(path.join(repoTwo, "Gemfile"), 'source "https://rubygems.org"\n');
    await writeFile(path.join(repoTwo, "config/routes.rb"), "Rails.application.routes.draw {}\n");
    await writeFile(path.join(repoTwo, "app/services/invoice_service.rb"), "class InvoiceService\nend\n");
    await execFileAsync("git", ["init"], { cwd: repoTwo });
    await execFileAsync("git", ["config", "user.email", "test@example.com"], { cwd: repoTwo });
    await execFileAsync("git", ["config", "user.name", "Test"], { cwd: repoTwo });
    await execFileAsync("git", ["add", "-A"], { cwd: repoTwo });
    await execFileAsync("git", ["commit", "-m", "billing init"], { cwd: repoTwo });

    const repoService = new RepoService(cache, async ({ repository, revision, query }) => {
      const base = makeFixtureGraph(repository, revision, query);
      if (repository === repoTwo) {
        return {
          ...base,
          nodes: [{ id: "service:InvoiceService", kind: "service", label: "InvoiceService", file: "app/services/invoice_service.rb", metadata: {}, evidence: [] }],
          edges: [],
        };
      }
      return base;
    });
    const first = await repoService.registerRepo(repoDir, "shop");
    const second = await repoService.registerRepo(repoTwo, "billing");
    const mcpServer = createRfeMcpServer({
      repoService,
      probeRailsAiContext: async () => "rails-ai-context 5.39.1",
      probePrism: async () => "2.1.0",
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "multi-repo", version: "0.1.0" });
    await Promise.all([mcpServer.connect(serverTransport), client.connect(clientTransport)]);

    const [resOne, resTwo] = await Promise.all([
      client.callTool({ name: "rfe_search_feature", arguments: { repoId: first.id, query: "service" } }),
      client.callTool({ name: "rfe_search_feature", arguments: { repoId: second.id, query: "service" } }),
    ]);
    const parsedOne = parseJsonResult<Envelope<{ matches: Array<{ id: string }> }>>(resOne as never);
    const parsedTwo = parseJsonResult<Envelope<{ matches: Array<{ id: string }> }>>(resTwo as never);
    expect(parsedOne.repository).toBe(first.id);
    expect(parsedOne.data.matches.map((m) => m.id)).toContain("service:CheckoutService");
    expect(parsedOne.data.matches.map((m) => m.id)).not.toContain("service:InvoiceService");
    expect(parsedTwo.repository).toBe(second.id);
    expect(parsedTwo.data.matches.map((m) => m.id)).toEqual(["service:InvoiceService"]);

    await Promise.all([client.close(), mcpServer.close()]);
  });

  it("RFE-001/002: surfaces repository freshness in rfe_health, dirty flag in list, and dirty unverifiedNotes", async () => {
    const repoService = new RepoService(cache, async ({ repository, revision, query }) => makeFixtureGraph(repository, revision, query));
    const reg = await repoService.registerRepo(repoDir, "shop");
    await writeFile(path.join(repoDir, "config/routes.rb"), "# dirty modification\n");

    const mcpServer = createRfeMcpServer({
      repoService,
      probeRailsAiContext: async () => "rails-ai-context 5.39.1",
      probePrism: async () => "2.1.0",
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "freshness-client", version: "0.1.0" });
    await Promise.all([mcpServer.connect(serverTransport), client.connect(clientTransport)]);

    const health = parseJsonResult<
      Envelope<{ freshness: { dirtyCount: number; staleCount: number; repositories: Array<{ id: string; dirty: boolean; stale: boolean }> } }>
    >((await client.callTool({ name: "rfe_health", arguments: {} })) as never);
    expect(health.data.freshness.dirtyCount).toBe(1);
    expect(health.data.freshness.staleCount).toBe(1);
    expect(health.data.freshness.repositories[0]).toMatchObject({ id: reg.id, dirty: true, stale: true });

    const search = parseJsonResult<Envelope<Record<string, unknown>>>(
      (await client.callTool({ name: "rfe_search_feature", arguments: { repoId: reg.id, query: "service" } })) as never,
    );
    expect(search.revision).toContain("+dirty.");
    expect(search.unverifiedNotes.join("\n")).toContain("dirty");

    const listed = parseJsonResult<Envelope<{ repos: Array<{ dirty?: boolean; missing?: boolean }> }>>(
      (await client.callTool({ name: "rfe_list_repositories", arguments: {} })) as never,
    );
    expect(listed.data.repos[0]!.dirty).toBe(true);
    expect(listed.data.repos[0]!.missing).toBe(false);

    await Promise.all([client.close(), mcpServer.close()]);
  });
});
