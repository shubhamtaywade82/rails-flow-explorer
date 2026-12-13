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

### Source Lines for `rails_metadata` Evidence
A `rails_metadata` record that cites a `file` gets `startLine` only when the line is read from the repository and is unambiguous. The resolver never guesses:
- **Route** (`route` node): the single line in `config/routes.rb` that starts with the verb (`get`, `post`, `put`, `patch`, `delete`) and quotes the route path, with or without its leading slash. Zero or several matching lines leave the line unset. Resource routes declare no literal path, so they stay unlocated.
- **Owner** (model, controller, job, concern, mailer, service, or the owner of a `Owner#hook` callback): the single `class` or `module` line in the cited file that declares the owner's last constant segment. Declared twice, or only in a comment, means unlocated.
- Files are read through the repository containment rules: `.env`, credential, key and database-config files are refused, and a path that escapes the root is refused. A refused or missing file leaves its records unlocated.

Edge `rails_metadata` evidence and records without a `file` are not resolved.

## Source Location Summary
`sourceLocations` reports `{ located, unlocated }` over every `rails_metadata` evidence record that cites a file, across nodes and edges. A located record has a `startLine`; an unlocated one does not. The count is taken from the final graph, after enrichment, so it matches what the cache stores. Records that cite no file, and whole-file evidence (`source_reference`, `static_analysis`), are outside the count.

The count lives on the graph rather than in a coverage record. Coverage describes whether a capability answered; this count spans every capability. A non-zero `unlocated` is a reported gap, not a failure.

## Capability Coverage
`coverage` lists, for each provider capability queried, whether it answered (`available` or `unavailable`), how many edges it contributed, and how many it withdrew because they fell outside the feature (`withdrawnEdges`). An `unavailable` entry carries a fixed reason, never raw tool output.

The YARD provider reports `yard_docs`. When `RFE_YARD=off` or `yard` cannot run, the entry is `unavailable` and the graph makes no documentation claim. Documentation coverage is never shown as `0%` for an unavailable run. A `yard_docs` entry with `status: "available"` means YARD ran; it does not mean every class is documented.
