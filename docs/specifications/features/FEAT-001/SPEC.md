# FEAT-001: Rails Flow Explorer Workbench

## Overview
Build `rails-flow-explorer` as a local-first interactive code and feature flow workbench for Ruby on Rails repositories. The system connects to `rails-ai-context` over MCP stdio with a sanitized environment, normalizes routes, controllers, callbacks, services, models, tables, jobs, and tests into an evidence-backed `FeatureGraph`, caches snapshots in SQLite, and renders five synchronized visual modes in a React Flow UI with a source-range and evidence inspector.

## Problem
Existing Rails diagramming tools focus narrowly on static ActiveRecord/MVC diagrams and miss service objects, POROs, concerns, callbacks, background jobs, and evidence trails, while raw MCP tool text is difficult to explore visually across feature boundaries. Developers need an interactive, evidence-backed flow workbench over a single normalized graph contract.

## Scope

### In Scope
- Normalized `FeatureGraph` contract (`packages/graph-core`) with Zod schemas, mode slicing (`feature_flow`, `call_graph`, `sequence_view`, `data_flow`, `impact_analysis`), shortest-path BFS, impact computation, and provider merging.
- Sanitized MCP stdio adapter (`packages/mcp-adapters`) for `rails-ai-context` parsing `analyze_feature`, `routes`, `controllers`, `service_pattern`, `job_pattern`, `search_code` (`trace`), `model_details`, and `dependency_graph` into normalized nodes/edges with `explicit` / `inferred` confidence and evidence.
- Local API server (`apps/server`) using Fastify, `node:sqlite` caching, git revision inspection, and repository-contained `fs.realpath` source reading that denies `.env*`, credentials, and path traversal.
- Interactive workbench UI (`apps/web`) built with React, TypeScript, Vite, `@xyflow/react`, and `@dagrejs/dagre` providing repository selection, feature search, 5 visual modes, component/confidence filters, path highlighting, and a Source/Relationships/Evidence inspector.
- End-to-end validation against `/home/nemesis/projects/developer-tools/sentinel-vault`.

### Out of Scope
- `ruby-console-mcp` or arbitrary Ruby code execution.
- AI chat panels, autonomous code editing, or write operations on target repositories.
- Runtime OpenTelemetry / AppMap execution tracing (deferred to future phase; schema reserves `observed` / `runtime_observation` types only).
- Multi-user authentication or remote hosting.

## Acceptance Criteria
- **ACC-001**: `packages/graph-core` validates `FeatureGraph` payloads via Zod, projects all 5 visual modes, finds shortest paths between two symbols, computes transitive impact + tests, and merges multi-provider graphs cleanly.
- **ACC-002**: `packages/mcp-adapters` spawns `rails-ai-context serve` with a secret-stripped environment and deterministically converts `rails-ai-context` tool outputs into normalized `FeatureGraph` nodes and edges with source/metadata evidence.
- **ACC-003**: `apps/server` registers local Rails repos, caches graphs in `storage/cache/explorer.db` via `node:sqlite`, serves `/api/repos/:repoId/graph` and `/api/repos/:repoId/source`, and rejects path traversal or secret file reads (`.env*`, `*.key`, `config/credentials*`) with HTTP 403.
- **ACC-004**: `apps/web` renders the interactive React Flow canvas, supports switching across all 5 visual modes, filtering by node/edge/confidence, inspecting exact source ranges, relationships, and evidence, and passes Vitest + React Testing Library checks.
- **ACC-005**: End-to-end verification against `/home/nemesis/projects/developer-tools/sentinel-vault` queries real Rails features (`secret`, `connection`), serves live graph + source snippets via the API, and passes `pnpm test`, `pnpm lint`, `pnpm typecheck`, and `pnpm build`.
