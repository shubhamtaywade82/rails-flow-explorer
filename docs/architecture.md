# Architecture — Rails Flow Explorer

`rails-flow-explorer` is a local-first workbench for exploring Ruby on Rails features, call graphs, data models, and change impact across MVC and non-MVC layers.

## Components

1. **`packages/graph-core`**:
   - Zod-validated normalized graph contract (`FeatureGraph`, `GraphNode`, `GraphEdge`, `GraphEvidence`, `ConfidenceLevel`).
   - Deterministic graph projection (`sliceByMode`), `buildSequenceSteps`, shortest-path BFS (`findShortestPath`), upstream impact analysis (`computeImpact`), and multi-provider merging (`mergeFeatureGraphs`).
2. **`packages/mcp-adapters`**:
   - Secret-stripping environment sanitizer (`buildSanitizedEnv`).
   - Stdio MCP client (`connectStdioMcp`) spawning `rails-ai-context serve --app-path=<repoRoot>`.
   - Deterministic parsers converting `rails_analyze_feature`, `rails_dependency_graph`, `rails_get_job_pattern`, and `rails_search_code` (`match_type: "trace"`) into normalized `FeatureGraph` objects.
3. **`apps/server`**:
   - Fastify API exposing `/api/repos`, `/api/repos/:repoId/graph`, `/api/repos/:repoId/path`, `/api/repos/:repoId/source`, and `/api/repos/:repoId/reindex`.
   - Built-in `node:sqlite` (`DatabaseSync`) cache stored in `storage/cache/explorer.db` keyed by `(repo_id, query, revision)`.
   - Repository-contained source reader (`readRepositorySource`).
4. **`apps/web`**:
   - Vite + React + TypeScript + `@xyflow/react` + `@dagrejs/dagre` interactive workbench supporting 5 synchronized modes (`Feature Flow`, `Call Graph`, `Sequence View`, `Data Flow`, `Impact Analysis`), filtering, shortest-path highlighting, and Source/Relationships/Evidence inspection.
