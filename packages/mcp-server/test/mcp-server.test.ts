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

  it("exposes all 11 rfe_* tools over MCP and enforces bounds", async () => {
    const repoService = new RepoService(cache, async ({ repository, revision, query }) => makeFixtureGraph(repository, revision, query));
    const registered = await repoService.registerRepo(repoDir, "shop");
    const mcpServer = createRfeMcpServer({ repoService, uiBaseUrl: "http://127.0.0.1:5173" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test-agent", version: "0.1.0" });
    await Promise.all([mcpServer.connect(serverTransport), client.connect(clientTransport)]);

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "rfe_explain_edge",
      "rfe_find_path",
      "rfe_get_changed_impact",
      "rfe_get_feature_graph",
      "rfe_get_source",
      "rfe_get_symbol",
      "rfe_health",
      "rfe_impact_analysis",
      "rfe_list_repositories",
      "rfe_refresh_graph",
      "rfe_search_feature",
    ]);
    // rfe_refresh_graph writes the RFE snapshot cache, so it is not marked read-only; no tool writes repository files.
    const refresh = tools.find((t) => t.name === "rfe_refresh_graph");
    expect(refresh?.annotations?.readOnlyHint).toBe(false);
    expect(tools.filter((t) => t.name !== "rfe_refresh_graph").every((t) => t.annotations?.readOnlyHint === true)).toBe(true);

    const listRes = parseJsonResult<{ repos: Array<{ id: string }> }>(await client.callTool({ name: "rfe_list_repositories", arguments: {} }) as never);
    expect(listRes.repos[0]?.id).toBe(registered.id);

    const searchRes = parseJsonResult<{ matches: Array<{ id: string }> }>(await client.callTool({ name: "rfe_search_feature", arguments: { repoId: registered.id, query: "checkout" } }) as never);
    expect(searchRes.matches.some((m) => m.id === "service:CheckoutService")).toBe(true);

    const graphRes = parseJsonResult<{ graph: FeatureGraph; uiUrl: string }>(await client.callTool({ name: "rfe_get_feature_graph", arguments: { repoId: registered.id, query: "checkout", maxDepth: 2 } }) as never);
    expect(graphRes.graph.nodes.length).toBeGreaterThan(0);
    expect(graphRes.uiUrl).toContain(`repo=${registered.id}`);

    const symRes = parseJsonResult<{ node: { id: string }; incoming: unknown[]; outgoing: unknown[] }>(await client.callTool({ name: "rfe_get_symbol", arguments: { repoId: registered.id, query: "checkout", symbol: "service:CheckoutService" } }) as never);
    expect(symRes.node.id).toBe("service:CheckoutService");
    expect(symRes.incoming).toHaveLength(1);

    const srcOk = parseJsonResult<{ lines: Array<{ number: number; content: string }> }>(await client.callTool({ name: "rfe_get_source", arguments: { repoId: registered.id, file: "app/services/checkout_service.rb", startLine: 1, endLine: 2 } }) as never);
    expect(srcOk.lines).toHaveLength(2);
    const srcBlocked = await client.callTool({ name: "rfe_get_source", arguments: { repoId: registered.id, file: ".env" } });
    expect(srcBlocked.isError).toBe(true);

    const pathRes = parseJsonResult<{ path: string[] }>(await client.callTool({ name: "rfe_find_path", arguments: { repoId: registered.id, query: "checkout", sourceId: "route:POST:/orders", targetId: "model:Order" } }) as never);
    expect(pathRes.path).toEqual(["route:POST:/orders", "service:CheckoutService", "model:Order"]);

    const impactRes = parseJsonResult<{ directCallers: Array<{ id: string }>; dataDependents: Array<{ id: string }> }>(await client.callTool({ name: "rfe_impact_analysis", arguments: { repoId: registered.id, query: "checkout", focusNodeId: "service:CheckoutService" } }) as never);
    expect(impactRes.directCallers.map((n) => n.id)).toEqual(["route:POST:/orders"]);
    expect(impactRes.dataDependents.map((n) => n.id)).toEqual(["model:Order"]);

    const explainRes = parseJsonResult<{ edge: { id: string }; evidence: Array<{ description: string }> }>(await client.callTool({ name: "rfe_explain_edge", arguments: { repoId: registered.id, query: "checkout", edgeId: "e1" } }) as never);
    expect(explainRes.evidence[0]?.description).toBe("Route invokes service");

    const changedRes = parseJsonResult<{ matchedSymbols: Array<{ id: string }>; unverifiedNotes: string[] }>(await client.callTool({ name: "rfe_get_changed_impact", arguments: { repoId: registered.id, query: "checkout", files: ["app/services/checkout_service.rb"] } }) as never);
    expect(changedRes.matchedSymbols.map((n) => n.id)).toEqual(["service:CheckoutService"]);
    expect(changedRes.unverifiedNotes.length).toBeGreaterThan(0);

    await writeFile(path.join(repoDir, "app/services/checkout_service.rb"), "# changed\n");
    const refreshRes = parseJsonResult<{ revision: string }>(await client.callTool({ name: "rfe_refresh_graph", arguments: { repoId: registered.id } }) as never);
    expect(refreshRes.revision).toContain("+dirty.");

    await Promise.all([client.close(), mcpServer.close()]);
  });
});
