# Rails Flow Explorer

A local-first, interactive code and feature-flow workbench for Ruby on Rails repositories. It connects
to `rails-ai-context` over MCP stdio, normalizes routes, controllers, models, tables, jobs, callbacks,
services and tests into an evidence-backed `FeatureGraph`, caches snapshots in SQLite, and renders
five synchronized visual modes in a React Flow UI with a source/evidence inspector.

The same hardened intelligence is also exposed to AI coding assistants (Claude Code, Cursor, OpenCode,
`agentic-sdlc-kit`) through a read-only MCP server binary: `rfe-mcp`.

**Status:** early MVP, developed for trusted local use. Every node and edge carries confidence
(`explicit` / `inferred` / `observed`-reserved) and evidence citations; static call paths are never
presented as runtime traces.

## Monorepo layout

| Package | Purpose |
|---|---|
| `apps/web` | React + TypeScript + Vite + React Flow workbench (5 modes, inspector, trace console) |
| `apps/server` | Fastify local API (loopback + session token) over shared core services |
| `packages/graph-core` | Zod graph schema, integrity validation, traversal/impact/sequence algorithms |
| `packages/mcp-adapters` | Outbound MCP client and `rails-ai-context` Markdown parsers |
| `packages/core-services` | Shared domain services: cache, repo registry/scanner, source reader, changed-impact |
| `packages/mcp-server` | Standalone read-only MCP server (`rfe-mcp`) exposing 10 `rfe_*` tools |

## Prerequisites

- **Node.js 24+** (the server uses the built-in `node:sqlite` module)
- **pnpm 9+** (`npm i -g pnpm`)
- **git** (used to read branch/revision and dirty working-tree state)
- **[rails-ai-context](https://github.com/basePi/rails-ai-context)** installed and on `PATH` (the MCP provider)
- A local Rails repository to analyze (one containing `config/routes.rb`)

## Quick start

```bash
git clone https://github.com/shubhamtaywade82/rails-flow-explorer.git
cd rails-flow-explorer
pnpm install
pnpm dev
```

`pnpm dev` builds the workspace packages first, then starts the server (`http://127.0.0.1:4310`)
and the Vite frontend (`http://localhost:5173`). Open the web URL, register a Rails repository
(absolute path, or use the directory scanner), and search for a feature such as `secret`.

To run it without the dev servers:

```bash
pnpm build
node apps/server/dist/index.js      # serves the API on 127.0.0.1:4310
pnpm --filter @rails-flow-explorer/web exec vite preview
```

## Using `rfe-mcp` with AI coding assistants

`rfe-mcp` exposes the workbench's repository intelligence as 10 read-only MCP tools over stdio:
`rfe_list_repositories`, `rfe_search_feature`, `rfe_get_feature_graph`, `rfe_get_symbol`,
`rfe_get_source`, `rfe_find_path`, `rfe_impact_analysis`, `rfe_explain_edge`,
`rfe_get_changed_impact`, and `rfe_refresh_graph`. Tool responses include UI deep links
(`?repo=...&query=...&focus=...&mode=...`) that open the exact graph slice in the web workbench.

Build it once (`pnpm build`), then point your assistant at the binary:

```json
{
  "mcpServers": {
    "rails-flow-explorer": {
      "command": "node",
      "args": ["<repo>/packages/mcp-server/dist/cli.js", "--transport", "stdio"],
      "env": { "RFE_DEFAULT_REPO": "/abs/path/to/rails/app" }
    }
  }
}
```

## Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4310` | Local API port (always bound to `127.0.0.1`) |
| `RFE_DB_PATH` | `storage/cache/explorer.db` | SQLite snapshot cache location |
| `RFE_DEFAULT_REPO` | none | Optional repository to register at startup (must contain `config/routes.rb`) |
| `RFE_ALLOWED_ORIGINS` | loopback dev origins | Comma-separated extra allowed browser origins for CORS |
| `RFE_MCP_TIMEOUT_MS` | `60000` | Per-tool MCP call timeout |
| `RFE_SCAN_ROOTS` | `~/projects` | Default root for the repository discovery scanner |
| `RFE_UI_URL` | `http://127.0.0.1:5173` | Base URL used by `rfe-mcp` for UI deep links |

## Security model

The API binds to loopback only, requires an allowlisted browser `Origin` plus a per-process
`X-RFE-Token` session token on every `/api/*` route, and serves source through a repository-rooted,
secret-denying, size-bounded reader. MCP child processes run with a sanitized allowlisted
environment (defense-in-depth, not a sandbox — analyze trusted development checkouts only).
See `docs/security.md` for the full model and its documented limits.

## Development

```bash
pnpm test        # vitest across all packages (builds packages first)
pnpm lint        # eslint
pnpm typecheck   # tsc --noEmit (builds packages first)
pnpm build       # all packages and apps
```

CI runs the same four commands on every push and pull request (`.github/workflows/ci.yml`).

## Agentic SDLC kit and agentic-mods

Durable feature-workflow state lives in `.ai-kit/` (`project.yml` command contract, constitution
rules, feature-run journal, `state/last-verify.json` verification record); `.agentic-mods/config.json`
wires the same four verification commands as evidence gates. `AGENTS.md` summarizes both integrations
and the verification loop for coding agents.
