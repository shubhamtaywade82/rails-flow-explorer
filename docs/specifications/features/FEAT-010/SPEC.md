# FEAT-010: S0 Correctness — Complete Source Locations

## Overview
Close the S0 phase of the Semantic Storyline roadmap (`docs/plans/semantic-storyline-roadmap.md`). Two of S0's three items already hold and are covered by tests. This feature closes the third, complete source locations, and brings the one file over the line limit under the code standard.

## Problem
- Evidence from `rails-ai-context` never carries a line. `rails_metadata` evidence has 9 construction sites in `packages/mcp-adapters/src/railsAiContext/parser.ts` and `traceParser.ts`; 0 of 9 set `startLine`. A Storyline block or source inspector cannot open the line it cites.
- Node line spans come only from the Prism enrichment (`enrichNodeSpans` in `packages/core-services/src/graphEnrichment.ts`), and only when the Prism scan succeeds and a definition matches the node's file. Nothing reports how many nodes or evidence records are left without a location.
- `packages/graph-core/src/traversal.ts` is 332 lines. The limit is 300.

## Already in place (verified, no change required)
- Sequence traversal follows only `routes_to`, `calls` and `enqueues` (`FLOW_EDGE_KINDS` in `traversal.ts`). Covered by `graph-core.test.ts`, "builds sequence steps over flow edges only and excludes data/schema links".
- Impact separates invocation callers from data, association and test impact. `ImpactReport` carries `directCallers`, `mixinConsumers`, `dataDependents` and `relatedTests`. Covered by `graph-core.test.ts`, "separates invocation callers from data/association/test impact".

These two tests are acceptance evidence for this feature: they must pass unchanged.

## Scope

### In Scope
- Resolve `startLine` for `rails_metadata` evidence from the repository source where the owning symbol or route is found there.
- Report how many evidence records carry a line and how many are unlocated.
- Split `traversal.ts` so that every file is at or under 300 lines, with no behaviour change.

### Out of Scope
- Edge `resolution` labels (S1).
- New edge kinds (S3) and Prism scanner changes beyond what line resolution needs.
- Storyline UI, source inspector changes (S5–S7).
- Trace parsing changes beyond the evidence lines.

## Functional Requirements
- REQ-001: For each `rails_metadata` evidence record that has a `file`, the adapter sets `startLine` when the owning symbol (model, controller, job, callback owner) is declared in that file. Otherwise `startLine` stays unset. The adapter never guesses a line.
- REQ-002: Route evidence resolves to the single line in `config/routes.rb` that declares the route's verb and path. If zero or more than one line matches, `startLine` stays unset.
- REQ-003: The graph states how many evidence records carry a line and how many are unlocated. An unlocated count is reported, never silently dropped. Where this count lives (a coverage record or graph metadata) is decided in TASK-003 and recorded in `docs/graph-schema.md`.
- REQ-004: `traversal.ts` is split into modules of at most 300 lines. Exported behaviour is unchanged.

## Non-Functional Requirements
- NFR-001: Files stay at or under 300 lines; functions at or under 30 lines.
- NFR-002: Line resolution reads only files inside the registered repository root, under the existing `fs.realpath` containment rule, and blocks `.env*`, credential and key files.
- NFR-003: Line resolution is static text matching. It does not execute Ruby.

## Acceptance Criteria
- ACC-001: `pnpm test` passes, and the two S0 tests listed above pass without edits.
- ACC-002: A fixture `config/routes.rb` with one declaration of `orders#create` resolves that route to its line. A fixture with two identical declarations leaves `startLine` unset.
- ACC-003: A model or controller declared in its file gets `startLine` from that file. A fixture graph reports a non-zero unlocated count when a record cannot be located.
- ACC-004: `wc -l packages/graph-core/src/traversal.ts` and every file it splits into is at or under 300 lines.
- ACC-005: `pnpm lint`, `pnpm typecheck` and `pnpm build` pass.

## Risks
- Text matching can pick the wrong line when a route is declared twice. REQ-002 refuses ambiguous matches, so the cost is an unlocated record, not a wrong line.
- Reporting unlocated counts changes the graph output shape, so the cache version must be bumped (`GRAPH_CACHE_VERSION`).

## Decisions
- **Unlocated count location (TASK-003, decided):** a graph-level `sourceLocations: { located, unlocated }` field on `FeatureGraph`, not a coverage record. Coverage describes whether a capability answered; the count spans every capability's evidence. The count covers `rails_metadata` records that cite a file and is taken from the final graph. Recorded in `docs/graph-schema.md`. `GRAPH_CACHE_VERSION` moved to 9.
