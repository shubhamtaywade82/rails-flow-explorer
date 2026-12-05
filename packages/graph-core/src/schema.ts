import { z } from "zod";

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
  evidence: z.array(GraphEvidenceSchema),
});

export type GraphEdge = z.infer<typeof GraphEdgeSchema>;

function assertLineRange(
  container: { file?: string | undefined; startLine?: number | undefined; endLine?: number | undefined },
  where: string,
  ctx: z.RefinementCtx
): void {
  if (container.startLine !== undefined && container.endLine !== undefined && container.startLine > container.endLine) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [where, "startLine"],
      message: `startLine (${container.startLine}) must be <= endLine (${container.endLine})`,
    });
  }
}

/** Collect node IDs while reporting duplicate IDs and invalid line ranges. */
function checkNodeIntegrity(graph: Pick<FeatureGraph, "nodes">, ctx: z.RefinementCtx): Set<string> {
  const nodeIds = new Set<string>();
  for (const node of graph.nodes) {
    if (nodeIds.has(node.id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["nodes"], message: `duplicate node id: ${node.id}` });
    }
    nodeIds.add(node.id);
    assertLineRange(node, `node ${node.id}`, ctx);
    node.evidence.forEach((ev, idx) => assertLineRange(ev, `node ${node.id} evidence ${idx}`, ctx));
  }
  return nodeIds;
}

/** Report duplicate edge IDs, dangling endpoints, and invalid line ranges. */
function checkEdgeIntegrity(graph: Pick<FeatureGraph, "edges">, nodeIds: Set<string>, ctx: z.RefinementCtx): void {
  const edgeIds = new Set<string>();
  for (const edge of graph.edges) {
    if (edgeIds.has(edge.id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["edges"], message: `duplicate edge id: ${edge.id}` });
    }
    edgeIds.add(edge.id);
    for (const endpoint of [edge.source, edge.target] as const) {
      if (!nodeIds.has(endpoint)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["edges", edge.id], message: `edge references missing node: ${endpoint}` });
      }
    }
    edge.evidence.forEach((ev, idx) => assertLineRange(ev, `edge ${edge.id} evidence ${idx}`, ctx));
  }
}

/** Validate graph shape plus structural integrity: unique IDs, existing endpoints, and line ranges. */
export const FeatureGraphSchema = z
  .object({
    repository: z.string().min(1),
    revision: z.string().min(1),
    query: z.string().min(1),
    nodes: z.array(GraphNodeSchema),
    edges: z.array(GraphEdgeSchema),
    generatedAt: z.string().min(1),
    providers: z.array(z.string()),
    warnings: z.array(z.string()).optional(),
  })
  .superRefine((graph, ctx) => {
    const nodeIds = checkNodeIntegrity(graph, ctx);
    checkEdgeIntegrity(graph, nodeIds, ctx);
  });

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
  dataDependents?: GraphNode[];
  relatedTests: GraphNode[];
  graph: FeatureGraph;
}
