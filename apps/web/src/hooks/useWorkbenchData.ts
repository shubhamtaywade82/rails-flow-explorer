import { useEffect, useState, type FormEvent } from "react";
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

/** Manage workbench repository, graph exploration, and source inspection state. */
export function useWorkbenchData(selectedNode: GraphNode | null) {
  const [repos, setRepos] = useState<RepoSummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState("");
  const [newRepoPath, setNewRepoPath] = useState("");
  const [query, setQuery] = useState("secret");
  const [mode, setMode] = useState<ExplorerMode>("feature_flow");
  const [focusNodeId, setFocusNodeId] = useState<string | undefined>(undefined);
  const [payload, setPayload] = useState<GraphExplorePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [source, setSource] = useState<SourcePayload | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);

  useEffect(() => {
    listRepos()
      .then((items) => {
        setRepos(items);
        if (items[0]) setSelectedRepoId(items[0].id);
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  async function loadGraph(refresh = false, nextMode = mode, nextFocus = focusNodeId): Promise<void> {
    if (!selectedRepoId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchGraph({
        repoId: selectedRepoId,
        query,
        mode: nextMode,
        ...(nextFocus ? { focus: nextFocus } : {}),
        refresh,
      });
      setPayload(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load graph");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadGraph(false, mode, focusNodeId);
  }, [selectedRepoId, mode, focusNodeId]);

  useEffect(() => {
    if (!selectedRepoId || !selectedNode?.file) {
      setSource(null);
      setSourceError(null);
      return;
    }
    fetchSource(selectedRepoId, selectedNode.file, selectedNode.startLine, selectedNode.endLine)
      .then((slice) => { setSource(slice); setSourceError(null); })
      .catch((err: Error) => { setSource(null); setSourceError(err.message); });
  }, [selectedRepoId, selectedNode]);

  async function handleAddRepo(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!newRepoPath.trim()) return;
    try {
      const created = await registerRepo(newRepoPath.trim());
      setRepos((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
      setSelectedRepoId(created.id);
      setNewRepoPath("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to register repository");
    }
  }

  async function handleReindex(): Promise<void> {
    if (!selectedRepoId) return;
    await reindexRepo(selectedRepoId);
    await loadGraph(true);
  }

  return {
    repos, selectedRepoId, setSelectedRepoId, newRepoPath, setNewRepoPath,
    query, setQuery, mode, setMode, setFocusNodeId, payload, error, loading,
    source, sourceError, loadGraph, handleAddRepo, handleReindex,
  };
}
