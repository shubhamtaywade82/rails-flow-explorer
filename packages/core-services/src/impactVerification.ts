import {
  computeImpact,
  type FeatureGraph,
  type GraphNode,
  type ImpactReport,
} from "@rails-flow-explorer/graph-core";
import {
  scanConstantReferences,
  type ConstantReference,
  type ConstantScan,
  type ReferenceRelation,
} from "./constantReferences/scan.js";

/**
 * `confirmed`: a Ruby file in which the focus constant resolves in code (lexical scope applied).
 * `unverified`: a caller the provider reported that the source scan did not confirm. It is a possible caller only.
 */
export type CallerVerification = "confirmed" | "unverified";

export interface VerifiedCaller extends GraphNode {
  verification: CallerVerification;
  relation?: ReferenceRelation;
  lines?: number[];
  /** Set on a caller that the source check added to what the graph held, whatever its id. `verification.addedFromSource` counts these. */
  addedFromSource?: true;
}

export interface ImpactVerification {
  status: "ok" | "unavailable" | "failed" | "skipped";
  reason?: string;
  confirmed: number;
  unverified: number;
  addedFromSource: number;
  /** What this result does not establish. Always present, so the impact is never read as a complete graph. */
  limitations: string[];
}

const LIMITATIONS = [
  "This is static source analysis, not a runtime trace.",
  "Accessor-only dependencies, such as an object reached through an association, are not verified.",
  "Dynamic dispatch and computed constant names are not resolved.",
  "Concern, callback and mixin relationships are not verified by this scan.",
  "Transitive callers come from the provider graph and are not verified against source.",
];

/** Impact with callers verified against source. Non-Ruby matches (docs, frontend) are references, not callers. */
export interface VerifiedImpact extends Omit<ImpactReport, "directCallers"> {
  directCallers: VerifiedCaller[];
  textualReferences: GraphNode[];
  verification: ImpactVerification;
}

export type ScanOutcome = ConstantScan | { status: "skipped"; reason: string };

export const RELATION_ORDER: ReferenceRelation[] = ["code", "association_class_name", "migration", "test"];
export const CONSTANT_NAME = /^[A-Z][A-Za-z0-9_]*(::[A-Z][A-Za-z0-9_]*)*$/;

function pickRelation(refs: ConstantReference[]): ReferenceRelation {
  return RELATION_ORDER.find((relation) => refs.some((ref) => ref.relation === relation)) ?? "code";
}

function linesOf(refs: ConstantReference[]): number[] {
  return [...new Set(refs.map((ref) => ref.line))].sort((a, b) => a - b);
}

function groupByFile(refs: ConstantReference[], focusFile: string | undefined): Map<string, ConstantReference[]> {
  const grouped = new Map<string, ConstantReference[]>();
  for (const ref of refs) {
    if (ref.file === focusFile) continue;
    grouped.set(ref.file, [...(grouped.get(ref.file) ?? []), ref]);
  }
  return grouped;
}

function verifiedCaller(node: GraphNode, refsByFile: Map<string, ConstantReference[]>): VerifiedCaller {
  const refs = node.file ? refsByFile.get(node.file) : undefined;
  if (!refs) return { ...node, verification: "unverified" };
  return { ...node, verification: "confirmed", relation: pickRelation(refs), lines: linesOf(refs) };
}

function sourceReferenceEvidence(file: string, lines: number[]) {
  return [{
    provider: "rfe-constant-scan",
    kind: "source_reference" as const,
    file,
    startLine: lines[0],
    description: `Resolves the focus constant at line(s) ${lines.join(", ")}`,
  }];
}

function sourceCaller(file: string, refs: ConstantReference[]): VerifiedCaller {
  const lines = linesOf(refs);
  return {
    id: `source-reference:${file}`,
    kind: "file",
    label: file,
    file,
    startLine: lines[0],
    metadata: {},
    evidence: sourceReferenceEvidence(file, lines),
    addedFromSource: true,
    verification: "confirmed",
    relation: pickRelation(refs),
    lines,
  };
}

function testNodeFromSource(file: string, refs: ConstantReference[]): GraphNode {
  const lines = linesOf(refs);
  return {
    id: `test:${file}`,
    kind: "test",
    label: file,
    file,
    startLine: lines[0],
    metadata: {},
    evidence: sourceReferenceEvidence(file, lines),
  };
}

function mergeRelatedTests(existing: GraphNode[], refsByFile: Map<string, ConstantReference[]>): GraphNode[] {
  const merged = [...existing];
  const seenFiles = new Set(existing.map((node) => node.file).filter((f): f is string => Boolean(f)));
  const seenIds = new Set(existing.map((node) => node.id));
  for (const [file, refs] of refsByFile) {
    if (pickRelation(refs) !== "test") continue;
    const id = `test:${file}`;
    if (seenFiles.has(file) || seenIds.has(id)) continue;
    seenFiles.add(file);
    seenIds.add(id);
    merged.push(testNodeFromSource(file, refs));
  }
  return merged;
}

export function summarize(outcome: ScanOutcome, callers: VerifiedCaller[], addedFromSource: number): ImpactVerification {
  const base = {
    confirmed: callers.filter((caller) => caller.verification === "confirmed").length,
    unverified: callers.filter((caller) => caller.verification === "unverified").length,
    addedFromSource,
    limitations: [...LIMITATIONS],
  };
  return outcome.status === "ok"
    ? { status: "ok", ...base }
    : { status: outcome.status, reason: outcome.reason, ...base };
}

/** Pure verification step: partitions and annotates the provider's callers using a scan outcome. */
export function applyReferenceVerification(
  impact: ImpactReport,
  outcome: ScanOutcome,
  focus: GraphNode | undefined
): VerifiedImpact {
  const refsByFile = outcome.status === "ok"
    ? groupByFile(outcome.references, focus?.file)
    : new Map<string, ConstantReference[]>();
  const textualReferences: GraphNode[] = [];
  const callers: VerifiedCaller[] = [];
  for (const node of impact.directCallers) {
    if (node.file && !node.file.endsWith(".rb")) textualReferences.push(node);
    else callers.push(verifiedCaller(node, refsByFile));
  }
  const listed = new Set(callers.map((caller) => caller.file));
  let addedFromSource = 0;
  for (const [file, refs] of refsByFile) {
    if (listed.has(file)) continue;
    callers.push(sourceCaller(file, refs));
    addedFromSource++;
  }
  const ordered = callers.sort((a, b) => (a.verification === b.verification ? 0 : a.verification === "confirmed" ? -1 : 1));
  return {
    ...impact,
    directCallers: ordered,
    relatedTests: mergeRelatedTests(impact.relatedTests, refsByFile),
    textualReferences,
    verification: summarize(outcome, ordered, addedFromSource),
  };
}

/** Impact for `focusNodeId`, with callers verified against the Ruby source of the repository at `repoPath`. */
export async function computeVerifiedImpact(
  repoPath: string,
  graph: FeatureGraph,
  focusNodeId: string
): Promise<VerifiedImpact> {
  const impact = computeImpact(graph, focusNodeId);
  const focus = graph.nodes.find((node) => node.id === focusNodeId);
  if (!focus?.label || !CONSTANT_NAME.test(focus.label)) {
    return applyReferenceVerification(impact, { status: "skipped", reason: "focus is not a Ruby constant" }, focus);
  }
  return applyReferenceVerification(impact, await scanConstantReferences(repoPath, [focus.label]), focus);
}
