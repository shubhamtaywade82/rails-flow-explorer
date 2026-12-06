import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import type { RepoService } from "@rails-flow-explorer/core-services";
import { createRfeMcpServer } from "../src/index.js";

async function callHealth(probe: () => Promise<string>): Promise<Record<string, unknown>> {
  const repoService = { listRepos: () => [] } as unknown as RepoService;
  const server = createRfeMcpServer({ repoService, probeRailsAiContext: probe, cacheDbPath: "/var/cache/rfe.db" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "health-test", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const result = await client.callTool({ name: "rfe_health", arguments: {} });
    return JSON.parse((result.content as Array<{ text: string }>)[0]!.text) as Record<string, unknown>;
  } finally {
    await client.close();
  }
}

describe("rfe_health", () => {
  it("reports ok with the rails-ai-context version when the probe runs", async () => {
    const health = await callHealth(async () => "rails-ai-context v5.39.1\n");
    expect(health).toMatchObject({
      status: "ok",
      railsAiContext: { reachable: true, version: "rails-ai-context v5.39.1" },
      repositories: 0,
      cache: "/var/cache/rfe.db",
    });
  });

  it("reports degraded with the reason when rails-ai-context cannot run", async () => {
    const health = await callHealth(async () => {
      throw new Error("spawn rails-ai-context ENOENT");
    });
    expect(health).toMatchObject({ status: "degraded", railsAiContext: { reachable: false } });
    expect(String((health.railsAiContext as { error: string }).error)).toMatch(/ENOENT/);
  });
});
