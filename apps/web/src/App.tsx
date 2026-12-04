import { useMemo, useState } from "react";
import {
  CONFIDENCE_LEVELS,
  NODE_KINDS,
  type ConfidenceLevel,
  type ExplorerMode,
  type GraphEdge,
  type GraphNode,
  type NodeKind,
} from "@rails-flow-explorer/graph-core";
import { findShortestPathApi } from "./api/client.js";
import { FilterSidebar } from "./components/FilterSidebar.js";
import { FlowCanvas } from "./components/FlowCanvas.js";
import { InspectorDrawer } from "./components/InspectorDrawer.js";
import { SequencePanel } from "./components/SequencePanel.js";
import { TopBar } from "./components/TopBar.js";
import { useWorkbenchData } from "./hooks/useWorkbenchData.js";
import { buildFlowLayout } from "./layout/dagreLayout.js";

const MODES: Array<{ id: ExplorerMode; label: string }> = [
  { id: "feature_flow", label: "Feature Flow" },
  { id: "call_graph", label: "Call Graph" },
  { id: "sequence_view", label: "Sequence View" },
  { id: "data_flow", label: "Data Flow" },
  { id: "impact_analysis", label: "Impact Analysis" },
];

function toggleSetItem<T>(setter: React.Dispatch<React.SetStateAction<Set<T>>>, value: T): void {
  setter((prev) => {
    const next = new Set(prev);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  });
}

export function App() {
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdge | null>(null);
  const [visibleKinds, setVisibleKinds] = useState<Set<NodeKind>>(() => new Set(NODE_KINDS));
  const [visibleConfidence, setVisibleConfidence] = useState<Set<ConfidenceLevel>>(() => new Set(CONFIDENCE_LEVELS));
  const [pathStart, setPathStart] = useState("");
  const [pathEnd, setPathEnd] = useState("");
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(() => new Set());
  const wb = useWorkbenchData(selectedNode);

  const layout = useMemo(() => {
    if (!wb.payload) return { nodes: [], edges: [] };
    return buildFlowLayout({
      graph: wb.payload.graph,
      visibleKinds,
      visibleConfidence,
      highlightedNodeIds: highlightedIds,
      ...(selectedNode ? { selectedNodeId: selectedNode.id } : {}),
    });
  }, [wb.payload, visibleKinds, visibleConfidence, highlightedIds, selectedNode]);

  function handleSelectNodeId(nodeId: string): void {
    setSelectedNode(wb.payload?.graph.nodes.find((n) => n.id === nodeId) ?? null);
    setSelectedEdge(null);
  }

  async function handleFindPath(): Promise<void> {
    if (!wb.selectedRepoId || !pathStart || !pathEnd) return;
    const ids = await findShortestPathApi({ repoId: wb.selectedRepoId, query: wb.query, source: pathStart, target: pathEnd });
    setHighlightedIds(new Set(ids));
  }

  return (
    <div className="workbench">
      <TopBar
        repos={wb.repos} selectedRepoId={wb.selectedRepoId} query={wb.query} newRepoPath={wb.newRepoPath}
        onSelectRepo={wb.setSelectedRepoId} onQueryChange={wb.setQuery} onNewRepoPathChange={wb.setNewRepoPath}
        onExplore={() => void wb.loadGraph()} onAddRepo={(e) => void wb.handleAddRepo(e)} onReindex={() => void wb.handleReindex()}
      />
      <nav className="mode-bar">
        {MODES.map((m) => (
          <button key={m.id} type="button" className={wb.mode === m.id ? "mode-btn is-active" : "mode-btn"} onClick={() => wb.setMode(m.id)}>
            {m.label}
          </button>
        ))}
      </nav>
      {wb.error && <div className="error-box">{wb.error}</div>}
      <div className="workspace-grid">
        <FilterSidebar
          graph={wb.payload?.graph ?? null} visibleKinds={visibleKinds} visibleConfidence={visibleConfidence}
          pathStart={pathStart} pathEnd={pathEnd}
          onToggleKind={(k) => toggleSetItem(setVisibleKinds, k)}
          onToggleConfidence={(c) => toggleSetItem(setVisibleConfidence, c)}
          onPathStartChange={setPathStart} onPathEndChange={setPathEnd} onFindPath={() => void handleFindPath()}
        />
        {wb.loading ? (
          <div className="empty-state">Analyzing Rails codebase…</div>
        ) : wb.mode === "sequence_view" ? (
          <SequencePanel steps={wb.payload?.sequenceSteps ?? []} onFocusNode={handleSelectNodeId} />
        ) : (
          <FlowCanvas nodes={layout.nodes} edges={layout.edges} onSelectNode={(n) => { setSelectedNode(n); setSelectedEdge(null); }} onSelectEdge={(e) => { setSelectedEdge(e); setSelectedNode(null); }} />
        )}
        <InspectorDrawer
          graph={wb.payload?.graph ?? null} selectedNode={selectedNode} selectedEdge={selectedEdge}
          source={wb.source} sourceError={wb.sourceError} onSelectNodeId={handleSelectNodeId}
          onFocusImpact={(id) => { wb.setFocusNodeId(id); wb.setMode("impact_analysis"); }}
        />
      </div>
    </div>
  );
}
