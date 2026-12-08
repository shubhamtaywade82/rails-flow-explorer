import { useState } from "react";
import {
  findReachableSources,
  findReachableTargets,
  type ConfidenceLevel,
  type FeatureGraph,
  type GraphEdge,
  type GraphNode,
  type NodeKind,
} from "@rails-flow-explorer/graph-core";
import { ArrowUpDown, Compass, Route, Search, SlidersHorizontal, X } from "lucide-react";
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

type RailTab = "symbols" | "filters" | "path";

const RAIL_TABS: Array<{ id: RailTab; label: string; icon: typeof Compass }> = [
  { id: "symbols", label: "Symbols", icon: Compass },
  { id: "filters", label: "Filters", icon: SlidersHorizontal },
  { id: "path", label: "Path", icon: Route },
];

const CONFIDENCE_LABELS: Array<{ key: ConfidenceLevel; label: string }> = [
  { key: "explicit", label: "Explicit (Rails / source)" },
  { key: "inferred", label: "Inferred (static)" },
  { key: "observed", label: "Observed (runtime)" },
];

const NAV_GROUPS: Array<{ label: string; kinds: NodeKind[] }> = [
  { label: "Entry points", kinds: ["route", "middleware", "event"] },
  { label: "Controllers", kinds: ["controller", "callback", "concern"] },
  { label: "Services", kinds: ["service", "method"] },
  { label: "Models and data", kinds: ["model", "database_table"] },
  { label: "Background and tests", kinds: ["job", "mailer", "external_api", "test", "file"] },
];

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
      <h3>Symbol quick-jump</h3>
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
  return (
    <section className="panel-card">
      <div className="panel-card-header">
        <h3>Layers</h3>
        <button type="button" className="solo-btn" aria-label="All" onClick={props.onShowAllKinds}>All</button>
      </div>
      <div className="filter-list">
        {[...counts.entries()].map(([kind, count]) => {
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
      <h3>Edge confidence</h3>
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
  edges: GraphEdge[];
  pathStart: string;
  pathEnd: string;
  onStartChange: (id: string) => void;
  onEndChange: (id: string) => void;
}) {
  const validStarts = props.pathEnd ? findReachableSources({ edges: props.edges }, props.pathEnd) : new Set(props.edges.map((e) => e.source));
  const validTargets = props.pathStart ? findReachableTargets({ edges: props.edges }, props.pathStart) : new Set(props.edges.map((e) => e.target));
  const startOptions = props.nodes.filter((n) => validStarts.has(n.id));
  const targetOptions = props.nodes.filter((n) => validTargets.has(n.id));
  return (
    <>
      <select aria-label="Path start symbol" className="select-field" value={props.pathStart} onChange={(e) => props.onStartChange(e.target.value)}>
        <option value="">Start symbol ({startOptions.length})…</option>
        {startOptions.map((n) => (<option key={n.id} value={n.id}>{n.label}</option>))}
      </select>
      <select aria-label="Path target symbol" className="select-field" value={props.pathEnd} onChange={(e) => props.onEndChange(e.target.value)}>
        <option value="">Target symbol ({targetOptions.length})…</option>
        {targetOptions.map((n) => (<option key={n.id} value={n.id}>{n.label}</option>))}
      </select>
    </>
  );
}

function PathFinderCard(props: {
  nodes: GraphNode[]; edges: GraphEdge[]; pathStart: string; pathEnd: string; pathIds: string[]; pathSearched: boolean;
  onStartChange: (id: string) => void; onEndChange: (id: string) => void;
  onSwap: () => void; onFindPath: () => void; onClear: () => void; onSelectNodeId: (id: string) => void;
}) {
  const hasPathInput = Boolean(props.pathStart || props.pathEnd || props.pathIds.length > 0);
  const canSwap = Boolean(props.pathStart && props.pathEnd && findReachableTargets({ edges: props.edges }, props.pathEnd).has(props.pathStart));
  return (
    <section className="panel-card">
      <div className="panel-card-header">
        <h3>Path finder</h3>
        {hasPathInput && <button type="button" className="solo-btn" aria-label="Clear path" onClick={props.onClear}><X size={12} /></button>}
      </div>
      <PathSelects nodes={props.nodes} edges={props.edges} pathStart={props.pathStart} pathEnd={props.pathEnd} onStartChange={props.onStartChange} onEndChange={props.onEndChange} />
      <div className="popover-row">
        <button type="button" className="btn-secondary btn-icon" aria-label="Swap path symbols" title="Swap start and target" disabled={!canSwap} onClick={props.onSwap}><ArrowUpDown size={13} /></button>
        <button type="button" className="btn-secondary" style={{ flex: 1 }} disabled={!props.pathStart || !props.pathEnd} onClick={props.onFindPath}>Highlight Path</button>
      </div>
      <PathResultFeedback nodes={props.nodes} pathIds={props.pathIds} pathSearched={props.pathSearched} onSelectNodeId={props.onSelectNodeId} />
    </section>
  );
}

function ComponentNavigatorCard({ nodes, onSelectNodeId }: { nodes: GraphNode[]; onSelectNodeId: (id: string) => void }) {
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: nodes.filter((n) => g.kinds.includes(n.kind)).slice(0, 6) })).filter((g) => g.items.length > 0);
  return (
    <section className="panel-card" aria-label="Component navigator">
      <h3>Navigator</h3>
      {groups.length === 0 ? <p className="muted-path">Open a repository and explore a feature to populate layers.</p> : groups.map((group) => (
        <div key={group.label} className="nav-group">
          <div className="nav-group-title">{group.label}</div>
          {group.items.map((n) => (
            <button key={n.id} type="button" className="nav-item" onClick={() => onSelectNodeId(n.id)}>
              <span className="kind-dot" style={{ background: NODE_KIND_META[n.kind].color }} />
              <span className="nav-item-label">{n.label}</span>
              <span className="nav-item-meta">{n.evidence.length}e</span>
            </button>
          ))}
        </div>
      ))}
    </section>
  );
}

function ActivityRail({ activeTab, onChange }: { activeTab: RailTab; onChange: (t: RailTab) => void }) {
  return (
    <div className="activity-rail" role="tablist" aria-label="Sidebar panels">
      {RAIL_TABS.map((tab) => {
        const Icon = tab.icon;
        return (
          <button
            key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id}
            aria-label={tab.label} title={tab.label}
            className={activeTab === tab.id ? "rail-btn is-active" : "rail-btn"}
            onClick={() => onChange(tab.id)}
          >
            <Icon size={15} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

/** Left workbench 44px activity rail and hairline-divided Symbols, Filters, and Path drawer. */
export function FilterSidebar(props: FilterSidebarProps) {
  const [activeTab, setActiveTab] = useState<RailTab>("symbols");
  const nodes = props.graph?.nodes ?? [];
  const edges = props.graph?.edges ?? [];
  return (
    <div className="sidebar-shell">
      <ActivityRail activeTab={activeTab} onChange={setActiveTab} />
      <aside className="sidebar" aria-label="Graph filters">
        {activeTab === "symbols" && (
          <>
            <SymbolJumpCard nodes={nodes} onSelectNodeId={props.onSelectNodeId} />
            <ComponentNavigatorCard nodes={nodes} onSelectNodeId={props.onSelectNodeId} />
          </>
        )}
        {activeTab === "filters" && (
          <>
            <ComponentsCard
              nodes={nodes} visibleKinds={props.visibleKinds}
              onToggleKind={props.onToggleKind} onSoloKind={props.onSoloKind} onShowAllKinds={props.onShowAllKinds}
            />
            <ConfidenceCard edges={edges} visibleConfidence={props.visibleConfidence} onToggleConfidence={props.onToggleConfidence} />
          </>
        )}
        {activeTab === "path" && (
          <PathFinderCard
            nodes={nodes} edges={edges} pathStart={props.pathStart} pathEnd={props.pathEnd} pathIds={props.pathIds}
            pathSearched={props.pathSearched} onStartChange={props.onPathStartChange} onEndChange={props.onPathEndChange}
            onSwap={props.onSwapPath} onFindPath={props.onFindPath} onClear={props.onClearPath} onSelectNodeId={props.onSelectNodeId}
          />
        )}
      </aside>
    </div>
  );
}
