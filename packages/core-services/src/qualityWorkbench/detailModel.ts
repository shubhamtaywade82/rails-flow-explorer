import type { GraphNode } from "@rails-flow-explorer/graph-core";
import type { Tone } from "./format.js";

export type GateCategoryId = "complexity" | "solid" | "dead_code" | "cycles" | "coupling" | "patterns";
export type AnalyzerId = GateCategoryId | "tests" | "gate" | "rubycritic";

export interface AnalyzerMeta {
  id: AnalyzerId;
  label: string;
  tool: string;
  tone: Tone;
  description: string;
}

export interface DetailMetric {
  label: string;
  value: string;
}

export interface DetailBadge {
  text: string;
  tone: Tone;
}

export interface WorkbenchDetail {
  id: string;
  category: string;
  categoryLabel: string;
  tool: string;
  kind: string;
  title: string;
  subtitle?: string;
  severity?: string;
  severityTone?: Tone;
  rule?: string;
  file?: string;
  line?: number;
  summary: string;
  badges: DetailBadge[];
  metrics: DetailMetric[];
  evidence: string[];
  raw: unknown;
}

export const ANALYZERS: readonly AnalyzerMeta[] = [
  { id: "complexity", label: "Complexity", tool: "rfe_complexity_report", tone: "gold", description: "Complexity & method size" },
  { id: "solid", label: "SOLID audit", tool: "rfe_solid_audit", tone: "iris", description: "SRP & graph DIP heuristic" },
  { id: "dead_code", label: "Dead code", tool: "rfe_dead_code", tone: "magenta", description: "Graph reachability candidates" },
  { id: "coupling", label: "Coupling", tool: "quality overview + gate", tone: "copper", description: "Afferent / efferent balance" },
  { id: "patterns", label: "Patterns", tool: "rfe_design_patterns", tone: "cyan", description: "Pattern matches & evidence" },
  { id: "tests", label: "Test quality", tool: "rfe_test_quality", tone: "lime", description: "Coverage links & test smells" },
  { id: "cycles", label: "Cycles", tool: "rfe_dependency_cycles", tone: "error", description: "Strongly connected components" },
  { id: "gate", label: "Quality gate", tool: "rfe_quality_gate", tone: "ruby", description: "Aggregated pass/fail gate" },
  { id: "rubycritic", label: "RubyCritic", tool: "rfe_rubycritic_report", tone: "ruby", description: "Reek, Flay and Flog quality" },
];

export const GATE_CATEGORIES: readonly AnalyzerMeta[] = ANALYZERS.filter(
  (analyzer): analyzer is AnalyzerMeta & { id: GateCategoryId } => analyzer.id !== "tests" && analyzer.id !== "gate",
);

export function analyzerMeta(id: AnalyzerId): AnalyzerMeta {
  return ANALYZERS.find((item) => item.id === id) ?? ANALYZERS[ANALYZERS.length - 1]!;
}

export function gateCategory(rule: string): AnalyzerMeta {
  if (rule.startsWith("dead_code_")) return analyzerMeta("dead_code");
  if (rule === "circular_dependency") return analyzerMeta("cycles");
  if (rule === "srp_violation" || rule.startsWith("solid_")) return analyzerMeta("solid");
  if (rule === "high_coupling") return analyzerMeta("coupling");
  if (rule.startsWith("forbidden_pattern_")) return analyzerMeta("patterns");
  return analyzerMeta("complexity");
}

export function nodeRaw(node: GraphNode): Record<string, unknown> {
  return {
    id: node.id,
    kind: node.kind,
    label: node.label,
    ...(node.file ? { file: node.file } : {}),
    ...(node.startLine !== undefined ? { startLine: node.startLine } : {}),
    ...(node.endLine !== undefined ? { endLine: node.endLine } : {}),
  };
}

export function nodeEvidence(node: GraphNode): string[] {
  return node.evidence.slice(0, 8).map((entry) => {
    const location = entry.file ? ` · ${entry.file}${entry.startLine !== undefined ? `:${entry.startLine}` : ""}` : "";
    return `${entry.provider} · ${entry.kind}${location} — ${entry.description}`;
  });
}

export function locationFields(file: string | undefined, line?: number): { file?: string; line?: number } {
  return {
    ...(file ? { file } : {}),
    ...(line !== undefined ? { line } : {}),
  };
}
