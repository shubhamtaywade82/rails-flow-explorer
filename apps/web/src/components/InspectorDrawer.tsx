import { useState } from "react";
import type { FeatureGraph, GraphEdge, GraphEvidence, GraphNode } from "@rails-flow-explorer/graph-core";
import type { SourcePayload } from "../api/client.js";

interface InspectorDrawerProps {
  graph: FeatureGraph | null;
  selectedNode: GraphNode | null;
  selectedEdge: GraphEdge | null;
  source: SourcePayload | null;
  sourceError: string | null;
  onSelectNodeId: (nodeId: string) => void;
  onFocusImpact: (nodeId: string) => void;
}

type InspectorTab = "source" | "relationships" | "evidence";

function InspectorHeader(props: {
  node: GraphNode | null;
  edge: GraphEdge | null;
  onFocusImpact: (id: string) => void;
}) {
  const { node, edge, onFocusImpact } = props;
  return (
    <div className="inspector-header">
      <span className="rails-node-kind">{node ? node.kind : edge?.kind}</span>
      <h2>{node ? node.label : `${edge?.source} → ${edge?.target}`}</h2>
      {node?.file && <p className="muted-path">{node.file}</p>}
      {node && (
        <button type="button" className="btn-secondary" onClick={() => onFocusImpact(node.id)}>
          Analyze Impact
        </button>
      )}
    </div>
  );
}

function EvidenceTab({ evidence }: { evidence: GraphEvidence[] }) {
  return (
    <ul className="evidence-list">
      {evidence.map((ev, idx) => (
        <li key={idx} className="evidence-item">
          <strong>{ev.provider} · {ev.kind}</strong>
          <p>{ev.description}</p>
          {ev.file && <code>{ev.file}{ev.startLine ? `:${ev.startLine}` : ""}</code>}
        </li>
      ))}
    </ul>
  );
}

function SourceTab({ source, error }: { source: SourcePayload | null; error: string | null }) {
  if (error) return <div className="error-box">{error}</div>;
  if (!source) return <div className="muted-path">No source file attached to this selection.</div>;
  return (
    <pre className="source-view">
      {source.lines.map((line) => (
        <div key={line.number} className="source-line">
          <span className="line-num">{line.number}</span>
          <span>{line.content}</span>
        </div>
      ))}
    </pre>
  );
}

function RelationshipsTab(props: {
  incoming: GraphEdge[];
  outgoing: GraphEdge[];
  onSelect: (id: string) => void;
}) {
  return (
    <div className="rel-groups">
      <div>
        <h4>Incoming ({props.incoming.length})</h4>
        {props.incoming.map((e) => (
          <button key={e.id} type="button" className="rel-btn" onClick={() => props.onSelect(e.source)}>
            {e.kind} ← {e.source}
          </button>
        ))}
      </div>
      <div>
        <h4>Outgoing ({props.outgoing.length})</h4>
        {props.outgoing.map((e) => (
          <button key={e.id} type="button" className="rel-btn" onClick={() => props.onSelect(e.target)}>
            {e.kind} → {e.target}
          </button>
        ))}
      </div>
    </div>
  );
}

export function InspectorDrawer(props: InspectorDrawerProps) {
  const [tab, setTab] = useState<InspectorTab>("source");
  if (!props.selectedNode && !props.selectedEdge) {
    return (
      <aside className="inspector">
        <div className="empty-state">Select a node or edge to inspect source, callers, and evidence.</div>
      </aside>
    );
  }
  const node = props.selectedNode;
  const edge = props.selectedEdge;
  const incoming = node ? (props.graph?.edges.filter((e) => e.target === node.id) ?? []) : [];
  const outgoing = node ? (props.graph?.edges.filter((e) => e.source === node.id) ?? []) : [];
  const evidence = node ? node.evidence : (edge?.evidence ?? []);
  return (
    <aside className="inspector">
      <InspectorHeader node={node} edge={edge} onFocusImpact={props.onFocusImpact} />
      <div className="tab-strip">
        {(["source", "relationships", "evidence"] as const).map((key) => (
          <button key={key} type="button" className={tab === key ? "tab-btn is-active" : "tab-btn"} onClick={() => setTab(key)}>
            {key}
          </button>
        ))}
      </div>
      <div className="inspector-body">
        {tab === "source" && <SourceTab source={props.source} error={props.sourceError} />}
        {tab === "relationships" && <RelationshipsTab incoming={incoming} outgoing={outgoing} onSelect={props.onSelectNodeId} />}
        {tab === "evidence" && <EvidenceTab evidence={evidence} />}
      </div>
    </aside>
  );
}
