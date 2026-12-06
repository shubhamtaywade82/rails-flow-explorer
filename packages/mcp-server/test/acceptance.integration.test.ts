// Integration test against an independently checked-out Rails application. It runs the built rfe-mcp
// over stdio, exactly as an assistant host would, with a temporary cache. It is skipped unless
// RFE_ACCEPTANCE_REPO names a Rails repository; RFE_ACCEPTANCE_QUERY selects the feature (default "subscription").
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const REPO = process.env.RFE_ACCEPTANCE_REPO;
const QUERY = process.env.RFE_ACCEPTANCE_QUERY ?? "subscription";
const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "cli.js");
const EXPECTED_TOOLS = [
  "rfe_list_repositories", "rfe_search_feature", "rfe_get_feature_graph", "rfe_get_symbol", "rfe_get_source",
  "rfe_find_path", "rfe_impact_analysis", "rfe_explain_edge", "rfe_get_changed_impact", "rfe_refresh_graph", "rfe_health", "rfe_get_capabilities",
];

type Json = Record<string, unknown>;

describe.skipIf(!REPO)("rfe-mcp against an independent Rails application", () => {
  let tmp: string;
  let client: Client;
  let repoId: string;

  const call = async (name: string, args: Json = {}): Promise<{ text: string; isError: boolean }> => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n");
    return { text, isError: result.isError === true };
  };

  beforeAll(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-acceptance-"));
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [CLI],
      cwd: REPO,
      env: { ...getDefaultEnvironment(), RFE_DB_PATH: path.join(tmp, "cache.db") },
      stderr: "ignore",
    });
    client = new Client({ name: "rfe-acceptance", version: "0.0.0" });
    await client.connect(transport);
    const repos = JSON.parse((await call("rfe_list_repositories")).text) as { data: { repos: Array<{ id: string; path: string }> } };
    repoId = repos.data.repos.find((r) => r.path === REPO)?.id ?? "";
  }, 120_000);

  afterAll(async () => {
    await client?.close();
    if (tmp) await rm(tmp, { recursive: true, force: true });
  });

  it("registers the working directory and serves exactly the ten rfe_* tools", async () => {
    expect(repoId).not.toBe("");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...EXPECTED_TOOLS].sort());
  });

  it("proves rails-ai-context is reachable through rfe_health", async () => {
    const health = JSON.parse((await call("rfe_health")).text) as { data: { status: string; provider: { status: string; version?: string } } };
    expect(health.data.provider.status, JSON.stringify(health)).toBe("reachable");
    expect(health.data.status).toBe("ok");
  }, 60_000);

  it("returns only project-backed matches, each with a stated reason", async () => {
    const search = JSON.parse((await call("rfe_search_feature", { repoId, query: QUERY })).text) as { data: { matches: Array<{ id: string; file?: string; matchedBy: string }> } };
    expect(search.data.matches.length).toBeGreaterThan(0);
    for (const match of search.data.matches) {
      expect(["label", "file", "entrypoint"]).toContain(match.matchedBy);
      if (match.file) expect(existsSync(path.join(REPO, match.file)), `${match.id} -> ${match.file}`).toBe(true);
    }
  }, 120_000);

  it("reads source through the containment rules and refuses secret files", async () => {
    const search = JSON.parse((await call("rfe_search_feature", { repoId, query: QUERY })).text) as { data: { matches: Array<{ file?: string }> } };
    const file = search.data.matches.find((m) => m.file)?.file;
    expect(file).toBeDefined();
    const ok = await call("rfe_get_source", { repoId, file, startLine: 1, endLine: 3 });
    expect(ok.isError).toBe(false);
    const secret = await call("rfe_get_source", { repoId, file: ".env" });
    expect(secret.isError).toBe(true);
  }, 120_000);

  it("reports an unknown symbol as an error, not as an empty path", async () => {
    const result = await call("rfe_find_path", { repoId, query: QUERY, sourceId: "service:DoesNotExistAnywhere", targetId: "service:AlsoMissing" });
    expect(result.isError).toBe(true);
  }, 120_000);
});
