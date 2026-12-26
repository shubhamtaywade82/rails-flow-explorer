import { useEffect, useMemo, useRef, useState } from "react";
import {
  CONFIDENCE_LEVELS,
  NODE_KINDS,
  findReachableSources,
  findReachableTargets,
  type ConfidenceLevel,
  type GraphEdge,
  type GraphNode,
  type NodeKind,
} from "@rails-flow-explorer/graph-core";
import { Activity, Database, GitFork, ListOrdered, Network, X } from "lucide-react";
import { findShortestPathApi, fetchCycles, type CycleSummary } from "./api/client.js";
import { CommandPalette } from "./components/CommandPalette.js";
import { FilterSidebar } from "./components/FilterSidebar.js";
import { FlowCanvas } from "./components/FlowCanvas.js";
import { InspectorDrawer } from "./components/InspectorDrawer.js";
import { McpTraceConsole } from "./components/McpTraceConsole.js";
import { SequencePanel } from "./components/SequencePanel.js";
import { TopBar, type HeaderModeItem } from "./components/TopBar.js";
import { useWorkbenchData } from "./hooks/useWorkbenchData.js";
import { buildFlowLayout, type LayoutDirection } from "./layout/dagreLayout.js";

const MODES: HeaderModeItem[] = [
  { id: "feature_flow", label: "Feature Flow", icon: Network },
  { id: "call_graph", label: "Call Graph", icon: GitFork },
  { id: "sequence_view", label: "Sequence View", icon: ListOrdered },
  { id: "data_flow", label: "Data Flow", icon: Database },
  { id: "impact_analysis", label: "Impact Analysis", icon: Activity },
];

function toggleSetItem<T>(setter: React.Dispatch<React.SetStateAction<Set<T>>>, value: T): void {
  setter((prev) => {
    const next = new Set(prev);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  });
}

function useThemeState() {
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try { return localStorage.getItem("rfe-theme") === "light" ? "light" : "dark"; } catch { return "dark"; }
  });
  function toggleTheme(): void {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try { localStorage.setItem("rfe-theme", next); } catch { /* ignore */ }
  }
  return { theme, toggleTheme };
}

function useDrawerState() {
  const isWide = typeof window === "undefined" ? true : window.innerWidth >= 1024;
  const [filtersOpen, setFiltersOpen] = useState(isWide);
  const [inspectorOpen, setInspectorOpen] = useState(isWide);
  return { filtersOpen, setFiltersOpen, inspectorOpen, setInspectorOpen };
}

function useKeyboardShortcuts(
  searchRef: React.RefObject<HTMLInputElement | null>,
  onTogglePalette: () => void,
  onClosePalette: () => void
): void {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      const tag = (event.target as HTMLElement | null)?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onTogglePalette();
      } else if (event.key === "/" && !inInput) {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === "Escape") {
        onClosePalette();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [searchRef, onTogglePalette, onClosePalette]);
}

function usePathSelection(graph: ReturnType<typeof useWorkbenchData>["payload"]) {
  const [pathStart, setPathStart] = useState("");
  const [pathEnd, setPathEnd] = useState("");
  const [pathIds, setPathIds] = useState<string[]>([]);
  const [pathSearched, setPathSearched] = useState(false);

  const clearPath = () => { setPathStart(""); setPathEnd(""); setPathIds([]); setPathSearched(false); };
  const swapPath = () => { setPathStart(pathEnd); setPathEnd(pathStart); setPathIds([]); setPathSearched(false); };
  const updatePathStart = (next: string) => {
    setPathStart(next);
    setPathIds([]);
    setPathSearched(false);
    if (next && pathEnd && graph && !findReachableTargets(graph.graph, next).has(pathEnd)) setPathEnd("");
  };
  const updatePathEnd = (next: string) => {
    setPathEnd(next);
    setPathIds([]);
    setPathSearched(false);
    if (next && pathStart && graph && !findReachableSources(graph.graph, next).has(pathStart)) setPathStart("");
  };

  return {
    pathStart, setPathStart: updatePathStart, pathEnd, setPathEnd: updatePathEnd,
    pathIds, setPathIds, pathSearched, setPathSearched, clearPath, swapPath,
  };
}

function useFilterControls(wb: ReturnType<typeof useWorkbenchData>, selectedNode: GraphNode | null) {
  const [visibleKinds, setVisibleKinds] = useState<Set<NodeKind>>(() => new Set(NODE_KINDS));
  const [visibleConfidence, setVisibleConfidence] = useState<Set<ConfidenceLevel>>(() => new Set(CONFIDENCE_LEVELS));
  const [direction, setDirection] = useState<LayoutDirection>("LR");
  const path = usePathSelection(wb.payload);

  const layout = useMemo(() => {
    if (!wb.payload) return { nodes: [], edges: [] };
    return buildFlowLayout({
      graph: wb.payload.graph, visibleKinds, visibleConfidence, highlightedNodeIds: new Set(path.pathIds),
      direction, ...(selectedNode ? { selectedNodeId: selectedNode.id } : {}),
    });
  }, [wb.payload, visibleKinds, visibleConfidence, path.pathIds, direction, selectedNode]);

  return {
    visibleKinds, setVisibleKinds, visibleConfidence, setVisibleConfidence,
    ...path, direction, toggleDirection: () => setDirection((d) => (d === "LR" ? "TB" : "LR")), layout,
  };
}

function MainViewport(props: {
  wb: ReturnType<typeof useWorkbenchData>;
  filters: ReturnType<typeof useFilterControls>;
  theme: "dark" | "light";
  onSelectNode: (node: GraphNode | null) => void;
  onSelectEdge: (edge: GraphEdge | null) => void;
}) {
  const { wb, filters } = props;
  if (wb.loading) return <div className="empty-state">Mapping repository call flow…</div>;
  if (wb.mode === "sequence_view") {
    return (
      <SequencePanel
        steps={wb.payload?.sequenceSteps ?? []}
        nodes={wb.payload?.graph.nodes ?? []}
        onFocusNode={(id) => props.onSelectNode(wb.payload?.graph.nodes.find((n) => n.id === id) ?? null)}
      />
    );
  }
  return (
    <FlowCanvas
      nodes={filters.layout.nodes} edges={filters.layout.edges} theme={props.theme} direction={filters.direction}
      impact={wb.payload?.impact ?? null} onToggleDirection={filters.toggleDirection}
      onClearFocus={() => wb.setFocusNodeId(undefined)} onSelectNode={props.onSelectNode} onSelectEdge={props.onSelectEdge}
      onExploreQuery={(q) => { wb.setQuery(q); void wb.loadGraph(false, q); }}
    />
  );
}

function workspaceGridClass(filtersOpen: boolean, inspectorOpen: boolean): string {
  return [
    "workspace-grid",
    !filtersOpen ? "no-filters" : "",
    !inspectorOpen ? "no-inspector" : "",
    filtersOpen || inspectorOpen ? "has-overlay-open" : "",
  ].filter(Boolean).join(" ");
}

interface WorkspaceBodyProps {
  wb: ReturnType<typeof useWorkbenchData>;
  filters: ReturnType<typeof useFilterControls>;
  drawers: ReturnType<typeof useDrawerState>;
  theme: "dark" | "light";
  selectedNode: GraphNode | null;
  selectedEdge: GraphEdge | null;
  cycles: CycleSummary["cycles"];
  onSelectNode: (node: GraphNode | null) => void;
  onSelectEdge: (edge: GraphEdge | null) => void;
  onFindPath: () => void;
}

function WorkspaceBody(props: WorkspaceBodyProps) {
  const { wb, filters, drawers } = props;
  const selectById = (id: string) => props.onSelectNode(wb.payload?.graph.nodes.find((n) => n.id === id) ?? null);
  const closeDrawers = () => { drawers.setFiltersOpen(false); drawers.setInspectorOpen(false); };
  return (
    <div className={workspaceGridClass(drawers.filtersOpen, drawers.inspectorOpen)}>
      <div className="drawer-backdrop" onClick={closeDrawers} />
      <FilterSidebar
        graph={wb.payload?.graph ?? null} visibleKinds={filters.visibleKinds} visibleConfidence={filters.visibleConfidence}
        pathStart={filters.pathStart} pathEnd={filters.pathEnd} pathIds={filters.pathIds} pathSearched={filters.pathSearched}
        onToggleKind={(k) => toggleSetItem(filters.setVisibleKinds, k)} onSoloKind={(k) => filters.setVisibleKinds(new Set([k]))}
        onShowAllKinds={() => filters.setVisibleKinds(new Set(NODE_KINDS))} onToggleConfidence={(c) => toggleSetItem(filters.setVisibleConfidence, c)}
        onPathStartChange={filters.setPathStart} onPathEndChange={filters.setPathEnd} onSwapPath={filters.swapPath}
        onFindPath={props.onFindPath} onClearPath={filters.clearPath} onSelectNodeId={selectById}
      />
      <MainViewport wb={wb} filters={filters} theme={props.theme} onSelectNode={props.onSelectNode} onSelectEdge={props.onSelectEdge} />
      <InspectorDrawer
        graph={wb.payload?.graph ?? null} cycles={props.cycles} selectedNode={props.selectedNode} selectedEdge={props.selectedEdge}
        source={wb.source} sourceError={wb.sourceError} onSelectNodeId={selectById}
        onFocusCallGraph={(id) => { wb.setFocusNodeId(id); wb.setMode("call_graph"); }}
        onFocusImpact={(id) => { wb.setFocusNodeId(id); wb.setMode("impact_analysis"); }}
        onOpenEvidenceFile={(file, s, e) => void wb.loadSourceFile(file, s, e)} onClose={() => drawers.setInspectorOpen(false)}
      />
    </div>
  );
}

function useAppHandlers(
  wb: ReturnType<typeof useWorkbenchData>,
  filters: ReturnType<typeof useFilterControls>,
  drawers: ReturnType<typeof useDrawerState>
) {
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdge | null>(null);
  const selectNode = (node: GraphNode | null) => { setSelectedNode(node); setSelectedEdge(null); if (node) drawers.setInspectorOpen(true); };
  const selectEdge = (edge: GraphEdge | null) => { setSelectedEdge(edge); setSelectedNode(null); if (edge) drawers.setInspectorOpen(true); };
  const resetRepo = (id: string) => { wb.setSelectedRepoId(id); setSelectedNode(null); setSelectedEdge(null); filters.clearPath(); wb.setFocusNodeId(undefined); };
  const findPath = async () => {
    if (!wb.selectedRepoId || !filters.pathStart || !filters.pathEnd) return;
    try {
      const ids = await findShortestPathApi({ repoId: wb.selectedRepoId, query: wb.query.trim() || "routes", source: filters.pathStart, target: filters.pathEnd });
      filters.setPathIds(ids);
      filters.setPathSearched(true);
    } catch (err) { wb.setError(err instanceof Error ? err.message : "Failed to find path"); }
  };
  return { selectedNode, selectedEdge, selectNode, selectEdge, resetRepo, findPath };
}

function WorkbenchHeader(props: {
  wb: ReturnType<typeof useWorkbenchData>;
  drawers: ReturnType<typeof useDrawerState>;
  theme: "dark" | "light";
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  onToggleTheme: () => void;
  onSelectRepo: (id: string) => void;
  onOpenPalette: () => void;
}) {
  const { wb, drawers } = props;
  const focusLabel = wb.focusNodeId ? (wb.payload?.graph.nodes.find((n) => n.id === wb.focusNodeId)?.label ?? wb.focusNodeId) : undefined;
  return (
    <TopBar
      repos={wb.repos} selectedRepoId={wb.selectedRepoId} query={wb.query} newRepoPath={wb.newRepoPath}
      scanRoot={wb.scanRoot} discoveredRepos={wb.discoveredRepos} scanning={wb.scanning}
      loading={wb.loading} reindexing={wb.reindexing} theme={props.theme} filtersOpen={drawers.filtersOpen}
      inspectorOpen={drawers.inspectorOpen} mode={wb.mode} modes={MODES}
      sequenceCount={wb.payload?.sequenceSteps.length ?? 0} searchInputRef={props.searchInputRef}
      {...(wb.payload ? { cached: wb.payload.cached } : {})} {...(focusLabel ? { focusLabel } : {})}
      onSelectRepo={props.onSelectRepo} onQueryChange={wb.setQuery} onNewRepoPathChange={wb.setNewRepoPath}
      onScanRootChange={wb.setScanRoot} onScanRepos={() => void wb.handleScanRepos()}
      onExplore={(q) => void wb.loadGraph(false, q)} onAddRepo={wb.handleAddRepo} onReindex={() => void wb.handleReindex()}
      onToggleTheme={props.onToggleTheme} onToggleFilters={() => drawers.setFiltersOpen((v) => !v)}
      onToggleInspector={() => drawers.setInspectorOpen((v) => !v)} onModeChange={wb.setMode}
      onClearFocus={() => wb.setFocusNodeId(undefined)} onOpenPalette={props.onOpenPalette}
    />
  );
}

/** Main interactive Rails Flow Explorer workbench application. */
export function App() {
  const [selectedNode, setSelectedNodeRef] = useState<GraphNode | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [cycles, setCycles] = useState<CycleSummary["cycles"]>([]);
  const wb = useWorkbenchData(selectedNode);
  const filters = useFilterControls(wb, selectedNode);
  const { theme, toggleTheme } = useThemeState();
  const drawers = useDrawerState();
  const searchInputRef = useRef<HTMLInputElement>(null);
  useKeyboardShortcuts(searchInputRef, () => setPaletteOpen((v) => !v), () => setPaletteOpen(false));
  const handlers = useAppHandlers(wb, filters, drawers);
  useEffect(() => { setSelectedNodeRef(handlers.selectedNode); }, [handlers.selectedNode]);
  useEffect(() => {
    if (!wb.selectedRepoId || !wb.payload?.graph) { setCycles([]); return; }
    const controller = new AbortController();
    fetchCycles(wb.selectedRepoId, wb.query.trim() || "routes", { signal: controller.signal })
      .then((res) => setCycles(res.cycles ?? []))
      .catch(() => setCycles([]));
    return () => controller.abort();
  }, [wb.selectedRepoId, wb.payload?.graph]);
  return (
    <div className="workbench" data-theme={theme}>
      <WorkbenchHeader wb={wb} drawers={drawers} theme={theme} searchInputRef={searchInputRef} onToggleTheme={toggleTheme} onSelectRepo={handlers.resetRepo} onOpenPalette={() => setPaletteOpen(true)} />
      {wb.error && <div className="error-box" role="alert"><span>{wb.error}</span><button type="button" className="btn-ghost btn-icon" aria-label="Dismiss error" onClick={() => wb.setError(null)}><X size={13} /></button></div>}
      <WorkspaceBody wb={wb} filters={filters} drawers={drawers} theme={theme} selectedNode={handlers.selectedNode} selectedEdge={handlers.selectedEdge} cycles={cycles} onSelectNode={handlers.selectNode} onSelectEdge={handlers.selectEdge} onFindPath={() => void handlers.findPath()} />
      <McpTraceConsole entries={wb.traces} onClear={wb.clearTraces} />
      <CommandPalette
        open={paletteOpen} nodes={wb.payload?.graph.nodes ?? []} repos={wb.repos}
        modes={MODES.map(({ id, label }) => ({ id, label }))} onClose={() => setPaletteOpen(false)}
        onSelectNode={handlers.selectNode} onSelectMode={wb.setMode} onSelectRepo={handlers.resetRepo}
        onRunQuery={(q) => { wb.setQuery(q); void wb.loadGraph(false, q); }}
      />
    </div>
  );
}
