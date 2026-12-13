import { useState } from "react";
import type { GraphNode, SequenceStep } from "@rails-flow-explorer/graph-core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { NODE_KIND_META } from "../layout/dagreLayout.js";

interface SequencePanelProps {
  steps: SequenceStep[];
  nodes?: GraphNode[];
  onFocusNode: (nodeId: string) => void;
}

function SequenceToolbar(props: {
  total: number;
  activeIdx: number;
  onPrev: () => void;
  onNext: () => void;
}) {
  const currentLabel = props.activeIdx >= 0 ? `Step ${props.activeIdx + 1} of ${props.total}` : `${props.total} steps`;
  return (
    <div className="sequence-toolbar">
      <div className="topbar-group">
        <strong>Inferred Flow</strong>
        <span className="status-pill">{currentLabel}</span>
        <span className="edge-tag">static inferred</span>
      </div>
      <div className="topbar-group">
        <button type="button" className="btn-secondary" aria-label="Previous step" disabled={props.activeIdx <= 0} onClick={props.onPrev}>
          <ChevronLeft size={14} />
          <span>Prev</span>
        </button>
        <button type="button" className="btn-secondary" aria-label="Next step" disabled={props.activeIdx >= props.total - 1} onClick={props.onNext}>
          <span>Next</span>
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

function ActorButton({ nodeId, label, node, onClick }: { nodeId: string; label: string; node?: GraphNode; onClick: (id: string) => void }) {
  const color = node ? NODE_KIND_META[node.kind].color : "#94a3b8";
  return (
    <button type="button" className="link-btn" onClick={() => onClick(nodeId)}>
      <span className="kind-dot" style={{ background: color }} />
      <span>{label}</span>
    </button>
  );
}

function ActorSummaryBar({ steps, nodeMap, onFocusNode }: {
  steps: SequenceStep[];
  nodeMap: Map<string, GraphNode>;
  onFocusNode: (id: string) => void;
}) {
  const seen = new Map<string, string>();
  for (const s of steps) {
    if (!seen.has(s.fromNodeId)) seen.set(s.fromNodeId, s.fromLabel);
    if (!seen.has(s.toNodeId)) seen.set(s.toNodeId, s.toLabel);
  }
  return (
    <div className="sequence-actors-bar" aria-label="Sequence actors">
      {[...seen.entries()].map(([id, label]) => (
        <ActorButton key={id} nodeId={id} label={label} {...(nodeMap.get(id) ? { node: nodeMap.get(id)! } : {})} onClick={onFocusNode} />
      ))}
    </div>
  );
}

/** Interactive timeline of ordered execution interactions across Rails layers. */
export function SequencePanel({ steps, nodes = [], onFocusNode }: SequencePanelProps) {
  // The cursor remembers which steps array it was set against: a new array (new graph payload)
  // reads as -1 during render. No effect is involved, so a mount-time reset can never run after a click.
  const [cursor, setCursor] = useState<{ steps: SequenceStep[]; idx: number }>({ steps, idx: -1 });
  const activeIdx = cursor.steps === steps ? cursor.idx : -1;
  const setActiveIdx = (idx: number) => setCursor({ steps, idx });
  if (steps.length === 0) return <div className="empty-state">No sequence steps found for the current query.</div>;
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const goToStep = (idx: number) => { const step = steps[idx]; if (!step) return; setActiveIdx(idx); onFocusNode(step.toNodeId); };
  return (
    <div className="sequence-shell">
      <SequenceToolbar total={steps.length} activeIdx={activeIdx} onPrev={() => goToStep(activeIdx - 1)} onNext={() => goToStep(activeIdx + 1)} />
      <ActorSummaryBar steps={steps} nodeMap={nodeMap} onFocusNode={onFocusNode} />
      <ol className="sequence-list">
        {steps.map((step, idx) => (
          <li key={`${step.order}-${step.edgeId}`} className={activeIdx === idx ? "sequence-step is-active" : "sequence-step"}>
            <span className="step-index">{step.order}</span>
            <div className="step-body">
              <div className="step-actors">
                <ActorButton nodeId={step.fromNodeId} label={step.fromLabel} {...(nodeMap.get(step.fromNodeId) ? { node: nodeMap.get(step.fromNodeId)! } : {})} onClick={onFocusNode} />
                <span className="edge-tag">{step.edgeKind}</span>
                <ActorButton nodeId={step.toNodeId} label={step.toLabel} {...(nodeMap.get(step.toNodeId) ? { node: nodeMap.get(step.toNodeId)! } : {})} onClick={onFocusNode} />
                <span className={`conf-badge conf-${step.confidence}`}>{step.confidence}</span>
              </div>
              <p className="step-desc">{step.description}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
