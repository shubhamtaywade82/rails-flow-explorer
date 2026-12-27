import { z } from "zod/v3";

export const NODE_KINDS = [
  "route",
  "middleware",
  "controller",
  "callback",
  "service",
  "concern",
  "model",
  "job",
  "mailer",
  "event",
  "external_api",
  "database_table",
  "test",
  "method",
  "file",
] as const;

export const EDGE_KINDS = [
  "routes_to",
  "calls",
  "includes",
  "inherits",
  "reads",
  "writes",
  "enqueues",
  "renders",
  "belongs_to",
  "has_many",
  "has_one",
  "tested_by",
  "depends_on",
] as const;

export const EVIDENCE_KINDS = [
  "source_reference",
  "rails_metadata",
  "static_analysis",
  "yard_doc",
  "runtime_observation",
] as const;

export const CONFIDENCE_LEVELS = ["explicit", "inferred", "observed"] as const;

export const EXPLORER_MODES = [
  "feature_flow",
  "call_graph",
  "sequence_view",
  "data_flow",
  "impact_analysis",
] as const;

export const NodeKindSchema = z.enum(NODE_KINDS);
export const EdgeKindSchema = z.enum(EDGE_KINDS);
export const EvidenceKindSchema = z.enum(EVIDENCE_KINDS);
export const ConfidenceLevelSchema = z.enum(CONFIDENCE_LEVELS);
export const ExplorerModeSchema = z.enum(EXPLORER_MODES);

export type NodeKind = z.infer<typeof NodeKindSchema>;
export type EdgeKind = z.infer<typeof EdgeKindSchema>;
export type EvidenceKind = z.infer<typeof EvidenceKindSchema>;
export type ConfidenceLevel = z.infer<typeof ConfidenceLevelSchema>;
export type ExplorerMode = z.infer<typeof ExplorerModeSchema>;

export const GraphEvidenceSchema = z.object({
  provider: z.string().min(1),
  kind: EvidenceKindSchema,
  file: z.string().optional(),
  startLine: z.number().int().positive().optional(),
  endLine: z.number().int().positive().optional(),
  description: z.string().min(1),
});

export type GraphEvidence = z.infer<typeof GraphEvidenceSchema>;

export const GraphNodeSchema = z.object({
  id: z.string().min(1),
  kind: NodeKindSchema,
  label: z.string().min(1),
  file: z.string().optional(),
  startLine: z.number().int().positive().optional(),
  endLine: z.number().int().positive().optional(),
  metadata: z.record(z.unknown()),
  evidence: z.array(GraphEvidenceSchema),
});

export type GraphNode = z.infer<typeof GraphNodeSchema>;

export const GraphEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  kind: EdgeKindSchema,
  confidence: ConfidenceLevelSchema,
  evidence: z.array(GraphEvidenceSchema).min(1, "Every edge needs at least one evidence record"),
});

export type GraphEdge = z.infer<typeof GraphEdgeSchema>;

function checkLineSpan(
  startLine: number | undefined,
  endLine: number | undefined,
  label: string,
  ctx: z.RefinementCtx
): void {
  if (startLine !== undefined && endLine !== undefined && startLine > endLine) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Invalid line range on ${label}` });
  }
}

function validateGraphIntegrity(graph: { nodes: GraphNode[]; edges: GraphEdge[] }, ctx: z.RefinementCtx): void {
  const nodeIds = new Set<string>();
  for (const node of graph.nodes) {
    if (nodeIds.has(node.id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate node ID: ${node.id}` });
    }
    nodeIds.add(node.id);
    checkLineSpan(node.startLine, node.endLine, node.id, ctx);
    for (const ev of node.evidence) checkLineSpan(ev.startLine, ev.endLine, node.id, ctx);
  }
  const edgeIds = new Set<string>();
  for (const edge of graph.edges) {
    if (edgeIds.has(edge.id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate edge ID: ${edge.id}` });
    }
    edgeIds.add(edge.id);
    if (!nodeIds.has(edge.source)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Edge ${edge.id} references missing source: ${edge.source}` });
    }
    if (!nodeIds.has(edge.target)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Edge ${edge.id} references missing target: ${edge.target}` });
    }
  }
}

/** Whether one provider capability answered for this query, and how many edges it withdrew from the feature. */
export const CapabilityCoverageSchema = z.object({
  provider: z.string().min(1),
  capability: z.string().min(1),
  status: z.enum(["available", "unavailable"]),
  edges: z.number().int().nonnegative(),
  withdrawnEdges: z.number().int().nonnegative(),
  /** Fixed, coarse reason for an unavailable capability. Never raw tool output. */
  reason: z.string().min(1).optional(),
});

export type CapabilityCoverage = z.infer<typeof CapabilityCoverageSchema>;

/**
 * How many rails_metadata evidence records that cite a file carry a line (`located`) and how many do not
 * (`unlocated`). Records that cite no file are outside the count: they cannot be located by definition.
 */
export const SourceLocationSummarySchema = z.object({
  located: z.number().int().nonnegative(),
  unlocated: z.number().int().nonnegative(),
});

export type SourceLocationSummary = z.infer<typeof SourceLocationSummarySchema>;

export const FeatureGraphSchema = z.object({
  repository: z.string().min(1),
  revision: z.string().min(1),
  query: z.string().min(1),
  nodes: z.array(GraphNodeSchema),
  edges: z.array(GraphEdgeSchema),
  generatedAt: z.string().min(1),
  providers: z.array(z.string()),
  /** Provenance notices, such as "static analysis only" when the application could not boot. */
  notes: z.array(z.string()).optional(),
  /** Per-capability availability for this query. Absent on graphs built without coverage reporting. */
  coverage: z.array(CapabilityCoverageSchema).optional(),
  /** Line coverage of this graph's rails_metadata evidence. Absent on graphs built without the summary. */
  sourceLocations: SourceLocationSummarySchema.optional(),
}).superRefine(validateGraphIntegrity);

export type FeatureGraph = z.infer<typeof FeatureGraphSchema>;

export interface SequenceStep {
  order: number;
  edgeId: string;
  fromNodeId: string;
  fromLabel: string;
  toNodeId: string;
  toLabel: string;
  edgeKind: EdgeKind;
  confidence: ConfidenceLevel;
  description: string;
}

export interface ImpactReport {
  focusNodeId: string;
  directCallers: GraphNode[];
  transitiveCallers: GraphNode[];
  mixinConsumers?: GraphNode[];
  dataDependents?: GraphNode[];
  relatedTests: GraphNode[];
  graph: FeatureGraph;
}
