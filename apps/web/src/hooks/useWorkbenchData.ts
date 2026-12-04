import { useCallback, useEffect, useState } from "react";
import type { ExplorerMode, GraphNode } from "@rails-flow-explorer/graph-core";
import {
  discoverRepos,
  fetchGraph,
  fetchSource,
  listRepos,
  registerRepo,
  reindexRepo,
  type DiscoveredRepo,
  type GraphExplorePayload,
  type RepoSummary,
  type SourcePayload,
} from "../api/client.js";
import type { TraceEntry } from "../components/McpTraceConsole.js";

type TraceLogger = (source: string, action: string, detail: string) => void;

function formatTraceTime(): string {
  const now = new Date();
  return [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}

function useTraceLog() {
  const [traces, setTraces] = useState<TraceEntry[]>([]);
  const addTrace = useCallback<TraceLogger>((source, action, detail) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setTraces((prev) => [{ id, time: formatTraceTime(), source, action, detail }, ...prev].slice(0, 30));
  }, []);
  const clearTraces = useCallback(() => setTraces([]), []);
  return { traces, addTrace, clearTraces };
}

function useRepoDiscovery(setError: (msg: string | null) => void, addTrace: TraceLogger) {
  const [scanRoot, setScanRoot] = useState("~/projects");
  const [discoveredRepos, setDiscoveredRepos] = useState<DiscoveredRepo[]>([]);
  const [scanning, setScanning] = useState(false);

  async function handleScanRepos(overrideRoot?: string): Promise<void> {
    const root = overrideRoot ?? scanRoot;
    setScanning(true);
    setError(null);
    try {
      const items = await discoverRepos(root);
      setDiscoveredRepos(items);
      addTrace("scanner", "repos.discover", `${root} (${items.length})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to scan directory");
    } finally {
      setScanning(false);
    }
  }
  return { scanRoot, setScanRoot, discoveredRepos, setDiscoveredRepos, scanning, handleScanRepos };
}

function useRepoRegistry(setError: (msg: string | null) => void, addTrace: TraceLogger) {
  const [repos, setRepos] = useState<RepoSummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState("");
  const [newRepoPath, setNewRepoPath] = useState("");
  const disc = useRepoDiscovery(setError, addTrace);

  useEffect(() => {
    listRepos()
      .then((items) => { setRepos(items); if (items[0]) setSelectedRepoId(items[0].id); })
      .catch((err: Error) => setError(err.message));
  }, [setError]);

  async function handleAddRepo(explicitPath?: string): Promise<boolean> {
    const target = (explicitPath ?? newRepoPath).trim();
    if (!target) return false;
    setError(null);
    try {
      const created = await registerRepo(target);
      setRepos((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
      setSelectedRepoId(created.id);
      disc.setDiscoveredRepos((p) => p.map((d) => (d.path === created.path ? { ...d, alreadyRegistered: true } : d)));
      if (!explicitPath) setNewRepoPath("");
      addTrace("registry", "repo.register", created.name);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to register repository");
      return false;
    }
  }

  return { repos, selectedRepoId, setSelectedRepoId, newRepoPath, setNewRepoPath, ...disc, handleAddRepo };
}

function useSourceState(selectedRepoId: string, selectedNode: GraphNode | null, addTrace: TraceLogger) {
  const [source, setSource] = useState<SourcePayload | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);

  async function loadSourceFile(file: string, startLine?: number, endLine?: number): Promise<void> {
    if (!selectedRepoId) return;
    try {
      setSource(await fetchSource(selectedRepoId, file, startLine, endLine));
      setSourceError(null);
      addTrace("tree-sitter", "source.read", file);
    } catch (err) {
      setSource(null);
      setSourceError(err instanceof Error ? err.message : "Failed to load source");
    }
  }

  useEffect(() => {
    if (!selectedRepoId || !selectedNode?.file) { setSource(null); setSourceError(null); return; }
    void loadSourceFile(selectedNode.file, selectedNode.startLine, selectedNode.endLine);
  }, [selectedRepoId, selectedNode, addTrace]);

  return { source, sourceError, loadSourceFile };
}

function useReindexAction(
  selectedRepoId: string,
  reload: (refresh?: boolean) => Promise<void>,
  setError: (msg: string | null) => void,
  addTrace: TraceLogger
) {
  const [reindexing, setReindexing] = useState(false);

  async function handleReindex(): Promise<void> {
    if (!selectedRepoId) return;
    setReindexing(true);
    setError(null);
    try {
      await reindexRepo(selectedRepoId);
      addTrace("rails-mcp", "repo.reindex", selectedRepoId);
      await reload(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reindex repository");
    } finally {
      setReindexing(false);
    }
  }

  return { reindexing, handleReindex };
}

function useGraphState(selectedRepoId: string, setError: (msg: string | null) => void, addTrace: TraceLogger) {
  const [query, setQuery] = useState("secret");
  const [mode, setMode] = useState<ExplorerMode>("feature_flow");
  const [focusNodeId, setFocusNodeId] = useState<string | undefined>(undefined);
  const [payload, setPayload] = useState<GraphExplorePayload | null>(null);
  const [loading, setLoading] = useState(false);

  async function loadGraph(refresh = false, nextQuery = query): Promise<void> {
    if (!selectedRepoId) return;
    setLoading(true);
    setError(null);
    try {
      const cleanQuery = nextQuery.trim() || "routes";
      const data = await fetchGraph({
        repoId: selectedRepoId, query: cleanQuery, mode,
        ...(focusNodeId ? { focus: focusNodeId } : {}), refresh,
      });
      setPayload(data);
      const src = data.cached ? "cache" : (data.graph.providers[0] ?? "rails-mcp");
      addTrace(src, "graph.query", `${mode} · ${cleanQuery} (${data.graph.nodes.length}n/${data.graph.edges.length}e)`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load graph");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadGraph(false); }, [selectedRepoId, mode, focusNodeId]);
  const { reindexing, handleReindex } = useReindexAction(selectedRepoId, loadGraph, setError, addTrace);

  return {
    query, setQuery, mode, setMode, focusNodeId, setFocusNodeId,
    payload, loading, reindexing, loadGraph, handleReindex,
  };
}

/** Manage workbench repository, graph exploration, source inspection, and trace state. */
export function useWorkbenchData(selectedNode: GraphNode | null) {
  const [error, setError] = useState<string | null>(null);
  const { traces, addTrace, clearTraces } = useTraceLog();
  const repo = useRepoRegistry(setError, addTrace);
  const graph = useGraphState(repo.selectedRepoId, setError, addTrace);
  const src = useSourceState(repo.selectedRepoId, selectedNode, addTrace);

  return { ...repo, ...graph, ...src, error, setError, traces, clearTraces };
}
