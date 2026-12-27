import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { CacheStore, RepoService } from "../src/index.js";

/** A file git does not track is in neither `git diff HEAD` nor, by content, in `git status`. */
describe("the revision of a checkout with files git does not track", () => {
  let tmp: string;
  let repo: string;
  let cache: CacheStore;
  let service: RepoService;
  let built: string[];

  const git = (...args: string[]): void => {
    execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { stdio: "ignore" });
  };
  const write = async (file: string, text: string): Promise<void> => {
    await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
    await writeFile(path.join(repo, file), text);
  };
  const revision = async (id: string): Promise<string> =>
    (await service.exploreGraph({ repoId: id, query: "refund", mode: "feature_flow" })).graph.revision;

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-untracked-"));
    repo = path.join(tmp, "app");
    await write("config/routes.rb", "Rails.application.routes.draw {}\n");
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "init");
    built = [];
    cache = new CacheStore(path.join(tmp, "cache.db"));
    service = new RepoService(cache, async (params): Promise<FeatureGraph> => {
      built.push(params.revision);
      return { ...params, generatedAt: "2026-12-27T00:00:00.000Z", providers: ["fake"], nodes: [], edges: [] };
    });
  });

  afterEach(async () => {
    cache.close();
    await rm(tmp, { recursive: true, force: true });
  });

  it("changes when an untracked Ruby file is edited again, so the older graph is not served", async () => {
    const { id } = await service.registerRepo(repo);
    await write("app/services/refund.rb", "class Refund; end\n");
    const first = await revision(id);
    await write("app/services/refund.rb", "class Refund; def call = Charge.new; end\n");
    const second = await revision(id);
    expect(second).not.toBe(first);
    expect(built).toHaveLength(2);
  });

  it("changes when a file is added inside an untracked folder", async () => {
    const { id } = await service.registerRepo(repo);
    await write("app/services/refunds/a.rb", "class A; end\n");
    const first = await revision(id);
    await write("app/services/refunds/b.rb", "class B; end\n");
    expect(await revision(id)).not.toBe(first);
  });

  it("returns to the earlier revision, and its cached graph, when the content does", async () => {
    const { id } = await service.registerRepo(repo);
    await write("app/services/refund.rb", "class Refund; end\n");
    const first = await revision(id);
    await write("app/services/refund.rb", "class Refund; def call; end; end\n");
    await revision(id);
    await write("app/services/refund.rb", "class Refund; end\n");
    expect(await revision(id)).toBe(first);
    expect(built).toHaveLength(2);
  });

  it("stays when an untracked file the analysis does not read changes, such as a tool's log", async () => {
    const { id } = await service.registerRepo(repo);
    await write(".ai-kit/state/external-mcp/executions.jsonl", "{}\n");
    const first = await revision(id);
    await write(".ai-kit/state/external-mcp/executions.jsonl", "{}\n{}\n");
    expect(await revision(id)).toBe(first);
    expect(built).toHaveLength(1);
  });
});
