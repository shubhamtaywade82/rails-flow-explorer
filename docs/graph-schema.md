# Normalized Graph Schema

Every provider adapter emits the same `FeatureGraph` structure defined in `packages/graph-core/src/schema.ts`.

## Confidence Levels
Every `GraphEdge` carries a `confidence` classification so static guesses are never presented as proven runtime traces:
- **`explicit`**: Established directly from Rails framework metadata or source declarations (e.g., `routes_to`, `belongs_to`, `has_many`, model-to-table `depends_on`).
- **`inferred`**: Established by static analysis or naming/AST tracing (e.g., `calls`, `writes`, `tested_by`).
- **`observed`**: Reserved for actual runtime execution telemetry (future OpenTelemetry / AppMap layer).

## Evidence Citations
Each node and edge carries `GraphEvidence[]` entries (`provider`, `kind`, optional `file`/`startLine`/`endLine`, and `description`) so the inspector drawer always shows why a relationship exists. An edge with an empty `evidence` array fails schema validation.

## Capability Coverage
`coverage` lists, for each provider capability queried, whether it answered (`available` or `unavailable`), how many edges it contributed, and how many it withdrew because they fell outside the feature (`withdrawnEdges`). An `unavailable` entry carries a fixed reason, never raw tool output.
