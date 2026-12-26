import { useState } from "react";
import type { CouplingReport } from "@rails-flow-explorer/core-services";
import {
  EmptyState, FileRef, MetricCard, NodeLink, SectionTitle, Tag, formatNumber, nodeLineOrUndefined,
  type NodeIndex, type OpenNode, type OpenSource,
} from "./qualityUi.js";

type CouplingRow = CouplingReport["nodes"][number];
type SortKey = "afferent" | "efferent" | "instability" | "node";
type SortDirection = "asc" | "desc";

const SORT_COLUMNS: Array<{ key: SortKey; label: string }> = [
  { key: "node", label: "Node" },
  { key: "afferent", label: "Afferent (Ca)" },
  { key: "efferent", label: "Efferent (Ce)" },
  { key: "instability", label: "Instability" },
];

function sortValue(row: CouplingRow, key: SortKey): number | string {
  if (key === "node") return row.node.label.toLowerCase();
  return row.metrics[key];
}

function compareRows(a: CouplingRow, b: CouplingRow, key: SortKey, direction: SortDirection): number {
  const left = sortValue(a, key);
  const right = sortValue(b, key);
  const result = typeof left === "string" ? left.localeCompare(String(right)) : left - Number(right);
  return direction === "asc" ? result : -result;
}

function SortableHeader(props: {
  column: { key: SortKey; label: string }; sortKey: SortKey; direction: SortDirection;
  onSort: (key: SortKey) => void;
}) {
  const active = props.sortKey === props.column.key;
  const indicator = active ? (props.direction === "asc" ? " ↑" : " ↓") : "";
  return (
    <th aria-sort={active ? (props.direction === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className="quality-sort-btn" onClick={() => props.onSort(props.column.key)}>
        {props.column.label}{indicator}
      </button>
    </th>
  );
}

function CouplingCards({ report, gateCount }: { report: CouplingReport; gateCount: number }) {
  return (
    <div className="quality-metric-grid is-compact">
      <MetricCard label="Nodes analyzed" value={String(report.summary.totalNodes)} />
      <MetricCard label="High coupling findings" value={String(gateCount)} tone={gateCount > 0 ? "warn" : "ok"} />
      <MetricCard label="Avg instability" value={formatNumber(report.summary.avgInstability)} />
      <MetricCard label="Abstractness" value={`${Math.round(report.summary.abstractness * 100)}%`} />
    </div>
  );
}

function MostCoupled({ report, nodeIndex, onOpenNode }: {
  report: CouplingReport; nodeIndex: NodeIndex; onOpenNode: OpenNode;
}) {
  if (report.summary.mostCoupled.length === 0) return null;
  return (
    <section className="quality-panel">
      <SectionTitle title="Most coupled nodes" hint="ranked by incoming + outgoing dependencies" />
      <div className="quality-coupled-grid">
        {report.summary.mostCoupled.map((entry) => (
          <div key={entry.id} className="quality-coupled-card">
            <div className="quality-coupled-head">
              <strong>{entry.label}</strong>
              <NodeLink nodeId={entry.id} nodeIndex={nodeIndex} onOpenNode={onOpenNode} />
            </div>
            <div className="quality-coupled-metrics">
              <Tag>Ca {entry.afferent}</Tag>
              <Tag>Ce {entry.efferent}</Tag>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function InstabilityMeter({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
  const tone = value >= 0.7 ? "is-danger" : value >= 0.4 ? "is-warn" : "is-accent";
  return (
    <div className="quality-inline-bar">
      <span className="mono">{value.toFixed(2)}</span>
      <span className="quality-mini-track" aria-hidden="true"><span className={`quality-bar-fill ${tone}`} style={{ width: `${pct}%` }} /></span>
    </div>
  );
}

function CouplingNodeRow({ row, nodeIndex, onOpenSource, onOpenNode }: {
  row: CouplingRow; nodeIndex: NodeIndex; onOpenSource: OpenSource; onOpenNode: OpenNode;
}) {
  const { node, metrics } = row;
  return (
    <tr>
      <td>
        <div className="quality-entity-cell">
          <strong>{node.label}</strong>
          {node.file && <FileRef file={node.file} {...nodeLineOrUndefined(node)} onOpenSource={onOpenSource} />}
        </div>
      </td>
      <td><Tag>{node.kind}</Tag></td>
      <td className="mono">{metrics.afferent}</td>
      <td className="mono">{metrics.efferent}</td>
      <td><InstabilityMeter value={metrics.instability} /></td>
      <td>{metrics.abstract ? <Tag tone="ok">abstract</Tag> : <span className="muted">—</span>}</td>
      <td><NodeLink nodeId={node.id} nodeIndex={nodeIndex} onOpenNode={onOpenNode} /></td>
    </tr>
  );
}

function useCouplingSort() {
  const [sortKey, setSortKey] = useState<SortKey>("afferent");
  const [direction, setDirection] = useState<SortDirection>("desc");
  const toggleSort = (key: SortKey) => {
    if (key === sortKey) setDirection((current) => (current === "asc" ? "desc" : "asc"));
    else { setSortKey(key); setDirection(key === "node" ? "asc" : "desc"); }
  };
  return { sortKey, direction, toggleSort };
}

function CouplingTable({ report, nodeIndex, onOpenSource, onOpenNode }: {
  report: CouplingReport; nodeIndex: NodeIndex; onOpenSource: OpenSource; onOpenNode: OpenNode;
}) {
  const { sortKey, direction, toggleSort } = useCouplingSort();
  const rows = [...report.nodes].sort((a, b) =>
    compareRows(a, b, sortKey, direction) || a.node.label.localeCompare(b.node.label));
  if (rows.length === 0) return <EmptyState>No graph nodes were available for coupling analysis.</EmptyState>;
  return (
    <div className="quality-table-wrap is-tall">
      <table className="quality-table">
        <thead>
          <tr>
            <SortableHeader column={SORT_COLUMNS[0]!} sortKey={sortKey} direction={direction} onSort={toggleSort} />
            <th>Kind</th>
            {SORT_COLUMNS.slice(1).map((column) => (
              <SortableHeader key={column.key} column={column} sortKey={sortKey} direction={direction} onSort={toggleSort} />
            ))}
            <th>Abstract</th><th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <CouplingNodeRow
              key={row.node.id} row={row} nodeIndex={nodeIndex}
              onOpenSource={onOpenSource} onOpenNode={onOpenNode}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Afferent/efferent coupling, instability, abstractness, and per-node metrics. */
export function QualityCoupling({ report, gateCount, nodeIndex, onOpenSource, onOpenNode }: {
  report: CouplingReport; gateCount: number; nodeIndex: NodeIndex; onOpenSource: OpenSource; onOpenNode: OpenNode;
}) {
  return (
    <div className="quality-stack">
      <CouplingCards report={report} gateCount={gateCount} />
      <MostCoupled report={report} nodeIndex={nodeIndex} onOpenNode={onOpenNode} />
      <section className="quality-panel">
        <SectionTitle title="Node coupling metrics" hint={`${report.nodes.length} nodes`} />
        <CouplingTable report={report} nodeIndex={nodeIndex} onOpenSource={onOpenSource} onOpenNode={onOpenNode} />
      </section>
    </div>
  );
}
