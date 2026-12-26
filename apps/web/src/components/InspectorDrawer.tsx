import { useState } from "react";
import type { FeatureGraph, GraphEdge, GraphEvidence, GraphNode } from "@rails-flow-explorer/graph-core";
import { Activity, Check, Copy, FileCode2, GitFork, X } from "lucide-react";
import type { SourcePayload } from "../api/client.js";
import { NODE_KIND_META } from "../layout/dagreLayout.js";

export interface CyclePath {
  nodes: Array<{ id: string; label: string }>;
  path: string[];
  size: number;
}

export interface InspectorDrawerProps {
  graph: FeatureGraph | null;
  cycles?: CyclePath[];
  selectedNode: GraphNode | null;
  selectedEdge: GraphEdge | null;
  source: SourcePayload | null;
  sourceError: string | null;
  onSelectNodeId: (nodeId: string) => void;
  onFocusCallGraph: (nodeId: string) => void;
  onFocusImpact: (nodeId: string) => void;
  onOpenEvidenceFile: (file: string, startLine?: number, endLine?: number) => void;
  onClose: () => void;
}

type InspectorTab = "source" | "relationships" | "evidence" | "metadata";

function lineClass(content: string): string {
  const trimmed = content.trimStart();
  if (trimmed.startsWith("#")) return "tok-cmt";
  if (/^(module|class|def|private|protected|before_action|after_action|has_many|belongs_to)\b/.test(trimmed)) return "tok-kw";
  return "";
}

function EntrypointsCard({ entrypoints, onSelectNodeId }: { entrypoints: GraphNode[]; onSelectNodeId: (id: string) => void }) {
  return (
    <section className="panel-card">
      <h3>Key Entrypoints</h3>
      {entrypoints.length === 0 ? (
        <p className="muted-path">Select any node or edge in the canvas to inspect source and evidence.</p>
      ) : (
        <div className="symbol-list">
          {entrypoints.map((n) => (
            <button key={n.id} type="button" className="rel-btn" onClick={() => onSelectNodeId(n.id)}>
              <span className="filter-item">
                <span className="kind-dot" style={{ background: NODE_KIND_META[n.kind].color }} />
                <span>{n.label}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function CyclesCard({ cycles, nodeMap, onSelectNodeId }: { cycles: CyclePath[]; nodeMap: Map<string, GraphNode>; onSelectNodeId: (id: string) => void }) {
  if (cycles.length === 0) return null;
  return (
    <section className="panel-card">
      <h3>Dependency Cycles ({cycles.length})</h3>
      <div className="symbol-list">
        {cycles.map((cycle, i) => (
          <div key={i} style={{ marginBottom: 8 }}>
            <div className="muted-path" style={{ marginBottom: 4 }}>Cycle {i + 1} ({cycle.size} nodes)</div>
            <div className="impact-chips">
              {cycle.path.map((id, j) => (
                <span key={j}>
                  <button type="button" className="chip-btn" onClick={() => onSelectNodeId(id)}>
                    {nodeMap.get(id)?.label ?? id}
                  </button>
                  {j < cycle.path.length - 1 && <span style={{ margin: "0 2px" }}>→</span>}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function InspectorOverview({ graph, cycles, onSelectNodeId, onClose }: { graph: FeatureGraph | null; cycles: CyclePath[]; onSelectNodeId: (id: string) => void; onClose: () => void }) {
  const entryKinds = new Set(["route", "controller", "service", "job"]);
  const entrypoints = (graph?.nodes ?? []).filter((n) => entryKinds.has(n.kind)).slice(0, 8);
  return (
    <aside className="inspector" aria-label="Inspector overview">
      <div className="panel-card-header">
        <strong>Graph Overview</strong>
        <button type="button" className="btn-ghost btn-icon" aria-label="Close inspector" onClick={onClose}><X size={14} /></button>
      </div>
      {!graph ? (
        <div className="empty-state">Register or select a Rails repository to start exploring flows.</div>
      ) : (
        <>
          <section className="panel-card">
            <h3>Active Snapshot</h3>
            <p className="muted-path">Query: {graph.query}</p>
            <p className="muted-path">Providers: {graph.providers.join(", ") || "none"}</p>
          </section>
          <CyclesCard cycles={cycles} nodeMap={new Map(graph.nodes.map((n) => [n.id, n]))} onSelectNodeId={onSelectNodeId} />
          <EntrypointsCard entrypoints={entrypoints} onSelectNodeId={onSelectNodeId} />
        </>
      )}
    </aside>
  );
}

function HeaderActions(props: { node: GraphNode | null; edge: GraphEdge | null; onSelectNodeId: (id: string) => void; onFocusCallGraph: (id: string) => void; onFocusImpact: (id: string) => void }) {
  const { node, edge } = props;
  if (node) {
    return (
      <div className="inspector-actions">
        <button type="button" className="btn-secondary" onClick={() => props.onFocusCallGraph(node.id)}><GitFork size={13} /><span>Focus Call Graph</span></button>
        <button type="button" className="btn-secondary" onClick={() => props.onFocusImpact(node.id)}><Activity size={13} /><span>Analyze Impact</span></button>
      </div>
    );
  }
  if (!edge) return null;
  return (
    <div className="inspector-actions">
      <span className={`conf-badge conf-${edge.confidence}`}>{edge.confidence}</span>
      <button type="button" className="chip-btn" onClick={() => props.onSelectNodeId(edge.source)}>Source</button>
      <button type="button" className="chip-btn" onClick={() => props.onSelectNodeId(edge.target)}>Target</button>
    </div>
  );
}

function QuickNodeChips({ node, graph, nodeMap, onSelectNodeId }: { node: GraphNode | null; graph: FeatureGraph | null; nodeMap: Map<string, GraphNode>; onSelectNodeId: (id: string) => void }) {
  if (!node || !graph) return null;
  const callers = graph.edges.filter((e) => e.target === node.id && (e.kind === "calls" || e.kind === "routes_to" || e.kind === "enqueues")).slice(0, 3);
  const tests = graph.edges.filter((e) => e.source === node.id && e.kind === "tested_by").slice(0, 2);
  if (callers.length === 0 && tests.length === 0) return null;
  return (
    <div className="impact-chips">
      {callers.map((e) => (<button key={e.id} type="button" className="chip-btn" onClick={() => onSelectNodeId(e.source)}>Caller: {nodeMap.get(e.source)?.label ?? e.source}</button>))}
      {tests.map((e) => (<button key={e.id} type="button" className="chip-btn" onClick={() => onSelectNodeId(e.target)}>Test: {nodeMap.get(e.target)?.label ?? e.target}</button>))}
    </div>
  );
}

function InspectorHeader(props: {
  node: GraphNode | null; edge: GraphEdge | null; graph: FeatureGraph | null; nodeMap: Map<string, GraphNode>;
  onSelectNodeId: (id: string) => void; onFocusCallGraph: (id: string) => void; onFocusImpact: (id: string) => void; onClose: () => void;
}) {
  const { node, edge, nodeMap } = props;
  const title = node ? node.label : `${nodeMap.get(edge!.source)?.label ?? edge!.source} → ${nodeMap.get(edge!.target)?.label ?? edge!.target}`;
  const badgeColor = node ? NODE_KIND_META[node.kind].color : "#2bb8a6";
  const badgeText = node ? NODE_KIND_META[node.kind].label : `Edge: ${edge?.kind ?? ""}`;
  return (
    <div className="inspector-header">
      <div className="inspector-title-row">
        <span className="rails-node-kind" style={{ color: badgeColor }}>{badgeText}</span>
        <button type="button" className="btn-ghost btn-icon" aria-label="Close inspector" onClick={props.onClose}><X size={14} /></button>
      </div>
      <div className="inspector-title-row"><h2>{title}</h2></div>
      {node?.file && <p className="muted-path">{node.file}</p>}
      <HeaderActions node={node} edge={edge} onSelectNodeId={props.onSelectNodeId} onFocusCallGraph={props.onFocusCallGraph} onFocusImpact={props.onFocusImpact} />
      <QuickNodeChips node={node} graph={props.graph} nodeMap={nodeMap} onSelectNodeId={props.onSelectNodeId} />
    </div>
  );
}

function SourceTab({ source, error, highlightStart, highlightEnd }: {
  source: SourcePayload | null;
  error: string | null;
  highlightStart?: number;
  highlightEnd?: number;
}) {
  const [copied, setCopied] = useState(false);
  if (error) return <div className="error-box">{error}</div>;
  if (!source) return <div className="muted-path">No source file attached to this selection.</div>;
  const copySource = async () => {
    await navigator.clipboard?.writeText(source.lines.map((l) => l.content).join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const inSpan = (n: number) => highlightStart !== undefined && n >= highlightStart && n <= (highlightEnd ?? highlightStart);
  return (
    <div>
      <div className="source-header">
        <span className="mono">{source.file}</span>
        <div className="topbar-group">
          <span className="status-pill">{`L${source.startLine}–${source.endLine} / ${source.totalLines}`}</span>
          <button type="button" className="btn-secondary btn-icon" aria-label="Copy source" onClick={() => void copySource()}>{copied ? <Check size={12} /> : <Copy size={12} />}</button>
        </div>
      </div>
      <pre className="source-view">
        {source.lines.map((line) => (
          <div key={line.number} className={inSpan(line.number) ? "source-line is-highlighted-line" : "source-line"}>
            <span className="line-num">{line.number}</span>
            <span className={lineClass(line.content)}>{line.content}</span>
          </div>
        ))}
      </pre>
    </div>
  );
}

function RelationshipList(props: { title: string; emptyText: string; edges: GraphEdge[]; nodeMap: Map<string, GraphNode>; direction: "in" | "out"; onSelect: (id: string) => void }) {
  return (
    <div>
      <h4 className="panel-title" style={{ marginBottom: 6 }}>{props.title} ({props.edges.length})</h4>
      {props.edges.length === 0 ? <p className="muted-path">{props.emptyText}</p> : props.edges.map((e) => {
        const targetId = props.direction === "in" ? e.source : e.target;
        const peer = props.nodeMap.get(targetId);
        return (
          <button key={e.id} type="button" className="rel-btn" onClick={() => props.onSelect(targetId)}>
            <span>{`${e.kind} ${props.direction === "in" ? "←" : "→"} ${peer?.label ?? targetId}`}</span>
            {peer && <span className="kind-dot" style={{ background: NODE_KIND_META[peer.kind].color }} />}
          </button>
        );
      })}
    </div>
  );
}

function EvidenceTab({ evidence, onOpenFile }: { evidence: GraphEvidence[]; onOpenFile: (file: string, startLine?: number, endLine?: number) => void }) {
  if (evidence.length === 0) return <p className="muted-path">No evidence citations attached.</p>;
  return (
    <ul className="evidence-list">
      {evidence.map((ev, idx) => (
        <li key={idx} className="evidence-item">
          <div className="panel-card-header"><strong>{ev.provider}</strong><span className="status-pill">{ev.kind}</span></div>
          <span>{ev.description}</span>
          {ev.file && (
            <button type="button" className="link-btn" aria-label={`Open ${ev.file}`} onClick={() => onOpenFile(ev.file!, ev.startLine, ev.endLine)}>
              <FileCode2 size={12} />
              <span className="mono">{ev.file}{ev.startLine ? `:${ev.startLine}` : ""}</span>
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function MetadataTab({ node, edge, graph }: { node: GraphNode | null; edge: GraphEdge | null; graph: FeatureGraph | null }) {
  const itemMeta = Object.entries(node?.metadata ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v)] as const);
  const itemRows: [string, string][] = [
    ["id", node?.id ?? edge?.id ?? "—"],
    ["kind", node?.kind ?? edge?.kind ?? "—"],
    ...(node ? [["label", node.label] as [string, string]] : [["confidence", edge?.confidence ?? "—"] as [string, string]]),
    ...itemMeta.map(([k, v]) => [k, v] as [string, string]),
  ];
  const ctxRows: [string, string][] = graph ? [["repository", graph.repository], ["revision", graph.revision], ["generatedAt", graph.generatedAt], ["providers", graph.providers.join(", ") || "—"]] : [];
  return (
    <div className="rel-groups">
      <section className="panel-card">
        <h3>{node ? "Node Metadata" : "Edge Metadata"}</h3>
        {itemRows.map(([k, v]) => <div key={k} className="metadata-row"><span className="muted-path">{k}</span><code className="mono">{v}</code></div>)}
      </section>
      {ctxRows.length > 0 && (
        <section className="panel-card">
          <h3>Graph Context</h3>
          {ctxRows.map(([k, v]) => <div key={k} className="metadata-row"><span className="muted-path">{k}</span><code className="mono">{v}</code></div>)}
        </section>
      )}
    </div>
  );
}

function InspectorBody(props: { tab: InspectorTab; propsRef: InspectorDrawerProps; nodeMap: Map<string, GraphNode>; onSwitchToSource: () => void }) {
  const { tab, propsRef, nodeMap } = props;
  const node = propsRef.selectedNode;
  const incoming = node ? (propsRef.graph?.edges.filter((e) => e.target === node.id) ?? []) : [];
  const outgoing = node ? (propsRef.graph?.edges.filter((e) => e.source === node.id) ?? []) : [];
  const evidence = node ? node.evidence : (propsRef.selectedEdge?.evidence ?? []);
  const sameFile = Boolean(node?.file && propsRef.source?.file === node.file);
  return (
    <div className="inspector-body">
      {tab === "source" && (
        <SourceTab
          source={propsRef.source} error={propsRef.sourceError}
          {...(sameFile && node?.startLine ? { highlightStart: node.startLine } : {})}
          {...(sameFile && node?.endLine ? { highlightEnd: node.endLine } : {})}
        />
      )}
      {tab === "relationships" && (
        <div className="rel-groups">
          <RelationshipList title="Incoming" emptyText="No incoming callers." edges={incoming} nodeMap={nodeMap} direction="in" onSelect={propsRef.onSelectNodeId} />
          <RelationshipList title="Outgoing" emptyText="No outgoing dependencies." edges={outgoing} nodeMap={nodeMap} direction="out" onSelect={propsRef.onSelectNodeId} />
        </div>
      )}
      {tab === "evidence" && (
        <EvidenceTab evidence={evidence} onOpenFile={(f, s, e) => { propsRef.onOpenEvidenceFile(f, s, e); props.onSwitchToSource(); }} />
      )}
      {tab === "metadata" && <MetadataTab node={node} edge={propsRef.selectedEdge} graph={propsRef.graph} />}
    </div>
  );
}

/** Right-side inspector drawer showing Workbench Overview or Source/Relationships/Evidence/Metadata details. */
export function InspectorDrawer(props: InspectorDrawerProps) {
  const [tab, setTab] = useState<InspectorTab>("source");
  if (!props.selectedNode && !props.selectedEdge) {
    return <InspectorOverview graph={props.graph} cycles={props.cycles ?? []} onSelectNodeId={props.onSelectNodeId} onClose={props.onClose} />;
  }
  const nodeMap = new Map((props.graph?.nodes ?? []).map((n) => [n.id, n]));
  return (
    <aside className="inspector" aria-label="Selection inspector">
      <CyclesCard cycles={props.cycles ?? []} nodeMap={nodeMap} onSelectNodeId={props.onSelectNodeId} />
      <InspectorHeader
        node={props.selectedNode} edge={props.selectedEdge} graph={props.graph} nodeMap={nodeMap}
        onSelectNodeId={props.onSelectNodeId} onFocusCallGraph={props.onFocusCallGraph} onFocusImpact={props.onFocusImpact} onClose={props.onClose}
      />
      <div className="tab-strip">
        {(["source", "relationships", "evidence", "metadata"] as const).map((key) => (
          <button key={key} type="button" className={tab === key ? "tab-btn is-active" : "tab-btn"} onClick={() => setTab(key)}>{key}</button>
        ))}
      </div>
      <InspectorBody tab={tab} propsRef={props} nodeMap={nodeMap} onSwitchToSource={() => setTab("source")} />
    </aside>
  );
}
