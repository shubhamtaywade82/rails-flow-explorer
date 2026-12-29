import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CacheStore, RepoService } from "@rails-flow-explorer/core-services";
import { createRfeMcpServer } from "../src/index.js";

const execFileAsync = promisify(execFile);

describe("rails checks MCP integration", () => {
  let root: string;
  let repoDir: string;
  let cache: CacheStore;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "rfe-rails-mcp-"));
    repoDir = path.join(root, "shop");
    await mkdir(path.join(repoDir, "config"), { recursive: true });
    await writeFile(path.join(repoDir, "config/routes.rb"), "Rails.application.routes.draw {}\n");
    await execFileAsync("git", ["init"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.email", "test@example.com"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.name", "Test"], { cwd: repoDir });
    await execFileAsync("git", ["add", "-A"], { cwd: repoDir });
    await execFileAsync("git", ["commit", "-m", "init"], { cwd: repoDir });
    cache = new CacheStore(path.join(root, "cache.db"));
    vi.stubEnv("XDG_CACHE_HOME", path.join(root, "xdg-cache"));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    cache.close();
    await rm(root, { recursive: true, force: true });
  });

  it("reports all checks disabled by default", async () => {
    const repoService = new RepoService(cache, async () => ({ repository: "shop", revision: "rev", query: "q", generatedAt: "2026-12-29T00:00:00.000Z", providers: [], nodes: [], edges: [] } as never));
    const registered = await repoService.registerRepo(repoDir, "shop");
    const mcpServer = createRfeMcpServer({ repoService, uiBaseUrl: "http://127.0.0.1:5173" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0.1.0" });
    await Promise.all([mcpServer.connect(serverTransport), client.connect(clientTransport)]);
    const result = await client.callTool({ name: "rfe_rails_checks_report", arguments: { repoId: registered.id } }) as never;
    const data = JSON.parse(result.content[0].text);
    expect(data.data.tests.status).toBe("disabled");
    expect(data.data.migrations.status).toBe("disabled");
    await Promise.all([client.close(), mcpServer.close()]);
  });

  it("registers rfe_rails_checks_report in capabilities", async () => {
    const repoService = new RepoService(cache, async () => ({ repository: "shop", revision: "rev", query: "q", generatedAt: "2026-12-29T00:00:00.000Z", providers: [], nodes: [], edges: [] } as never));
    await repoService.registerRepo(repoDir, "shop");
    const mcpServer = createRfeMcpServer({ repoService, uiBaseUrl: "http://127.0.0.1:5173" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0.1.0" });
    await Promise.all([mcpServer.connect(serverTransport), client.connect(clientTransport)]);
    const caps = await client.callTool({ name: "rfe_get_capabilities", arguments: {} }) as never;
    const data = JSON.parse(caps.content[0].text);
    expect(data.data.tools).toContain("rfe_rails_checks_report");
    await Promise.all([client.close(), mcpServer.close()]);
  });
});
