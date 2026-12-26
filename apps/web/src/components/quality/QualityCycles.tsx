import type { CycleReport } from "@rails-flow-explorer/core-services";
import type { GraphNode } from "@rails-flow-explorer/graph-core";
import { ArrowRight } from "lucide-react";
import {
  EmptyState, FileRef, MetricCard, SectionTitle, Tag, nodeLineOrUndefined,
  type OpenNode, type OpenSource,
} from "./qualityUi.js";

function CycleSummary({ report }: { report: CycleReport }) {
  return (
    <div className="quality-metric-grid is-compact">
      <MetricCard label="Cycles" value={String(report.cycleCount)} tone={report.cycleCount > 0 ? "danger" : "ok"} />
      <MetricCard label="Nodes in cycles" value={String(report.summary.nodesInCycles)} tone={report.summary.nodesInCycles > 0 ? "warn" : "ok"} />
      <MetricCard label="Largest cycle" value={String(report.summary.largestCycleSize)} />
      <MetricCard label="Nodes analyzed" value={String(report.totalNodes)} />
      <MetricCard label="Edges analyzed" value={String(report.totalEdges)} />
    </div>
  );
}

function CycleCard({ index, nodes, path, onOpenNode, onOpenSource }: {
  index: number; nodes: GraphNode[]; path: string[]; onOpenNode: OpenNode; onOpenSource: OpenSource;
}) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return (
    <article className="quality-cycle-card">
      <div className="quality-card-head">
        <strong>Cycle {index + 1}</strong>
        <Tag tone="error">{path.length ? `${path.length - 1} hops` : `${nodes.length} nodes`}</Tag>
      </div>
      <div className="quality-cycle-path" aria-label={`Cycle ${index + 1} path`}>
        {path.map((id, position) => (
          <span key={`${id}-${position}`} className="quality-cycle-step">
            <button type="button" className="chip-btn quality-cycle-node" title={`Open ${byId.get(id)?.label ?? id} in graph`} onClick={() => onOpenNode(id)}>
              {byId.get(id)?.label ?? id}
            </button>
            {position < path.length - 1 && <ArrowRight size={12} aria-hidden="true" />}
          </span>
        ))}
      </div>
      <div className="quality-cycle-files">
        {nodes.map((node) => node.file ? (
          <FileRef key={node.id} file={node.file} {...nodeLineOrUndefined(node)} onOpenSource={onOpenSource} />
        ) : null)}
      </div>
    </article>
  );
}

/** Circular dependency cards with traversable, clickable cycle paths. */
export function QualityCycles({ report, onOpenNode, onOpenSource }: {
  report: CycleReport; onOpenNode: OpenNode; onOpenSource: OpenSource;
}) {
  return (
    <div className="quality-stack">
      <CycleSummary report={report} />
      <section className="quality-panel">
        <SectionTitle title="Dependency cycles" hint={`${report.cycles.length} cycles`} />
        {report.cycles.length === 0 ? (
          <EmptyState>No circular dependencies detected in the analyzed graph.</EmptyState>
        ) : (
          <div className="quality-cycle-list">
            {report.cycles.map((cycle, index) => (
              <CycleCard
                key={`${cycle.path[0] ?? index}-${index}`} index={index} nodes={cycle.nodes}
                {...(cycle.path.length > 0 ? { path: cycle.path } : { path: cycle.nodes.map((n) => n.id) })}
                onOpenNode={onOpenNode} onOpenSource={onOpenSource}
              />
            ))}
          </div>
        )}
        <p className="quality-footnote">Cycles are strongly connected components in the analyzed graph; each path is one representative loop.</p>
      </section>
    </div>
  );
}
