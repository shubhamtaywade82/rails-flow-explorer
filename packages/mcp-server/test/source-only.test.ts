import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { exploreRailsFeature } from "@rails-flow-explorer/mcp-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CacheStore, RepoService } from "@rails-flow-explorer/core-services";
import { createRfeMcpServer } from "../src/index.js";

const RUBY_WITH_PRISM = spawnSync("ruby", ["-rprism", "-e", "exit 0"]).status === 0;

/** The production wiring, with a stand-in rails-ai-context that leaves a mark when anything starts it. */
describe.skipIf(!RUBY_WITH_PRISM)("rfe_get_changed_impact with sourceOnly (requires ruby with prism)", () => {
  let tmp: string;
  let started: string;
  let cache: CacheStore;
  let client: Client;
  let repoId: string;

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-mcp-source-only-"));
    const repo = path.join(tmp, "shop");
    const files: Record<string, string> = {
      "config/routes.rb": "Rails.application.routes.draw {}\n",
      "app/models/order.rb": "class Order\nend\n",
      "app/services/checkout.rb": "class Checkout\n  def call = Order.new\nend\n",
      "app/services/refund.rb": "class Refund\n  def call = Order.new\nend\n",
    };
    for (const [file, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
      await writeFile(path.join(repo, file), text);
    }
    execFileSync("git", ["init", "-q", repo]);
    started = path.join(tmp, "started");
    const bin = path.join(tmp, "bin");
    await mkdir(bin);
    for (const name of ["rails-ai-context", "bundle", "rails"]) {
      await writeFile(path.join(bin, name), `#!/bin/sh\necho ${name} >> "${started}"\nexit 1\n`);
      await chmod(path.join(bin, name), 0o755);
    }
    vi.stubEnv("PATH", `${bin}${path.delimiter}${process.env.PATH}`);
    cache = new CacheStore(path.join(tmp, "cache.db"));
    const repoService = new RepoService(cache, (params) => exploreRailsFeature({ ...params, timeoutMs: 5000 }));
    repoId = (await repoService.registerRepo(repo, "shop")).id;
    const server = createRfeMcpServer({ repoService, uiBaseUrl: "http://127.0.0.1:5173", probeRailsAiContext: async () => "test" });
    const [near, far] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test-agent", version: "0.1.0" });
    await Promise.all([server.connect(far), client.connect(near)]);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await client.close();
    cache.close();
    await rm(tmp, { recursive: true, force: true });
  });

  const call = async (args: Record<string, unknown>) =>
    (await client.callTool({ name: "rfe_get_changed_impact", arguments: { repoId, files: ["app/models/order.rb"], ...args } })) as {
      isError?: boolean; content: Array<{ text: string }>;
    };

  it("never starts rails-ai-context, which the full question does", async () => {
    const answer = await call({ sourceOnly: true });
    expect(answer.isError, answer.content[0]?.text).toBeFalsy();
    expect(existsSync(started)).toBe(false);
    await call({});
    expect(existsSync(started)).toBe(true);
  });

  it("answers in the usual envelope, marked as source only", async () => {
    const envelope = JSON.parse((await call({ sourceOnly: true })).content[0]!.text);
    expect(envelope).toMatchObject({ schemaVersion: "1.0", repository: repoId, providers: ["rfe-constant-scan"], truncated: false });
    expect(envelope.revision).toBe(envelope.data.revision);
    expect(envelope.data).toMatchObject({
      scope: "source",
      notComputed: ["transitiveCallers", "mixinConsumers", "dataDependents", "textualReferences"],
      matchedSymbols: [{ id: "model:Order" }],
      directCallers: [{ file: "app/services/checkout.rb" }, { file: "app/services/refund.rb" }],
    });
    expect(envelope.unverifiedNotes.join(" ")).toMatch(/source only/i);
  });

  it("says when a list was cut", async () => {
    const envelope = JSON.parse((await call({ sourceOnly: true, limit: 1 })).content[0]!.text);
    expect(envelope.truncated).toBe(true);
    expect(envelope.data.directCallers).toHaveLength(1);
  });
});
