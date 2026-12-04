import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { access, realpath } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  buildSequenceSteps,
  computeImpact,
  findShortestPath,
  sliceByMode,
  type ExplorerMode,
  type FeatureGraph,
} from "@rails-flow-explorer/graph-core";
import type { CacheStore, RepoRecord } from "./cacheStore.js";

const execFileAsync = promisify(execFile);

export type GraphFetcher = (params: {
  repository: string;
  revision: string;
  query: string;
}) => Promise<FeatureGraph>;

export class RepoValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RepoValidationError";
  }
}

async function runGit(repoPath: string, args: string[], fallback: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync("git", ["-C", repoPath, ...args], { timeout: 5000 });
    return stdout.trim() || fallback;
  } catch {
    return fallback;
  }
}

async function assertRailsRepo(repoPath: string): Promise<string> {
  const real = await realpath(repoPath);
  try {
    await access(path.join(real, "config/routes.rb"));
    return real;
  } catch {
    throw new RepoValidationError(`Directory is not a Rails app (missing config/routes.rb): ${repoPath}`);
  }
}

export class RepoService {
  constructor(
    private readonly cache: CacheStore,
    private readonly fetchGraph: GraphFetcher
  ) {}

  async registerRepo(inputPath: string, customName?: string): Promise<RepoRecord> {
    const resolved = await assertRailsRepo(inputPath);
    const existing = this.cache.listRepos().find((r) => r.path === resolved);
    const branch = await runGit(resolved, ["rev-parse", "--abbrev-ref", "HEAD"], "local");
    const revision = await runGit(resolved, ["rev-parse", "--short", "HEAD"], "working-tree");
    const id = existing?.id ?? createHash("sha256").update(resolved).digest("hex").slice(0, 12);
    const record: RepoRecord = {
      id,
      name: customName?.trim() || path.basename(resolved),
      path: resolved,
      branch,
      revision,
      updatedAt: new Date().toISOString(),
    };
    this.cache.upsertRepo(record);
    return record;
  }

  listRepos(): RepoRecord[] {
    return this.cache.listRepos();
  }

  getRepo(repoId: string): RepoRecord | undefined {
    return this.cache.getRepo(repoId);
  }

  async exploreGraph(options: {
    repoId: string;
    query: string;
    mode: ExplorerMode;
    focusNodeId?: string;
    refresh?: boolean;
  }): Promise<{
    graph: FeatureGraph;
    cached: boolean;
    sequenceSteps: ReturnType<typeof buildSequenceSteps>;
    impact: ReturnType<typeof computeImpact> | null;
  }> {
    const repo = this.cache.getRepo(options.repoId);
    if (!repo) throw new RepoValidationError(`Unknown repository id: ${options.repoId}`);

    const cleanQuery = options.query.trim() || "routes";
    let baseGraph = options.refresh
      ? undefined
      : this.cache.getGraph(repo.id, cleanQuery, repo.revision);
    const cached = Boolean(baseGraph);

    if (!baseGraph) {
      const fetched = await this.fetchGraph({
        repository: repo.path,
        revision: repo.revision,
        query: cleanQuery,
      });
      baseGraph = { ...fetched, revision: repo.revision, query: cleanQuery };
      this.cache.saveGraph(repo.id, baseGraph);
    }

    const graph = sliceByMode(baseGraph, options.mode, options.focusNodeId);
    const sequenceSteps = buildSequenceSteps(baseGraph, options.focusNodeId);
    const impact = options.focusNodeId ? computeImpact(baseGraph, options.focusNodeId) : null;
    return { graph, cached, sequenceSteps, impact };
  }

  async findPath(repoId: string, query: string, sourceId: string, targetId: string): Promise<string[]> {
    const repo = this.cache.getRepo(repoId);
    if (!repo) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    const baseGraph = this.cache.getGraph(repo.id, query, repo.revision);
    if (!baseGraph) return [];
    return findShortestPath(baseGraph, sourceId, targetId);
  }

  reindexRepo(repoId: string): void {
    this.cache.invalidateRepo(repoId);
  }
}
