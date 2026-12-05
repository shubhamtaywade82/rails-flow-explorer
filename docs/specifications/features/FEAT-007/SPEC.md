# FEAT-007: Rails Flow Explorer MCP Server (rfe-mcp) and Shared Core Services

## Overview
Expose Rails Flow Explorer's repository intelligence to external AI coding assistants (Cursor Agent CLI, Claude Code CLI, Google Antigravity `agy`, OpenCode, and `agentic-sdlc-kit`) through a shared read-only MCP stdio server (`packages/mcp-server` / `rfe-mcp`) backed by unified core domain services.

## Problem
Currently `apps/server` owns `CacheStore`, `RepoService`, `repoScanner`, and `sourceReader` inline and exposes only HTTP endpoints, while `packages/mcp-adapters` acts strictly as an outbound MCP client. Coding assistants have no `tools/list` / `tools/call` stdio interface or URL deep-link hydration to consume RFE's hardened graph, impact, and bounded source capabilities.

## Scope

### In Scope
- Extract shared services (`CacheStore`, `RepoService`, `repoScanner`, `sourceReader`, `changedImpact`) into `@rails-flow-explorer/core-services` and re-export/consume them from `apps/server` so REST and MCP share one source of truth.
- Create `packages/mcp-server` (`@rails-flow-explorer/mcp-server`) with binary `rfe-mcp --transport stdio`, implemented via `@modelcontextprotocol/sdk` `McpServer`, exposing 10 bounded, read-only `rfe_*` tools (`rfe_list_repositories`, `rfe_search_feature`, `rfe_get_feature_graph`, `rfe_get_symbol`, `rfe_get_source`, `rfe_find_path`, `rfe_impact_analysis`, `rfe_explain_edge`, `rfe_get_changed_impact`, `rfe_refresh_graph`).
- Add URL query-param hydration (`?repo=...&query=...&focus=...&mode=...`) in `apps/web` so deep links returned by MCP tools open directly on the requested slice.

### Out of Scope
- Streamable HTTP transport for remote MCP hosting.
- `ui://` embedded MCP Apps resources (`FEAT-008`+) or modifying the separate `agentic-sdlc-kit` repository directly.

## Acceptance Criteria
- **ACC-001**: `@rails-flow-explorer/core-services` exports `CacheStore`, `RepoService`, `discoverRailsProjects`, `readRepositorySource`, and `computeChangedImpact`, and `apps/server` delegates to it with all server tests passing.
- **ACC-002**: `@rails-flow-explorer/mcp-server` exposes all 10 read-only `rfe_*` tools over MCP protocol (`InMemoryTransport` / `StdioServerTransport`), preserves provenance and `unverifiedNotes`, enforces source bounds, and defines `bin.rfe-mcp`.
- **ACC-003**: `apps/web` reads `?repo`, `?query`, `?focus`, and `?mode` query params on load to initialize the corresponding exploration state.
