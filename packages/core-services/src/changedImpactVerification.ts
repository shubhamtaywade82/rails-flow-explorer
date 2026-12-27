import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";
import {
  assembleChangedImpact,
  changedFocusImpacts,
  normalizeChangedPath,
  type ChangedFocusImpacts,
  type ChangedImpactReport,
} from "./changedImpact.js";
import { scanConstantReferences, type ConstantScan, type ReferenceRelation } from "./constantReferences/scan.js";
import {
  applyReferenceVerification,
  CONSTANT_NAME,
  RELATION_ORDER,
  summarize,
  type ImpactVerification,
  type ScanOutcome,
  type VerifiedCaller,
  type VerifiedImpact,
} from "./impactVerification.js";

/** Changed-file impact with callers verified against source. Same contract as `VerifiedImpact`, for the whole change. */
export interface VerifiedChangedImpact extends Omit<ChangedImpactReport, "directCallers"> {
  directCallers: VerifiedCaller[];
  textualReferences: GraphNode[];
  verification: ImpactVerification;
}

function isConstantFocus(focus: GraphNode): boolean {
  // A file node's label is its path, which is never a constant name. A class under app/poros has kind "file" too.
  return CONSTANT_NAME.test(focus.label);
}

/** The scan outcome as seen from one changed symbol: only references that resolve to that symbol's constant. */
function outcomeForFocus(outcome: ScanOutcome, focus: GraphNode): ScanOutcome {
  if (outcome.status !== "ok") return outcome;
  if (!isConstantFocus(focus)) return { status: "skipped", reason: "focus is not a Ruby constant" };
  return { ...outcome, references: outcome.references.filter((ref) => ref.resolved === focus.label) };
}

function combineCallers(a: VerifiedCaller, b: VerifiedCaller): VerifiedCaller {
  if (a.verification !== "confirmed" && b.verification !== "confirmed") return { ...a, verification: "unverified" };
  const primary = a.verification === "confirmed" ? a : b;
  const lines = [...new Set([...(a.lines ?? []), ...(b.lines ?? [])])].sort((x, y) => x - y);
  const merged: VerifiedCaller = { ...primary, verification: "confirmed", lines };
  const relation: ReferenceRelation | undefined = RELATION_ORDER.find((r) => r === a.relation || r === b.relation);
  return relation ? { ...merged, relation } : merged;
}

/** One entry per caller; a caller reported for several changed symbols keeps the strongest verdict. Confirmed first. */
function mergeCallers(callers: VerifiedCaller[]): VerifiedCaller[] {
  const byId = new Map<string, VerifiedCaller>();
  for (const caller of callers) {
    const prior = byId.get(caller.id);
    byId.set(caller.id, prior ? combineCallers(prior, caller) : caller);
  }
  return [...byId.values()].sort((x, y) => (x.verification === y.verification ? 0 : x.verification === "confirmed" ? -1 : 1));
}

function dedupeById<T extends GraphNode>(nodes: T[]): T[] {
  const byId = new Map<string, T>();
  for (const node of nodes) if (!byId.has(node.id)) byId.set(node.id, node);
  return [...byId.values()];
}

/** Marks a caller that only the reference scan reports, whether it is listed by its file or by the class in it. */
function markSourceOnly(caller: VerifiedCaller): VerifiedCaller {
  const sourceOnly = caller.evidence.length > 0 && caller.evidence.every((item) => item.provider === "rfe-constant-scan");
  return sourceOnly ? { ...caller, addedFromSource: true } : caller;
}

/** Changed symbols and changed files are never callers of the change. */
function outsideTheChange(changed: ChangedFocusImpacts): (node: GraphNode) => boolean {
  const ids = new Set(changed.matchedSymbols.map((n) => n.id));
  const files = new Set(changed.changedFiles);
  return (node) => !ids.has(node.id) && !(node.file && files.has(normalizeChangedPath(node.file)));
}

/** The blast radius of the whole change from the verified impact of each changed symbol. */
export function mergeVerifiedChange(changed: ChangedFocusImpacts, outcome: ScanOutcome, verified: VerifiedImpact[]): VerifiedChangedImpact {
  const base = assembleChangedImpact(changed);
  const outside = outsideTheChange(changed);
  const directCallers = mergeCallers(verified.flatMap((v) => v.directCallers).filter(outside)).map(markSourceOnly);
  const addedFromSource = directCallers.filter((c) => c.addedFromSource).length;
  return {
    ...base,
    directCallers,
    relatedTests: dedupeById(verified.flatMap((v) => v.relatedTests).filter(outside)),
    textualReferences: dedupeById(verified.flatMap((v) => v.textualReferences).filter(outside)),
    verification: summarize(outcome, directCallers, addedFromSource),
  };
}

/**
 * Blast radius of a change, with callers verified against the Ruby source. One scan serves every changed symbol whose
 * label is a Ruby constant. A change with no such symbol reports verification `skipped`, not an empty confirmed list.
 * +scanned+ is a scan of every reference that the caller already holds; without it, the changed classes are scanned here.
 */
export async function computeVerifiedChangedImpact(
  repoPath: string,
  graph: FeatureGraph,
  changedFiles: string[],
  scanned?: ConstantScan
): Promise<VerifiedChangedImpact> {
  const changed = changedFocusImpacts(graph, changedFiles);
  const targets = [...new Set(changed.focuses.map((entry) => entry.focus).filter(isConstantFocus).map((f) => f.label))];
  const outcome: ScanOutcome = targets.length === 0
    ? { status: "skipped", reason: "no changed symbol is a Ruby constant" }
    : scanned ?? await scanConstantReferences(repoPath, targets);
  const verified = changed.focuses.map(({ focus, impact }) =>
    applyReferenceVerification(impact, outcomeForFocus(outcome, focus), focus)
  );
  return mergeVerifiedChange(changed, outcome, verified);
}
