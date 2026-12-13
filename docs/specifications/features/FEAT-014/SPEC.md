# FEAT-014: Repository freshness and dirty-checkout provenance contract (RFE-001, RFE-002)

## Overview
Expose deterministic repository freshness (`recordedRevision` vs `currentRevision`, `dirty`, `stale`) in `RepoService` and `rfe_health`, mark dirty checkouts on `rfe_list_repositories`, and annotate dirty-checkout envelopes consistently across exploration tools.

## Problem
1. `packages/core-services/src/repoService.ts:114-116` exposes only stored `RepoRecord` metadata without comparing cached revisions against live Git HEAD/worktree state for health checks.
2. `packages/mcp-server/src/tools.ts:78-98` does not report repository `dirty` or `stale` counts in `rfe_health`.
3. `packages/mcp-server/src/tools.ts:126-260` does not surface an explicit `unverifiedNotes` warning when graph/symbol/impact results come from a dirty working tree (`+dirty.`).

## Reuse Decisions
| Capability | Decision | Evidence |
|---|---|---|
| Git snapshot & dirty hash (`readGitSnapshot`, `RepoService`) | extend | `packages/core-services/src/repoService.ts:57-120` |
| `rfe_health`, `rfe_list_repositories`, & envelope helpers | extend | `packages/mcp-server/src/tools.ts:78-165`, `packages/mcp-server/src/toolHelpers.ts:65-82` |
| Core-services & MCP server test suites | extend | `packages/core-services/test/runtime.test.ts:1-118`, `packages/mcp-server/test/mcp-server.test.ts:1-120` |

## Scope

### In Scope
- Add `inspectFreshness()` to `RepoService` (`packages/core-services/src/repoService.ts`) returning `{ id, name, branch, recordedRevision, currentRevision, dirty, stale }` for registered repositories.
- Surface `freshness: { dirtyCount, staleCount, repositories }` in `rfe_health` and `dirty` boolean on `rfe_list_repositories` entries.
- Add explicit `unverifiedNotes` notice via a shared helper when `revision` indicates a dirty working tree in `rfe_search_feature`, `rfe_get_feature_graph`, `rfe_get_symbol`, and `rfe_impact_analysis`.
- Add unit and MCP server tests covering stale revision detection, dirty-checkout annotation, and `rfe_health` freshness reporting.

### Out of Scope
- Modifying `apps/web` UI or adding new MCP tool names beyond the 12 existing `rfe_*` tools.
- Auto-mutating Git repositories or modifying target Rails projects.

## Acceptance Criteria
- ACC-001 (RFE-002): `RepoService.inspectFreshness()` detects both uncommitted working tree changes (`dirty: true`) and moved Git `HEAD` revisions relative to the recorded cache revision (`stale: true`).
- ACC-002 (RFE-001, RFE-002): `rfe_health` returns `freshness` (`dirtyCount`, `staleCount`, `repositories`) and `rfe_list_repositories` includes `dirty` per repository.
- ACC-003 (RFE-001): Dirty working-tree responses from `rfe_search_feature`, `rfe_get_feature_graph`, `rfe_get_symbol`, and `rfe_impact_analysis` preserve `revision` and include an explicit dirty-working-tree warning in `unverifiedNotes`.
- ACC-004: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `kit verify` pass with zero errors.
