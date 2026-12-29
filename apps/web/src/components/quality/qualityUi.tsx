import type { ReactNode } from "react";
import type { GraphNode } from "@rails-flow-explorer/graph-core";
import { Network } from "lucide-react";
import type { QualityOverviewReport } from "../../api/client.js";

export type QualityTabId =
  | "overview" | "findings" | "complexity" | "dead_code" | "cycles"
  | "solid" | "patterns" | "coupling" | "tests" | "rubycritic";

export interface SourceTarget {
  file: string;
  line?: number;
  label?: string;
}

export type OpenSource = (target: SourceTarget) => void;
export type OpenNode = (nodeId: string) => void;
export type NodeIndex = Map<string, GraphNode>;

export type FindingCategory = "complexity" | "dead_code" | "cycles" | "solid" | "coupling" | "patterns";

export const FINDING_CATEGORIES: Array<{ id: FindingCategory; label: string }> = [
  { id: "complexity", label: "Complexity" },
  { id: "dead_code", label: "Dead code" },
  { id: "cycles", label: "Cycles" },
  { id: "solid", label: "SOLID" },
  { id: "coupling", label: "Coupling" },
  { id: "patterns", label: "Forbidden patterns" },
];

export function findingCategory(rule: string): FindingCategory {
  if (rule.startsWith("dead_code_")) return "dead_code";
  if (rule === "circular_dependency") return "cycles";
  if (rule === "srp_violation" || rule.startsWith("solid_")) return "solid";
  if (rule === "high_coupling") return "coupling";
  if (rule.startsWith("forbidden_pattern_")) return "patterns";
  return "complexity";
}

export function categoryLabel(category: FindingCategory): string {
  return FINDING_CATEGORIES.find((c) => c.id === category)?.label ?? category;
}

export function formatPercent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

export function formatNumber(value: number, digits = 2): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(digits);
}

export function nodeLine(node: GraphNode): number | undefined {
  return node.startLine
    ?? node.evidence.find((e) => e.file === node.file && e.startLine !== undefined)?.startLine
    ?? node.evidence.find((e) => e.startLine !== undefined)?.startLine;
}

export function nodeLineOrUndefined(node: GraphNode): { line?: number } {
  const line = nodeLine(node);
  return line !== undefined ? { line } : {};
}

export function buildNodeIndex(report: QualityOverviewReport): NodeIndex {
  const index: NodeIndex = new Map();
  for (const { node } of report.coupling.nodes) index.set(node.id, node);
  for (const cycle of report.cycles.cycles) for (const node of cycle.nodes) index.set(node.id, node);
  for (const item of report.deadCode.items) index.set(item.node.id, item.node);
  for (const violation of report.solid.violations) index.set(violation.node.id, violation.node);
  for (const match of report.patterns.matches) index.set(match.node.id, match.node);
  return index;
}

function severityClass(severity: "error" | "warning"): string {
  return severity === "error" ? "quality-badge is-error" : "quality-badge is-warning";
}

export function SeverityBadge({ severity }: { severity: "error" | "warning" }) {
  return <span className={severityClass(severity)}>{severity}</span>;
}

export function Tag({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "accent" | "warn" | "error" | "ok" }) {
  return <span className={`quality-tag is-${tone}`}>{children}</span>;
}

export function FileRef({ file, line, onOpenSource }: { file: string; line?: number; onOpenSource: OpenSource }) {
  const target: SourceTarget = line !== undefined ? { file, line } : { file };
  return (
    <button type="button" className="quality-file-link mono" title={line !== undefined ? `${file}:${line}` : file} onClick={() => onOpenSource(target)}>
      {file}{line !== undefined ? `:${line}` : ""}
    </button>
  );
}

export function NodeLink({ nodeId, nodeIndex, onOpenNode }: { nodeId: string; nodeIndex: NodeIndex; onOpenNode: OpenNode }) {
  if (!nodeIndex.has(nodeId)) return null;
  return (
    <button type="button" className="chip-btn quality-node-link" title="Open this node in the graph explorer" onClick={() => onOpenNode(nodeId)}>
      <Network size={11} aria-hidden="true" />
      <span>View node</span>
    </button>
  );
}

export function MetricCard(props: { label: string; value: string; hint?: string; tone?: "danger" | "warn" | "ok" | "neutral"; onClick?: () => void }) {
  const content = (
    <>
      <span className="quality-metric-label">{props.label}</span>
      <strong className="quality-metric-value">{props.value}</strong>
      {props.hint && <span className="quality-metric-hint">{props.hint}</span>}
    </>
  );
  const className = `quality-metric-card is-${props.tone ?? "neutral"}${props.onClick ? " is-clickable" : ""}`;
  if (props.onClick) {
    return <button type="button" className={className} onClick={props.onClick}>{content}</button>;
  }
  return <div className={className}>{content}</div>;
}

export function BarRow({ label, value, max, tone = "accent" }: { label: string; value: number; max: number; tone?: "accent" | "danger" | "warn" }) {
  const width = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="quality-bar-row">
      <span className="quality-bar-label">{label}</span>
      <span className="quality-bar-track" aria-hidden="true"><span className={`quality-bar-fill is-${tone}`} style={{ width: `${width}%` }} /></span>
      <span className="quality-bar-value mono">{value}</span>
    </div>
  );
}

export function UnavailableNotice({ status, reason }: { status: string; reason?: string }) {
  if (status === "ok") return null;
  return (
    <div className="quality-notice" role="status">
      <strong>Analysis {status}</strong>
      <span>{reason ?? "This analyzer could not complete for the repository."}</span>
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="quality-empty">{children}</div>;
}

export function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="quality-section-title">
      <h3>{title}</h3>
      {hint && <span>{hint}</span>}
    </div>
  );
}

export function KeyValueRows({ rows }: { rows: Array<[string, string]> }) {
  return (
    <div className="quality-kv-grid">
      {rows.map(([label, value]) => (
        <div key={label} className="quality-kv-row">
          <span>{label}</span>
          <code className="mono">{value}</code>
        </div>
      ))}
    </div>
  );
}
