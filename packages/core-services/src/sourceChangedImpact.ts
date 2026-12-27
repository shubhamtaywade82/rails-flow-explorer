import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";
import { nodeIdentityFromPath } from "@rails-flow-explorer/mcp-adapters";
import { changedFocusImpacts, normalizeChangedPath } from "./changedImpact.js";
import { mergeVerifiedChange, type VerifiedChangedImpact } from "./changedImpactVerification.js";
import type { ConstantDefinition, ConstantScan } from "./constantReferences/scan.js";
import { applyReferenceVerification, type ImpactVerification, type ScanOutcome } from "./impactVerification.js";

/** What only the application's own graph can tell. An answer from source names these and leaves them out. */
const NOT_COMPUTED = ["transitiveCallers", "mixinConsumers", "dataDependents", "textualReferences"] as const;
type NotComputed = (typeof NOT_COMPUTED)[number];

/** Changed-file impact read from the Ruby source alone: the confirmed callers and tests, and what it leaves out. */
export interface SourceChangedImpact extends Omit<VerifiedChangedImpact, NotComputed> {
  scope: "source";
  notComputed: NotComputed[];
}

type SuccessfulScan = Extract<ConstantScan, { status: "ok" }>;

const SOURCE_ONLY_NOTE =
  "Read from source only: callers and tests that never name the class, such as those that reach it through an association, are missing here. Ask without sourceOnly for the full answer.";

/** A name or path without what Rails inflections change, so that activitypub/parser and ActivityPub::Parser match. */
const plain = (text: string): string => text.replace(/_/g, "").toLowerCase();

/** The constant that a file's path names, when the file defines it. The longest match wins: Api::User over User. */
export function definitionNamedByPath(file: string, definitions: readonly ConstantDefinition[]): ConstantDefinition | undefined {
  const asPath = plain(`/${file.replace(/\.rb$/, "")}`);
  return definitions
    .filter((def) => def.file === file && asPath.endsWith(`/${plain(def.name.replaceAll("::", "/"))}`))
    .sort((a, b) => b.name.length - a.name.length)[0];
}

export function symbolOf(definition: ConstantDefinition): GraphNode {
  const { name, file, startLine, endLine } = definition;
  const { kind } = nodeIdentityFromPath(file);
  return {
    id: kind === "file" ? `file:${file}` : `${kind}:${name}`,
    kind,
    label: name,
    file,
    startLine,
    endLine,
    metadata: {},
    evidence: [{ provider: "rfe-constant-scan", kind: "source_reference", file, startLine, endLine, description: `Defines ${name}` }],
  };
}

/** What the source scan could not read or name among +files+, so that an empty list is not taken for "none". */
export function unreadNotes(files: readonly string[], symbols: readonly GraphNode[], parseErrors: readonly string[]): string[] {
  const named = new Set(symbols.map((symbol) => symbol.file));
  const broken = files.filter((file) => parseErrors.includes(file));
  const unnamed = files.filter((file) => !named.has(file));
  return [
    ...broken.map((file) => `${file} has a syntax error, so what it defines and uses may be read only in part.`),
    ...unnamed.map((file) => `No class named by the path in ${file}, so no callers were looked for.`),
  ];
}

/** Drops what is said of a list that this answer does not give. */
function withoutTransitiveCaveat(verification: ImpactVerification): ImpactVerification {
  return { ...verification, limitations: verification.limitations.filter((text) => !text.startsWith("Transitive callers")) };
}

/** Blast radius of +changedFiles+ from one scan of the Ruby source. +scan+ holds every definition and reference. */
export function computeSourceChangedImpact(
  scan: SuccessfulScan,
  snapshot: { repository: string; revision: string },
  changedFiles: readonly string[],
): SourceChangedImpact {
  const files = [...new Set(changedFiles.map(normalizeChangedPath))];
  const symbols = files.flatMap((file) => {
    const definition = definitionNamedByPath(file, scan.definitions ?? []);
    return definition ? [symbolOf(definition)] : [];
  });
  const graph: FeatureGraph = { ...snapshot, query: "", nodes: symbols, edges: [], generatedAt: "", providers: [] };
  const outcome: ScanOutcome = symbols.length > 0
    ? scan
    : { status: "skipped", reason: "no changed file defines the class that its path names" };
  const changed = changedFocusImpacts(graph, files);
  const verified = changed.focuses.map(({ focus, impact }) =>
    applyReferenceVerification(impact, { ...scan, references: scan.references.filter((ref) => ref.resolved === focus.label) }, focus));
  const merged = mergeVerifiedChange(changed, outcome, verified);
  return {
    repository: merged.repository,
    revision: merged.revision,
    changedFiles: merged.changedFiles,
    matchedSymbols: merged.matchedSymbols,
    directCallers: merged.directCallers,
    relatedTests: merged.relatedTests,
    scope: "source",
    notComputed: [...NOT_COMPUTED],
    verification: withoutTransitiveCaveat(merged.verification),
    unverifiedNotes: [...unreadNotes(files, symbols, scan.parseErrors), SOURCE_ONLY_NOTE, ...merged.unverifiedNotes],
  };
}
