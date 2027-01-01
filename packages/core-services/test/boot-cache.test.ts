import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { CacheStore, RepoService } from "../src/index.js";

const scratch: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("graphs built with and without booting are kept apart", () => {
  it("builds again when the operator changes whether the app boots", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-boot-cache-"));
    scratch.push(tmp);
    const repo = path.join(tmp, "app");
    await mkdir(path.join(repo, "config"), { recursive: true });
    await writeFile(path.join(repo, "config/routes.rb"), "Rails.application.routes.draw {}\n");
    execFileSync("git", ["init", "-q", repo]);
    let built = 0;
    const cache = new CacheStore(path.join(tmp, "cache.db"));
    const service = new RepoService(cache, async (params): Promise<FeatureGraph> => {
      built += 1;
      return { ...params, generatedAt: "2026-12-30T00:00:00.000Z", providers: ["fake"], nodes: [], edges: [] };
    });
    const { id } = await service.registerRepo(repo);
    const ask = () => service.exploreGraph({ repoId: id, query: "refund", mode: "feature_flow" });

    vi.stubEnv("RFE_BOOT_APP", "");
    await ask();
    await ask();
    expect(built).toBe(1);

    vi.stubEnv("RFE_BOOT_APP", "true");
    await ask();
    expect(built).toBe(2);
    cache.close();
  });
});
