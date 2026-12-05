# FEAT-006: Parser Fidelity, Graph Integrity, MCP Reliability, and Race Guards

## Overview
Address P2 correctness, parser coverage, schema integrity, MCP error/timeout handling, and frontend async race-condition findings (`F-08`, `F-09`, `F-10`, `F-12`) prior to exposing the RFE MCP server.

## Problem
Currently:
1. `FeatureGraphSchema` validates field shapes without checking unique node/edge IDs, dangling endpoints, valid line ranges, or merged provenance consistency, and `mergeFeatureGraphs` neither deduplicates evidence nor orders confidence precedence (`F-09`).
2. `parseDependencyGraphOutput` maps `has_one` to `has_many` and drops namespaced constants like `Billing::Invoice`, while `parseAnalyzeFeatureOutput` omits `## Callbacks` (`F-08`).
3. `connectStdioMcp` ignores MCP `isError` and lacks timeouts, and `exploreRailsFeature` fails completely if any secondary tool rejects (`F-10`).
4. `useWorkbenchData` has no `AbortController` or request-generation check against slow out-of-order responses (`F-12`).

## Scope

### In Scope
- Add `has_one` to `EDGE_KINDS` and `DATA_EDGE_KINDS`, add `FeatureGraphSchema.superRefine` invariants (unique node/edge IDs, valid edge endpoints, `startLine <= endLine`), deduplicate merged evidence, enforce deterministic confidence precedence (`observed > explicit > inferred`), and verify matching repository across `mergeFeatureGraphs` (`packages/graph-core`).
- Preserve `has_one` associations, match namespaced constants (`[A-Z]\w*(?:::[A-Z]\w*)*`), parse `## Callbacks` into `callback` nodes/edges, deduplicate nodes inside parsers, handle MCP `isError` + timeouts, and adopt required-primary / optional-secondary partial tolerance in `exploreRailsFeature` (`packages/mcp-adapters`).
- Add `AbortController` cancellation and request-generation guards in `apps/web/src/hooks/useWorkbenchData.ts` and `client.ts` with out-of-order response regression tests.

### Out of Scope
- Operational `codegraph-mcp` / `tree-sitter` provider adapters (`F-07`, deferred to provider adapters feature).
- Standalone `packages/mcp-server` binary (`FEAT-007`).

## Acceptance Criteria
- **ACC-001**: `FeatureGraphSchema` rejects duplicate node/edge IDs, dangling edges, and inverted line ranges (`startLine > endLine`), and `mergeFeatureGraphs` deduplicates evidence and picks highest confidence (`observed > explicit > inferred`).
- **ACC-002**: `parseDependencyGraphOutput` preserves `has_one` and namespaced models (`Billing::Invoice`), `parseAnalyzeFeatureOutput` extracts `callback` nodes/edges, and `mcpClient` / `exploreRailsFeature` reject `isError` on required tools, enforce timeouts, and degrade gracefully on optional secondary tool failures.
- **ACC-003**: `useWorkbenchData` cancels superseded graph/source requests and discards stale out-of-order async responses.
