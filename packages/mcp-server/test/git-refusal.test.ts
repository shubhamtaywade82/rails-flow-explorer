import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CacheStore, RepoService } from "@rails-flow-explorer/core-services";
import { createRfeMcpServer } from "../src/index.js";

const REASON = /another account owns .*safe\.directory/;
const from = { id: "service:Checkout", kind: "service" as const, label: "Checkout", file: "app/services/checkout.rb", metadata: {}, evidence: [] };
const to = { id: "model:Order", kind: "model" as const, label: "Order", file: "app/models/order.rb", metadata: {}, evidence: [] };
const edge = { id: "e1", source: from.id, target: to.id, kind: "writes" as const, confidence: "inferred" as const, evidence: [] };

/** An agent reads the notes of an answer, not the server's log, so the reason has to be in the answer. */
describe("answers about a checkout git refuses to read", () => {
  let tmp: string;
  let cache: CacheStore;
  let client: Client;
  let repoId: string;

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-mcp-refusal-"));
    const repo = path.join(tmp, "shop");
    await mkdir(path.join(repo, "config"), { recursive: true });
    await writeFile(path.join(repo, "config/routes.rb"), "Rails.application.routes.draw {}\n");
    execFileSync("git", ["init", "-q", repo]);
    vi.stubEnv("GIT_TEST_ASSUME_DIFFERENT_OWNER", "1");
    vi.stubEnv("GIT_CONFIG_GLOBAL", path.join(tmp, "gitconfig"));
    vi.stubEnv("GIT_CONFIG_SYSTEM", path.join(tmp, "no-system-config"));
    cache = new CacheStore(path.join(tmp, "cache.db"));
    const repoService = new RepoService(cache, async ({ repository, revision, query }) => ({
      repository, revision, query, generatedAt: "2026-12-27T00:00:00.000Z", providers: ["fake"], nodes: [from, to], edges: [edge],
    }));
    repoId = (await repoService.registerRepo(repo, "shop")).id;
    const server = createRfeMcpServer({ repoService, uiBaseUrl: "http://127.0.0.1:5173", probeRailsAiContext: async () => "test" });
    const [near, far] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test-agent", version: "0.1.0" });
    await Promise.all([server.connect(far), client.connect(near)]);
  });

  afterEach(async () => {
    await client.close();
    vi.unstubAllEnvs();
    cache.close();
    await rm(tmp, { recursive: true, force: true });
  });

  const call = async (name: string, args: Record<string, unknown>): Promise<{ data: Record<string, unknown>; unverifiedNotes: string[] }> => {
    const result = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    expect(result.isError, result.content[0]?.text).toBeFalsy();
    return JSON.parse(result.content[0]!.text);
  };

  it.each([
    ["rfe_search_feature", { query: "Checkout" }],
    ["rfe_get_feature_graph", { query: "Checkout" }],
    ["rfe_get_symbol", { query: "Checkout", symbol: from.id }],
    ["rfe_find_path", { query: "Checkout", sourceId: from.id, targetId: to.id }],
    ["rfe_impact_analysis", { query: "Checkout", focusNodeId: to.id }],
    ["rfe_explain_edge", { query: "Checkout", edgeId: edge.id }],
    ["rfe_get_changed_impact", { query: "Checkout", files: [to.file] }],
    ["rfe_get_repository", {}],
  ])("%s names the reason in its notes", async (name, args) => {
    expect((await call(name, { repoId, ...args })).unverifiedNotes).toContainEqual(expect.stringMatching(REASON));
  });

  it("the repository list and the health report name it on the repository", async () => {
    const { repos } = (await call("rfe_list_repositories", {})).data as { repos: unknown[] };
    expect(repos[0]).toMatchObject({ unread: expect.stringMatching(REASON) });
    const { freshness } = (await call("rfe_health", {})).data as { freshness: { repositories: unknown[] } };
    expect(freshness.repositories[0]).toMatchObject({ unread: expect.stringMatching(REASON) });
  });
});
