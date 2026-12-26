import type { ComplexityReport } from "@rails-flow-explorer/core-services";
import {
  EmptyState, FileRef, MetricCard, SectionTitle, UnavailableNotice, formatNumber, type OpenSource,
} from "./qualityUi.js";

function ComplexSummary({ report }: { report: ComplexityReport }) {
  const ok = report.status === "ok";
  return (
    <div className="quality-metric-grid is-compact">
      <MetricCard label="Files scanned" value={ok ? String(report.filesScanned) : "—"} />
      <MetricCard label="Methods" value={ok ? String(report.totalMethods) : "—"} />
      <MetricCard label="Violations" value={String(report.totalViolations)} tone={report.totalViolations > 0 ? "warn" : "ok"} />
      <MetricCard label="Avg cyclomatic" value={ok ? formatNumber(report.summary.avgCyclomatic) : "—"} />
      <MetricCard label="Max cyclomatic" value={ok ? String(report.summary.maxCyclomatic) : "—"} />
      <MetricCard label="Avg lines" value={ok ? formatNumber(report.summary.avgLines) : "—"} />
      <MetricCard label="Max lines" value={ok ? String(report.summary.maxLines) : "—"} />
    </div>
  );
}

function ViolationsTable({ report, onOpenSource }: { report: ComplexityReport; onOpenSource: OpenSource }) {
  if (report.violations.length === 0) return <EmptyState>No complexity threshold violations.</EmptyState>;
  return (
    <div className="quality-table-wrap">
      <table className="quality-table">
        <thead><tr><th>Metric</th><th>Class / method</th><th>Value</th><th>Threshold</th><th>Location</th><th>Message</th></tr></thead>
        <tbody>
          {report.violations.map((violation, index) => (
            <tr key={`${violation.file}-${violation.line ?? index}-${violation.metric}-${index}`}>
              <td><code className="mono">{violation.metric}</code></td>
              <td>{violation.className}{violation.methodName !== "<class>" ? `#${violation.methodName}` : ""}</td>
              <td className="mono">{formatNumber(violation.value)}</td>
              <td className="mono">{formatNumber(violation.threshold)}</td>
              <td><FileRef file={violation.file} {...(violation.line !== undefined ? { line: violation.line } : {})} onOpenSource={onOpenSource} /></td>
              <td>{violation.message}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HotspotCyclomatic({ value, max }: { value: number; max: number }) {
  const width = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className="quality-inline-bar">
      <span className="mono">{value}</span>
      <span className="quality-mini-track" aria-hidden="true"><span className="quality-bar-fill is-accent" style={{ width: `${width}%` }} /></span>
    </div>
  );
}

function HotspotsTable({ report, onOpenSource }: { report: ComplexityReport; onOpenSource: OpenSource }) {
  if (report.hotspots.length === 0) return <EmptyState>No method complexity hotspots were recorded.</EmptyState>;
  const maxCyclomatic = Math.max(1, ...report.hotspots.map((hotspot) => hotspot.metrics.cyclomatic));
  return (
    <div className="quality-table-wrap is-tall">
      <table className="quality-table">
        <thead><tr><th>#</th><th>Class / method</th><th>Location</th><th>Cyclomatic</th><th>Lines</th><th>Params</th><th>Nesting</th></tr></thead>
        <tbody>
          {report.hotspots.map((hotspot, index) => (
            <tr key={`${hotspot.file}-${hotspot.className}-${hotspot.methodName}-${index}`}>
              <td className="mono muted">{index + 1}</td>
              <td>{hotspot.className}#{hotspot.methodName}</td>
              <td>
                <FileRef
                  file={hotspot.file}
                  {...(hotspot.metrics.startLine !== undefined ? { line: hotspot.metrics.startLine } : {})}
                  onOpenSource={onOpenSource}
                />
              </td>
              <td><HotspotCyclomatic value={hotspot.metrics.cyclomatic} max={maxCyclomatic} /></td>
              <td className="mono">{hotspot.metrics.lines}</td>
              <td className="mono">{hotspot.metrics.parameters}</td>
              <td className="mono">{hotspot.metrics.nesting}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Complexity summary cards, threshold violations, and method hotspots. */
export function QualityComplexity({ report, onOpenSource }: { report: ComplexityReport; onOpenSource: OpenSource }) {
  return (
    <div className="quality-stack">
      <UnavailableNotice status={report.status} {...(report.reason ? { reason: report.reason } : {})} />
      <ComplexSummary report={report} />
      <section className="quality-panel">
        <SectionTitle title="Threshold violations" hint={`${report.violations.length} violations`} />
        <ViolationsTable report={report} onOpenSource={onOpenSource} />
      </section>
      <section className="quality-panel">
        <SectionTitle title="Complexity hotspots" hint={`${report.hotspots.length} methods`} />
        <HotspotsTable report={report} onOpenSource={onOpenSource} />
        <p className="quality-footnote">Prism AST metrics for Ruby methods and classes; thresholds come from .rfe.yml or analyzer defaults.</p>
      </section>
    </div>
  );
}
