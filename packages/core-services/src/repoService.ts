import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { access, realpath } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  buildSequenceSteps,
  findShortestPath,
  sliceByMode,
  type ExplorerMode,
  type FeatureGraph,
} from "@rails-flow-explorer/graph-core";
import type { CacheStore, RepoRecord } from "./cacheStore.js";
import { type ChangedImpactReport } from "./changedImpact.js";
import { computeVerifiedChangedImpact } from "./changedImpactVerification.js";
import { enrichGraphFromRubySource } from "./graphEnrichment.js";
import { computeVerifiedImpact, type VerifiedImpact } from "./impactVerification.js";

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

async function readGitSnapshot(repoPath: string): Promise<{ branch: string; revision: string }> {
  const branch = await runGit(repoPath, ["rev-parse", "--abbrev-ref", "HEAD"], "local");
  const headSha = await runGit(repoPath, ["rev-parse", "--short", "HEAD"], "working-tree");
  const statusOut = await runGit(repoPath, ["status", "--porcelain"], "");
  if (!statusOut) return { branch, revision: headSha };
  const diffOut = await runGit(repoPath, ["diff", "HEAD"], "");
  const dirtyHash = createHash("sha256").update(`${statusOut}\n${diffOut}`).digest("hex").slice(0, 8);
  return { branch, revision: `${headSha}+dirty.${dirtyHash}` };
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

/** Shared repository registry, graph cache/exploration, path search, and impact service. */
export class RepoService {
  constructor(
    private readonly cache: CacheStore,
    private readonly fetchGraph: GraphFetcher
  ) {}

  async registerRepo(inputPath: string, customName?: string): Promise<RepoRecord> {
    const resolved = await assertRailsRepo(inputPath);
    const existing = this.cache.listRepos().find((r) => r.path === resolved);
    const snapshot = await readGitSnapshot(resolved);
    const id = existing?.id ?? createHash("sha256").update(resolved).digest("hex").slice(0, 12);
    const record: RepoRecord = {
      id,
      name: customName?.trim() || path.basename(resolved),
      path: resolved,
      branch: snapshot.branch,
      revision: snapshot.revision,
      updatedAt: new Date().toISOString(),
    };
    this.cache.upsertRepo(record);
    return record;
  }

  private async syncSnapshot(repo: RepoRecord): Promise<RepoRecord> {
    const snapshot = await readGitSnapshot(repo.path);
    if (snapshot.branch === repo.branch && snapshot.revision === repo.revision) return repo;
    const updated: RepoRecord = {
      ...repo,
      branch: snapshot.branch,
      revision: snapshot.revision,
      updatedAt: new Date().toISOString(),
    };
    this.cache.upsertRepo(updated);
    return updated;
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
    impact: VerifiedImpact | null;
  }> {
    const stored = this.cache.getRepo(options.repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${options.repoId}`);
    const repo = await this.syncSnapshot(stored);

    const { graph: baseGraph, cached } = await this.baseGraph(repo, options.query, options.refresh === true);
    return {
      graph: sliceByMode(baseGraph, options.mode, options.focusNodeId),
      cached,
      sequenceSteps: buildSequenceSteps(baseGraph, options.focusNodeId),
      impact: options.focusNodeId ? await computeVerifiedImpact(repo.path, baseGraph, options.focusNodeId) : null,
    };
  }

  /** The full cached FeatureGraph for a repository and query; fetched and cached on a miss. */
  private async baseGraph(
    repo: RepoRecord,
    rawQuery: string,
    refresh: boolean
  ): Promise<{ graph: FeatureGraph; cached: boolean }> {
    const query = rawQuery.trim() || "routes";
    const hit = refresh ? undefined : this.cache.getGraph(repo.id, query, repo.revision);
    if (hit) return { graph: hit, cached: true };
    const fetched = await this.fetchGraph({ repository: repo.path, revision: repo.revision, query });
    const enriched = await enrichGraphFromRubySource(repo.path, fetched);
    const graph: FeatureGraph = { ...enriched, revision: repo.revision, query };
    this.cache.saveGraph(repo.id, graph);
    return { graph, cached: false };
  }

  /**
   * Shortest directed path between two symbol ids; an empty path only when both exist and no path
   * connects them. The repository and revision say which snapshot the answer belongs to.
   */
  async findPath(
    repoId: string,
    query: string,
    sourceId: string,
    targetId: string,
  ): Promise<{ path: string[]; repository: string; revision: string }> {
    const stored = this.cache.getRepo(repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    const repo = await this.syncSnapshot(stored);
    const { graph } = await this.baseGraph(repo, query, false);
    const ids = new Set(graph.nodes.map((n) => n.id));
    const unknown = [sourceId, targetId].find((id) => !ids.has(id));
    if (unknown !== undefined) throw new RepoValidationError(`Symbol id is not in this feature graph: ${unknown}`);
    return {
      path: findShortestPath(graph, sourceId, targetId),
      repository: graph.repository,
      revision: graph.revision,
    };
  }

  async reindexRepo(repoId: string): Promise<RepoRecord> {
    const repo = this.cache.getRepo(repoId);
    if (!repo) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    this.cache.invalidateRepo(repoId);
    const snapshot = await readGitSnapshot(repo.path);
    const updated: RepoRecord = { ...repo, branch: snapshot.branch, revision: snapshot.revision, updatedAt: new Date().toISOString() };
    this.cache.upsertRepo(updated);
    return updated;
  }

  async analyzeChangedImpact(repoId: string, query: string, files?: string[]): Promise<ChangedImpactReport> {
    const explored = await this.exploreGraph({ repoId, query, mode: "feature_flow" });
    const repo = this.cache.getRepo(repoId)!;
    let changed = files;
    if (!changed || changed.length === 0) {
      const diffOut = await runGit(repo.path, ["diff", "--name-only", "HEAD"], "");
      const untracked = await runGit(repo.path, ["ls-files", "--others", "--exclude-standard"], "");
      changed = [...new Set([...diffOut.split("\n"), ...untracked.split("\n")].map((s) => s.trim()).filter(Boolean))];
    }
    return computeVerifiedChangedImpact(repo.path, explored.graph, changed);
  }
}
