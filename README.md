# Rails Flow Explorer

A read-only Rails code-intelligence server. It runs `rails-ai-context` against a Rails repository,
normalizes routes, controllers, models, services, jobs, callbacks and tests into an evidence-backed
`FeatureGraph`, caches snapshots in SQLite, and exposes the result to AI coding assistants over MCP
(`rfe-mcp`). `agentic-sdlc-kit` consumes these tools; a React workbench is available as a secondary
way to inspect the same graph.

**Status:** early release for trusted local use. Every node and edge carries a confidence tier
(`explicit` / `inferred`) and evidence citations. Analysis is static: static call paths are never
presented as runtime traces.

## Monorepo layout

| Package | Purpose |
|---|---|
| `packages/mcp-server` | Read-only MCP server (`rfe-mcp`) exposing 12 `rfe_*` tools, plus `--check` preflight |
| `packages/mcp-adapters` | Outbound MCP client (sanitized environment) and `rails-ai-context` parsers |
| `packages/core-services` | Repository registry, graph cache (SQLite), source reader, changed-impact |
| `packages/graph-core` | Zod graph schema, traversal, impact and sequence algorithms |
| `apps/server` | Fastify API on loopback with a session token (feeds the workbench) |
| `apps/web` | React + React Flow workbench (secondary, read-only view) |

## Requirements

- **Node.js 24+** (the cache uses the built-in `node:sqlite` module)
- **pnpm 9+**, **git** (branch and revision state)
- **rails-ai-context** on `PATH`: `gem install rails-ai-context` (verified with 5.39.1)
- A Rails repository containing `config/routes.rb`

## Install the MCP server

```bash
git clone https://github.com/shubhamtaywade82/rails-flow-explorer.git
cd rails-flow-explorer
scripts/install-mcp.sh                 # builds, deploys to ~/.local/share/rails-flow-explorer/mcp,
                                       # links rfe-mcp into ~/.local/bin, then runs the preflight
```

The deployed copy is standalone: it does not need this checkout after installation. Pass a different
install directory and bin directory as arguments if needed. Make sure `~/.local/bin` is on `PATH`.

Verify the environment at any time:

```bash
rfe-mcp --check
# [ok] node: v24.22.3
# [ok] rails-ai-context: rails-ai-context v5.39.1
# [ok] repository: /path/to/app (from cwd)
# [ok] cache: /home/you/.cache/rails-flow-explorer/explorer.db
```

`--check` exits non-zero when any item fails, and each failure names the fix.

## Using `rfe-mcp` with an AI assistant

Start it inside a Rails project (the working directory is registered automatically when it contains
`config/routes.rb`), or pass `--repo <path>` or set `RFE_DEFAULT_REPO`. Repository precedence is
`--repo`, then `RFE_DEFAULT_REPO`, then the working directory.

```json
{
  "mcpServers": {
    "rails-flow-explorer": { "command": "rfe-mcp", "args": [] }
  }
}
```

Tools (all `rfe_*`). Every response is a versioned envelope: `schemaVersion`, `repository`, `revision`, `data`, `evidence` and `unverifiedNotes`, so a caller can tell which snapshot an answer came from and what is unverified.

| Tool | Read-only | Purpose |
|---|---|---|
| `rfe_health` | yes | Whether `rails-ai-context` actually runs (its version, or the error), the cache status and the repository count |
| `rfe_get_capabilities` | yes | The provider version, supported tools, graph kinds and limits |
| `rfe_list_repositories` | yes | Registered repositories with branch and revision |
| `rfe_get_repository` | yes | One registered repository's path, branch, revision, and freshness state |
| `rfe_search_feature` | yes | Symbols for a feature query; each match has `matchedBy`: `label`, `file` or `entrypoint` |
| `rfe_get_feature_graph` | yes | Bounded, evidence-annotated graph slice and a UI deep link |
| `rfe_get_symbol` | yes | One symbol with incoming and outgoing edges |
| `rfe_get_source` | yes | Bounded source range with line numbers (secret files and paths outside the repository are refused) |
| `rfe_find_path` | yes | Shortest directed path between two symbol ids or labels (retries alternate endpoint-derived queries when one graph lacks both). `[]` means both exist and no path connects them; an unknown id is an error |
| `rfe_impact_analysis` | yes | Direct and transitive callers, data dependents and related tests for a symbol |
| `rfe_explain_edge` | yes | Confidence and evidence for one edge |
| `rfe_get_changed_impact` | yes | Blast radius for changed files (given, or from `git diff` when omitted) |
| `rfe_refresh_graph` | **no** | Re-reads Git state and invalidates cached graphs. It writes only the RFE cache, never repository files |

Tools that take a symbol, file, or edge id default `query` to a term derived from it when omitted. `symbolId` is accepted as an alias for `symbol`, and `focus`/`focusNodeId` are interchangeable on the feature-graph and impact tools.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `RFE_DB_PATH` | `$XDG_CACHE_HOME/rails-flow-explorer/explorer.db` (or `~/.cache/...`) | SQLite cache. Lives outside any Rails project. `--db` overrides it |
| `RFE_DEFAULT_REPO` | none | Repository to register at startup. `--repo` overrides it |
| `RFE_MCP_TIMEOUT_MS` | `60000` | Timeout for connecting to and calling `rails-ai-context` (1000 to 600000) |
| `RFE_YARD` | `auto` | `auto` adds YARD class and module docstrings as `yard_doc` evidence when the `yard` CLI is on `PATH` (`gem install yard`); `off` skips it. Either way the graph's `coverage` says which. Cached graphs are kept per mode, so switching the mode never serves the other mode's graph. Use `refresh` to pick up a `yard` installed or removed since the graph was cached |
| `RFE_UI_URL` | `http://127.0.0.1:5173` | Base URL for UI deep links. `--ui-url` overrides it |
| `PORT` | `4310` | Workbench API port (loopback only) |
| `RFE_ALLOWED_ORIGINS` | loopback dev origins | Extra browser origins allowed by the API |
| `RFE_SCAN_ROOTS` | `~/projects` | Root for the workbench's repository discovery |

The cache is versioned. When the normalized graph format changes, older cached graphs are discarded
on the next start and the repository registry is kept.

## Workbench (optional)

```bash
pnpm install && pnpm build
node apps/server/dist/index.js                              # API on 127.0.0.1:4310
pnpm --filter @rails-flow-explorer/web exec vite preview    # UI on 127.0.0.1:5173, /api proxied
```

For development: `pnpm dev` starts the API and the Vite dev server together.

## Known limits

- **Static analysis.** `rails-ai-context` answers from static analysis when the application cannot
  boot. Its output then says `App boot failed … Serving static analysis`, and runtime data is marked
  unavailable. RFE does not observe runtime behaviour.
- **Dynamic dispatch is not resolved** (`send`, `public_send`, metaprogramming, runtime-only callbacks).
  Impact output lists these as unverified notes.
- **Analysis is per feature query.** Impact and paths only cover what the feature graph contains;
  call `rfe_search_feature` first to obtain symbol ids.
- The MCP server runs `rails-ai-context` in the Rails project directory with a sanitized environment.
  It is defense-in-depth, not a sandbox. Analyze trusted checkouts only (see `docs/security.md`).

## Development

```bash
pnpm test        # vitest across all packages (builds packages first)
pnpm lint        # eslint
pnpm typecheck   # tsc --noEmit (builds packages first)
pnpm build       # all packages and apps
```

CI runs the same four commands on every push and pull request (`.github/workflows/ci.yml`).
