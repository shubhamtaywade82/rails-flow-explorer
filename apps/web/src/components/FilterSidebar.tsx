import type { ConfidenceLevel, FeatureGraph, GraphNode, NodeKind } from "@rails-flow-explorer/graph-core";

interface FilterSidebarProps {
  graph: FeatureGraph | null;
  visibleKinds: Set<NodeKind>;
  visibleConfidence: Set<ConfidenceLevel>;
  pathStart: string;
  pathEnd: string;
  onToggleKind: (kind: NodeKind) => void;
  onToggleConfidence: (level: ConfidenceLevel) => void;
  onPathStartChange: (id: string) => void;
  onPathEndChange: (id: string) => void;
  onFindPath: () => void;
}

const CONFIDENCE_LABELS: Array<{ key: ConfidenceLevel; label: string }> = [
  { key: "explicit", label: "Explicit (Rails/Source)" },
  { key: "inferred", label: "Inferred (Static)" },
  { key: "observed", label: "Observed (Runtime)" },
];

function MetricsCard({ nodes }: { nodes: GraphNode[] }) {
  const uniqueFiles = new Set(nodes.map((n) => n.file).filter(Boolean)).size;
  const dataEntities = nodes.filter((n) => n.kind === "model" || n.kind === "database_table").length;
  return (
    <section className="panel-card">
      <h3>Graph Metrics</h3>
      <div className="metrics-grid">
        <div><strong>{uniqueFiles}</strong><span>Files</span></div>
        <div><strong>{nodes.length}</strong><span>Symbols</span></div>
        <div><strong>{dataEntities}</strong><span>Data</span></div>
      </div>
    </section>
  );
}

function PathFinderCard(props: {
  nodes: GraphNode[];
  pathStart: string;
  pathEnd: string;
  onStartChange: (id: string) => void;
  onEndChange: (id: string) => void;
  onFindPath: () => void;
}) {
  return (
    <section className="panel-card">
      <h3>Call Path Finder</h3>
      <select value={props.pathStart} onChange={(e) => props.onStartChange(e.target.value)}>
        <option value="">Start symbol…</option>
        {props.nodes.map((n) => (<option key={n.id} value={n.id}>{n.label}</option>))}
      </select>
      <select value={props.pathEnd} onChange={(e) => props.onEndChange(e.target.value)}>
        <option value="">Target symbol…</option>
        {props.nodes.map((n) => (<option key={n.id} value={n.id}>{n.label}</option>))}
      </select>
      <button type="button" className="btn-secondary" onClick={props.onFindPath}>Highlight Path</button>
    </section>
  );
}

export function FilterSidebar(props: FilterSidebarProps) {
  const nodes = props.graph?.nodes ?? [];
  const presentKinds = [...new Set(nodes.map((n) => n.kind))];
  return (
    <aside className="sidebar">
      <MetricsCard nodes={nodes} />
      <section className="panel-card">
        <h3>Components</h3>
        <div className="filter-list">
          {presentKinds.map((kind) => (
            <label key={kind} className="filter-item">
              <input type="checkbox" checked={props.visibleKinds.has(kind)} onChange={() => props.onToggleKind(kind)} />
              <span>{kind}</span>
            </label>
          ))}
        </div>
      </section>
      <section className="panel-card">
        <h3>Edge Confidence</h3>
        <div className="filter-list">
          {CONFIDENCE_LABELS.map((item) => (
            <label key={item.key} className="filter-item">
              <input type="checkbox" checked={props.visibleConfidence.has(item.key)} onChange={() => props.onToggleConfidence(item.key)} />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
      </section>
      <PathFinderCard
        nodes={nodes}
        pathStart={props.pathStart}
        pathEnd={props.pathEnd}
        onStartChange={props.onPathStartChange}
        onEndChange={props.onPathEndChange}
        onFindPath={props.onFindPath}
      />
    </aside>
  );
}
