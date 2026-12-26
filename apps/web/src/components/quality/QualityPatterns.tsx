import { useState } from "react";
import type { PatternReport } from "@rails-flow-explorer/core-services";
import {
  BarRow, EmptyState, FileRef, NodeLink, SectionTitle, Tag, nodeLineOrUndefined,
  type NodeIndex, type OpenNode, type OpenSource,
} from "./qualityUi.js";

const CONFIDENCE_TONE: Record<string, "ok" | "warn" | "neutral"> = { high: "ok", medium: "warn", low: "neutral" };

function PatternDistribution({ report }: { report: PatternReport }) {
  const entries = Object.entries(report.summary).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const max = Math.max(1, ...entries.map(([, count]) => count));
  return (
    <div className="quality-bars is-two-col">
      {entries.map(([pattern, count]) => (
        <BarRow key={pattern} label={pattern.replace(/_/g, " ")} value={count} max={max} tone={count > 0 ? "accent" : "warn"} />
      ))}
    </div>
  );
}

function PatternControls(props: {
  report: PatternReport; includeUndocumented: boolean; patternFilter: string;
  onPatternFilter: (value: string) => void; onToggleUndocumented: (next: boolean) => void;
}) {
  const patterns = Object.keys(props.report.summary);
  return (
    <div className="quality-toolbar">
      <label className="quality-select-label">
        <span>Pattern</span>
        <select className="select-field" aria-label="Pattern filter" value={props.patternFilter} onChange={(e) => props.onPatternFilter(e.target.value)}>
          <option value="all">All patterns</option>
          {patterns.map((pattern) => (
            <option key={pattern} value={pattern}>{pattern.replace(/_/g, " ")} ({props.report.summary[pattern as keyof PatternReport["summary"]] ?? 0})</option>
          ))}
        </select>
      </label>
      <label className="quality-toggle">
        <input
          type="checkbox" checked={props.includeUndocumented}
          onChange={(e) => props.onToggleUndocumented(e.target.checked)}
        />
        <span>Include undocumented matches (low confidence)</span>
      </label>
    </div>
  );
}

function PatternMatchRow({ match, nodeIndex, onOpenSource, onOpenNode }: {
  match: PatternReport["matches"][number]; nodeIndex: NodeIndex; onOpenSource: OpenSource; onOpenNode: OpenNode;
}) {
  return (
    <tr>
      <td><Tag tone="accent">{match.pattern.replace(/_/g, " ")}</Tag></td>
      <td>{match.node.label}</td>
      <td><Tag tone={CONFIDENCE_TONE[match.confidence] ?? "neutral"}>{match.confidence}</Tag></td>
      <td>{match.structuralEvidence ? <Tag tone="ok">structural</Tag> : <Tag>name/path only</Tag>}</td>
      <td>
        <ul className="quality-evidence-list">
          {match.evidence.map((evidence) => <li key={evidence}>{evidence}</li>)}
        </ul>
      </td>
      <td>
        {match.node.file
          ? <FileRef file={match.node.file} {...nodeLineOrUndefined(match.node)} onOpenSource={onOpenSource} />
          : <span className="muted">—</span>}
      </td>
      <td><NodeLink nodeId={match.node.id} nodeIndex={nodeIndex} onOpenNode={onOpenNode} /></td>
    </tr>
  );
}

function MatchesTable({ report, patternFilter, nodeIndex, onOpenSource, onOpenNode }: {
  report: PatternReport; patternFilter: string; nodeIndex: NodeIndex; onOpenSource: OpenSource; onOpenNode: OpenNode;
}) {
  const matches = report.matches.filter((match) => patternFilter === "all" || match.pattern === patternFilter);
  if (matches.length === 0) {
    return <EmptyState>No pattern matches for this filter. Enable undocumented matches to include low-confidence naming-only candidates.</EmptyState>;
  }
  return (
    <div className="quality-table-wrap">
      <table className="quality-table">
        <thead><tr><th>Pattern</th><th>Node</th><th>Confidence</th><th>Structural</th><th>Evidence</th><th>Location</th><th>Actions</th></tr></thead>
        <tbody>
          {matches.map((match, index) => (
            <PatternMatchRow
              key={`${match.pattern}-${match.node.id}-${index}`}
              match={match} nodeIndex={nodeIndex} onOpenSource={onOpenSource} onOpenNode={onOpenNode}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Design-pattern distribution and multi-signal match evidence with an undocumented toggle. */
export function QualityPatterns(props: {
  report: PatternReport; includeUndocumented: boolean; nodeIndex: NodeIndex;
  onToggleUndocumented: (next: boolean) => void; onOpenSource: OpenSource; onOpenNode: OpenNode;
}) {
  const [patternFilter, setPatternFilter] = useState("all");
  return (
    <div className="quality-stack">
      <section className="quality-panel">
        <SectionTitle title="Pattern distribution" hint={`${props.report.matches.length} matches across ${props.report.totalNodes} nodes`} />
        <PatternDistribution report={props.report} />
      </section>
      <section className="quality-panel">
        <SectionTitle title="Pattern matches" hint="structural evidence carries more weight than naming alone" />
        <PatternControls
          report={props.report} includeUndocumented={props.includeUndocumented}
          patternFilter={patternFilter} onPatternFilter={setPatternFilter} onToggleUndocumented={props.onToggleUndocumented}
        />
        <MatchesTable
          report={props.report} patternFilter={patternFilter} nodeIndex={props.nodeIndex}
          onOpenSource={props.onOpenSource} onOpenNode={props.onOpenNode}
        />
      </section>
    </div>
  );
}
