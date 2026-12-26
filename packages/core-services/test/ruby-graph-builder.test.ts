import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FeatureGraphSchema } from "@rails-flow-explorer/graph-core";
import {
  CacheStore,
  RepoService,
  assembleRubyGraph,
  type RubyGraphScanData,
} from "../src/index.js";

const RUBY_WITH_PRISM = spawnSync("ruby", ["-rprism", "-e", "exit 0"]).status === 0;
const OPTIONS = { repository: "/gems/shop", revision: "abc1234", query: "routes" };

const SCAN: RubyGraphScanData = {
  files: [
    {
      path: "lib/shop.rb",
      requires: [{ file: "lib/shop/cart.rb", name: "shop/cart", line: 1 }],
      definitions: [{
        name: "Shop", kind: "module", startLine: 3, endLine: 4,
        superclass: null, mixins: [], calls: [], methods: [],
      }],
    },
    {
      path: "lib/shop/valuable.rb",
      requires: [],
      definitions: [{
        name: "Shop::Valuable", kind: "module", startLine: 1, endLine: 5,
        superclass: null, mixins: [], calls: [],
        methods: [{
          name: "value", classMethod: false, startLine: 3, endLine: 5, parameters: 0,
          calls: [], selfCalls: [],
        }],
      }],
    },
    {
      path: "lib/shop/base.rb",
      requires: [],
      definitions: [{
        name: "Shop::Base", kind: "class", startLine: 1, endLine: 5,
        superclass: null, mixins: [], calls: [], methods: [],
      }],
    },
    {
      path: "lib/shop/price.rb",
      requires: [],
      definitions: [{
        name: "Shop::Price", kind: "class", startLine: 1, endLine: 12,
        superclass: null, mixins: [], calls: [],
        methods: [
          {
            name: "compute", classMethod: true, startLine: 3, endLine: 5, parameters: 1,
            calls: [{ raw: "Price", candidates: ["Shop::Price", "Price"], method: "new", line: 4 }],
            selfCalls: [],
          },
          {
            name: "cents", classMethod: false, startLine: 9, endLine: 11, parameters: 0,
            calls: [], selfCalls: [],
          },
        ],
      }],
    },
    {
      path: "lib/shop/cart.rb",
      requires: [],
      definitions: [{
        name: "Shop::Cart", kind: "class", startLine: 1, endLine: 18,
        superclass: { raw: "Base", candidates: ["Shop::Base", "Base"], line: 1 },
        mixins: [{ kind: "include", raw: "Valuable", candidates: ["Shop::Valuable", "Valuable"], line: 2 }],
        calls: [{ raw: "Price", candidates: ["Shop::Price", "Price"], method: "compute", line: 11 }],
        methods: [
          {
            name: "total", classMethod: false, startLine: 8, endLine: 12, parameters: 0,
            calls: [{ raw: "Price", candidates: ["Shop::Price", "Price"], method: "compute", line: 11 }],
            selfCalls: [{ method: "sum_items", line: 10 }],
          },
          {
            name: "sum_items", classMethod: false, startLine: 14, endLine: 16, parameters: 0,
            calls: [], selfCalls: [],
          },
        ],
      }],
    },
  ],
  tests: {
    "spec/shop/cart_spec.rb": {
      mentions: [{ raw: "Shop::Cart", candidates: ["Shop::Cart"], line: 1 }],
    },
  },
  parseErrors: [],
};

describe("assembleRubyGraph", () => {
  it("builds a schema-valid graph with constants, methods, mixins, inheritance, calls, requires, and tests", () => {
    const graph = assembleRubyGraph(SCAN, OPTIONS);
    expect(() => FeatureGraphSchema.parse(graph)).not.toThrow();
    expect(graph.providers).toEqual(["rfe-prism"]);
    expect(graph.coverage?.[0]).toMatchObject({ capability: "ruby_graph", status: "available" });

    const ids = graph.nodes.map((node) => node.id);
    expect(ids).toEqual(expect.arrayContaining([
      "service:Shop::Cart",
      "service:Shop::Base",
      "service:Shop::Price",
      "concern:Shop::Valuable",
      "concern:Shop",
      "method:Shop::Cart#total",
      "method:Shop::Cart#sum_items",
      "method:Shop::Price.compute",
      "test:spec/shop/cart_spec.rb",
    ]));

    const edge = (source: string, target: string, kind: string) =>
      graph.edges.find((e) => e.source === source && e.target === target && e.kind === kind);
    expect(edge("service:Shop::Cart", "service:Shop::Base", "inherits")).toMatchObject({
      confidence: "explicit",
      evidence: [{ file: "lib/shop/cart.rb", startLine: 1 }],
    });
    expect(edge("service:Shop::Cart", "concern:Shop::Valuable", "includes")).toBeDefined();
    expect(edge("service:Shop::Cart", "service:Shop::Price", "calls")).toBeDefined();
    expect(edge("method:Shop::Cart#total", "method:Shop::Price.compute", "calls")).toBeDefined();
    expect(edge("method:Shop::Cart#total", "method:Shop::Cart#sum_items", "calls")).toBeDefined();
    expect(edge("concern:Shop", "service:Shop::Cart", "depends_on")).toBeDefined();
    expect(edge("service:Shop::Cart", "test:spec/shop/cart_spec.rb", "tested_by")).toMatchObject({
      confidence: "inferred",
    });
  });

  it("is deterministic for node and edge identity across scans", () => {
    const first = assembleRubyGraph(SCAN, OPTIONS);
    const second = assembleRubyGraph(SCAN, OPTIONS);
    expect(second.nodes.map((n) => n.id)).toEqual(first.nodes.map((n) => n.id));
    expect(second.edges.map((e) => e.id)).toEqual(first.edges.map((e) => e.id));
  });
});

describe.skipIf(!RUBY_WITH_PRISM)("standalone Ruby graph builder (requires ruby with prism)", () => {
  let tmp: string;
  let repoDir: string;

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-ruby-graph-"));
    repoDir = path.join(tmp, "shop-gem");
    await mkdir(path.join(repoDir, "lib/shop"), { recursive: true });
    await mkdir(path.join(repoDir, "spec/shop"), { recursive: true });
    await writeFile(path.join(repoDir, "Gemfile"), 'source "https://rubygems.org"\n');
    await writeFile(path.join(repoDir, "shop.gemspec"), 'Gem::Specification.new do |s|\n  s.name = "shop"\nend\n');
    await writeFile(path.join(repoDir, "lib/shop.rb"), 'require "shop/cart"\n\nmodule Shop\nend\n');
    await writeFile(path.join(repoDir, "lib/shop/price.rb"), [
      "module Shop",
      "  class Price",
      "    def self.compute(amount)",
      "      new(amount)",
      "    end",
      "    def initialize(amount)",
      "      @amount = amount",
      "    end",
      "  end",
      "end",
      "",
    ].join("\n"));
    await writeFile(path.join(repoDir, "lib/shop/cart.rb"), [
      "module Shop",
      "  class Cart",
      "    def total",
      "      Price.compute(1)",
      "    end",
      "  end",
      "end",
      "",
    ].join("\n"));
    await writeFile(path.join(repoDir, "spec/shop/cart_spec.rb"), "RSpec.describe Shop::Cart do\nend\n");
  });

  afterEach(async () => {
    await rm(tmp, { recursive: true, force: true });
  });

  it("registers a gem and builds its graph without calling the rails provider", async () => {
    const cache = new CacheStore(path.join(tmp, "cache.db"));
    try {
      const service = new RepoService(cache, async () => {
        throw new Error("rails provider must not be called for a gem");
      }, { mode: "off", stateRoot: path.join(tmp, "yard") });
      const repo = await service.registerRepo(repoDir);
      expect(repo.kind).toBe("ruby_gem");
      const explored = await service.exploreGraph({ repoId: repo.id, query: "routes", mode: "feature_flow" });
      const { graph } = explored;
      expect(() => FeatureGraphSchema.parse(graph)).not.toThrow();
      expect(graph.nodes.some((n) => n.id === "service:Shop::Cart" && n.file === "lib/shop/cart.rb")).toBe(true);
      expect(graph.edges.some((e) =>
        e.source === "service:Shop::Cart" && e.target === "service:Shop::Price" && e.kind === "calls"
      )).toBe(true);
      expect(graph.edges.some((e) =>
        e.source === "service:Shop::Cart" && e.target === "test:spec/shop/cart_spec.rb" && e.kind === "tested_by"
      )).toBe(true);
      expect(explored.cached).toBe(false);
      const cached = await service.exploreGraph({ repoId: repo.id, query: "routes", mode: "feature_flow" });
      expect(cached.cached).toBe(true);
    } finally {
      cache.close();
    }
  });

  it("exposes the standalone graph through quality analysis tools", async () => {
    const cache = new CacheStore(path.join(tmp, "cache.db"));
    try {
      const service = new RepoService(cache, async () => {
        throw new Error("rails provider must not be called for a gem");
      }, { mode: "off", stateRoot: path.join(tmp, "yard") });
      const repo = await service.registerRepo(repoDir);
      const complexity = await service.analyzeComplexity(repo.id);
      expect(complexity.status).toBe("ok");
      expect(complexity.filesScanned).toBeGreaterThan(0);
      const quality = await service.runQualityGate(repo.id);
      expect(quality.status).toBe("ok");
      expect(quality.totalViolations).toBeGreaterThanOrEqual(0);
    } finally {
      cache.close();
    }
  });
});
