import type {
  ExplorerMode,
  FeatureGraph,
  ImpactReport,
  SequenceStep,
} from "@rails-flow-explorer/graph-core";
import type { QualityOverviewReport } from "@rails-flow-explorer/core-services";

export type { QualityOverviewReport };

export interface RepoSummary {
  id: string;
  name: string;
  path: string;
  branch: string;
  revision: string;
  updatedAt: string;
}

export interface DiscoveredRepo {
  name: string;
  path: string;
  branch: string;
  revision: string;
  alreadyRegistered: boolean;
}

export interface GraphExplorePayload {
  cached: boolean;
  graph: FeatureGraph;
  sequenceSteps: SequenceStep[];
  impact: ImpactReport | null;
}

export interface SourcePayload {
  file: string;
  totalLines: number;
  startLine: number;
  endLine: number;
  lines: Array<{ number: number; content: string }>;
}

export interface CycleSummary {
  cycleCount: number;
  cycles: Array<{ nodes: Array<{ id: string; label: string }>; path: string[]; size: number }>;
}

let sessionTokenPromise: Promise<string | null> | null = null;

/** Clear cached session token (used between isolated unit tests). */
export function resetClientSession(): void {
  sessionTokenPromise = null;
}

async function getSessionToken(): Promise<string | null> {
  if (!sessionTokenPromise) {
    sessionTokenPromise = fetch("/api/session")
      .then(async (res) => (res.ok ? ((await res.json()) as { token?: string }).token ?? null : null))
      .catch(() => null);
  }
  return sessionTokenPromise;
}

// The browser→proxy hop intermittently resets the first request (ERR_CONNECTION_RESET, seen under WSL);
// GETs are idempotent, so one retry hides it. Other methods are never retried.
async function fetchOnce(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    const isGet = (init.method ?? "GET").toUpperCase() === "GET";
    if (!isGet || !(err instanceof TypeError)) throw err;
    return fetch(url, init);
  }
}

async function fetchWithSession(url: string, init?: RequestInit): Promise<Response> {
  const token = await getSessionToken();
  const headers = new Headers(init?.headers);
  if (token) headers.set("X-RFE-Token", token);
  const res = await fetchOnce(url, { ...init, headers });
  if (res.status === 401 && token) {
    sessionTokenPromise = null;
    const fresh = await getSessionToken();
    if (fresh) {
      headers.set("X-RFE-Token", fresh);
      return fetch(url, { ...init, headers });
    }
  }
  return res;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetchWithSession(url, init);
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
    // Fastify 5xx bodies carry the detail in `message` and only a generic status text in `error`.
    throw new Error(body.message ?? body.error ?? `Request failed (${response.status})`);
  }
  return (await response.json()) as T;
}

export async function listRepos(): Promise<RepoSummary[]> {
  const data = await fetchJson<{ repos: RepoSummary[] }>("/api/repos");
  return data.repos;
}

export async function discoverRepos(root?: string): Promise<DiscoveredRepo[]> {
  const q = root ? `?root=${encodeURIComponent(root)}` : "";
  const data = await fetchJson<{ discovered: DiscoveredRepo[] }>(`/api/repos/discover${q}`);
  return data.discovered;
}

export async function registerRepo(path: string, name?: string): Promise<RepoSummary> {
  return fetchJson<RepoSummary>("/api/repos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, name }),
  });
}

export async function fetchGraph(params: {
  repoId: string;
  query: string;
  mode: ExplorerMode;
  focus?: string;
  refresh?: boolean;
  signal?: AbortSignal;
}): Promise<GraphExplorePayload> {
  const search = new URLSearchParams({ q: params.query, mode: params.mode });
  if (params.focus) search.set("focus", params.focus);
  if (params.refresh) search.set("refresh", "1");
  return fetchJson<GraphExplorePayload>(
    `/api/repos/${params.repoId}/graph?${search.toString()}`,
    params.signal ? { signal: params.signal } : undefined
  );
}

export async function fetchQualityOverview(
  repoId: string,
  options: { query?: string; refresh?: boolean; includeUndocumented?: boolean; signal?: AbortSignal } = {}
): Promise<QualityOverviewReport> {
  const search = new URLSearchParams();
  if (options.query) search.set("q", options.query);
  if (options.refresh) search.set("refresh", "1");
  if (options.includeUndocumented) search.set("includeUndocumented", "1");
  const qs = search.toString();
  return fetchJson<QualityOverviewReport>(
    `/api/repos/${repoId}/quality${qs ? `?${qs}` : ""}`,
    options.signal ? { signal: options.signal } : undefined
  );
}

export async function fetchCycles(
  repoId: string,
  query: string,
  options?: { refresh?: boolean; signal?: AbortSignal }
): Promise<CycleSummary> {
  const search = new URLSearchParams({ q: query });
  if (options?.refresh) search.set("refresh", "1");
  return fetchJson<CycleSummary>(
    `/api/repos/${repoId}/cycles?${search.toString()}`,
    options?.signal ? { signal: options.signal } : undefined
  );
}

export async function fetchSource(
  repoId: string,
  file: string,
  options?: { startLine?: number; endLine?: number; signal?: AbortSignal }
): Promise<SourcePayload> {
  const search = new URLSearchParams({ file });
  if (options?.startLine) search.set("startLine", String(options.startLine));
  if (options?.endLine) search.set("endLine", String(options.endLine));
  return fetchJson<SourcePayload>(
    `/api/repos/${repoId}/source?${search.toString()}`,
    options?.signal ? { signal: options.signal } : undefined
  );
}

export async function findShortestPathApi(params: {
  repoId: string;
  query: string;
  source: string;
  target: string;
}): Promise<string[]> {
  const search = new URLSearchParams({
    q: params.query,
    source: params.source,
    target: params.target,
  });
  const data = await fetchJson<{ path: string[] }>(`/api/repos/${params.repoId}/path?${search.toString()}`);
  return data.path;
}

export async function reindexRepo(repoId: string): Promise<void> {
  await fetchJson(`/api/repos/${repoId}/reindex`, { method: "POST" });
}
