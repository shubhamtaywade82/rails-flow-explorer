import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import type { RepoService } from "@rails-flow-explorer/core-services";
import { createRfeMcpServer } from "../src/index.js";

interface HealthEnvelope {
  status: string;
  provider: { name: string; status: string; version?: string; error?: string };
  cache: { status: string; repositoryCount: number };
}

async function callHealth(probe: () => Promise<string>): Promise<HealthEnvelope> {
  const repoService = { listRepos: () => [] } as unknown as RepoService;
  const server = createRfeMcpServer({ repoService, probeRailsAiContext: probe });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "health-test", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const result = await client.callTool({ name: "rfe_health", arguments: {} });
    return (JSON.parse((result.content as Array<{ text: string }>)[0]!.text) as { data: HealthEnvelope }).data;
  } finally {
    await client.close();
  }
}

describe("rfe_health reports whether rails-ai-context runs, not merely that it is configured", () => {
  it("is ok with the version when the probe runs", async () => {
    const health = await callHealth(async () => "rails-ai-context v5.39.1\n");
    expect(health).toMatchObject({
      status: "ok",
      provider: { name: "rails-ai-context", status: "reachable", version: "rails-ai-context v5.39.1" },
      cache: { status: "ok", repositoryCount: 0 },
    });
  });

  it("is degraded, with the reason, when rails-ai-context cannot run", async () => {
    const health = await callHealth(async () => {
      throw new Error("spawn rails-ai-context ENOENT");
    });
    expect(health).toMatchObject({ status: "degraded", provider: { status: "unreachable" } });
    expect(health.provider.error).toMatch(/ENOENT/);
  });
});
