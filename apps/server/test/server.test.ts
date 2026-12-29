import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { buildApp } from "../src/app.js";
import { CacheStore } from "../src/services/cacheStore.js";
import { RepoService } from "../src/services/repoService.js";
import { resolveScanRoot } from "../src/services/repoScanner.js";
import { SourceAccessError, readRepositorySource } from "../src/services/sourceReader.js";

const execFileAsync = promisify(execFile);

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

    const sessionRes = await app.inject({ method: "GET", url: "/api/session" });
    const { token } = sessionRes.json() as { token: string };
    const auth = { "x-rfe-token": token };

    const registerRes = await app.inject({
      method: "POST",
      url: "/api/repos",
      headers: auth,
      payload: { path: repoDir, name: "sample-rails" },
    });
    expect(registerRes.statusCode).toBe(201);
    const repo = registerRes.json() as { id: string; name: string };
    expect(repo.name).toBe("sample-rails");

    const graphRes1 = await app.inject({
      method: "GET",
      url: `/api/repos/${repo.id}/graph?q=checkout&mode=feature_flow`,
      headers: auth,
    });
    expect(graphRes1.statusCode).toBe(200);
    expect(graphRes1.json().graph.nodes).toHaveLength(2);
    expect(fetchCalls).toBe(1);

    // Second call uses SQLite cache
    const graphRes2 = await app.inject({
      method: "GET",
      url: `/api/repos/${repo.id}/graph?q=checkout&mode=feature_flow`,
      headers: auth,
    });
    expect(graphRes2.statusCode).toBe(200);
    expect(fetchCalls).toBe(1);

    const sourceOk = await app.inject({
      method: "GET",
      url: `/api/repos/${repo.id}/source?file=app/services/checkout_service.rb&startLine=1&endLine=2`,
      headers: auth,
    });
    expect(sourceOk.statusCode).toBe(200);
    expect(sourceOk.json().lines).toHaveLength(2);

    const sourceForbidden = await app.inject({
      method: "GET",
      url: `/api/repos/${repo.id}/source?file=.env`,
      headers: auth,
    });
    expect(sourceForbidden.statusCode).toBe(403);

    await app.close();
  });

  it("requires an explicit query on graph requests instead of a placeholder default", async () => {
    let fetchCalls = 0;
    const app = await buildApp({
      cache,
      fetchGraph: async ({ repository, query }) => {
        fetchCalls += 1;
        return makeGraph(repository, query);
      },
    });
    const { token } = (await app.inject({ method: "GET", url: "/api/session" })).json() as { token: string };
    const auth = { "x-rfe-token": token };
    const repo = (
      await app.inject({ method: "POST", url: "/api/repos", headers: auth, payload: { path: repoDir } })
    ).json() as { id: string };

    const res = await app.inject({
      method: "GET",
      url: `/api/repos/${repo.id}/graph?mode=feature_flow`,
      headers: auth,
    });
    expect(res.statusCode).toBe(400);
    expect(fetchCalls).toBe(0);
  });

  it("answers 400 with the reason when registering a path that does not exist", async () => {
    const app = await buildApp({ cache, fetchGraph: async ({ repository, query }) => makeGraph(repository, query) });
    const { token } = (await app.inject({ method: "GET", url: "/api/session" })).json() as { token: string };
    const res = await app.inject({
      method: "POST", url: "/api/repos", headers: { "x-rfe-token": token }, payload: { path: path.join(repoDir, "missing") },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: expect.stringMatching(/does not exist/) });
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
    const sessionRes = await app.inject({ method: "GET", url: "/api/session" });
    const { token } = sessionRes.json() as { token: string };
    const auth = { "x-rfe-token": token };

    await app.inject({ method: "POST", url: "/api/repos", headers: auth, payload: { path: repoDir } });

    const discoverRes = await app.inject({
      method: "GET",
      url: `/api/repos/discover?root=${encodeURIComponent(tempDir)}`,
      headers: auth,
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
      headers: auth,
    });
    expect(rootBlocked.statusCode).toBe(403);

    await app.close();
  });

  it("enforces source file limits, binary/directory rejection, and extended secret paths", async () => {
    await mkdir(path.join(repoDir, ".bundle"), { recursive: true });
    await mkdir(path.join(repoDir, ".ssh"), { recursive: true });
    await writeFile(path.join(repoDir, ".envrc"), "export SECRET=1\n");
    await writeFile(path.join(repoDir, ".npmrc"), "//registry/:_authToken=123\n");
    await writeFile(path.join(repoDir, ".bundle/config"), "BUNDLE_GEMS: x\n");
    await writeFile(path.join(repoDir, ".ssh/id_rsa"), "private\n");
    await writeFile(path.join(repoDir, "config/secrets.yml"), "production:\n  secret_key_base: x\n");
    await writeFile(path.join(repoDir, "app/services/blob.bin"), Buffer.from([0x61, 0x00, 0x62]));
    await writeFile(path.join(repoDir, "app/services/huge.rb"), "x".repeat(600 * 1024));
    await writeFile(
      path.join(repoDir, "app/services/many_lines.rb"),
      Array.from({ length: 450 }, (_, i) => `# line ${i + 1}`).join("\n")
    );

    for (const secret of [".envrc", ".npmrc", ".bundle/config", ".ssh/id_rsa", "config/secrets.yml", "app/services", "app/services/blob.bin", "app/services/huge.rb"]) {
      await expect(readRepositorySource(repoDir, secret)).rejects.toThrow(SourceAccessError);
    }

    const capped = await readRepositorySource(repoDir, "app/services/many_lines.rb", 1, 450);
    expect(capped.lines.length).toBeLessThanOrEqual(400);
  });

  it("refreshes Git revision and dirty working-tree fingerprint on reindex and new commits", async () => {
    await execFileAsync("git", ["init"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.email", "test@example.com"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.name", "Test"], { cwd: repoDir });
    await writeFile(path.join(repoDir, ".gitignore"), ".env\nconfig/master.key\nescape.rb\n");
    await execFileAsync("git", ["add", "Gemfile", "config/routes.rb", "app/services/checkout_service.rb", ".gitignore"], { cwd: repoDir });
    await execFileAsync("git", ["commit", "-m", "initial"], { cwd: repoDir });

    const seenRevisions: string[] = [];
    const app = await buildApp({
      cache,
      fetchGraph: async ({ repository, revision, query }) => {
        seenRevisions.push(revision);
        return { ...makeGraph(repository, query), revision };
      },
    });
    const sessionRes = await app.inject({ method: "GET", url: "/api/session" });
    const { token } = sessionRes.json() as { token: string };
    const auth = { "x-rfe-token": token };

    const regRes = await app.inject({ method: "POST", url: "/api/repos", headers: auth, payload: { path: repoDir } });
    const repo = regRes.json() as { id: string; revision: string };
    expect(repo.revision).not.toContain("dirty");

    await app.inject({ method: "GET", url: `/api/repos/${repo.id}/graph?q=checkout`, headers: auth });
    await writeFile(path.join(repoDir, "app/services/checkout_service.rb"), "# modified\nclass CheckoutService; end\n");

    const reindexDirty = await app.inject({ method: "POST", url: `/api/repos/${repo.id}/reindex`, headers: auth });
    expect(reindexDirty.statusCode).toBe(200);
    const dirtyRev = (reindexDirty.json() as { revision: string }).revision;
    expect(dirtyRev).toContain("+dirty.");

    const graphDirty = await app.inject({ method: "GET", url: `/api/repos/${repo.id}/graph?q=checkout`, headers: auth });
    expect((graphDirty.json() as { graph: FeatureGraph }).graph.revision).toBe(dirtyRev);

    await execFileAsync("git", ["add", "app/services/checkout_service.rb"], { cwd: repoDir });
    await execFileAsync("git", ["commit", "-m", "update service"], { cwd: repoDir });

    const reindexClean = await app.inject({ method: "POST", url: `/api/repos/${repo.id}/reindex`, headers: auth });
    const newCleanRev = (reindexClean.json() as { revision: string }).revision;
    expect(newCleanRev).not.toContain("dirty");
    expect(newCleanRev).not.toBe(repo.revision);
    expect(seenRevisions.at(-1)).toBe(dirtyRev);

    await app.close();
  }, 30000);

  it("blocks untrusted CORS origins and requires valid session tokens on API routes", async () => {
    const app = await buildApp({ cache, apiToken: "secret-session-token" });

    expect((await app.inject({ method: "GET", url: "/api/health" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/repos" })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/repos", payload: { path: repoDir } })).statusCode).toBe(401);

    const evilSession = await app.inject({
      method: "GET",
      url: "/api/session",
      headers: { origin: "https://evil.example" },
    });
    expect(evilSession.statusCode).toBe(403);
    expect(evilSession.headers["access-control-allow-origin"]).toBeUndefined();

    const evilRepos = await app.inject({
      method: "GET",
      url: "/api/repos",
      headers: { origin: "https://evil.example", "x-rfe-token": "secret-session-token" },
    });
    expect(evilRepos.statusCode).toBe(403);

    const okSession = await app.inject({
      method: "GET",
      url: "/api/session",
      headers: { origin: "http://127.0.0.1:5173" },
    });
    expect(okSession.statusCode).toBe(200);
    expect(okSession.headers["cache-control"]).toBe("no-store");
    expect(okSession.headers["access-control-allow-origin"]).toBe("http://127.0.0.1:5173");
    const { token } = okSession.json() as { token: string };

    const okRepos = await app.inject({
      method: "GET",
      url: "/api/repos",
      headers: { origin: "http://127.0.0.1:5173", "x-rfe-token": token },
    });
    expect(okRepos.statusCode).toBe(200);

    await app.close();
  });

  it("serves a whole-app quality overview with cached graph reuse, refresh, and cycle data", async () => {
    let fetchCalls = 0;
    const app = await buildApp({
      cache,
      fetchGraph: async ({ repository, query }) => {
        fetchCalls += 1;
        return makeGraph(repository, query);
      },
    });
    const { token } = (await app.inject({ method: "GET", url: "/api/session" })).json() as { token: string };
    const auth = { "x-rfe-token": token };
    const repo = (
      await app.inject({ method: "POST", url: "/api/repos", headers: auth, payload: { path: repoDir } })
    ).json() as { id: string };

    const qualityRes = await app.inject({
      method: "GET",
      url: `/api/repos/${repo.id}/quality`,
      headers: auth,
    });
    expect(qualityRes.statusCode).toBe(200);
    const overview = qualityRes.json();
    expect(overview.status).toBe("ok");
    expect(overview.query).toBe("routes");
    expect(overview.revision).toBeTruthy();
    expect(overview.gate.summary.total).toBe(overview.gate.violations.length);
    expect(overview.complexity.status).toBe("ok");
    expect(overview.deadCode.status).toBe("ok");
    expect(overview.solid.implementedPrinciples).toEqual(["S", "D"]);
    expect(overview.patterns.matches).toBeInstanceOf(Array);
    expect(overview.coupling.nodes.length).toBeGreaterThan(0);
    expect(overview.testQuality.status).toBe("ok");
    expect(fetchCalls).toBe(1);

    const cachedRes = await app.inject({
      method: "GET",
      url: `/api/repos/${repo.id}/quality`,
      headers: auth,
    });
    expect(cachedRes.statusCode).toBe(200);
    expect(fetchCalls).toBe(1);

    const refreshedRes = await app.inject({
      method: "GET",
      url: `/api/repos/${repo.id}/quality?refresh=1&includeUndocumented=1`,
      headers: auth,
    });
    expect(refreshedRes.statusCode).toBe(200);
    expect(refreshedRes.json().patterns.matches.length).toBeGreaterThanOrEqual(overview.patterns.matches.length);
    expect(fetchCalls).toBe(2);

    const cyclesRes = await app.inject({
      method: "GET",
      url: `/api/repos/${repo.id}/cycles?q=routes`,
      headers: auth,
    });
    expect(cyclesRes.statusCode).toBe(200);
    expect(cyclesRes.json().cycleCount).toBe(0);

    const unknownRes = await app.inject({
      method: "GET",
      url: "/api/repos/missing/quality",
      headers: auth,
    });
    expect(unknownRes.statusCode).toBe(404);

    await app.close();
  }, 30000);

  it("computes changed-file impact and exports shared core-services cleanly", async () => {
    const service = new RepoService(cache, async ({ repository, revision, query }) => ({
      ...makeGraph(repository, query),
      revision,
    }));
    const repo = await service.registerRepo(repoDir, "sample-rails");
    const impact = await service.analyzeChangedImpact(repo.id, "checkout", ["app/services/checkout_service.rb"]);
    expect(impact.matchedSymbols.map((n) => n.id)).toEqual(["service:CheckoutService"]);
    expect(impact.directCallers.map((n) => n.id)).toEqual(["route:POST:/orders"]);
    expect(impact.unverifiedNotes.length).toBeGreaterThan(0);
  });
});
