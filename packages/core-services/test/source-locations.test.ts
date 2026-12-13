import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";
import type { SourceReader } from "@rails-flow-explorer/mcp-adapters";
import { CacheStore, RepoService } from "../src/index.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

/** A repository that passes the Rails check, with one model file and one secret file. */
async function railsFixture(): Promise<{ tmp: string; repoDir: string }> {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-source-locations-"));
  const repoDir = path.join(tmp, "rails-app");
  await mkdir(path.join(repoDir, "config"), { recursive: true });
  await mkdir(path.join(repoDir, "app", "models"), { recursive: true });
  await writeFile(path.join(repoDir, "config", "routes.rb"), "Rails.application.routes.draw do\nend\n");
  await writeFile(path.join(repoDir, "app", "models", "secret.rb"), "class Secret < ApplicationRecord\nend\n");
  await writeFile(path.join(repoDir, ".env"), "SECRET_TOKEN=do-not-leak\n");
  cleanups.push(() => rm(tmp, { recursive: true, force: true }));
  return { tmp, repoDir };
}

/** A fetched graph with one located and one unlocated rails_metadata record. */
function fetchedGraph(repository: string, revision: string, query: string): FeatureGraph {
  const model: GraphNode = {
    id: "model:Secret",
    kind: "model",
    label: "Secret",
    file: "app/models/secret.rb",
    metadata: {},
    evidence: [{ provider: "rails-ai-context", kind: "rails_metadata", file: "app/models/secret.rb", startLine: 1, description: "Model Secret" }],
  };
  const controller: GraphNode = {
    id: "controller:SecretsController",
    kind: "controller",
    label: "SecretsController",
    file: "app/controllers/secrets_controller.rb",
    metadata: {},
    evidence: [{ provider: "rails-ai-context", kind: "rails_metadata", file: "app/controllers/secrets_controller.rb", description: "Controller" }],
  };
  return {
    repository,
    revision,
    query,
    generatedAt: "2026-12-13T00:00:00.000Z",
    providers: ["rails-ai-context"],
    nodes: [model, controller],
    edges: [],
  };
}

describe("RepoService source locations", () => {
  it("summarises the cached graph's rails_metadata lines and hands the fetcher a contained reader", async () => {
    const { tmp, repoDir } = await railsFixture();
    const cache = new CacheStore(path.join(tmp, "cache.db"));
    cleanups.push(async () => cache.close());

    let reader: SourceReader | undefined;
    const service = new RepoService(
      cache,
      async ({ repository, revision, query, readSource }) => {
        reader = readSource;
        return fetchedGraph(repository, revision, query);
      },
      { mode: "off", stateRoot: path.join(tmp, "yard") }
    );

    const repo = await service.registerRepo(repoDir);
    const explored = await service.exploreGraph({ repoId: repo.id, query: "secret", mode: "feature_flow" });

    expect(explored.graph.sourceLocations).toEqual({ located: 1, unlocated: 1 });
    expect(reader).toBeDefined();
    expect(await reader!("app/models/secret.rb")).toContain("class Secret");
    expect(await reader!(".env")).toBeNull();
    expect(await reader!("app/models/missing.rb")).toBeNull();
  });
});
