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
| `packages/mcp-server` | Read-only MCP server (`rfe-mcp`) exposing 20 `rfe_*` tools (19 read-only), `--check` preflight, and `--quality-gate` / `--quality-workbench` CLIs |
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
| `rfe_complexity_report` | yes | Method/class complexity hotspots (lines, cyclomatic, parameters, nesting) against configurable thresholds |
| `rfe_dead_code` | yes | Potentially unused methods, unreferenced classes, orphaned tests, unrouted controllers and dangling routes |
| `rfe_dependency_cycles` | yes | Circular dependencies between components using strongly connected components |
| `rfe_solid_audit` | yes | SOLID violations from the graph (SRP implemented; `principles` filters by letter and `implementedPrinciples` reports coverage) |
| `rfe_design_patterns` | yes | Recognized Ruby/Rails patterns with confidence, multi-signal evidence, pattern filter and `includeUndocumented` |
| `rfe_quality_gate` | yes | Aggregated quality gate with `.rfe.yml` thresholds, excluded paths, error/warning counts and pass/fail. Optional `changedOnly`/`base`/`changedFiles` scope findings to changed files and `baselinePath` suppresses known baseline findings |
| `rfe_test_quality` | yes | Test-to-code coverage, assertion density, mock counts and heuristic test smells, optionally narrowed by `focus` |
| `rfe_rubycritic_report` | yes | Optional RubyCritic (Reek/Flay/Flog) JSON report normalized to RFE paths, ratings, smells, fingerprints and diagnostics; independently callable even when the quality gate keeps RubyCritic disabled |
| `rfe_external_quality_report` | yes | Optional RuboCop, Brakeman and bundler-audit reports with per-tool status, version, normalized findings, summary and sanitized diagnostics; independently callable even when the providers stay disabled in the gate |
| `rfe_rails_checks_report` | yes | Optional RSpec/Minitest, SimpleCov, Zeitwerk and migration checks with per-check status, findings, summaries and sanitized diagnostics; independently callable even when the checks stay disabled in the gate |
| `rfe_refresh_graph` | **no** | Re-reads Git state and invalidates cached graphs. It writes only the RFE cache, never repository files |

Tools that take a symbol, file, or edge id default `query` to a term derived from it when omitted. `symbolId` is accepted as an alias for `symbol`, and `focus`/`focusNodeId` are interchangeable on the feature-graph and impact tools.

Quality analysis is additive: it reuses the graph, Prism AST scans and the SQLite cache, and never writes to the analyzed repository. Standalone Ruby repositories (gems or non-Rails apps detected by `lib/` + `*.gemspec` or `Gemfile`) are indexed by an embedded Prism graph builder instead of `rails-ai-context`.

Configure thresholds in `.rfe.yml` (or `.rfe.yaml` / `.rfe.json`) at the repository root, or pass `configPath` to `rfe_quality_gate`:

```yaml
quality:
  max_method_lines: 30
  max_class_lines: 300
  max_params: 4
  max_nesting: 3
  max_cyclomatic: 10
  max_coupling_afferent: 15
  forbidden_patterns: []
  excluded_paths: []
  fail_on_error: true
```

`excluded_paths` accepts directory prefixes (for example `vendor/` or `app/generated/`) and `*`/`**` globs, and filters every quality-gate check. Findings carry repository-relative file paths and line numbers when the graph or Prism scan provides them.

### What repository config can and cannot do

Repository config is untrusted: it arrives with the code being analyzed.

- It sets thresholds and exclusions, and it can ask for or require a check.
- It never chooses a program. Only `RFE_RUBYCRITIC_PATH`, `RFE_RUBOCOP_PATH`, `RFE_BRAKEMAN_PATH`, `RFE_BUNDLER_AUDIT_PATH`, `RFE_TESTS_PATH`, `RFE_ZEITWERK_PATH` and `RFE_PACKWERK_PATH` do; `*_path` program keys in config are ignored. (`coverage_path` names a report file inside the repository and still applies.)
- It cannot turn on RuboCop, RSpec/Minitest, Zeitwerk or Packwerk, which run code from the repository (RuboCop loads what `.rubocop.yml` requires). The operator turns them on with `RFE_RUBOCOP_ENABLED`, `RFE_TESTS_ENABLED`, `RFE_ZEITWERK_ENABLED` or `RFE_PACKWERK_ENABLED`. Until then a requested check reports `unavailable`, and a required one fails the gate. With the composite action, set these as `env:` on the step, and only for code you trust to run.

This covers RFE's quality checks. Exploring a Rails app goes through `rails-ai-context`, which RFE starts with `--no-boot`: the graph is read from source and says so, and what exists only in a running app (for example what metaprogramming generates) can be missing. Set `RFE_BOOT_APP=true` to boot the app, only for code you trust to run. Repository config cannot set it.

A folder can also arrive with its own `.git` directory, such as an unpacked archive. When RFE reads a folder with `git`, it ignores that folder's fsmonitor, hooks, filter drivers, external diff and textconv settings, and never fetches. A folder with its own Git LFS or git-crypt filters can therefore show those files as modified. RFE does not read a folder whose filters it cannot switch off, and says why: with git older than 2.26, or for a filter name containing `=`.

RubyCritic counts churn with `git` too. It gets a repository of RFE's own that borrows the folder's history and none of its settings. In a partial clone, files git has not downloaded are not fetched, so churn can be lower or 0.

### Optional RubyCritic provider

RubyCritic is optional and disabled by default. Install RubyCritic 5.0.0 on a Ruby 3.2+ runtime; RFE never installs gems or modifies the analyzed repository. Enable it in `.rfe.yml`:

```yaml
quality:
  rubycritic_enabled: true
  rubycritic_required: false
  rubycritic_timeout_ms: 120000
```

Environment overrides: `RFE_RUBYCRITIC_ENABLED`, `RFE_RUBYCRITIC_REQUIRED`, `RFE_RUBYCRITIC_TIMEOUT_MS`, and `RFE_RUBYCRITIC_PATH`. `rubycritic_required: true` implies enabled and emits an explicit error-level `rubycritic_unavailable` or `rubycritic_failed` violation when RubyCritic cannot run. RubyCritic runs through `child_process.spawn` with an argument array from an external scratch directory, passes `--no-browser`, uses a sanitized environment, writes reports outside the repository, and cleans its scratch directory. Its Reek/Flay/Flog findings use `rubycritic_<analyzer>_<snake_type>` rules, stable fingerprints, excluded paths, changed-file scope and baseline suppression; Prism cyclomatic complexity remains separate from RubyCritic Flog complexity. The offline workbench adds an independent `rubycritic` view, and `rfe_rubycritic_report` can run independently of gate opt-in.

### Optional RuboCop, Brakeman and bundler-audit providers

RuboCop, Brakeman and bundler-audit are optional and disabled by default, so existing analysis and the quality gate keep working with no Ruby gems installed. RFE never installs gems or modifies the analyzed repository. Install the tools yourself on a Ruby runtime with:

```bash
gem install --user-install --no-document rubocop brakeman bundler-audit
bundler-audit --update
```

The compatibility suite was tested against RuboCop 1.93.0, Brakeman 8.1.1 and bundler-audit 0.9.3. `bundler-audit` also needs a local advisory database; run `bundler-audit --update` periodically or refresh it in CI. Ask for any subset in `.rfe.yml` (RuboCop also needs `RFE_RUBOCOP_ENABLED=true`):

```yaml
quality:
  rubocop_enabled: true
  rubocop_required: false
  rubocop_timeout_ms: 120000
  brakeman_enabled: true
  brakeman_required: false
  brakeman_timeout_ms: 120000
  bundler_audit_enabled: true
  bundler_audit_required: false
  bundler_audit_timeout_ms: 120000
```

Environment overrides: `RFE_RUBOCOP_ENABLED`, `RFE_RUBOCOP_REQUIRED`, `RFE_RUBOCOP_TIMEOUT_MS`, `RFE_RUBOCOP_PATH`, `RFE_BRAKEMAN_ENABLED`, `RFE_BRAKEMAN_REQUIRED`, `RFE_BRAKEMAN_TIMEOUT_MS`, `RFE_BRAKEMAN_PATH`, `RFE_BUNDLER_AUDIT_ENABLED`, `RFE_BUNDLER_AUDIT_REQUIRED`, `RFE_BUNDLER_AUDIT_TIMEOUT_MS` and `RFE_BUNDLER_AUDIT_PATH`. As with RubyCritic, `*_required: true` implies enabled and adds an explicit error-level violation (`rubocop_unavailable`/`rubocop_failed`, `brakeman_unavailable`/`brakeman_failed`, `bundler_audit_unavailable`/`bundler_audit_failed`) when a required tool cannot run; optional tools report their `unavailable` or `failed` status without failing the gate.

Each provider is reported independently as `ok`, `unavailable`, `failed` or `disabled` with its version, normalized findings, summary counts and sanitized diagnostics. Findings use repo-relative paths with excluded-path filtering, stable line-independent fingerprints and the rules `rubocop_<cop>`, `brakeman_<check>` and `bundler_audit_<advisory>` (with `bundler_audit_insecure_source` for insecure gem sources). They flow through the existing quality gate, baseline suppression, changed-file scope, unified quality overview (`externalQuality`) and SARIF export; `rfe_external_quality_report` returns all three reports independently of gate opt-in.

Tools run through `child_process.spawn` with argument arrays, sanitized environments, bounded timeouts and external scratch directories that are removed after each run. The provider is read-only: it never writes to the analyzed repository, never runs `auto-correct` (`rubocop -A`), and never updates the advisory database automatically (no implicit `bundler-audit --update`). Limitations: RuboCop checks Ruby source/style only, Brakeman is static Rails security analysis with its usual false positives/negatives, and bundler-audit only matches locked gems against the local advisory database. Compatibility tests in `packages/core-services/test/external-quality-compat.test.ts` exercise the real installed tools and skip honestly when a tool (or advisory database) is unavailable.

In CI, `.github/workflows/ci.yml` installs the optional gems, refreshes the advisory database and runs the test suite. The composite action accepts a comma-separated `external-tools` input (for example `external-tools: rubocop,brakeman,bundler-audit`) to install those tools on the runner before the gate runs; leave it empty to install none.

### Optional test, coverage and Rails checks

RSpec/Minitest execution, SimpleCov coverage, Zeitwerk autoload checks and migration/schema consistency checks are optional and disabled by default. RFE never installs gems or modifies the analyzed repository's source; test execution may create files that the project's own test setup writes. Ask for any subset in `.rfe.yml` (tests and Zeitwerk also need `RFE_TESTS_ENABLED=true` or `RFE_ZEITWERK_ENABLED=true`):

```yaml
quality:
  tests_enabled: true
  tests_required: false
  tests_timeout_ms: 300000
  tests_runner: auto
  coverage_enabled: true
  coverage_required: false
  coverage_path: coverage/.resultset.json
  coverage_min_percent: 80
  zeitwerk_enabled: true
  zeitwerk_required: false
  zeitwerk_timeout_ms: 120000
  migrations_enabled: true
  packwerk_enabled: true
  packwerk_required: false
  packwerk_timeout_ms: 120000
  packwerk_path: "" # ignored: only RFE_PACKWERK_PATH chooses the program
```

Repository config is untrusted, so it cannot choose the test, Zeitwerk or Packwerk executable (`RFE_TESTS_PATH`, `RFE_ZEITWERK_PATH` and `RFE_PACKWERK_PATH` do) or start any of these checks; see [what repository config can and cannot do](#what-repository-config-can-and-cannot-do). RFE never runs `packwerk update-todo` or modifies package manifests.

Environment overrides: `RFE_TESTS_ENABLED`, `RFE_TESTS_REQUIRED`, `RFE_TESTS_TIMEOUT_MS`, `RFE_TESTS_RUNNER`, `RFE_TESTS_PATH`, `RFE_COVERAGE_ENABLED`, `RFE_COVERAGE_REQUIRED`, `RFE_COVERAGE_PATH`, `RFE_COVERAGE_MIN_PERCENT`, `RFE_ZEITWERK_ENABLED`, `RFE_ZEITWERK_REQUIRED`, `RFE_ZEITWERK_TIMEOUT_MS`, `RFE_ZEITWERK_PATH`, `RFE_MIGRATIONS_ENABLED`, `RFE_PACKWERK_ENABLED`, `RFE_PACKWERK_REQUIRED`, `RFE_PACKWERK_TIMEOUT_MS` and `RFE_PACKWERK_PATH`. `*_required: true` implies enabled and emits `tests_unavailable`/`tests_failed`, `coverage_unavailable`/`coverage_failed`, `zeitwerk_unavailable`/`zeitwerk_failed` or `packwerk_unavailable`/`packwerk_failed` when the check cannot run. Findings use `rails_test_failed`, `rails_coverage_below_threshold`, `rails_pending_migration`, `rails_invalid_migration_filename`, `rails_duplicate_migration_version`, `rails_zeitwerk_failed`, `rails_packwerk_validation_failed`, `rails_packwerk_dependency_violation`, `rails_packwerk_privacy_violation`, `rails_packwerk_layer_violation`, `rails_packwerk_violation`, `rails_packwerk_stale_violation`, `rails_packwerk_strict_violation` and `rails_packwerk_failed`, and flow through the gate, baselines, changed-file scope, `railsChecks` overview section and SARIF. `rfe_rails_checks_report` runs all checks independently of gate opt-in. Runner detection prefers `bin/rspec`/`rspec` for RSpec and `bin/rails test` or `ruby -Ilib:test` for Minitest; coverage parses SimpleCov `.resultset.json`; migration checks compare `db/migrate` with `db/schema.rb`; Packwerk runs `packwerk validate` and `packwerk check` when `packwerk.yml` or `packwerk.yaml` exists. Limitations: tests, Zeitwerk and Packwerk execute project code, may require a bootable app/database, and are bounded by timeout; SimpleCov output must already exist unless the test run generates it; migration checks are static and only detect pending/invalid/duplicate versions; Packwerk requires a configured package setup and may require a loadable Rails environment.

### Baseline ratchet and agent stop hook

A baseline only hides known findings. To keep quality from slipping, run the gate in ratchet mode:

```bash
rfe-mcp --quality-gate --repo . --changed --baseline .rfe-baseline.json --ratchet
```

In ratchet mode any finding not already in the baseline fails the gate, even warnings, and `baseline.stale` counts baseline fingerprints that no longer match a finding. Add `--ratchet-strict` to also fail while stale entries remain, so the baseline can only shrink (regenerate it with `--baseline-write` once the stale entries are gone). Both flags require `--baseline`.

Agents can enforce the same rule at completion time with the host-neutral stop hook:

```bash
rfe-mcp --stop-hook
```

Before declaring a change complete, run the full patch verifier:

```bash
rfe-mcp --verify-patch
```

It runs the changed-files gate (with baseline ratchet) and, when enabled, the Rails checks, and emits a JSON verdict with `passed`, `exitCode`, `changedFiles`, `revision`, `qualityGate` and (when enabled) `railsChecks`. Exit code is 0 on pass (or with `--allow-failures`) and 1 otherwise. The stop hook enforces the same gate at completion time, closing the edit-verify-declare loop.

It reads the hook event from stdin, runs the changed-files gate against the repository baseline in ratchet mode, and emits `{"decision":"block","reason":...}` (exit code 2) when the gate fails, or exits 0 silently when it passes or the directory is not a Rails/Ruby repository. The Claude Code example at `docs/agents/hooks/claude-stop-quality-gate.sh` delegates to it, and opencode can invoke the same command from a `Stop` hook. The composite GitHub Action exposes `ratchet`, `ratchet-strict`, `changed-only` and `base` inputs for the same enforcement in CI.

## Quality gate in CI

```bash
rfe-mcp --quality-gate --repo . --format sarif --output rfe-quality-gate.sarif
```

`--format json|sarif` selects the report format (SARIF 2.1.0 for GitHub Code Scanning), `--config-path` points at an explicit config file, `--markdown-output` writes the Markdown summary to a file, and `--allow-failures` exits 0 even when the gate fails. When `GITHUB_STEP_SUMMARY` is set, the same Markdown summary is appended. The composite GitHub Action in `action.yml` wraps this command, exposes `sarif-file` and `passed` outputs, and posts or updates a pull request comment with the summary when `comment-on-pr` is enabled (default).

For iterative agent and PR loops, `--changed` scopes findings to Git-changed files (working tree, staged and untracked) against `--base <ref>` (default `HEAD`), and `--changed-file <path>` (repeatable) scopes to explicit files instead. `--baseline <file>` suppresses findings whose stable fingerprints are already in a baseline document (line numbers are excluded from fingerprints, so code movement does not create false new findings), and `--baseline-write <file>` writes the current full report as a baseline. The JSON report adds optional `scope` and `baseline.suppressed` fields, counts and pass/fail describe only visible findings, Markdown notes scope and suppression, and SARIF results carry `partialFingerprints` (`rfe/violation/v1`).

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `RFE_DB_PATH` | `$XDG_CACHE_HOME/rails-flow-explorer/explorer.db` (or `~/.cache/...`) | SQLite cache. Lives outside any Rails project. `--db` overrides it |
| `RFE_DEFAULT_REPO` | none | Repository to register at startup. `--repo` overrides it |
| `RFE_MCP_TIMEOUT_MS` | `60000` | Timeout for connecting to and calling `rails-ai-context` (1000 to 600000) |
| `RFE_BOOT_APP` | `false` | `true` lets `rails-ai-context` boot the analyzed app, which runs its code. Cached graphs are kept per setting |
| `RFE_YARD` | `auto` | `auto` adds YARD class and module docstrings as `yard_doc` evidence when the `yard` CLI is on `PATH` (`gem install yard`); `off` skips it. Either way the graph's `coverage` says which. Cached graphs are kept per mode, so switching the mode never serves the other mode's graph. Use `refresh` to pick up a `yard` installed or removed since the graph was cached |
| `RFE_UI_URL` | `http://127.0.0.1:5173` | Base URL for UI deep links. `--ui-url` overrides it |
| `PORT` | `4310` | Workbench API port (loopback only) |
| `RFE_ALLOWED_ORIGINS` | loopback dev origins | Extra browser origins allowed by the API |
| `RFE_SCAN_ROOTS` | `~/projects` | Root for the workbench's repository discovery |

The cache is versioned. When the normalized graph format changes, older cached graphs are discarded
on the next start and the repository registry is kept.

## Agent workflow (Claude Code, Cursor, opencode, Codex CLI)

Print a drop-in rules snippet for an analyzed repository's `AGENTS.md` or `CLAUDE.md`:

```bash
rfe-mcp --print-agent-rules
```

The snippet (`docs/agents/rfe-rails-quality-rules.md`) tells agents to ground edits with `rfe_search_feature`, `rfe_get_symbol`, `rfe_get_source` and `rfe_impact_analysis`, verify with scoped `rfe_quality_gate` (`changedOnly: true`, optional `baselinePath`), and report static-analysis limits honestly. A reusable Agent Skill lives at `docs/agents/skills/rails-quality/SKILL.md`, and a Claude Code Stop hook example that blocks completion on new violations is at `docs/agents/hooks/claude-stop-quality-gate.sh`.

Typical baseline-then-loop setup in a repository:

```bash
rfe-mcp --quality-gate --repo . --baseline-write .rfe-baseline.json --allow-failures
rfe-mcp --quality-gate --repo . --changed --baseline .rfe-baseline.json --format json
```

## Workbench (optional)

```bash
pnpm install && pnpm build
node apps/server/dist/index.js                              # API on 127.0.0.1:4310
pnpm --filter @rails-flow-explorer/web exec vite preview    # UI on 127.0.0.1:5173, /api proxied
```

For development: `pnpm dev` starts the API and the Vite dev server together.

## Known limits

- **Static analysis.** `rails-ai-context` answers from static analysis unless `RFE_BOOT_APP=true`
  asks it to boot the application. If that boot fails, its output says `App boot failed … Serving static
  analysis`, and runtime data is marked unavailable. RFE does not observe runtime behaviour.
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
