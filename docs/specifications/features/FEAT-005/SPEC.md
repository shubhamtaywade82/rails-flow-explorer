# FEAT-005: P0/P1 Security, Snapshot Freshness, and Graph Semantics

## Overview
Resolve the high-priority trust, security, snapshot-freshness, and graph-semantics findings from the end-to-end architecture review (`F-01`, `F-03`, `F-04`, `F-05`, `F-11`, `F-13`) so coding agents and developers receive accurate impact, flow, revision, and access-controlled source results.

## Problem
Currently:
1. `apps/server` registers `@fastify/cors` with `{ origin: true }` and lacks a session/origin guard (`F-01`).
2. `sourceReader` lacks file-size, line-count, binary, and expanded secret-path bounds (`F-11`), and `index.ts` falls back to a developer-specific absolute repo path (`F-13`).
3. `RepoService.reindexRepo()` invalidates cached graph rows without refreshing the repository's Git branch/HEAD revision or dirty working-tree state (`F-03`).
4. `computeImpact()` walks all incoming edge types as callers instead of isolating invocation edges (`F-04`), and `buildSequenceSteps()` mixes schema/association edges into an inferred sequence labeled "Execution Sequence" (`F-05`).

## Scope

### In Scope
- Restrict `computeImpact()` caller traversal to invocation edges (`routes_to`, `calls`, `enqueues`, `includes`) and return separated `dataDependents` alongside `directCallers`, `transitiveCallers`, and `relatedTests` (`packages/graph-core/src/traversal.ts`, `schema.ts`).
- Restrict `buildSequenceSteps()` traversal to flow edges (`routes_to`, `calls`, `enqueues`) and rename the Sequence panel label to clarify static inferred flow (`SequencePanel.tsx`, `FlowCanvas.tsx`).
- Refresh Git branch, short HEAD SHA, and dirty working-tree fingerprint in `RepoService.reindexRepo()` and before `exploreGraph()` cache lookup (`apps/server/src/services/repoService.ts`, `cacheStore.ts`), and remove the hardcoded developer fallback path in `apps/server/src/index.ts`.
- Harden `sourceReader.ts` with file/line caps, binary rejection, regular-file checks, and expanded sensitive-file patterns.
- Replace `{ origin: true }` in `apps/server/src/app.ts` with an explicit local origin allowlist, `Origin`/`Host` validation, a per-process session token via `/api/session` + `X-RFE-Token` enforcement on `/api/repos*`, and matching session support in `apps/web/src/api/client.ts`.

### Out of Scope
- Building the standalone `packages/mcp-server` (`rfe-mcp`) package (`FEAT-007`).
- Multi-provider Codegraph/Tree-sitter adapters or `has_one`/callback Markdown parser changes (`FEAT-006`).

## Acceptance Criteria
- **ACC-001**: `computeImpact()` excludes `belongs_to`, `has_many`, `depends_on`, `reads`, `writes`, and `tested_by` from `directCallers`/`transitiveCallers` and returns `dataDependents`; `buildSequenceSteps()` includes only `routes_to`, `calls`, and `enqueues` edges and `SequencePanel` displays `"Inferred Flow"`.
- **ACC-002**: `reindexRepo()` and `exploreGraph()` refresh Git revision and working-tree dirty fingerprint so commits or uncommitted edits invalidate stale snapshots and update `RepoRecord.revision`; `apps/server/src/index.ts` no longer defaults `RFE_DEFAULT_REPO` to `/home/nemesis/...`.
- **ACC-003**: `readRepositorySource()` enforces file-size, line-range, binary, directory, and extended secret-file protections (`.envrc`, `.npmrc`, `.bundle/config`, `.ssh/*`, `config/secrets.yml`).
- **ACC-004**: `apps/server` rejects untrusted `Origin` headers and missing/invalid `X-RFE-Token` headers on `/api/repos*` endpoints (`401`/`403`), while `apps/web` completes `/api/session` token handshake seamlessly.
