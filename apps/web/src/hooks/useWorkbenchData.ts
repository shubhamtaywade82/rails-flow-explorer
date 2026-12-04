import { useEffect, useState } from "react";
import type { ExplorerMode, GraphNode } from "@rails-flow-explorer/graph-core";
import {
  fetchGraph,
  fetchSource,
  listRepos,
  registerRepo,
  reindexRepo,
  type GraphExplorePayload,
  type RepoSummary,
  type SourcePayload,
} from "../api/client.js";

function useRepoRegistry(setError: (msg: string | null) => void) {
  const [repos, setRepos] = useState<RepoSummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState("");
  const [newRepoPath, setNewRepoPath] = useState("");

  useEffect(() => {
    listRepos()
      .then((items) => {
        setRepos(items);
        if (items[0]) setSelectedRepoId(items[0].id);
      })
      .catch((err: Error) => setError(err.message));
  }, [setError]);

  async function handleAddRepo(): Promise<boolean> {
    if (!newRepoPath.trim()) return false;
    setError(null);
    try {
      const created = await registerRepo(newRepoPath.trim());
      setRepos((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
      setSelectedRepoId(created.id);
      setNewRepoPath("");
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to register repository");
      return false;
    }
  }

  return { repos, selectedRepoId, setSelectedRepoId, newRepoPath, setNewRepoPath, handleAddRepo };
}

function useSourceState(selectedRepoId: string, selectedNode: GraphNode | null) {
  const [source, setSource] = useState<SourcePayload | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);

  async function loadSourceFile(file: string, startLine?: number, endLine?: number): Promise<void> {
    if (!selectedRepoId) return;
    try {
      setSource(await fetchSource(selectedRepoId, file, startLine, endLine));
      setSourceError(null);
    } catch (err) {
      setSource(null);
      setSourceError(err instanceof Error ? err.message : "Failed to load source");
    }
  }

  useEffect(() => {
    if (!selectedRepoId || !selectedNode?.file) {
      setSource(null);
      setSourceError(null);
      return;
    }
    void loadSourceFile(selectedNode.file, selectedNode.startLine, selectedNode.endLine);
  }, [selectedRepoId, selectedNode]);

  return { source, sourceError, loadSourceFile };
}

function useReindexAction(
  selectedRepoId: string,
  reload: (refresh?: boolean) => Promise<void>,
  setError: (msg: string | null) => void
) {
  const [reindexing, setReindexing] = useState(false);

  async function handleReindex(): Promise<void> {
    if (!selectedRepoId) return;
    setReindexing(true);
    setError(null);
    try {
      await reindexRepo(selectedRepoId);
      await reload(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reindex repository");
    } finally {
      setReindexing(false);
    }
  }

  return { reindexing, handleReindex };
}

function useGraphState(selectedRepoId: string, setError: (msg: string | null) => void) {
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load graph");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadGraph(false); }, [selectedRepoId, mode, focusNodeId]);
  const { reindexing, handleReindex } = useReindexAction(selectedRepoId, loadGraph, setError);

  return {
    query, setQuery, mode, setMode, focusNodeId, setFocusNodeId,
    payload, loading, reindexing, loadGraph, handleReindex,
  };
}

/** Manage workbench repository, graph exploration, and source inspection state. */
export function useWorkbenchData(selectedNode: GraphNode | null) {
  const [error, setError] = useState<string | null>(null);
  const repo = useRepoRegistry(setError);
  const graph = useGraphState(repo.selectedRepoId, setError);
  const src = useSourceState(repo.selectedRepoId, selectedNode);

  return { ...repo, ...graph, ...src, error, setError };
}
