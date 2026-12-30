import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { CacheStore, GRAPH_CACHE_VERSION, RepoService, RepoValidationError, computeChangedImpact, railsClassAnchors } from "../src/index.js";

describe("@rails-flow-explorer/core-services", () => {
  it("reports mixin consumers separately from invocation callers", () => {
    const graph: FeatureGraph = {
      repository: "/tmp/app",
      revision: "abc1234",
      query: "audit",
      generatedAt: "2026-12-04T00:00:00.000Z",
      providers: ["rails-ai-context"],
      nodes: [
        { id: "concern:Auditable", kind: "concern", label: "Auditable", file: "app/controllers/concerns/auditable.rb", metadata: {}, evidence: [] },
        { id: "controller:ReportsController", kind: "controller", label: "ReportsController", file: "app/controllers/reports_controller.rb", metadata: {}, evidence: [] },
        { id: "service:Audit::Record", kind: "service", label: "Audit::Record", file: "app/services/audit/record.rb", metadata: {}, evidence: [] },
      ],
      edges: [
        { id: "e1", source: "controller:ReportsController", target: "concern:Auditable", kind: "includes", confidence: "explicit", evidence: [] },
        { id: "e2", source: "service:Audit::Record", target: "concern:Auditable", kind: "calls", confidence: "explicit", evidence: [] },
      ],
    };

    const changed = computeChangedImpact(graph, ["app/controllers/concerns/auditable.rb"]);
    expect(changed.directCallers.map((n) => n.id)).toEqual(["service:Audit::Record"]);
    expect(changed.mixinConsumers.map((n) => n.id)).toEqual(["controller:ReportsController"]);
  });

  it("computes changed impact and persists repositories in CacheStore", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-cs-"));
    const cache = new CacheStore(path.join(tmp, "cache.db"));
    try {
      cache.upsertRepo({
        id: "r1",
        name: "app",
        path: "/tmp/app",
        branch: "main",
        revision: "abc1234",
        updatedAt: "2026-12-04T00:00:00.000Z",
      });
      expect(cache.getRepo("r1")?.name).toBe("app");

      const graph: FeatureGraph = {
        repository: "/tmp/app",
        revision: "abc1234",
        query: "checkout",
        generatedAt: "2026-12-04T00:00:00.000Z",
        providers: ["rails-ai-context"],
        nodes: [
          { id: "controller:OrdersController", kind: "controller", label: "OrdersController", file: "app/controllers/orders_controller.rb", metadata: {}, evidence: [] },
          { id: "service:Orders::Create", kind: "service", label: "Orders::Create", file: "app/services/orders/create.rb", metadata: {}, evidence: [] },
        ],
        edges: [
          { id: "e1", source: "controller:OrdersController", target: "service:Orders::Create", kind: "calls", confidence: "inferred", evidence: [] },
        ],
      };
      const changed = computeChangedImpact(graph, ["app/services/orders/create.rb"]);
      expect(changed.matchedSymbols.map((n) => n.id)).toEqual(["service:Orders::Create"]);
      expect(changed.directCallers.map((n) => n.id)).toEqual(["controller:OrdersController"]);
    } finally {
      cache.close();
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("enriches unlinked concerns with Prism includes, callers, outgoing dependencies, and tests", async () => {
    expect(GRAPH_CACHE_VERSION).toBe(10);
    const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-enrich-"));
    const repoDir = path.join(tmp, "rails-app");
    const cache = new CacheStore(path.join(tmp, "cache.db"));
    try {
      await mkdir(path.join(repoDir, "config"), { recursive: true });
      await mkdir(path.join(repoDir, "app/services/concerns"), { recursive: true });
      await mkdir(path.join(repoDir, "app/services/dhan"), { recursive: true });
      await mkdir(path.join(repoDir, "spec/services/concerns"), { recursive: true });
      await writeFile(path.join(repoDir, "config/routes.rb"), "Rails.application.routes.draw {}\n");
      await writeFile(
        path.join(repoDir, "app/services/concerns/dhanhq_error_handler.rb"),
        [
          "module DhanhqErrorHandler",
          "  extend ActiveSupport::Concern",
          "  def self.handle_dhanhq_error(err)",
          "    TelegramNotifier.send_message(err.to_s)",
          "    Dhan::TokenManager.refresh!(force: true)",
          "  end",
          "  class_methods do",
          "    def token_expired?(e)",
          "      DhanhqErrorHandler.token_expired?(e)",
          "    end",
          "  end",
          "end",
          "",
        ].join("\n")
      );
      await writeFile(
        path.join(repoDir, "app/services/dhan/client.rb"),
        "module Dhan\n  class Client\n    include DhanhqErrorHandler\n  end\nend\n"
      );
      await writeFile(
        path.join(repoDir, "app/services/dhan/market_feed.rb"),
        "module Dhan\n  class MarketFeed\n    def run\n      DhanhqErrorHandler.handle_dhanhq_error('x')\n    end\n  end\nend\n"
      );
      await writeFile(path.join(repoDir, "app/services/telegram_notifier.rb"), "class TelegramNotifier\n  def self.send_message(_msg); end\nend\n");
      await writeFile(path.join(repoDir, "app/services/dhan/token_manager.rb"), "module Dhan\n  class TokenManager\n    def self.refresh!(**_opts); end\n  end\nend\n");
      await writeFile(path.join(repoDir, "spec/services/concerns/dhanhq_error_handler_spec.rb"), "RSpec.describe DhanhqErrorHandler do\nend\n");

      const service = new RepoService(cache, async ({ repository, revision, query }) => ({
        repository,
        revision,
        query,
        generatedAt: "2026-12-08T00:00:00.000Z",
        providers: ["rails-ai-context"],
        nodes: [
          {
            id: "concern:DhanhqErrorHandler",
            kind: "concern",
            label: "DhanhqErrorHandler",
            file: "app/services/concerns/dhanhq_error_handler.rb",
            metadata: {},
            evidence: [{ provider: "rails-ai-context", kind: "static_analysis", file: "app/services/concerns/dhanhq_error_handler.rb", description: "Concern" }],
          },
        ],
        edges: [],
      }));

      const repo = await service.registerRepo(repoDir);
      const explored = await service.exploreGraph({ repoId: repo.id, query: "dhanhq", mode: "feature_flow" });
      const { nodes, edges } = explored.graph;

      expect(nodes.find((n) => n.id === "concern:DhanhqErrorHandler")?.startLine).toBe(1);
      expect(edges.some((e) => e.source === "service:Dhan::Client" && e.target === "concern:DhanhqErrorHandler" && e.kind === "includes")).toBe(true);
      expect(edges.some((e) => e.source === "service:Dhan::MarketFeed" && e.target === "concern:DhanhqErrorHandler" && e.kind === "calls")).toBe(true);
      expect(edges.some((e) => e.source === "concern:DhanhqErrorHandler" && e.target === "service:TelegramNotifier" && e.kind === "calls")).toBe(true);
      expect(edges.some((e) => e.source === "concern:DhanhqErrorHandler" && e.target === "service:Dhan::TokenManager" && e.kind === "calls")).toBe(true);
      expect(edges.some((e) => e.source === "concern:DhanhqErrorHandler" && e.target === "test:spec/services/concerns/dhanhq_error_handler_spec.rb" && e.kind === "tested_by")).toBe(true);
      expect(edges.some((e) => e.source === "concern:DhanhqErrorHandler" && e.target === "concern:DhanhqErrorHandler")).toBe(false);
    } finally {
      cache.close();
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("names Rails classes after the changed file paths", () => {
    expect(railsClassAnchors(["app/services/positions/agent_source.rb", "app/models/user.rb", "docs/a.md", "spec/x_spec.rb"]))
      .toEqual(["Positions::AgentSource", "User"]);
  });

  describe("analyzeChangedImpact", () => {
    const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.email=t@t", "-c", "user.name=t", ...args], { stdio: "pipe" });

    async function setup() {
      const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-changed-"));
      const repoDir = path.join(tmp, "app");
      await mkdir(path.join(repoDir, "config"), { recursive: true });
      await mkdir(path.join(repoDir, "app/services/positions"), { recursive: true });
      await writeFile(path.join(repoDir, "config/routes.rb"), "Rails.application.routes.draw do\nend\n");
      await writeFile(path.join(repoDir, "app/services/positions/agent_source.rb"), "module Positions\n  module AgentSource\n  end\nend\n");
      git(repoDir, "init", "-q");
      git(repoDir, "add", "-A");
      git(repoDir, "commit", "-q", "-m", "init");
      const cache = new CacheStore(path.join(tmp, "cache.db"));
      const queries: string[] = [];
      const service = new RepoService(cache, async ({ repository, revision, query }) => {
        queries.push(query);
        const nodes = query === "Positions::AgentSource"
          ? [{ id: "service:Positions::AgentSource", kind: "service" as const, label: "Positions::AgentSource", file: "app/services/positions/agent_source.rb", metadata: {}, evidence: [] }]
          : [];
        return { repository, revision, query, generatedAt: "t", providers: [], nodes, edges: [] };
      });
      const repo = await service.registerRepo(repoDir);
      const cleanup = async () => { cache.close(); await rm(tmp, { recursive: true, force: true }); };
      return { service, repo, repoDir, queries, cleanup };
    }

    it("widens the graph with the changed classes when the query matches none of them", async () => {
      const { service, repo, queries, cleanup } = await setup();
      try {
        const report = await service.analyzeChangedImpact(repo.id, "agent trades in filters", ["app/services/positions/agent_source.rb"]);
        expect(report.matchedSymbols.map((n) => n.label)).toEqual(["Positions::AgentSource"]);
        expect(queries).toEqual(["agent trades in filters", "Positions::AgentSource"]);
        expect(report.unverifiedNotes.join(" ")).toMatch(/widened/);
      } finally { await cleanup(); }
    }, 30000);

    it("does not widen when the query already covers the change", async () => {
      const { service, repo, queries, cleanup } = await setup();
      try {
        const report = await service.analyzeChangedImpact(repo.id, "Positions::AgentSource", ["app/services/positions/agent_source.rb"]);
        expect(report.matchedSymbols).toHaveLength(1);
        expect(queries).toEqual(["Positions::AgentSource"]);
        expect(report.unverifiedNotes.join(" ")).not.toMatch(/widened/);
      } finally { await cleanup(); }
    });

    it("diffs against a base ref so committed work is covered, and rejects option-like refs", async () => {
      const { service, repo, repoDir, cleanup } = await setup();
      try {
        await writeFile(path.join(repoDir, "app/services/positions/agent_source.rb"), "module Positions\n  module AgentSource\n    X = 1\n  end\nend\n");
        git(repoDir, "commit", "-q", "-am", "change");
        expect((await service.analyzeChangedImpact(repo.id, "Positions::AgentSource")).changedFiles).toEqual([]);
        expect((await service.analyzeChangedImpact(repo.id, "Positions::AgentSource", undefined, "HEAD~1")).changedFiles)
          .toEqual(["app/services/positions/agent_source.rb"]);
        await expect(service.analyzeChangedImpact(repo.id, "q", undefined, "--output=/tmp/x")).rejects.toThrow(/git ref/);
      } finally { await cleanup(); }
    }, 30000);
  });

  describe("unusable repository paths", () => {
    it("rejects registering a path that does not exist with a RepoValidationError", async () => {
      const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-badpath-"));
      const service = new RepoService(new CacheStore(path.join(tmp, "cache.db")), async () => { throw new Error("unreachable"); });
      try {
        await expect(service.registerRepo(path.join(tmp, "missing"))).rejects.toBeInstanceOf(RepoValidationError);
      } finally { await rm(tmp, { recursive: true, force: true }); }
    });

    it("flags a registered repository whose directory was deleted as missing and stale in the freshness report", async () => {
      const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-fresh-"));
      const repoDir = path.join(tmp, "app");
      await mkdir(path.join(repoDir, "config"), { recursive: true });
      await writeFile(path.join(repoDir, "config/routes.rb"), "Rails.application.routes.draw {}\n");
      const service = new RepoService(new CacheStore(path.join(tmp, "cache.db")), async () => { throw new Error("unreachable"); });
      try {
        const repo = await service.registerRepo(repoDir);
        expect((await service.inspectFreshness()).find((r) => r.id === repo.id)).toMatchObject({ missing: false });
        await rm(repoDir, { recursive: true, force: true });
        expect((await service.inspectFreshness()).find((r) => r.id === repo.id)).toMatchObject({ missing: true, stale: true });
      } finally { await rm(tmp, { recursive: true, force: true }); }
    });

    it("reports a registered repository whose directory was deleted instead of failing to spawn the provider", async () => {
      const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-gone-"));
      const repoDir = path.join(tmp, "app");
      await mkdir(path.join(repoDir, "config"), { recursive: true });
      await writeFile(path.join(repoDir, "config/routes.rb"), "Rails.application.routes.draw {}\n");
      const service = new RepoService(new CacheStore(path.join(tmp, "cache.db")), async () => { throw new Error("spawn rails-ai-context ENOENT"); });
      try {
        const repo = await service.registerRepo(repoDir);
        await rm(repoDir, { recursive: true, force: true });
        await expect(service.exploreGraph({ repoId: repo.id, query: "x", mode: "feature_flow" }))
          .rejects.toThrow(/no longer exists/);
      } finally { await rm(tmp, { recursive: true, force: true }); }
    });
  });
});
