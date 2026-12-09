# Normalized Graph Schema

Every provider adapter emits the same `FeatureGraph` structure defined in `packages/graph-core/src/schema.ts`.

## Confidence Levels
Every `GraphEdge` carries a `confidence` classification so static guesses are never presented as proven runtime traces:
- **`explicit`**: Established directly from Rails framework metadata or source declarations (e.g., `routes_to`, `belongs_to`, `has_many`, model-to-table `depends_on`).
- **`inferred`**: Established by static analysis or naming/AST tracing (e.g., `calls`, `writes`, `tested_by`).
- **`observed`**: Reserved for actual runtime execution telemetry (future OpenTelemetry / AppMap layer).

## Evidence Citations
Each node and edge carries `GraphEvidence[]` entries (`provider`, `kind`, optional `file`/`startLine`/`endLine`, and `description`) so the inspector drawer always shows why a relationship exists. An edge with an empty `evidence` array fails schema validation.

Documentation evidence has kind `yard_doc`, provider `rfe-yard`, and the YARD summary sentence as its description. It is attached only to class and module nodes whose file and constant name match a documented YARD object. It never creates an edge, because a docstring is not a relationship.

## Capability Coverage
`coverage` lists, for each provider capability queried, whether it answered (`available` or `unavailable`), how many edges it contributed, and how many it withdrew because they fell outside the feature (`withdrawnEdges`). An `unavailable` entry carries a fixed reason, never raw tool output.

The YARD provider reports `yard_docs`. When `RFE_YARD=off` or `yard` cannot run, the entry is `unavailable` and the graph makes no documentation claim. Documentation coverage is never shown as `0%` for an unavailable run. A `yard_docs` entry with `status: "available"` means YARD ran; it does not mean every class is documented.
