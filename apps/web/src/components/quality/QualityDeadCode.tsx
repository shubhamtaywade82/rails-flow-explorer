import type { DeadCodeReport } from "@rails-flow-explorer/core-services";
import {
  EmptyState, FileRef, MetricCard, NodeLink, SectionTitle, Tag, nodeLineOrUndefined,
  type NodeIndex, type OpenNode, type OpenSource,
} from "./qualityUi.js";

const KIND_LABELS: Array<[keyof DeadCodeReport["summary"], string]> = [
  ["unusedMethods", "Unused methods"],
  ["unreferencedClasses", "Unreferenced classes"],
  ["orphanedTests", "Orphaned tests"],
  ["unroutedControllers", "Unrouted controllers"],
  ["danglingRoutes", "Dangling routes"],
];

function confidenceTone(confidence: "high" | "medium" | "low"): "error" | "warn" | "neutral" {
  if (confidence === "high") return "error";
  if (confidence === "medium") return "warn";
  return "neutral";
}

function DeadCodeCards({ report }: { report: DeadCodeReport }) {
  return (
    <div className="quality-metric-grid is-compact">
      <MetricCard label="Dead items" value={String(report.deadCount)} tone={report.deadCount > 0 ? "warn" : "ok"} />
      <MetricCard label="Nodes analyzed" value={String(report.totalNodes)} />
      {KIND_LABELS.map(([key, label]) => (
        <MetricCard key={key} label={label} value={String(report.summary[key])} tone={report.summary[key] > 0 ? "warn" : "neutral"} />
      ))}
    </div>
  );
}

function DeadCodeTable({ report, nodeIndex, onOpenSource, onOpenNode }: {
  report: DeadCodeReport; nodeIndex: NodeIndex; onOpenSource: OpenSource; onOpenNode: OpenNode;
}) {
  if (report.items.length === 0) return <EmptyState>No dead code items detected in this graph.</EmptyState>;
  return (
    <div className="quality-table-wrap">
      <table className="quality-table">
        <thead><tr><th>Kind</th><th>Confidence</th><th>Node</th><th>Reason</th><th>Location</th><th>Actions</th></tr></thead>
        <tbody>
          {report.items.map((item, index) => (
            <tr key={`${item.kind}-${item.node.id}-${index}`}>
              <td><Tag>{item.kind.replace(/_/g, " ")}</Tag></td>
              <td><Tag tone={confidenceTone(item.confidence)}>{item.confidence}</Tag></td>
              <td>{item.node.label}</td>
              <td>{item.reason}</td>
              <td>
                {item.node.file
                  ? <FileRef file={item.node.file} {...nodeLineOrUndefined(item.node)} onOpenSource={onOpenSource} />
                  : <span className="muted">unknown</span>}
              </td>
              <td><NodeLink nodeId={item.node.id} nodeIndex={nodeIndex} onOpenNode={onOpenNode} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Dead code counts by kind with evidence-backed item list. */
export function QualityDeadCode(props: {
  report: DeadCodeReport; nodeIndex: NodeIndex; onOpenSource: OpenSource; onOpenNode: OpenNode;
}) {
  return (
    <div className="quality-stack">
      <DeadCodeCards report={props.report} />
      <section className="quality-panel">
        <SectionTitle title="Dead code items" hint={`${props.report.items.length} items`} />
        <DeadCodeTable {...props} />
        <p className="quality-footnote">
          Static graph heuristic: framework entry points and trigger hooks are excluded, but dynamic calls and metaprogramming may be invisible. Verify before removing code.
        </p>
      </section>
    </div>
  );
}
