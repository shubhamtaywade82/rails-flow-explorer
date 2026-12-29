import { useEffect, useMemo, useState } from "react";
import { Loader2, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import type { QualityOverviewReport } from "../api/client.js";
import { QualityComplexity } from "./quality/QualityComplexity.js";
import { QualityCoupling } from "./quality/QualityCoupling.js";
import { QualityCycles } from "./quality/QualityCycles.js";
import { QualityDeadCode } from "./quality/QualityDeadCode.js";
import { QualityFindings } from "./quality/QualityFindings.js";
import { QualityOverview } from "./quality/QualityOverview.js";
import { QualityPatterns } from "./quality/QualityPatterns.js";
import { QualitySolid } from "./quality/QualitySolid.js";
import { QualitySourcePanel } from "./quality/QualitySourcePanel.js";
import { QualityTests } from "./quality/QualityTests.js";
import { QualityRubyCritic } from "./quality/QualityRubyCritic.js";
import { buildNodeIndex, type NodeIndex, type OpenNode, type OpenSource, type QualityTabId, type SourceTarget } from "./quality/qualityUi.js";

const TABS: Array<{ id: QualityTabId; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "findings", label: "Findings" },
  { id: "complexity", label: "Complexity" },
  { id: "dead_code", label: "Dead code" },
  { id: "cycles", label: "Cycles" },
  { id: "solid", label: "SOLID" },
  { id: "patterns", label: "Patterns" },
  { id: "coupling", label: "Coupling" },
  { id: "tests", label: "Tests" },
  { id: "rubycritic", label: "RubyCritic" },
];

export interface QualityDashboardProps {
  repoId: string;
  repoName?: string;
  report: QualityOverviewReport | null;
  loading: boolean;
  error: string | null;
  includeUndocumented: boolean;
  onRefresh: () => void;
  onRetry: () => void;
  onToggleUndocumented: (next: boolean) => void;
  onOpenNode: (nodeId: string) => void;
}

function tabCount(tab: QualityTabId, report: QualityOverviewReport): number | undefined {
  if (tab === "overview") return undefined;
  if (tab === "findings") return report.gate.totalViolations;
  if (tab === "complexity") return report.complexity.totalViolations;
  if (tab === "dead_code") return report.deadCode.deadCount;
  if (tab === "cycles") return report.cycles.cycleCount;
  if (tab === "solid") return report.solid.violationCount;
  if (tab === "patterns") return report.patterns.matches.length;
  if (tab === "coupling") return report.gate.summary.couplingViolations;
  if (tab === "rubycritic") return report.rubyCritic.status === "ok" ? report.rubyCritic.smells.length : undefined;
  return report.testQuality.summary.smellCount;
}

function DashboardHeader(props: {
  report: QualityOverviewReport; repoName?: string; loading: boolean; includeUndocumented: boolean;
  onRefresh: () => void; onToggleUndocumented: (next: boolean) => void;
}) {
  const { report } = props;
  const generated = new Date(report.generatedAt);
  const stamp = Number.isNaN(generated.getTime()) ? report.generatedAt : generated.toLocaleString();
  return (
    <div className="quality-header">
      <div className="quality-header-title">
        <h2>Quality analysis</h2>
        <span className="muted-path">{props.repoName ? `${props.repoName} · ` : ""}whole app · {report.query} · rev {report.revision}</span>
        <span className="muted-path">Generated {stamp}</span>
      </div>
      <div className="quality-header-actions">
        <span className={report.gate.passed ? "status-pill is-live" : "status-pill is-failed"}>
          {report.gate.passed ? <ShieldCheck size={12} aria-hidden="true" /> : <ShieldAlert size={12} aria-hidden="true" />}
          {report.gate.passed ? "Gate passed" : `Gate failed · ${report.gate.errors} errors`}
        </span>
        {props.includeUndocumented && <span className="status-pill">including undocumented patterns</span>}
        <button type="button" className="btn-secondary" disabled={props.loading} onClick={props.onRefresh}>
          {props.loading ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
          <span>{props.loading ? "Analyzing…" : "Refresh analysis"}</span>
        </button>
      </div>
      <label className="quality-toggle quality-header-toggle">
        <input type="checkbox" checked={props.includeUndocumented} disabled={props.loading} onChange={(e) => props.onToggleUndocumented(e.target.checked)} />
        <span>Include undocumented patterns</span>
      </label>
    </div>
  );
}

function DashboardTabs({ tab, report, onSelect }: { tab: QualityTabId; report: QualityOverviewReport; onSelect: (tab: QualityTabId) => void }) {
  return (
    <div className="tab-strip quality-tabs" role="tablist" aria-label="Quality sections">
      {TABS.map((item) => {
        const count = tabCount(item.id, report);
        return (
          <button
            key={item.id} type="button" role="tab" aria-selected={tab === item.id}
            className={tab === item.id ? "tab-btn is-active" : "tab-btn"} onClick={() => onSelect(item.id)}
          >
            {item.label}
            {count !== undefined && count > 0 && <span className="mode-count">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

interface TabContext {
  nodeIndex: NodeIndex;
  onOpenSource: OpenSource;
  onOpenNode: OpenNode;
}

function QualityTabContent(props: {
  tab: QualityTabId; report: QualityOverviewReport; ctx: TabContext; includeUndocumented: boolean;
  onToggleUndocumented: (next: boolean) => void; onSelectTab: (tab: QualityTabId) => void;
}) {
  const { tab, report, ctx } = props;
  if (tab === "overview") return <QualityOverview report={report} {...ctx} onSelectTab={props.onSelectTab} />;
  if (tab === "findings") return <QualityFindings report={report} {...ctx} />;
  if (tab === "complexity") return <QualityComplexity report={report.complexity} onOpenSource={ctx.onOpenSource} />;
  if (tab === "dead_code") return <QualityDeadCode report={report.deadCode} {...ctx} />;
  if (tab === "cycles") return <QualityCycles report={report.cycles} {...ctx} />;
  if (tab === "solid") return <QualitySolid report={report.solid} {...ctx} />;
  if (tab === "patterns") {
    return (
      <QualityPatterns
        report={report.patterns} includeUndocumented={props.includeUndocumented}
        onToggleUndocumented={props.onToggleUndocumented} {...ctx}
      />
    );
  }
  if (tab === "coupling") return <QualityCoupling report={report.coupling} gateCount={report.gate.summary.couplingViolations} {...ctx} />;
  if (tab === "rubycritic") return <QualityRubyCritic report={report.rubyCritic} onOpenSource={ctx.onOpenSource} />;
  return <QualityTests report={report.testQuality} onOpenSource={ctx.onOpenSource} />;
}

function QualityPlaceholder(props: Pick<QualityDashboardProps, "repoId" | "loading" | "error" | "onRetry">) {
  const { repoId, loading, error } = props;
  if (!repoId) {
    return <div className="quality-dashboard"><div className="empty-state">Register or select a repository to analyze its quality.</div></div>;
  }
  return (
    <div className="quality-dashboard">
      {loading && (
        <div className="empty-state quality-loading" role="status">
          <Loader2 size={18} className="spin" />
          <span>Analyzing whole application quality… The first run builds the full app graph and may take a while.</span>
        </div>
      )}
      {!loading && error && (
        <div className="empty-state">
          <div className="error-box" role="alert">{error}</div>
          <button type="button" className="btn-primary" onClick={props.onRetry}>Retry analysis</button>
        </div>
      )}
      {!loading && !error && <div className="empty-state">No quality report is available yet.</div>}
    </div>
  );
}

/** Full quality dashboard with category tabs, findings, source preview, and graph navigation. */
export function QualityDashboard(props: QualityDashboardProps) {
  const [tab, setTab] = useState<QualityTabId>("overview");
  const [sourceTarget, setSourceTarget] = useState<SourceTarget | null>(null);
  const report = props.report;
  const nodeIndex = useMemo(() => (report ? buildNodeIndex(report) : new Map()), [report]);
  useEffect(() => { setSourceTarget(null); }, [props.repoId]);
  if (!props.repoId || !report) return <QualityPlaceholder {...props} />;
  const ctx: TabContext = { nodeIndex, onOpenSource: setSourceTarget, onOpenNode: props.onOpenNode };
  return (
    <div className={sourceTarget ? "quality-dashboard has-source" : "quality-dashboard"}>
      <div className="quality-main">
        <DashboardHeader
          report={report} loading={props.loading} includeUndocumented={props.includeUndocumented}
          {...(props.repoName ? { repoName: props.repoName } : {})}
          onRefresh={props.onRefresh} onToggleUndocumented={props.onToggleUndocumented}
        />
        {props.error && <div className="error-box" role="alert">{props.error}</div>}
        <DashboardTabs tab={tab} report={report} onSelect={setTab} />
        <div className="quality-content" role="tabpanel" aria-label={TABS.find((item) => item.id === tab)?.label ?? "Quality"}>
          <QualityTabContent
            tab={tab} report={report} ctx={ctx} includeUndocumented={props.includeUndocumented}
            onToggleUndocumented={props.onToggleUndocumented} onSelectTab={setTab}
          />
        </div>
      </div>
      {sourceTarget && (
        <QualitySourcePanel
          key={`${props.repoId}:${sourceTarget.file}:${sourceTarget.line ?? ""}`}
          repoId={props.repoId} target={sourceTarget} onClose={() => setSourceTarget(null)}
        />
      )}
    </div>
  );
}
