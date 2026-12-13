import { execFile } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import {
  CacheStore,
  DEFAULT_MCP_TIMEOUT_MS,
  RepoService,
  RepoValidationError,
  defaultDbPath,
  defaultYardStateRoot,
  parseTimeoutMs,
  parseYardMode,
} from "../src/index.js";

describe("runtime defaults", () => {
  it("places the cache under XDG_CACHE_HOME, or under the home cache directory", () => {
    expect(defaultDbPath({ XDG_CACHE_HOME: "/xdg" }, "/home/u")).toBe(path.join("/xdg", "rails-flow-explorer", "explorer.db"));
    expect(defaultDbPath({}, "/home/u")).toBe(path.join("/home/u", ".cache", "rails-flow-explorer", "explorer.db"));
    expect(defaultDbPath({ XDG_CACHE_HOME: "   " }, "/home/u")).toBe(path.join("/home/u", ".cache", "rails-flow-explorer", "explorer.db"));
  });

  it("parses RFE_MCP_TIMEOUT_MS and rejects values outside 1000 to 600000 milliseconds", () => {
    expect(parseTimeoutMs(undefined)).toBe(DEFAULT_MCP_TIMEOUT_MS);
    expect(parseTimeoutMs("  ")).toBe(60_000);
    expect(parseTimeoutMs("1500")).toBe(1500);
    for (const bad of ["abc", "1.5", "999", "600001", "-1"]) {
      expect(() => parseTimeoutMs(bad), bad).toThrow(/RFE_MCP_TIMEOUT_MS must be an integer/);
    }
  });

  it("parses RFE_YARD as auto by default, off on request, and rejects any other value", () => {
    expect(parseYardMode(undefined)).toBe("auto");
    expect(parseYardMode("  ")).toBe("auto");
    expect(parseYardMode("auto")).toBe("auto");
    expect(parseYardMode(" OFF ")).toBe("off");
    for (const bad of ["on", "0", "true", "docs"]) {
      expect(() => parseYardMode(bad), bad).toThrow(/RFE_YARD must be "auto" or "off"/);
    }
  });

  it("keeps YARD scratch registries under the cache directory, never under the working directory", () => {
    expect(defaultYardStateRoot({ XDG_CACHE_HOME: "/xdg" }, "/home/u")).toBe(path.join("/xdg", "rails-flow-explorer", "yard"));
    expect(defaultYardStateRoot({}, "/home/u")).toBe(path.join("/home/u", ".cache", "rails-flow-explorer", "yard"));
  });
});

describe("RepoService.findPath", () => {
  let tmp: string;
  let repoDir: string;
  let cache: CacheStore;
  let fetchCount: number;

  const graph = (repository: string, revision: string, query: string): FeatureGraph => ({
    repository,
    revision,
    query,
    generatedAt: "2026-12-06T00:00:00.000Z",
    providers: ["rails-ai-context"],
    nodes: [
      { id: "controller:OrdersController", kind: "controller", label: "OrdersController", file: "app/controllers/orders_controller.rb", metadata: {}, evidence: [] },
      { id: "service:CheckoutService", kind: "service", label: "CheckoutService", file: "app/services/checkout_service.rb", metadata: {}, evidence: [] },
      { id: "model:Order", kind: "model", label: "Order", file: "app/models/order.rb", metadata: {}, evidence: [] },
    ],
    edges: [
      { id: "e1", source: "controller:OrdersController", target: "service:CheckoutService", kind: "calls", confidence: "inferred", evidence: [] },
      { id: "e2", source: "service:CheckoutService", target: "model:Order", kind: "writes", confidence: "inferred", evidence: [] },
    ],
  });

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-runtime-"));
    repoDir = path.join(tmp, "shop");
    await mkdir(path.join(repoDir, "config"), { recursive: true });
    await writeFile(path.join(repoDir, "config", "routes.rb"), "Rails.application.routes.draw {}\n");
    cache = new CacheStore(path.join(tmp, "cache.db"));
    fetchCount = 0;
  });

  afterEach(async () => {
    cache.close();
    await rm(tmp, { recursive: true, force: true });
  });

  it("builds the feature graph on a cold cache instead of returning an empty path", async () => {
    const service = new RepoService(cache, async ({ repository, revision, query }) => {
      fetchCount += 1;
      return graph(repository, revision, query);
    });
    const repo = await service.registerRepo(repoDir);
    const first = await service.findPath(repo.id, "checkout", "controller:OrdersController", "model:Order");
    expect(first.path).toEqual(["controller:OrdersController", "service:CheckoutService", "model:Order"]);
    expect(first.revision).toBe(repo.revision);
    expect(fetchCount).toBe(1);
    await service.findPath(repo.id, "checkout", "controller:OrdersController", "model:Order");
    expect(fetchCount).toBe(1);
  });

  it("returns an empty path only when both symbols exist and no path connects them", async () => {
    const service = new RepoService(cache, async ({ repository, revision, query }) => graph(repository, revision, query));
    const repo = await service.registerRepo(repoDir);
    expect((await service.findPath(repo.id, "checkout", "model:Order", "controller:OrdersController")).path).toEqual([]);
  });

  it("rejects a symbol id that is not in the feature graph", async () => {
    const service = new RepoService(cache, async ({ repository, revision, query }) => graph(repository, revision, query));
    const repo = await service.registerRepo(repoDir);
    await expect(service.findPath(repo.id, "checkout", "service:Missing", "model:Order")).rejects.toBeInstanceOf(RepoValidationError);
  });
});

describe("graph cache versioning", () => {
  it("discards graphs written under an older graph version and keeps the repository registry", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-cache-v-"));
    try {
      const dbPath = path.join(tmp, "cache.db");
      const graph: FeatureGraph = { repository: "/r", revision: "abc", query: "q", generatedAt: "2026-12-06T00:00:00.000Z", providers: [], nodes: [], edges: [] };
      const first = new CacheStore(dbPath);
      first.upsertRepo({ id: "r1", name: "r", path: "/r", branch: "main", revision: "abc", updatedAt: "2026-12-06T00:00:00.000Z" });
      first.saveGraph("r1", graph, "yard=auto");
      expect(first.getGraph("r1", "q", "abc", "yard=auto")).toBeDefined();
      first.close();

      const reopened = new CacheStore(dbPath);
      expect(reopened.getGraph("r1", "q", "abc", "yard=auto")).toBeDefined();
      reopened.close();

      const pragmaCheck = new DatabaseSync(dbPath);
      expect((pragmaCheck.prepare("PRAGMA journal_mode").get() as { journal_mode: string }).journal_mode).toBe("wal");
      pragmaCheck.close();

      const writerA = new CacheStore(dbPath);
      const writerB = new CacheStore(dbPath);
      const timeoutRow = writerA.pragma("busy_timeout") as { timeout?: number } | undefined;
      expect(timeoutRow?.timeout).toBe(5000);
      await Promise.all([
        Promise.resolve().then(() => writerA.saveGraph("r1", { ...graph, query: "q-a" }, "yard=auto")),
        Promise.resolve().then(() => writerB.saveGraph("r1", { ...graph, query: "q-b" }, "yard=auto")),
      ]);
      expect(writerA.getGraph("r1", "q-b", "abc", "yard=auto")).toBeDefined();
      writerA.close();
      writerB.close();

      const stale = new DatabaseSync(dbPath);
      stale.exec("PRAGMA user_version = 1");
      stale.close();

      const migrated = new CacheStore(dbPath);
      expect(migrated.getGraph("r1", "q", "abc", "yard=auto")).toBeUndefined();
      migrated.saveGraph("r1", graph, "yard=auto");
      expect(migrated.getGraph("r1", "q", "abc", "yard=auto")).toBeDefined();
      expect(migrated.getRepo("r1")?.name).toBe("r");
      migrated.close();
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("never serves a graph built under one enrichment variant for another", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-cache-variant-"));
    const cache = new CacheStore(path.join(tmp, "cache.db"));
    try {
      const graph: FeatureGraph = { repository: "/r", revision: "abc", query: "q", generatedAt: "2026-12-09T00:00:00.000Z", providers: [], nodes: [], edges: [] };
      cache.upsertRepo({ id: "r1", name: "r", path: "/r", branch: "main", revision: "abc", updatedAt: "2026-12-09T00:00:00.000Z" });
      cache.saveGraph("r1", graph, "yard=auto");
      expect(cache.getGraph("r1", "q", "abc", "yard=off")).toBeUndefined();
      expect(cache.getGraph("r1", "q", "abc", "yard=auto")).toBeDefined();
    } finally {
      cache.close();
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

describe("RepoService.inspectFreshness", () => {
  it("reports dirty working trees and moved HEAD revisions as stale", async () => {
    const run = promisify(execFile);
    const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-fresh-"));
    const dbDir = await mkdtemp(path.join(os.tmpdir(), "rfe-fresh-db-"));
    try {
      await mkdir(path.join(tmp, "config"), { recursive: true });
      await writeFile(path.join(tmp, "config/routes.rb"), "Rails.application.routes.draw {}\n");
      await run("git", ["-C", tmp, "init", "-b", "main"]);
      await run("git", ["-C", tmp, "config", "user.email", "test@example.com"]);
      await run("git", ["-C", tmp, "config", "user.name", "Test"]);
      await run("git", ["-C", tmp, "add", "."]);
      await run("git", ["-C", tmp, "commit", "-m", "init"]);

      const cache = new CacheStore(path.join(dbDir, "cache.db"));
      const svc = new RepoService(cache, async () => {
        throw new Error("unused");
      });
      const rec = await svc.registerRepo(tmp, "app");

      let reports = await svc.inspectFreshness();
      expect(reports).toHaveLength(1);
      expect(reports[0]).toMatchObject({ id: rec.id, dirty: false, stale: false });

      await writeFile(path.join(tmp, "config/routes.rb"), "# dirty edit\n");
      reports = await svc.inspectFreshness();
      expect(reports[0]).toMatchObject({ id: rec.id, dirty: true, stale: true });
      expect(reports[0]!.currentRevision).toContain("+dirty.");
      cache.close();
    } finally {
      await rm(tmp, { recursive: true, force: true });
      await rm(dbDir, { recursive: true, force: true });
    }
  });
});
