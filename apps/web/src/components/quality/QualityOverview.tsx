import type { QualityOverviewReport } from "../../api/client.js";
import {
  BarRow, EmptyState, FileRef, FINDING_CATEGORIES, findingCategory, MetricCard, NodeLink, SectionTitle, SeverityBadge,
  formatNumber, formatPercent, type NodeIndex, type OpenNode, type OpenSource, type QualityTabId,
} from "./qualityUi.js";

interface OverviewProps {
  report: QualityOverviewReport;
  nodeIndex: NodeIndex;
  onOpenSource: OpenSource;
  onOpenNode: OpenNode;
  onSelectTab: (tab: QualityTabId) => void;
}

function sortedFindings(report: QualityOverviewReport) {
  return [...report.gate.violations].sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "error" ? -1 : 1;
    return a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0);
  });
}

function categoryCounts(report: QualityOverviewReport): Array<{ id: string; label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const violation of report.gate.violations) {
    const category = findingCategory(violation.rule);
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  return FINDING_CATEGORIES.map((category) => ({
    id: category.id,
    label: category.label,
    count: counts.get(category.id) ?? 0,
  }));
}

function GateBanner({ report }: { report: QualityOverviewReport }) {
  const gate = report.gate;
  return (
    <section className={gate.passed ? "quality-gate-banner is-passed" : "quality-gate-banner is-failed"}>
      <div className="quality-gate-status">
        <span className="quality-gate-label">Quality gate</span>
        <strong>{gate.passed ? "Passed" : "Failed"}</strong>
      </div>
      <div className="quality-gate-counts">
        <span><strong>{gate.totalViolations}</strong> findings</span>
        <span className="is-error-text"><strong>{gate.errors}</strong> errors</span>
        <span className="is-warning-text"><strong>{gate.warnings}</strong> warnings</span>
      </div>
      <div className="quality-gate-context mono">
        <span>{report.query === "routes" ? "whole app" : report.query}</span>
        <span>{report.revision}</span>
      </div>
    </section>
  );
}

interface OverviewCard {
  tab: QualityTabId;
  label: string;
  value: string;
  hint: string;
  tone: "danger" | "warn" | "ok" | "neutral";
}

function overviewCardModels(report: QualityOverviewReport): OverviewCard[] {
  const srp = report.solid.violations.filter((v) => v.principle === "S").length;
  const dip = report.solid.violations.filter((v) => v.principle === "D").length;
  const structural = report.patterns.matches.filter((m) => m.structuralEvidence).length;
  const neutral = report.complexity.status === "ok" ? `${formatNumber(report.complexity.summary.avgCyclomatic)} avg CC` : "unavailable";
  const gate = report.gate.summary;
  return [
    { tab: "complexity", label: "Complexity", value: String(gate.complexityViolations), hint: `${neutral} · max ${report.complexity.summary.maxCyclomatic}`, tone: gate.complexityViolations > 0 ? "warn" : "ok" },
    { tab: "dead_code", label: "Dead code", value: String(report.deadCode.deadCount), hint: `${report.deadCode.totalNodes} nodes analyzed`, tone: gate.deadCodeItems > 0 ? "warn" : "ok" },
    { tab: "cycles", label: "Cycles", value: String(report.cycles.cycleCount), hint: `${report.cycles.summary.nodesInCycles} nodes · largest ${report.cycles.summary.largestCycleSize}`, tone: report.cycles.cycleCount > 0 ? "danger" : "ok" },
    { tab: "solid", label: "SOLID", value: String(gate.solidViolations), hint: `${srp} SRP · ${dip} DIP`, tone: gate.solidViolations > 0 ? "warn" : "ok" },
    { tab: "coupling", label: "Coupling", value: String(gate.couplingViolations), hint: `abstractness ${formatPercent(report.coupling.summary.abstractness)}`, tone: gate.couplingViolations > 0 ? "warn" : "ok" },
    { tab: "patterns", label: "Patterns", value: String(report.patterns.matches.length), hint: `${structural} with structural evidence`, tone: "neutral" },
    { tab: "tests", label: "Test quality", value: formatPercent(report.testQuality.coverage.ratio), hint: `coverage · ${report.testQuality.summary.smellCount} smells · ratio ${formatNumber(report.testQuality.testToCodeRatio)}`, tone: report.testQuality.summary.smellCount > 0 ? "warn" : "ok" },
  ];
}

function OverviewCards({ report, onSelectTab }: { report: QualityOverviewReport; onSelectTab: (tab: QualityTabId) => void }) {
  return (
    <div className="quality-metric-grid">
      {overviewCardModels(report).map((card) => (
        <MetricCard
          key={card.tab} label={card.label} value={card.value} hint={card.hint} tone={card.tone}
          onClick={() => onSelectTab(card.tab)}
        />
      ))}
    </div>
  );
}

function TopFindings({ report, nodeIndex, onOpenSource, onOpenNode, onSelectTab }: Omit<OverviewProps, "onSelectTab"> & { onSelectTab: (tab: QualityTabId) => void }) {
  const findings = sortedFindings(report);
  return (
    <section className="quality-panel">
      <SectionTitle title="Top findings" hint={`${findings.length} gate findings`} />
      {findings.length === 0 ? (
        <EmptyState>No quality gate findings for this analysis.</EmptyState>
      ) : (
        <ul className="quality-finding-list">
          {findings.slice(0, 8).map((violation, index) => (
            <li key={`${violation.rule}-${violation.file}-${violation.line ?? index}-${index}`} className="quality-finding-row">
              <SeverityBadge severity={violation.severity} />
              <div className="quality-finding-copy">
                <strong>{violation.message}</strong>
                <div className="quality-finding-meta">
                  <FileRef file={violation.file} {...(violation.line !== undefined ? { line: violation.line } : {})} onOpenSource={onOpenSource} />
                  {violation.node && <NodeLink nodeId={violation.node} nodeIndex={nodeIndex} onOpenNode={onOpenNode} />}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {findings.length > 8 && (
        <button type="button" className="btn-secondary quality-more-btn" onClick={() => onSelectTab("findings")}>
          View all {findings.length} findings
        </button>
      )}
    </section>
  );
}

/** At-a-glance quality gate status, category distribution, and highest-priority findings. */
export function QualityOverview({ report, nodeIndex, onOpenSource, onOpenNode, onSelectTab }: OverviewProps) {
  const categories = categoryCounts(report);
  const maxCategory = Math.max(1, ...categories.map((c) => c.count));
  return (
    <div className="quality-overview">
      <GateBanner report={report} />
      <OverviewCards report={report} onSelectTab={onSelectTab} />
      <div className="quality-overview-columns">
        <section className="quality-panel">
          <SectionTitle title="Findings by category" hint="gate violations" />
          <div className="quality-bars">
            {categories.map((category) => (
              <BarRow
                key={category.id} label={category.label} value={category.count} max={maxCategory}
                tone={category.id === "cycles" ? "danger" : "accent"}
              />
            ))}
          </div>
          <div className="quality-severity-split">
            <BarRow label="Errors" value={report.gate.errors} max={Math.max(1, report.gate.totalViolations)} tone="danger" />
            <BarRow label="Warnings" value={report.gate.warnings} max={Math.max(1, report.gate.totalViolations)} tone="warn" />
          </div>
        </section>
        <TopFindings report={report} nodeIndex={nodeIndex} onOpenSource={onOpenSource} onOpenNode={onOpenNode} onSelectTab={onSelectTab} />
      </div>
      <p className="quality-footnote">
        Static analysis from graph edges and Prism AST. Gate findings apply .rfe.yml thresholds and exclusions; analyzer tabs show raw output. Verify findings before refactoring.
      </p>
    </div>
  );
}
