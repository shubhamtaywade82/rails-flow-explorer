import { useMemo, useState } from "react";
import type { QualityOverviewReport } from "../../api/client.js";
import {
  EmptyState, FileRef, FINDING_CATEGORIES, categoryLabel, findingCategory, NodeLink, SeverityBadge, Tag,
  type FindingCategory, type NodeIndex, type OpenNode, type OpenSource,
} from "./qualityUi.js";

type SeverityFilter = "all" | "error" | "warning";
type Violation = QualityOverviewReport["gate"]["violations"][number];

interface FindingsProps {
  report: QualityOverviewReport;
  nodeIndex: NodeIndex;
  onOpenSource: OpenSource;
  onOpenNode: OpenNode;
}

function matchesQuery(rule: string, message: string, file: string, query: string): boolean {
  if (!query) return true;
  const haystack = `${rule} ${message} ${file}`.toLowerCase();
  return haystack.includes(query.toLowerCase());
}

function filterViolations(violations: Violation[], severity: SeverityFilter, category: "all" | FindingCategory, query: string): Violation[] {
  return violations.filter((violation) => {
    if (severity !== "all" && violation.severity !== severity) return false;
    if (category !== "all" && findingCategory(violation.rule) !== category) return false;
    return matchesQuery(violation.rule, violation.message, violation.file, query);
  });
}

function countCategories(violations: Violation[]): Map<FindingCategory, number> {
  const counts = new Map<FindingCategory, number>();
  for (const violation of violations) {
    const id = findingCategory(violation.rule);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

function FilterChip({ active, label, count, onClick }: { active: boolean; label: string; count?: number; onClick: () => void }) {
  return (
    <button type="button" className={active ? "chip-btn is-active" : "chip-btn"} aria-pressed={active} onClick={onClick}>
      {label}{count !== undefined ? ` (${count})` : ""}
    </button>
  );
}

function FindingsToolbar(props: {
  report: QualityOverviewReport; severity: SeverityFilter; query: string;
  onSeverity: (value: SeverityFilter) => void; onQuery: (value: string) => void;
}) {
  const { report, severity, query } = props;
  return (
    <div className="quality-toolbar">
      <div className="quality-filter-group" role="group" aria-label="Severity filter">
        <FilterChip active={severity === "all"} label="All severities" onClick={() => props.onSeverity("all")} />
        <FilterChip active={severity === "error"} label="Errors" count={report.gate.errors} onClick={() => props.onSeverity("error")} />
        <FilterChip active={severity === "warning"} label="Warnings" count={report.gate.warnings} onClick={() => props.onSeverity("warning")} />
      </div>
      <input aria-label="Filter findings" className="input-field quality-search" placeholder="Filter findings…" value={query} onChange={(event) => props.onQuery(event.target.value)} />
    </div>
  );
}

function CategoryFilter(props: {
  category: "all" | FindingCategory; counts: Map<FindingCategory, number>;
  onCategory: (value: "all" | FindingCategory) => void;
}) {
  return (
    <div className="quality-filter-group" role="group" aria-label="Category filter">
      <FilterChip active={props.category === "all"} label="All categories" onClick={() => props.onCategory("all")} />
      {FINDING_CATEGORIES.map((item) => (
        <FilterChip
          key={item.id} active={props.category === item.id} label={item.label}
          count={props.counts.get(item.id) ?? 0} onClick={() => props.onCategory(item.id)}
        />
      ))}
    </div>
  );
}

function FindingRow({ violation, nodeIndex, onOpenSource, onOpenNode }: {
  violation: Violation; nodeIndex: NodeIndex; onOpenSource: OpenSource; onOpenNode: OpenNode;
}) {
  return (
    <tr>
      <td><SeverityBadge severity={violation.severity} /></td>
      <td><Tag>{categoryLabel(findingCategory(violation.rule))}</Tag></td>
      <td><code className="mono">{violation.rule}</code></td>
      <td>{violation.message}</td>
      <td><FileRef file={violation.file} {...(violation.line !== undefined ? { line: violation.line } : {})} onOpenSource={onOpenSource} /></td>
      <td>{violation.node ? <NodeLink nodeId={violation.node} nodeIndex={nodeIndex} onOpenNode={onOpenNode} /> : null}</td>
    </tr>
  );
}

/** Searchable, filterable table of every quality gate violation. */
export function QualityFindings({ report, nodeIndex, onOpenSource, onOpenNode }: FindingsProps) {
  const [severity, setSeverity] = useState<SeverityFilter>("all");
  const [category, setCategory] = useState<"all" | FindingCategory>("all");
  const [query, setQuery] = useState("");
  const filtered = useMemo(
    () => filterViolations(report.gate.violations, severity, category, query.trim()),
    [report.gate.violations, severity, category, query]
  );
  const categoryCounts = useMemo(() => countCategories(report.gate.violations), [report.gate.violations]);
  return (
    <div className="quality-stack">
      <FindingsToolbar report={report} severity={severity} query={query} onSeverity={setSeverity} onQuery={setQuery} />
      <CategoryFilter category={category} counts={categoryCounts} onCategory={setCategory} />
      <div className="quality-table-wrap">
        <table className="quality-table">
          <thead>
            <tr><th>Severity</th><th>Category</th><th>Rule</th><th>Message</th><th>Location</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {filtered.map((violation, index) => (
              <FindingRow
                key={`${violation.rule}-${violation.file}-${violation.line ?? index}-${index}`}
                violation={violation} nodeIndex={nodeIndex} onOpenSource={onOpenSource} onOpenNode={onOpenNode}
              />
            ))}
          </tbody>
        </table>
      </div>
      {filtered.length === 0 && <EmptyState>No findings match the current filters.</EmptyState>}
      <p className="quality-footnote">Showing {filtered.length} of {report.gate.violations.length} gate violations.</p>
    </div>
  );
}
