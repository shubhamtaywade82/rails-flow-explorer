import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { buildApp } from "../src/app.js";
import { CacheStore } from "../src/services/cacheStore.js";
import { resolveScanRoot } from "../src/services/repoScanner.js";
import { SourceAccessError, readRepositorySource } from "../src/services/sourceReader.js";

function makeGraph(repoPath: string, query: string): FeatureGraph {
  return {
    repository: repoPath,
    revision: "deadbeef",
    query,
    generatedAt: "2026-12-04T00:00:00.000Z",
    providers: ["rails-ai-context"],
    nodes: [
      {
        id: "route:POST:/orders",
        kind: "route",
        label: "POST /orders",
        file: "config/routes.rb",
        metadata: {},
        evidence: [{ provider: "rails-ai-context", kind: "rails_metadata", description: "Route" }],
      },
      {
        id: "service:CheckoutService",
        kind: "service",
        label: "CheckoutService",
        file: "app/services/checkout_service.rb",
        startLine: 1,
        endLine: 4,
        metadata: {},
        evidence: [{ provider: "rails-ai-context", kind: "static_analysis", description: "Service" }],
      },
    ],
    edges: [
      {
        id: "e1",
        source: "route:POST:/orders",
        target: "service:CheckoutService",
        kind: "calls",
        confidence: "inferred",
        evidence: [{ provider: "rails-ai-context", kind: "static_analysis", description: "Calls service" }],
      },
    ],
  };
}

describe("apps/server", () => {
  let tempDir: string;
  let repoDir: string;
  let outsideDir: string;
  let cache: CacheStore;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "rfe-server-test-"));
    repoDir = path.join(tempDir, "sample-rails");
    outsideDir = path.join(tempDir, "outside");
    await mkdir(path.join(repoDir, "app/services"), { recursive: true });
    await mkdir(path.join(repoDir, "config"), { recursive: true });
    await mkdir(outsideDir, { recursive: true });

    await writeFile(path.join(repoDir, "Gemfile"), 'source "https://rubygems.org"\n');
    await writeFile(path.join(repoDir, "config/routes.rb"), "Rails.application.routes.draw {}\n");
    await writeFile(
      path.join(repoDir, "app/services/checkout_service.rb"),
      "class CheckoutService\n  def self.call\n    :ok\n  end\nend\n"
    );
    await writeFile(path.join(repoDir, ".env"), "SECRET_TOKEN=nope\n");
    await writeFile(path.join(repoDir, "config/master.key"), "deadbeef\n");
    await writeFile(path.join(outsideDir, "secret.txt"), "outside-secret\n");
    await symlink(path.join(outsideDir, "secret.txt"), path.join(repoDir, "escape.rb"));

    cache = new CacheStore(path.join(tempDir, "cache.db"));
  });

  afterEach(async () => {
    cache.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  it("reads line ranges within repo root and blocks secrets and traversal", async () => {
    const slice = await readRepositorySource(repoDir, "app/services/checkout_service.rb", 2, 4);
    expect(slice.lines).toEqual([
      { number: 2, content: "  def self.call" },
      { number: 3, content: "    :ok" },
      { number: 4, content: "  end" },
    ]);

    await expect(readRepositorySource(repoDir, "../outside/secret.txt")).rejects.toThrow(SourceAccessError);
    await expect(readRepositorySource(repoDir, ".env")).rejects.toThrow(SourceAccessError);
    await expect(readRepositorySource(repoDir, "config/master.key")).rejects.toThrow(SourceAccessError);
    await expect(readRepositorySource(repoDir, "escape.rb")).rejects.toThrow(SourceAccessError);
  });

  it("registers repos, caches graphs in sqlite, and serves source endpoints securely", async () => {
    let fetchCalls = 0;
    const app = await buildApp({
      cache,
      fetchGraph: async ({ repository, query }) => {
        fetchCalls += 1;
        return makeGraph(repository, query);
      },
    });

    const registerRes = await app.inject({
      method: "POST",
      url: "/api/repos",
      payload: { path: repoDir, name: "sample-rails" },
    });
    expect(registerRes.statusCode).toBe(201);
    const repo = registerRes.json() as { id: string; name: string };
    expect(repo.name).toBe("sample-rails");

    const graphRes1 = await app.inject({
      method: "GET",
      url: `/api/repos/${repo.id}/graph?q=checkout&mode=feature_flow`,
    });
    expect(graphRes1.statusCode).toBe(200);
    expect(graphRes1.json().graph.nodes).toHaveLength(2);
    expect(fetchCalls).toBe(1);

    // Second call uses SQLite cache
    const graphRes2 = await app.inject({
      method: "GET",
      url: `/api/repos/${repo.id}/graph?q=checkout&mode=feature_flow`,
    });
    expect(graphRes2.statusCode).toBe(200);
    expect(fetchCalls).toBe(1);

    const sourceOk = await app.inject({
      method: "GET",
      url: `/api/repos/${repo.id}/source?file=app/services/checkout_service.rb&startLine=1&endLine=2`,
    });
    expect(sourceOk.statusCode).toBe(200);
    expect(sourceOk.json().lines).toHaveLength(2);

    const sourceForbidden = await app.inject({
      method: "GET",
      url: `/api/repos/${repo.id}/source?file=.env`,
    });
    expect(sourceForbidden.statusCode).toBe(403);

    await app.close();
  });

  it("discovers Rails repositories in a scanned directory and blocks filesystem root", async () => {
    const nestedApp = path.join(tempDir, "apps", "billing_api");
    const ignoredApp = path.join(tempDir, "node_modules", "ignored_rails");
    for (const dir of [nestedApp, ignoredApp]) {
      await mkdir(path.join(dir, "config"), { recursive: true });
      await writeFile(path.join(dir, "Gemfile"), 'source "https://rubygems.org"\n');
      await writeFile(path.join(dir, "config/routes.rb"), "Rails.application.routes.draw {}\n");
    }

    expect(await resolveScanRoot("~")).toBe(os.homedir());

    const app = await buildApp({ cache });
    await app.inject({ method: "POST", url: "/api/repos", payload: { path: repoDir } });

    const discoverRes = await app.inject({
      method: "GET",
      url: `/api/repos/discover?root=${encodeURIComponent(tempDir)}`,
    });
    expect(discoverRes.statusCode).toBe(200);
    const { discovered } = discoverRes.json() as {
      discovered: Array<{ name: string; alreadyRegistered: boolean }>;
    };
    expect(discovered.map((d) => d.name).sort()).toEqual(["billing_api", "sample-rails"]);
    expect(discovered.find((d) => d.name === "sample-rails")?.alreadyRegistered).toBe(true);
    expect(discovered.find((d) => d.name === "billing_api")?.alreadyRegistered).toBe(false);

    const rootBlocked = await app.inject({
      method: "GET",
      url: "/api/repos/discover?root=/",
    });
    expect(rootBlocked.statusCode).toBe(403);

    await app.close();
  });
});
