import type { SequenceStep } from "@rails-flow-explorer/graph-core";

interface SequencePanelProps {
  steps: SequenceStep[];
  onFocusNode: (nodeId: string) => void;
}

export function SequencePanel({ steps, onFocusNode }: SequencePanelProps) {
  if (steps.length === 0) {
    return <div className="empty-state">No sequence steps found for the current query.</div>;
  }

  return (
    <div className="sequence-shell">
      <ol className="sequence-list">
        {steps.map((step) => (
          <li key={`${step.order}-${step.edgeId}`} className="sequence-step">
            <span className="step-index">{step.order}</span>
            <div className="step-body">
              <div className="step-actors">
                <button type="button" className="link-btn" onClick={() => onFocusNode(step.fromNodeId)}>
                  {step.fromLabel}
                </button>
                <span className="edge-tag">{step.edgeKind}</span>
                <button type="button" className="link-btn" onClick={() => onFocusNode(step.toNodeId)}>
                  {step.toLabel}
                </button>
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
