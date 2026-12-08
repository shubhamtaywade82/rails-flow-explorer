# BUG-002: Rails concerns misnamed as Concerns::* services with missing source links

## Overview
Files under `app/*/concerns/` (such as `app/services/concerns/dhanhq_error_handler.rb`) are misclassified as `service:Concerns::DhanhqErrorHandler` and left isolated with zero incoming or outgoing relationships when `rails-ai-context` omits `Called by` or trace sections.

## Problem
Two defects cause concerns and related services to render incorrectly and appear unlinked:
1. `classNameFromFile` in `packages/mcp-adapters/src/railsAiContext/naming.ts` only strips a single top-level directory (`app/services/`), leaving `concerns/` as a `Concerns::` namespace prefix (`Concerns::DhanhqErrorHandler`), and `nodeIdentityFromPath` plus `parseServicesSection` classify it as `service` instead of `concern`.
2. `RepoService.baseGraph` caches the `rails-ai-context` output without linking Ruby source `include`/`prepend`/`extend` mixins, caller references, outgoing repo-defined dependencies, or test references using the existing Prism constant-reference scanner (`packages/core-services/src/constantReferences/`).

## Expected Behavior
- `app/services/concerns/dhanhq_error_handler.rb`, `app/controllers/concerns/*.rb`, `app/models/concerns/*.rb`, and `app/concerns/*.rb` map to `kind: "concern"`, `label: "DhanhqErrorHandler"` (no `Concerns::` prefix), and `id: "concern:DhanhqErrorHandler"`.
- `RepoService.baseGraph` enriches freshly fetched graphs via Prism source scanning (reusing `scanConstantReferences`) to link `includes` (`include`/`prepend`/`extend`), `calls` (cross-file callers and outgoing repo-defined dependencies), and `tested_by` edges with line-cited evidence, while gracefully skipping enrichment if Ruby/Prism or the repo directory is unavailable.
- `GRAPH_CACHE_VERSION` increments so stale `Concerns::*` cached graphs are discarded on startup.

## Actual Behavior
- `app/services/concerns/dhanhq_error_handler.rb` maps to `id: "service:Concerns::DhanhqErrorHandler"`, `kind: "service"`, `label: "Concerns::DhanhqErrorHandler"`.
- Concerns and services without explicit `Called by:` / `rails_search_code` hits appear unlinked even when repo Ruby files `include` or call them or when they call repo-defined services.

## Reproduction
1. Parse a `rails_analyze_feature` `## Services` entry for `app/services/concerns/dhanhq_error_handler.rb`.
2. Observe `node.id === "service:Concerns::DhanhqErrorHandler"` and `node.kind === "service"`.
3. Explore a repo where `app/services/dhan/client.rb` includes `DhanhqErrorHandler` and `dhanhq_error_handler.rb` calls `TelegramNotifier`; observe zero edges linking `DhanhqErrorHandler`.

## Reuse Decisions
| Capability | Decision | Evidence |
|---|---|---|
| Rails file path to class name & node identity mapping | extend | `packages/mcp-adapters/src/railsAiContext/naming.ts:12-67` |
| Feature markdown `Services` section parser | extend | `packages/mcp-adapters/src/railsAiContext/parser.ts:98-127` |
| Prism Ruby AST scanner (`CONSTANT_REFERENCE_SCRIPT`, `scanConstantReferences`) | extend | `packages/core-services/src/constantReferences/script.ts:1-161`, `packages/core-services/src/constantReferences/scan.ts:52-73` |
| Multi-provider graph deduplication and evidence merging (`mergeFeatureGraphs`) | reuse | `packages/graph-core/src/traversal.ts:286-302` |
| Repository graph fetch and cache orchestration (`RepoService.baseGraph`, `CacheStore`) | extend | `packages/core-services/src/repoService.ts:133-145`, `packages/core-services/src/cacheStore.ts:7` |

## Scope

### In Scope
- Fix `classNameFromFile`, `nodeIdentityFromPath`, and `parseServicesSection` in `packages/mcp-adapters` to classify `app/*/concerns/` and `app/concerns/` as `kind: "concern"` without a `Concerns::` namespace prefix, and export `nodeIdentityFromPath` and `classNameFromFile`.
- Extend `packages/core-services` Prism constant-reference scanner (`script.ts`, `scan.ts`) to tag `include`/`prepend`/`extend` mixin references and optionally emit repo constant definitions with file and line ranges.
- Add `enrichGraphFromRubySource` in `packages/core-services` invoked by `RepoService.baseGraph` to link `includes`, `calls`, and `tested_by` relationships with `rfe-prism` line citations, and bump `GRAPH_CACHE_VERSION`.
- Regression tests in `packages/mcp-adapters` and `packages/core-services`.

### Out of Scope
- Changes to `graph-core` schema or `apps/web` frontend components.
- External gem/stdlib constant resolution or dynamic `send`/`constantize` dispatch.
- Full Storyline block grouping from `docs/plans/semantic-storyline-roadmap.md`.

## Functional Requirements
- REQ-001: `classNameFromFile` and `nodeIdentityFromPath` shall map `app/(controllers|services|models|jobs|mailers|workers)/concerns/<path>.rb` and `app/concerns/<path>.rb` to `kind: "concern"` without a `Concerns::` prefix.
- REQ-002: `parseServicesSection` shall use `nodeIdentityFromPath` instead of hardcoding `service:` IDs and kinds.
- REQ-003: `CONSTANT_REFERENCE_SCRIPT` and `scanConstantReferences` shall flag `include`/`prepend`/`extend` arguments with `mixin: true` and return repo-defined constant `definitions` with `file`, `startLine`, and `endLine` when invoked with empty targets.
- REQ-004: `RepoService.baseGraph` shall enrich fetched graphs via Prism source scanning to add `includes`, `calls`, and `tested_by` edges (and missing 1-hop repo peers for focused/isolated nodes) and reconcile `startLine`/`endLine` and true Ruby constant labels, falling back cleanly when Ruby/Prism or the repo is unavailable.
- REQ-005: `GRAPH_CACHE_VERSION` in `CacheStore` shall increment from `3` to `4` so stale cached graphs are invalidated automatically.

## Non-Functional Requirements
- NFR-001: Existing `parseScanOutput` shape and `constant-references.test.ts` contracts remain backward compatible when `definitions` or `mixin` are absent.
- NFR-002: Graph enrichment must stay bounded (at most 30 added 1-hop nodes and under 250 total nodes) and never emit self-loop edges for same-file constant references.
- NFR-003: All four verification commands (`pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`) and `kit verify` pass with zero warnings.

## Acceptance Criteria
- ACC-001: `nodeIdentityFromPath("app/services/concerns/dhanhq_error_handler.rb")` returns `{ id: "concern:DhanhqErrorHandler", kind: "concern", label: "DhanhqErrorHandler" }`, and `parseAnalyzeFeatureOutput` emits `concern:DhanhqErrorHandler` for concern entries under `## Services`.
- ACC-002: `scanConstantReferences(repoRoot, [])` tags `include DhanhqErrorHandler` with `mixin: true` and returns `definitions` with file and line ranges while existing `scanConstantReferences(repoRoot, ["Budget"])` tests remain unchanged.
- ACC-003: Exploring a Ruby fixture repo via `RepoService` links `concern:DhanhqErrorHandler` with incoming `includes` and `calls` edges, outgoing `calls` edges to repo-defined dependencies (`TelegramNotifier`, `Dhan::TokenManager`), and `tested_by` edges with line evidence, without adding self-loops.
- ACC-004: `GRAPH_CACHE_VERSION` equals `4`, invalidating stale version-3 cached graphs, and `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `kit verify` pass.

## Edge Cases
- Self-references inside `dhanhq_error_handler.rb` (`class_methods` calling `DhanhqErrorHandler.token_expired?`) do not create self-loop edges.
- External gem constants (`DhanHQ::TokenExpiredError`, `ActiveSupport::Concern`) are absent from repo `definitions` and do not create spurious nodes.
- Non-existent mock repository paths or environments without Ruby/Prism return the original `fetchGraph` graph without failing.

## Risks
- RISK-001 (low): Adding 1-hop peers on large graphs could bloat the canvas; mitigated by restricting new 1-hop peer additions to small/focused graphs (`<= 40` nodes) or currently isolated nodes (`0` edges), capped at 30 added nodes.

## Open Questions
- Q-001: Should `concerns` nested namespaces like `app/services/concerns/dhan/error_handler.rb` preserve `Dhan::ErrorHandler`? Decision: yes, only the `concerns/` autoload directory segment is stripped. (resolved)
