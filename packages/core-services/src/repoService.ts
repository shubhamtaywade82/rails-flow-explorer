import { createHash } from "node:crypto";
import { access, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import {
  buildSequenceSteps,
  findShortestPath,
  mergeFeatureGraphs,
  sliceByMode,
  summarizeSourceLocations,
  type ExplorerMode,
  type FeatureGraph,
} from "@rails-flow-explorer/graph-core";
import { bootsApplications, type SourceReader } from "@rails-flow-explorer/mcp-adapters";
import type { CacheStore, RepoRecord } from "./cacheStore.js";
import { loadConfig } from "./configLoader.js";
import { graphCoversChange, railsClassAnchors, type ChangedImpactReport } from "./changedImpact.js";
import { analyzeComplexity, type ComplexityReport, type ComplexitySortBy, type ComplexityThresholds } from "./complexityReport.js";
import { enrichGraphWithComplexity } from "./complexityEnrichment.js";
import { enrichGraphWithPatterns } from "./patternEnrichment.js";
import { buildRubyGraph } from "./rubyGraphBuilder.js";
import { detectDeadCode, type DeadCodeReport } from "./deadCodeAnalyzer.js";
import { detectCycles, type CycleReport } from "./cycleDetector.js";
import { runQualityGate, type QualityGateReport, type QualityGateScope } from "./qualityGate.js";
import { filterQualityGateReport, readQualityGateBaseline } from "./qualityGateScope.js";
import { analyzeQualityOverview as buildQualityOverview, type QualityOverviewReport } from "./qualityOverview.js";
import { analyzeTestQuality, type TestQualityReport } from "./testQualityAnalyzer.js";
import { resolveRubyCriticSettings, runRubyCritic, type RubyCriticAnalysis } from "./rubyCritic/index.js";
import {
  resolveExternalQualitySettings,
  runExternalQuality,
  type ExternalQualityReport,
} from "./externalQuality/index.js";
import {
  resolveRailsChecksSettings,
  runRailsChecks,
  type RailsChecksReport,
} from "./railsChecks/index.js";
import { analyzeSolidAudit, type SolidAuditReport, type SolidPrinciple } from "./solidReport.js";
import { detectPatterns, type PatternOptions, type PatternReport } from "./patternDetector.js";
import { computeVerifiedChangedImpact } from "./changedImpactVerification.js";
import { addSourceCallers, type SourceCallers } from "./changedSourceCallers.js";
import { scanConstantReferences } from "./constantReferences/scan.js";
import { NO_COMMIT, readGitSnapshot, runGit } from "./gitSnapshot.js";
import { enrichGraphFromRubySource } from "./graphEnrichment.js";
import { defaultYardStateRoot, parseYardMode } from "./runtime.js";
import { computeSourceChangedImpact, type SourceChangedImpact } from "./sourceChangedImpact.js";
import { tryReadRepositoryText } from "./sourceReader.js";
import { enrichGraphWithYard, yardVariant, type YardOptions } from "./yardDocs/enrich.js";
import { computeVerifiedImpact, type VerifiedImpact } from "./impactVerification.js";

export type GraphFetcher = (params: {
  repository: string;
  revision: string;
  query: string;
  /** Reads repository files for evidence line resolution; refused or missing files resolve to null. */
  readSource: SourceReader;
}) => Promise<FeatureGraph>;

export function isDirtyRevision(revision: string): boolean {
  return revision.includes("+dirty.");
}

export interface RepoFreshnessReport {
  id: string;
  name: string;
  branch: string;
  recordedRevision: string;
  currentRevision: string;
  dirty: boolean;
  stale: boolean;
  /** Why git did not read the checkout. Its revision then matches no other, so no cached graph is used. */
  unread?: string;
  /** The registered directory no longer exists, so no graph can be built for it. */
  missing: boolean;
}

export class RepoValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RepoValidationError";
  }
}

const MAX_ANCHOR_QUERIES = 8;
const ANCHOR_CONCURRENCY = 3;
const UNREAD_CONSEQUENCE = "Rails Flow Explorer can't tell what changed here, so it builds every answer afresh, which is slower, and the revision doesn't identify the code.";
const WIDENED_NOTE = "The query matched none of the changed files; the graph was widened with each changed class as its own query.";
// A ref must not be read as a git option, and only ref-like characters are accepted.
const SAFE_GIT_REF = /^[A-Za-z0-9_][A-Za-z0-9_./~^@-]*$/;

export async function changedFilesAgainst(repoPath: string, base = "HEAD"): Promise<string[]> {
  if (!SAFE_GIT_REF.test(base)) throw new RepoValidationError(`Not a usable git ref: ${base}`);
  const diffOut = await runGit(repoPath, ["diff", "--name-only", base], "");
  const untracked = await runGit(repoPath, ["ls-files", "--others", "--exclude-standard"], "");
  return [...new Set([...diffOut.split("\n"), ...untracked.split("\n")].map((s) => s.trim()).filter(Boolean))];
}

export interface QualityGateScopeOptions {
  /** Scope to files changed in Git (working tree, staged, untracked) against `base`. */
  changed?: boolean;
  /** Git ref for `changed`; defaults to HEAD. */
  base?: string;
  /** Explicit repository-relative files; overrides `changed` when non-empty. */
  files?: string[];
  /** Baseline JSON path relative to the repository root (absolute paths are allowed by the CLI). */
  baselinePath?: string;
  /** Fail on any finding outside the baseline, even warnings; reports stale baseline entries. */
  ratchet?: boolean;
  /** Also fail while the baseline contains fingerprints that no longer match a finding. */
  ratchetStrict?: boolean;
}

export interface QualityGateRunOptions {
  query?: string;
  refresh?: boolean;
  configPath?: string;
  scope?: QualityGateScopeOptions;
}

/** First among the notes of an answer, because it bears on all the rest. */
function withUnreadNote(repo: RepoRecord, notes: readonly string[] = []): string[] {
  return repo.unread ? [`${repo.unread} ${UNREAD_CONSEQUENCE}`, ...notes] : [...notes];
}

export type RepoKind = "rails" | "ruby_gem" | "ruby_app";

async function detectRepoKind(repoPath: string): Promise<{ kind: RepoKind; real: string }> {
  const real = await realpath(repoPath).catch(() => {
    throw new RepoValidationError(`Path does not exist: ${repoPath}`);
  });
  try {
    await access(path.join(real, "config/routes.rb"));
    return { kind: "rails", real };
  } catch { /* not rails */ }
  try {
    await access(path.join(real, "lib"));
    const files = await readdir(real);
    if (files.some((f) => f.endsWith(".gemspec"))) return { kind: "ruby_gem", real };
  } catch { /* no lib */ }
  try {
    await access(path.join(real, "Gemfile"));
    return { kind: "ruby_app", real };
  } catch { /* no gemfile */ }
  throw new RepoValidationError(`Directory is not a Rails app or Ruby project (missing config/routes.rb, lib/, or Gemfile): ${repoPath}`);
}

/** A graph is served only to a request that would have built it the same way, booted or not. */
function graphVariant(yard: YardOptions): string {
  return `${yardVariant(yard)};boot=${bootsApplications() ? "on" : "off"}`;
}

/** Shared repository registry, graph cache/exploration, path search, and impact service. */
export class RepoService {
  constructor(
    private readonly cache: CacheStore,
    private readonly fetchGraph: GraphFetcher,
    private readonly yard: YardOptions = { mode: parseYardMode(process.env.RFE_YARD), stateRoot: defaultYardStateRoot() }
  ) {}

  async registerRepo(inputPath: string, customName?: string): Promise<RepoRecord> {
    const { kind, real: resolved } = await detectRepoKind(inputPath);
    const existing = this.cache.listRepos().find((r) => r.path === resolved);
    const snapshot = await readGitSnapshot(resolved);
    const id = existing?.id ?? createHash("sha256").update(resolved).digest("hex").slice(0, 12);
    const record: RepoRecord = {
      id,
      kind,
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
    // Every provider call passes through here; without this a deleted checkout surfaces as "spawn ... ENOENT".
    await access(repo.path).catch(() => {
      throw new RepoValidationError(`Repository directory no longer exists: ${repo.path}`);
    });
    const snapshot = await readGitSnapshot(repo.path);
    if (snapshot.branch === repo.branch && snapshot.revision === repo.revision) return repo;
    const updated: RepoRecord = {
      ...repo,
      branch: snapshot.branch,
      revision: snapshot.revision,
      updatedAt: new Date().toISOString(),
      ...(snapshot.unread ? { unread: snapshot.unread } : {}),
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

  async inspectFreshness(): Promise<RepoFreshnessReport[]> {
    const repos = this.cache.listRepos();
    return Promise.all(
      repos.map(async (repo) => {
        const missing = await access(repo.path).then(() => false, () => true);
        const snapshot = missing ? NO_COMMIT : await readGitSnapshot(repo.path);
        const currentRevision = snapshot.revision;
        return {
          id: repo.id,
          name: repo.name,
          branch: snapshot.branch,
          recordedRevision: repo.revision,
          currentRevision,
          dirty: isDirtyRevision(currentRevision),
          stale: missing || repo.revision !== currentRevision,
          missing,
          ...(snapshot.unread ? { unread: snapshot.unread } : {}),
        };
      }),
    );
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
    refreshed: boolean;
    sequenceSteps: ReturnType<typeof buildSequenceSteps>;
    impact: VerifiedImpact | null;
  }> {
    const stored = this.cache.getRepo(options.repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${options.repoId}`);
    const repo = await this.syncSnapshot(stored);
    const refreshed = stored.revision !== repo.revision || stored.branch !== repo.branch;

    const { graph: baseGraph, cached } = await this.baseGraph(repo, options.query, options.refresh === true);
    return {
      graph: sliceByMode(baseGraph, options.mode, options.focusNodeId),
      cached,
      refreshed,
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
    const variant = graphVariant(this.yard);
    const hit = refresh ? undefined : this.cache.getGraph(repo.id, query, repo.revision, variant);
    if (hit) return { graph: hit, cached: true };
    const readSource: SourceReader = (file) => tryReadRepositoryText(repo.path, file);
    const railsRepo = !repo.kind || repo.kind === "rails";
    const fetched = railsRepo
      ? await this.fetchGraph({ repository: repo.path, revision: repo.revision, query, readSource })
      : await buildRubyGraph(repo.path, { repository: repo.path, revision: repo.revision, query });
    const enriched = railsRepo ? await enrichGraphFromRubySource(repo.path, fetched) : fetched;
    const complexityEnriched = await enrichGraphWithComplexity(repo.path, enriched);
    const patternEnriched = enrichGraphWithPatterns(complexityEnriched);
    const documented = await enrichGraphWithYard(repo.path, patternEnriched, this.yard);
    // Summarised from the final graph, after every enrichment, so the counts describe what is cached and served.
    const notes = withUnreadNote(repo, documented.notes);
    const graph: FeatureGraph = {
      ...documented,
      ...(notes.length > 0 ? { notes } : {}),
      revision: repo.revision,
      query,
      sourceLocations: summarizeSourceLocations(documented),
    };
    this.cache.saveGraph(repo.id, graph, variant);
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
    refresh: boolean = false,
  ): Promise<{ path: string[]; repository: string; revision: string; notes: string[] }> {
    const stored = this.cache.getRepo(repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    const repo = await this.syncSnapshot(stored);
    const { graph } = await this.baseGraph(repo, query, refresh);
    const ids = new Set(graph.nodes.map((n) => n.id));
    const unknown = [sourceId, targetId].find((id) => !ids.has(id));
    if (unknown !== undefined) throw new RepoValidationError(`Symbol id is not in this feature graph: ${unknown}`);
    return {
      path: findShortestPath(graph, sourceId, targetId),
      repository: graph.repository,
      revision: graph.revision,
      notes: graph.notes ?? [],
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

  /**
   * Blast radius of +files+, or of the git changes against +base+ (default HEAD) when none are given.
   * The query scopes the graph, so a query that matches none of the changed files would silently report
   * nothing; the changed files' own classes are then explored as well and the answer says so.
   */
  async analyzeChangedImpact(repoId: string, query: string, files?: string[], base?: string, refresh?: boolean): Promise<ChangedImpactReport> {
    const explored = await this.exploreGraph({ repoId, query, mode: "feature_flow", refresh: refresh === true });
    const repo = this.cache.getRepo(repoId)!;
    const changed = files?.length ? files : await changedFilesAgainst(repo.path, base);
    const { graph, widened } = await this.graphCoveringChange(repoId, explored.graph, changed, refresh === true);
    // A plain Ruby repo's graph is already built from every source file, so only a Rails app needs the callers added.
    const railsRepo = !repo.kind || repo.kind === "rails";
    const source: SourceCallers = railsRepo ? await addSourceCallers(repo.path, graph, changed) : { graph, notes: [] };
    const report = await computeVerifiedChangedImpact(repo.path, source.graph, changed, source.scan);
    const notes = [...(graph.notes ?? []), ...source.notes, ...report.unverifiedNotes, ...(widened ? [WIDENED_NOTE] : [])];
    return { ...report, unverifiedNotes: notes };
  }

  /**
   * The part of analyzeChangedImpact that the Ruby source alone can give: confirmed direct callers and tests.
   * It starts no Rails process and neither reads nor fills the graph cache, so it always describes the tree as it is.
   */
  async analyzeChangedSource(repoId: string, files?: string[], base?: string): Promise<SourceChangedImpact> {
    const stored = this.cache.getRepo(repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    const repo = await this.syncSnapshot(stored);
    const changed = files?.length ? files : await changedFilesAgainst(repo.path, base);
    const scan = await scanConstantReferences(repo.path, []);
    if (scan.status !== "ok") throw new Error(`The source scan did not finish: ${scan.reason}`);
    const report = computeSourceChangedImpact(scan, { repository: repo.path, revision: repo.revision }, changed);
    return { ...report, unverifiedNotes: withUnreadNote(repo, report.unverifiedNotes) };
  }

  async analyzeCycles(repoId: string, query?: string, refresh?: boolean): Promise<CycleReport> {
    const stored = this.cache.getRepo(repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    await this.syncSnapshot(stored);
    const explored = await this.exploreGraph({ repoId, query: query ?? "routes", mode: "feature_flow", refresh: refresh === true });
    return detectCycles(explored.graph);
  }

  async analyzeSolidAudit(
    repoId: string,
    query?: string,
    refresh?: boolean,
    principles?: SolidPrinciple[],
  ): Promise<SolidAuditReport> {
    const stored = this.cache.getRepo(repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    await this.syncSnapshot(stored);
    const explored = await this.exploreGraph({ repoId, query: query ?? "routes", mode: "feature_flow", refresh: refresh === true });
    return analyzeSolidAudit(explored.graph, principles && principles.length > 0 ? { principles } : {});
  }

  async detectDesignPatterns(
    repoId: string,
    query?: string,
    refresh?: boolean,
    options: PatternOptions = {},
  ): Promise<PatternReport> {
    const stored = this.cache.getRepo(repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    await this.syncSnapshot(stored);
    const explored = await this.exploreGraph({ repoId, query: query ?? "routes", mode: "feature_flow", refresh: refresh === true });
    return detectPatterns(explored.graph, options);
  }

  async runQualityGate(repoId: string, query?: string, refresh?: boolean, configPath?: string): Promise<QualityGateReport> {
    return this.runQualityGateScoped(repoId, {
      ...(query !== undefined ? { query } : {}),
      ...(refresh !== undefined ? { refresh } : {}),
      ...(configPath !== undefined ? { configPath } : {}),
    });
  }

  async runQualityGateScoped(repoId: string, options: QualityGateRunOptions = {}): Promise<QualityGateReport> {
    const stored = this.cache.getRepo(repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    const repo = await this.syncSnapshot(stored);
    const resolvedQuery = (options.query ?? "routes").trim() || "routes";
    const graph = resolvedQuery === "routes"
      ? await this.fullAppGraph(repo, options.refresh === true)
      : (await this.baseGraph(repo, resolvedQuery, options.refresh === true)).graph;
    const report = await runQualityGate(repo.path, graph, options.configPath);
    return options.scope ? this.scopeQualityGate(repo.path, report, options.scope) : report;
  }

  private async scopeQualityGate(
    repoPath: string,
    report: QualityGateReport,
    options: QualityGateScopeOptions,
  ): Promise<QualityGateReport> {
    const explicit = (options.files ?? []).map((file) => file.trim()).filter(Boolean);
    const useChanged = options.changed === true && explicit.length === 0;
    if (!useChanged && explicit.length === 0 && !options.baselinePath) return report;
    const files = useChanged ? await changedFilesAgainst(repoPath, options.base) : explicit;
    const scope: QualityGateScope | undefined = useChanged || explicit.length > 0
      ? { mode: useChanged ? "changed" : "explicit", ...(useChanged && options.base ? { base: options.base } : {}), files }
      : undefined;
    const baseline = options.baselinePath
      ? await readQualityGateBaseline(repoPath, options.baselinePath)
      : undefined;
    return filterQualityGateReport(report, {
      ...(scope ? { scope } : {}),
      ...(baseline ? { baseline } : {}),
      ...(options.ratchet ? { ratchet: true } : {}),
      ...(options.ratchetStrict ? { ratchetStrict: true } : {}),
    });
  }

  /** Run RubyCritic independently of the quality gate setting; the dedicated MCP tool uses this. */
  async analyzeRubyCritic(repoId: string, configPath?: string): Promise<RubyCriticAnalysis> {
    const stored = this.cache.getRepo(repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    const repo = await this.syncSnapshot(stored);
    const config = await loadConfig(repo.path, configPath);
    const settings = resolveRubyCriticSettings(config);
    return runRubyCritic({
      repoRoot: repo.path,
      stateRoot: settings.stateRoot,
      analyzedRevision: repo.revision,
      executable: settings.executable,
      timeoutMs: settings.timeoutMs,
      excludedPaths: settings.excludedPaths,
    });
  }

  /** Run enabled external providers on demand; disabled providers report `disabled`, never spawn. */
  async analyzeExternalQuality(repoId: string, configPath?: string): Promise<ExternalQualityReport> {
    const stored = this.cache.getRepo(repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    const repo = await this.syncSnapshot(stored);
    const config = await loadConfig(repo.path, configPath);
    const settings = resolveExternalQualitySettings(config);
    return runExternalQuality({
      repoRoot: repo.path,
      analyzedRevision: repo.revision,
      settings,
    });
  }

  /** Run Rails checks on demand; disabled checks report `disabled`, never spawn. */
  async analyzeRailsChecks(repoId: string, configPath?: string): Promise<RailsChecksReport> {
    const stored = this.cache.getRepo(repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    const repo = await this.syncSnapshot(stored);
    const config = await loadConfig(repo.path, configPath);
    const settings = resolveRailsChecksSettings(config);
    return runRailsChecks({
      repoRoot: repo.path,
      analyzedRevision: repo.revision,
      settings,
    });
  }

  async analyzeQualityOverview(
    repoId: string,
    options: { query?: string; refresh?: boolean; includeUndocumented?: boolean; configPath?: string; onProgress?: (step: string) => void } = {},
  ): Promise<QualityOverviewReport> {
    const stored = this.cache.getRepo(repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    const repo = await this.syncSnapshot(stored);
    const resolvedQuery = (options.query ?? "routes").trim() || "routes";
    const graph = resolvedQuery === "routes"
      ? await this.fullAppGraph(repo, options.refresh === true)
      : (await this.baseGraph(repo, resolvedQuery, options.refresh === true)).graph;
    return buildQualityOverview(repo.path, graph, {
      ...(options.configPath ? { configPath: options.configPath } : {}),
      ...(options.includeUndocumented ? { includeUndocumentedPatterns: true } : {}),
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    });
  }

  /** Build one merged graph for a whole Rails app by exploring each controller/service feature. */
  private async fullAppGraph(repo: RepoRecord, refresh: boolean): Promise<FeatureGraph> {
    const variant = graphVariant(this.yard);
    const hit = refresh ? undefined : this.cache.getGraph(repo.id, "routes", repo.revision, variant);
    if (hit) return hit;
    const terms = await this.featureTerms(repo.path);
    const graphs: FeatureGraph[] = [];
    const concurrency = 4;
    for (let i = 0; i < terms.length; i += concurrency) {
      const chunk = terms.slice(i, i + concurrency);
      const results = await Promise.all(
        chunk.map((term) => this.baseGraph(repo, term, refresh).then((result) => result.graph)),
      );
      graphs.push(...results);
    }
    const merged = graphs.length > 0 ? mergeFeatureGraphs(graphs) : await this.baseGraph(repo, "routes", refresh).then((r) => r.graph);
    const graph: FeatureGraph = {
      ...merged,
      repository: repo.path,
      revision: repo.revision,
      query: "routes",
      sourceLocations: summarizeSourceLocations(merged),
    };
    this.cache.saveGraph(repo.id, graph, variant);
    return graph;
  }

  /** Derive feature terms from controller and service file names. */
  private async featureTerms(repoPath: string): Promise<string[]> {
    const terms = new Set<string>();
    for (const dir of ["app/controllers", "app/services", "app/jobs", "app/mailers"]) {
      const full = path.join(repoPath, dir);
      let entries: string[] = [];
      try { entries = await readdir(full); } catch { continue; }
      for (const entry of entries) {
        if (!entry.endsWith(".rb")) continue;
        const base = entry.replace(/\.rb$/, "");
        const term = base.replace(/_(controller|service|job|mailer)$/, "");
        const camel = term.split("_").filter(Boolean).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");
        if (camel) terms.add(camel);
      }
    }
    return [...terms].slice(0, 30);
  }

  async analyzeTestQuality(repoId: string, query?: string, refresh?: boolean, focus?: string): Promise<TestQualityReport> {
    const stored = this.cache.getRepo(repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    await this.syncSnapshot(stored);
    const explored = await this.exploreGraph({ repoId, query: query ?? "routes", mode: "feature_flow", refresh: refresh === true });
    return analyzeTestQuality(stored.path, explored.graph, {}, focus);
  }

  async analyzeDeadCode(repoId: string, query?: string, refresh?: boolean): Promise<DeadCodeReport> {
    const stored = this.cache.getRepo(repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    await this.syncSnapshot(stored);
    const explored = await this.exploreGraph({ repoId, query: query ?? "routes", mode: "feature_flow", refresh: refresh === true });
    return detectDeadCode(explored.graph);
  }

  async analyzeComplexity(repoId: string, thresholds?: Partial<ComplexityThresholds>, sortBy?: ComplexitySortBy): Promise<ComplexityReport> {
    const stored = this.cache.getRepo(repoId);
    if (!stored) throw new RepoValidationError(`Unknown repository id: ${repoId}`);
    const repo = await this.syncSnapshot(stored);
    return analyzeComplexity(repo.path, thresholds, sortBy);
  }

  private async graphCoveringChange(repoId: string, graph: FeatureGraph, changed: string[], refresh: boolean): Promise<{ graph: FeatureGraph; widened: boolean }> {
    if (changed.length === 0 || graphCoversChange(graph, changed)) return { graph, widened: false };
    const anchors = railsClassAnchors(changed).slice(0, MAX_ANCHOR_QUERIES);
    const extra: FeatureGraph[] = [];
    // Each cold query boots a Rails process; a few at a time cuts the wait without exhausting memory.
    for (let i = 0; i < anchors.length; i += ANCHOR_CONCURRENCY) {
      const batch = anchors.slice(i, i + ANCHOR_CONCURRENCY);
      const explored = await Promise.all(batch.map((anchor) => this.exploreGraph({ repoId, query: anchor, mode: "feature_flow", refresh: refresh === true })));
      extra.push(...explored.map((e) => e.graph));
    }
    return { graph: mergeFeatureGraphs([graph, ...extra]), widened: anchors.length > 0 };
  }
}
