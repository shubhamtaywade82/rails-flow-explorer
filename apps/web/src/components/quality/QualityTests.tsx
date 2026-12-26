import type { TestQualityReport } from "@rails-flow-explorer/core-services";
import {
  EmptyState, FileRef, MetricCard, SectionTitle, Tag, UnavailableNotice, formatNumber, formatPercent,
  type OpenSource,
} from "./qualityUi.js";

function TestCards({ report }: { report: TestQualityReport }) {
  return (
    <div className="quality-metric-grid is-compact">
      <MetricCard label="Test files" value={String(report.totalTestFiles)} />
      <MetricCard label="Source files" value={String(report.totalSourceFiles)} />
      <MetricCard label="Test / code ratio" value={formatNumber(report.testToCodeRatio)} />
      <MetricCard label="Coverage" value={formatPercent(report.coverage.ratio)} tone={report.coverage.ratio < 0.5 ? "warn" : "ok"} />
      <MetricCard label="Total tests" value={String(report.summary.totalTests)} />
      <MetricCard label="Assertions" value={String(report.summary.totalAssertions)} />
      <MetricCard label="Mocks" value={String(report.summary.totalMocks)} />
      <MetricCard label="Avg assertion density" value={formatNumber(report.summary.avgAssertionDensity)} />
      <MetricCard label="Smells" value={String(report.summary.smellCount)} tone={report.summary.smellCount > 0 ? "warn" : "ok"} />
      <MetricCard label="Files with smells" value={String(report.summary.testsWithSmells)} />
      <MetricCard label="Untested sources" value={String(report.summary.untestedCount)} tone={report.summary.untestedCount > 0 ? "warn" : "ok"} />
    </div>
  );
}

function CoveragePanel({ report, onOpenSource }: { report: TestQualityReport; onOpenSource: OpenSource }) {
  const pct = Math.max(0, Math.min(100, Math.round(report.coverage.ratio * 100)));
  return (
    <section className="quality-panel">
      <SectionTitle title="Test coverage" hint={`${report.coverage.tested.length} tested · ${report.coverage.untested.length} untested`} />
      <div className="quality-progress" role="img" aria-label={`Coverage ${pct}%`}>
        <span className="quality-progress-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="quality-coverage-columns">
        <div>
          <h4 className="quality-subtitle">Tested ({report.coverage.tested.length})</h4>
          {report.coverage.tested.length === 0 ? <p className="muted">No tested graph nodes recorded.</p> : (
            <ul className="quality-file-list is-scroll">
              {report.coverage.tested.map((file) => <li key={file}><FileRef file={file} onOpenSource={onOpenSource} /></li>)}
            </ul>
          )}
        </div>
        <div>
          <h4 className="quality-subtitle">Untested ({report.untestedSources.length})</h4>
          {report.untestedSources.length === 0 ? <p className="muted">No untested sources recorded.</p> : (
            <ul className="quality-file-list is-scroll">
              {report.untestedSources.map((file) => <li key={file}><FileRef file={file} onOpenSource={onOpenSource} /></li>)}
            </ul>
          )}
        </div>
      </div>
      <p className="quality-footnote">Graph coverage uses tested_by edges, not line coverage. Smells are heuristic signals from test source tokens; confirm against the test intent.</p>
    </section>
  );
}

function SmellsTable({ report, onOpenSource }: { report: TestQualityReport; onOpenSource: OpenSource }) {
  if (report.smells.length === 0) return <EmptyState>No test smells detected.</EmptyState>;
  return (
    <div className="quality-table-wrap">
      <table className="quality-table">
        <thead><tr><th>Test file</th><th>Smell</th><th>Message</th><th>Suggestion</th></tr></thead>
        <tbody>
          {report.smells.map((smell, index) => (
            <tr key={`${smell.testFile}-${smell.smell}-${index}`}>
              <td><FileRef file={smell.testFile} onOpenSource={onOpenSource} /></td>
              <td><Tag tone="warn">{smell.smell.replace(/_/g, " ")}</Tag></td>
              <td>{smell.message}</td>
              <td>{smell.suggestion}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MetricsTable({ report, onOpenSource }: { report: TestQualityReport; onOpenSource: OpenSource }) {
  if (report.metrics.length === 0) return <EmptyState>No test files were scanned.</EmptyState>;
  return (
    <div className="quality-table-wrap is-tall">
      <table className="quality-table">
        <thead>
          <tr><th>Test file</th><th>Tests</th><th>Assertions</th><th>Density</th><th>Mocks</th><th>Setup</th><th>Teardown</th><th>Smells</th></tr>
        </thead>
        <tbody>
          {report.metrics.map((metric) => (
            <tr key={metric.testFile}>
              <td><FileRef file={metric.testFile} onOpenSource={onOpenSource} /></td>
              <td className="mono">{metric.testMethodCount}</td>
              <td className="mono">{metric.assertionCount}</td>
              <td className="mono">{formatNumber(metric.assertionDensity)}</td>
              <td className="mono">{metric.mockCount}</td>
              <td>{metric.hasSetup ? "yes" : "—"}</td>
              <td>{metric.hasTeardown ? "yes" : "—"}</td>
              <td>
                {metric.smells.length === 0 ? <span className="muted">none</span> : (
                  <div className="quality-tag-row">
                    {metric.smells.map((smell) => <Tag key={smell} tone="warn">{smell.replace(/_/g, " ")}</Tag>)}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Test coverage, ratio, smell findings, and per-file test metrics. */
export function QualityTests({ report, onOpenSource }: { report: TestQualityReport; onOpenSource: OpenSource }) {
  return (
    <div className="quality-stack">
      <UnavailableNotice status={report.status} {...(report.reason ? { reason: report.reason } : {})} />
      <TestCards report={report} />
      <CoveragePanel report={report} onOpenSource={onOpenSource} />
      <section className="quality-panel">
        <SectionTitle title="Test smells" hint={`${report.smells.length} findings`} />
        <SmellsTable report={report} onOpenSource={onOpenSource} />
      </section>
      <section className="quality-panel">
        <SectionTitle title="Per-file test metrics" hint={`${report.metrics.length} test files`} />
        <MetricsTable report={report} onOpenSource={onOpenSource} />
      </section>
      {report.suggestions.length > 0 && (
        <section className="quality-panel">
          <SectionTitle title="Suggestions" />
          <ul className="quality-suggestions">
            {report.suggestions.map((suggestion) => <li key={suggestion}>{suggestion}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
