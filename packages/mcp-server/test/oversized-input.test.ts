import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ZodArray } from "zod/v3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CacheStore, RepoService } from "@rails-flow-explorer/core-services";
import { createRfeMcpServer } from "../src/index.js";

const LIMIT = 100_000;

/**
 * zod/v3 keeps an error for every wrong element of a list (GHSA-mrhx-c7xc-m3w5), so one call within the
 * transport's 10 MB could use up the memory. The call has to be refused before zod sees it.
 */
describe("a tool call with too many values", () => {
  let tmp: string;
  let cache: CacheStore;
  let client: Client;

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-mcp-oversized-"));
    cache = new CacheStore(path.join(tmp, "cache.db"));
    const repoService = new RepoService(cache, async () => { throw new Error("no graph in this test"); });
    const server = createRfeMcpServer({ repoService, uiBaseUrl: "http://127.0.0.1:5173", probeRailsAiContext: async () => "test" });
    const [near, far] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "oversized-test", version: "0.1.0" });
    await Promise.all([server.connect(far), client.connect(near)]);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await client.close();
    cache.close();
    await rm(tmp, { recursive: true, force: true });
  });

  const call = async (name: string, args: Record<string, unknown>): Promise<string> => {
    const answer = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }> };
    return answer.content[0]?.text ?? "";
  };

  it.each([
    ["rfe_search_feature", "kinds", { query: "x" }],
    ["rfe_get_feature_graph", "kinds", { query: "x" }],
    ["rfe_get_feature_graph", "confidences", { query: "x" }],
    ["rfe_get_changed_impact", "files", {}],
    ["rfe_quality_gate", "changedFiles", {}],
    ["rfe_solid_audit", "principles", {}],
  ])("%s refuses an oversized %s before zod reads the list", async (tool, key, required) => {
    const parsed = vi.spyOn(ZodArray.prototype, "_parse");
    await call(tool, { repoId: "missing", ...required, [key]: [1] });
    expect(parsed).toHaveBeenCalled();
    parsed.mockClear();
    const text = await call(tool, { repoId: "missing", ...required, [key]: new Array(LIMIT + 1).fill(1) });
    expect(parsed).not.toHaveBeenCalled();
    expect(text).toBe(`MCP error -32602: Invalid arguments for tool ${tool}: arguments contain more than the maximum of ${LIMIT} elements`);
  });

  it("no tool takes a list that this file leaves out", async () => {
    const lists = (await client.listTools()).tools.flatMap((tool) =>
      Object.entries(tool.inputSchema.properties ?? {})
        .filter(([, schema]) => (schema as { type?: string }).type === "array")
        .map(([key]) => `${tool.name}.${key}`));
    expect(lists.sort()).toEqual([
      "rfe_get_changed_impact.files", "rfe_get_feature_graph.confidences", "rfe_get_feature_graph.kinds",
      "rfe_quality_gate.changedFiles", "rfe_search_feature.kinds", "rfe_solid_audit.principles",
    ]);
  });

  it("a changed-files list right up to the limit still reaches the tool", async () => {
    const files = Array.from({ length: LIMIT - 2 }, (_, i) => `app/models/billing/invoice_${i}.rb`);
    expect(await call("rfe_get_changed_impact", { repoId: "missing", files })).not.toContain("Invalid arguments");
    expect(await call("rfe_get_changed_impact", { repoId: "missing", files: [...files, "one_more.rb"] })).toContain("more than the maximum");
  });
});
