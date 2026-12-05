# FEAT-009: Token-Bounded rfe-mcp Responses

## Overview
Make `rfe-mcp` responses small enough for coding agents to call freely during capability discovery and review, without losing evidence or revision binding.

## Problem
Agents pay for every byte a tool returns. Today `rfe-mcp`:
- pretty-prints JSON with two-space indentation;
- repeats every node/edge evidence citation again in the envelope's top-level `evidence`;
- returns uncapped caller/dependent/test lists from `rfe_impact_analysis`, `rfe_get_changed_impact` and uncapped edge lists from `rfe_get_symbol`;
- accepts `maxDepth` on `rfe_get_feature_graph` but ignores it;
- fills `rfe_search_feature` results with every route/controller/service/job regardless of the query;
- returns an empty `rfe_find_path` result when the graph for the query was not yet built, indistinguishable from "no path".

## Scope

### In Scope
- Compact (unindented) JSON serialization of every tool response.
- Top-level envelope `evidence` no longer duplicates evidence already carried by returned nodes/edges.
- Optional `limit` (default 50, max 250) on `rfe_impact_analysis`, `rfe_get_changed_impact`, `rfe_get_symbol`, with `truncated` set when any list is cut.
- `maxDepth` on `rfe_get_feature_graph` bounds the result to nodes within that many hops of `focus`.
- `rfe_search_feature` ranks query matches before kind-only entrypoints.
- `rfe_find_path` builds the query graph when it is not cached.

### Out of Scope
- Changes to the envelope schema fields or `schemaVersion`.
- Changes to graph extraction, `rails-ai-context` parsing, or the web UI.
- New tools.
- Changes to `rfe_get_source` bounds.

## Functional Requirements
- REQ-001: Responses serialize with `JSON.stringify(payload)` (no indentation).
- REQ-002: Tools whose `data` already contains nodes/edges with `evidence[]` return an empty top-level `evidence` array; `rfe_explain_edge` keeps its top-level evidence.
- REQ-003: Capped tools slice each list to `limit` and set envelope `truncated: true` when any list exceeded it.
- REQ-004: With `focus` and `maxDepth`, `rfe_get_feature_graph` keeps only nodes reachable from `focus` within `maxDepth` hops (either edge direction); without `focus`, `maxDepth` has no effect.
- REQ-005: `rfe_search_feature` returns label/file matches first; kind-only entrypoints fill remaining slots.
- REQ-006: `rfe_find_path` returns the shortest path even when the graph was not previously explored.

## Non-Functional Requirements
- NFR-001: Files stay at or under 300 lines; functions at or under 30 lines.
- NFR-002: All tools remain annotated `readOnlyHint: true`.

## Acceptance Criteria
- ACC-001: Tool response text contains no newline-plus-indentation formatting.
- ACC-002: `rfe_get_feature_graph`, `rfe_search_feature`, `rfe_get_symbol`, `rfe_impact_analysis` and `rfe_get_changed_impact` return an empty top-level `evidence` array while nodes/edges keep their own evidence; `rfe_explain_edge` still returns top-level evidence.
- ACC-003: `rfe_impact_analysis`, `rfe_get_changed_impact` and `rfe_get_symbol` honor `limit` and set `truncated: true` when a list is cut.
- ACC-004: `rfe_get_feature_graph` with `focus` and `maxDepth: 1` returns only the focus node and its direct neighbors.
- ACC-005: `rfe_search_feature` with `limit: 1` returns the node whose label matches the query, not an unrelated entrypoint.
- ACC-006: `rfe_find_path` on a fresh cache returns the path without a prior `rfe_get_feature_graph` call.
- ACC-007: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build` and `kit verify` pass.
