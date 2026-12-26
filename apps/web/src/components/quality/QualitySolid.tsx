import type { SolidReport } from "@rails-flow-explorer/core-services";
import {
  EmptyState, FileRef, MetricCard, NodeLink, SectionTitle, SeverityBadge, Tag, formatNumber, nodeLineOrUndefined,
  type NodeIndex, type OpenNode, type OpenSource,
} from "./qualityUi.js";

const PRINCIPLE_NAMES: Record<string, string> = {
  S: "SRP — single responsibility",
  D: "DIP — dependency inversion",
};

function SolidCards({ report }: { report: SolidReport }) {
  const srp = report.violations.filter((violation) => violation.principle === "S").length;
  const dip = report.violations.filter((violation) => violation.principle === "D").length;
  return (
    <div className="quality-metric-grid is-compact">
      <MetricCard label="Classes analyzed" value={String(report.totalClasses)} />
      <MetricCard label="Violations" value={String(report.violationCount)} tone={report.violationCount > 0 ? "warn" : "ok"} />
      <MetricCard label="SRP violations" value={String(srp)} tone={srp > 0 ? "warn" : "ok"} />
      <MetricCard label="DIP violations" value={String(dip)} tone={dip > 0 ? "warn" : "ok"} />
      <MetricCard label="Avg responsibilities" value={formatNumber(report.summary.avgResponsibilities)} />
      <MetricCard label="Max responsibilities" value={String(report.summary.maxResponsibilities)} />
      <MetricCard label="Multi-responsibility" value={String(report.summary.classesWithMultipleResponsibilities)} />
    </div>
  );
}

function PrinciplesNote({ report }: { report: SolidReport }) {
  return (
    <div className="quality-note">
      <div>
        <strong>Implemented principles:</strong>{" "}
        {report.implementedPrinciples.map((principle) => (
          <Tag key={principle} tone="accent">{principle} · {PRINCIPLE_NAMES[principle] ?? principle}</Tag>
        ))}
      </div>
      <p>OCP, LSP, and ISP are not inferred from the graph yet, so this audit does not claim to cover them.</p>
    </div>
  );
}

function ViolationRow({ violation, nodeIndex, onOpenSource, onOpenNode }: {
  violation: SolidReport["violations"][number]; nodeIndex: NodeIndex; onOpenSource: OpenSource; onOpenNode: OpenNode;
}) {
  return (
    <tr>
      <td><Tag tone={violation.severity === "error" ? "error" : "warn"}>{violation.principle}</Tag></td>
      <td><SeverityBadge severity={violation.severity} /></td>
      <td>
        <div className="quality-entity-cell">
          <strong>{violation.node.label}</strong>
          {violation.node.file && <FileRef file={violation.node.file} {...nodeLineOrUndefined(violation.node)} onOpenSource={onOpenSource} />}
        </div>
      </td>
      <td>{violation.reason}</td>
      <td>
        {violation.responsibilityCount > 0 ? (
          <div className="quality-entity-cell">
            <span className="mono">{violation.responsibilityCount} clusters</span>
            {violation.responsibilities.length > 0 && (
              <div className="quality-tag-row">
                {violation.responsibilities.map((responsibility) => <Tag key={responsibility}>{responsibility}</Tag>)}
              </div>
            )}
          </div>
        ) : <span className="muted">Concrete dependencies</span>}
      </td>
      <td><NodeLink nodeId={violation.node.id} nodeIndex={nodeIndex} onOpenNode={onOpenNode} /></td>
    </tr>
  );
}

/** SOLID audit summary and per-class violation evidence. */
export function QualitySolid({ report, nodeIndex, onOpenSource, onOpenNode }: {
  report: SolidReport; nodeIndex: NodeIndex; onOpenSource: OpenSource; onOpenNode: OpenNode;
}) {
  return (
    <div className="quality-stack">
      <SolidCards report={report} />
      <PrinciplesNote report={report} />
      <section className="quality-panel">
        <SectionTitle title="SOLID violations" hint={`${report.violations.length} findings`} />
        {report.violations.length === 0 ? (
          <EmptyState>No SRP or DIP violations detected in the analyzed graph.</EmptyState>
        ) : (
          <div className="quality-table-wrap">
            <table className="quality-table">
              <thead><tr><th>Principle</th><th>Severity</th><th>Class / node</th><th>Reason</th><th>Responsibilities</th><th>Actions</th></tr></thead>
              <tbody>
                {report.violations.map((violation, index) => (
                  <ViolationRow
                    key={`${violation.principle}-${violation.node.id}-${index}`} violation={violation}
                    nodeIndex={nodeIndex} onOpenSource={onOpenSource} onOpenNode={onOpenNode}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
