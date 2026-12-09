import type { EdgeKind } from "./schema.js";

/** Edges that carry a data or schema relationship rather than a runtime invocation. */
export const DATA_EDGE_KINDS = new Set<EdgeKind>(["reads", "writes", "belongs_to", "has_many", "has_one", "depends_on"]);

/** Edges that record one node invoking another. */
export const CALL_EDGE_KINDS = new Set<EdgeKind>(["routes_to", "calls", "enqueues"]);

/** Edges that form the ordered static request flow used by sequence views. */
export const FLOW_EDGE_KINDS = new Set<EdgeKind>(["routes_to", "calls", "enqueues"]);
