import { useState } from "react";
import type { ConfidenceLevel, FeatureGraph, GraphEdge, GraphNode, NodeKind } from "@rails-flow-explorer/graph-core";
import { ArrowUpDown, Search, X } from "lucide-react";
import { EDGE_COLORS, NODE_KIND_META } from "../layout/dagreLayout.js";

export interface FilterSidebarProps {
  graph: FeatureGraph | null;
  visibleKinds: Set<NodeKind>;
  visibleConfidence: Set<ConfidenceLevel>;
  pathStart: string;
  pathEnd: string;
  pathIds: string[];
  pathSearched: boolean;
  onToggleKind: (kind: NodeKind) => void;
  onSoloKind: (kind: NodeKind) => void;
  onShowAllKinds: () => void;
  onToggleConfidence: (level: ConfidenceLevel) => void;
  onPathStartChange: (id: string) => void;
  onPathEndChange: (id: string) => void;
  onSwapPath: () => void;
  onFindPath: () => void;
  onClearPath: () => void;
  onSelectNodeId: (id: string) => void;
}

const CONFIDENCE_LABELS: Array<{ key: ConfidenceLevel; label: string }> = [
  { key: "explicit", label: "Explicit (Rails/Source)" },
  { key: "inferred", label: "Inferred (Static)" },
  { key: "observed", label: "Observed (Runtime)" },
];

function MetricsCard({ nodes, edges }: { nodes: GraphNode[]; edges: GraphEdge[] }) {
  const uniqueFiles = new Set(nodes.map((n) => n.file).filter(Boolean)).size;
  const dataEntities = nodes.filter((n) => n.kind === "model" || n.kind === "database_table").length;
  return (
    <section className="panel-card">
      <h3>Graph Telemetry</h3>
      <div className="metrics-grid">
        <div className="metric-cell"><strong>{uniqueFiles}</strong><span>Files</span></div>
        <div className="metric-cell"><strong>{nodes.length}</strong><span>Symbols</span></div>
        <div className="metric-cell"><strong>{edges.length}</strong><span>Edges</span></div>
        <div className="metric-cell"><strong>{dataEntities}</strong><span>Data</span></div>
      </div>
    </section>
  );
}

function SymbolMatchList({ matches, onSelectNodeId }: { matches: GraphNode[]; onSelectNodeId: (id: string) => void }) {
  if (matches.length === 0) return <p className="muted-path">No matching symbols</p>;
  return (
    <ul className="symbol-list">
      {matches.map((node) => (
        <li key={node.id}>
          <button type="button" className="rel-btn" aria-label={`Jump to ${node.label}`} onClick={() => onSelectNodeId(node.id)}>
            <span className="filter-item">
              <span className="kind-dot" style={{ background: NODE_KIND_META[node.kind].color }} />
              <span>{node.label}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function SymbolJumpCard({ nodes, onSelectNodeId }: { nodes: GraphNode[]; onSelectNodeId: (id: string) => void }) {
  const [filterText, setFilterText] = useState("");
  const needle = filterText.trim().toLowerCase();
  const matches = needle
    ? nodes.filter((n) => n.label.toLowerCase().includes(needle) || (n.file ?? "").toLowerCase().includes(needle)).slice(0, 8)
    : [];
  return (
    <section className="panel-card">
      <h3>Symbol Quick-Jump</h3>
      <div className="search-input-wrap">
        <Search size={13} className="search-leading-icon" />
        <input aria-label="Filter symbols in graph" className="input-field" value={filterText} onChange={(e) => setFilterText(e.target.value)} placeholder="Jump to symbol…" />
      </div>
      {needle && <SymbolMatchList matches={matches} onSelectNodeId={onSelectNodeId} />}
    </section>
  );
}

function ComponentsCard(props: {
  nodes: GraphNode[];
  visibleKinds: Set<NodeKind>;
  onToggleKind: (k: NodeKind) => void;
  onSoloKind: (k: NodeKind) => void;
  onShowAllKinds: () => void;
}) {
  const counts = new Map<NodeKind, number>();
  for (const node of props.nodes) counts.set(node.kind, (counts.get(node.kind) ?? 0) + 1);
  const entries = [...counts.entries()];
  return (
    <section className="panel-card">
      <div className="panel-card-header">
        <h3>Components</h3>
        <button type="button" className="solo-btn" aria-label="All" onClick={props.onShowAllKinds}>All</button>
      </div>
      <div className="filter-list">
        {entries.map(([kind, count]) => {
          const meta = NODE_KIND_META[kind];
          return (
            <div key={kind} className="filter-row">
              <label className="filter-item">
                <input type="checkbox" checked={props.visibleKinds.has(kind)} onChange={() => props.onToggleKind(kind)} />
                <span className="kind-dot" style={{ background: meta.color }} />
                <span>{meta.label}</span>
                <span className="mode-count">{count}</span>
              </label>
              <button type="button" className="solo-btn" aria-label={`Only ${meta.label}`} onClick={() => props.onSoloKind(kind)}>Only</button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ConfidenceCard(props: {
  edges: GraphEdge[];
  visibleConfidence: Set<ConfidenceLevel>;
  onToggleConfidence: (c: ConfidenceLevel) => void;
}) {
  return (
    <section className="panel-card">
      <h3>Edge Confidence</h3>
      <div className="filter-list">
        {CONFIDENCE_LABELS.map((item) => {
          const count = props.edges.filter((e) => e.confidence === item.key).length;
          return (
            <label key={item.key} className="filter-item">
              <input type="checkbox" checked={props.visibleConfidence.has(item.key)} onChange={() => props.onToggleConfidence(item.key)} />
              <span className="kind-dot" style={{ background: EDGE_COLORS[item.key] }} />
              <span>{item.label}</span>
              <span className="mode-count">{count}</span>
            </label>
          );
        })}
      </div>
    </section>
  );
}

function PathResultFeedback({ nodes, pathIds, pathSearched, onSelectNodeId }: {
  nodes: GraphNode[];
  pathIds: string[];
  pathSearched: boolean;
  onSelectNodeId: (id: string) => void;
}) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  if (pathSearched && pathIds.length === 0) {
    return <p className="muted-path">No directed path found between selected symbols.</p>;
  }
  if (pathIds.length === 0) return null;
  return (
    <div className="impact-chips">
      {pathIds.map((id) => (
        <button key={id} type="button" className="chip-btn is-active" onClick={() => onSelectNodeId(id)}>
          {nodeMap.get(id)?.label ?? id}
        </button>
      ))}
    </div>
  );
}

function PathSelects(props: {
  nodes: GraphNode[];
  pathStart: string;
  pathEnd: string;
  onStartChange: (id: string) => void;
  onEndChange: (id: string) => void;
}) {
  return (
    <>
      <select aria-label="Path start symbol" className="select-field" value={props.pathStart} onChange={(e) => props.onStartChange(e.target.value)}>
        <option value="">Start symbol…</option>
        {props.nodes.map((n) => (<option key={n.id} value={n.id}>{n.label}</option>))}
      </select>
      <select aria-label="Path target symbol" className="select-field" value={props.pathEnd} onChange={(e) => props.onEndChange(e.target.value)}>
        <option value="">Target symbol…</option>
        {props.nodes.map((n) => (<option key={n.id} value={n.id}>{n.label}</option>))}
      </select>
    </>
  );
}

function PathFinderCard(props: {
  nodes: GraphNode[];
  pathStart: string;
  pathEnd: string;
  pathIds: string[];
  pathSearched: boolean;
  onStartChange: (id: string) => void;
  onEndChange: (id: string) => void;
  onSwap: () => void;
  onFindPath: () => void;
  onClear: () => void;
  onSelectNodeId: (id: string) => void;
}) {
  const hasPathInput = Boolean(props.pathStart || props.pathEnd || props.pathIds.length > 0);
  return (
    <section className="panel-card">
      <div className="panel-card-header">
        <h3>Call Path Finder</h3>
        {hasPathInput && <button type="button" className="solo-btn" aria-label="Clear path" onClick={props.onClear}><X size={12} /></button>}
      </div>
      <PathSelects nodes={props.nodes} pathStart={props.pathStart} pathEnd={props.pathEnd} onStartChange={props.onStartChange} onEndChange={props.onEndChange} />
      <div className="popover-row">
        <button type="button" className="btn-secondary btn-icon" aria-label="Swap path symbols" title="Swap start and target" onClick={props.onSwap}><ArrowUpDown size={13} /></button>
        <button type="button" className="btn-secondary" style={{ flex: 1 }} onClick={props.onFindPath}>Highlight Path</button>
      </div>
      <PathResultFeedback nodes={props.nodes} pathIds={props.pathIds} pathSearched={props.pathSearched} onSelectNodeId={props.onSelectNodeId} />
    </section>
  );
}

/** Left workbench sidebar for telemetry, symbol jump, layer filters, and path finding. */
export function FilterSidebar(props: FilterSidebarProps) {
  const nodes = props.graph?.nodes ?? [];
  const edges = props.graph?.edges ?? [];
  return (
    <aside className="sidebar" aria-label="Graph filters">
      <MetricsCard nodes={nodes} edges={edges} />
      <SymbolJumpCard nodes={nodes} onSelectNodeId={props.onSelectNodeId} />
      <ComponentsCard
        nodes={nodes} visibleKinds={props.visibleKinds}
        onToggleKind={props.onToggleKind} onSoloKind={props.onSoloKind} onShowAllKinds={props.onShowAllKinds}
      />
      <ConfidenceCard edges={edges} visibleConfidence={props.visibleConfidence} onToggleConfidence={props.onToggleConfidence} />
      <PathFinderCard
        nodes={nodes} pathStart={props.pathStart} pathEnd={props.pathEnd} pathIds={props.pathIds}
        pathSearched={props.pathSearched} onStartChange={props.onPathStartChange} onEndChange={props.onPathEndChange}
        onSwap={props.onSwapPath} onFindPath={props.onFindPath} onClear={props.onClearPath} onSelectNodeId={props.onSelectNodeId}
      />
    </aside>
  );
}
