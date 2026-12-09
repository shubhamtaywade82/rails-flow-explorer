# FEAT-013: Enable SQLite WAL mode, busy timeout, and Prism status in rfe_health

## Overview
Harden the global `rfe-mcp` service for multi-repository concurrent access by enabling SQLite WAL mode and a busy timeout in `CacheStore`, reporting Prism `caller_verification` availability in `rfe_health`, and verifying parallel multi-repository isolation.

## Problem
1. `packages/core-services/src/cacheStore.ts:43-46` opens SQLite with only `PRAGMA user_version`, leaving default rollback-journal mode and zero `busy_timeout`, so concurrent writers can fail with `SQLITE_BUSY`.
2. `packages/mcp-server/src/tools.ts:63-79` does not report `caller_verification` (Prism availability) in `rfe_health` even though `probePrism` already exists in `packages/mcp-server/src/doctor.ts:54-61`.
3. `packages/mcp-server/test/mcp-server.test.ts` has not asserted parallel multi-repository query isolation (`RFE-1`) or `caller_verification` health reporting (`RFE-4`).

## Reuse Decisions
| Capability | Decision | Evidence |
|---|---|---|
| SQLite cache persistence (`CacheStore`) | extend | `packages/core-services/src/cacheStore.ts:38-57` |
| Prism availability probe (`probePrism`) | reuse | `packages/mcp-server/src/doctor.ts:54-61` |
| `rfe_health` handler & MCP server options | extend | `packages/mcp-server/src/tools.ts:47-79`, `packages/mcp-server/src/server.ts:7-21` |
| Cache & MCP server regression tests | extend | `packages/core-services/test/runtime.test.ts:90-118`, `packages/mcp-server/test/mcp-server.test.ts:61-100` |

## Scope

### In Scope
- Enable `PRAGMA journal_mode = WAL` and `PRAGMA busy_timeout = 5000` in `CacheStore` constructor and verify concurrent access in `packages/core-services/test/runtime.test.ts`.
- Report `caller_verification` (`available` with version or `unavailable` with reason) in `rfe_health` using `probePrism`, with unit tests in `packages/mcp-server/test/mcp-server.test.ts`.
- Add a parallel multi-repository query isolation test in `packages/mcp-server/test/mcp-server.test.ts`.

### Out of Scope
- Modifying `apps/web` or graph extraction heuristics.
- Adding new MCP tools beyond the existing 12 `rfe_*` tools.

## Acceptance Criteria
- ACC-001 (RFE-2): `CacheStore` sets `journal_mode` to `wal` and `busy_timeout` to `5000`, and two concurrent `CacheStore` writers succeed without `SQLITE_BUSY`.
- ACC-002 (RFE-4): `rfe_health` returns `caller_verification` as `{ status: "available", version }` when Prism succeeds and `{ status: "unavailable", reason }` when Prism fails.
- ACC-003 (RFE-1): Querying two registered repositories in parallel over MCP returns only each repository's own symbols and revisions.
- ACC-004: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `kit verify` pass with zero errors.
