# rfe-mcp

Rails Flow Explorer's MCP server. It gives an AI coding assistant read-only code intelligence about a Rails application: feature graphs, symbols, source with provenance, paths, callers and changed-file impact. It speaks the Model Context Protocol over stdio.

Each answer carries its provenance (repository, revision, whether the checkout is dirty) and a note on how it was produced. Static analysis is labelled as static. An answer is never presented as a runtime trace.

## Requirements

- Node.js 24 or later.
- Ruby with the `rails-ai-context` gem (tested with 5.39.1) for Rails repositories. Without it the server still answers, from static analysis only, and says so. Standalone Ruby gems/apps are indexed with Ruby's bundled Prism parser and do not need `rails-ai-context`.

## Install

```bash
npm install -g rfe-mcp
rfe-mcp --check
```

`rfe-mcp --check` prints a preflight for Node, `rails-ai-context`, the repository and the cache. It exits non-zero when a required check fails.

## Connect it to the Agentic SDLC Kit

```bash
kit mcp install rails-flow-explorer
cd /path/to/rails-app
kit rails setup
kit rails doctor
```

The kit launches `rfe-mcp` with the project as its working directory, so the project is registered automatically. `kit rails doctor` ends with a real call through the server. It also checks that the registry grants every read-only RFE tool the kit uses.

## Configuration

| Setting | Flag | Environment | Default |
| --- | --- | --- | --- |
| Repository to register at startup | `--repo <dir>` | `RFE_DEFAULT_REPO` | the working directory, when it is a Rails root |
| Cache database | `--db <file>` | `RFE_DB_PATH` | `$XDG_CACHE_HOME/rails-flow-explorer/explorer.db` (or `~/.cache/...`) |
| Analysis timeout | | `RFE_MCP_TIMEOUT_MS` (1000 to 600000) | 60000 |
| Boot the analyzed Rails app (runs its code; only for trusted code) | | `RFE_BOOT_APP` (`true` or `false`) | `false` |
| YARD documentation evidence | | `RFE_YARD` (`auto` or `off`) | `auto` |
| Web UI base URL | `--ui-url <url>` | `RFE_UI_URL` | the default local UI |

The flag takes precedence over the environment variable.

## Tools

Twenty-two tools are exposed: twenty-one read-only and one cache-refreshing tool.

Read-only: `rfe_list_repositories`, `rfe_get_repository`, `rfe_health`, `rfe_get_capabilities`, `rfe_search_feature`, `rfe_get_feature_graph`, `rfe_get_symbol`, `rfe_get_source`, `rfe_find_path`, `rfe_impact_analysis`, `rfe_explain_edge`, `rfe_get_changed_impact`, `rfe_complexity_report`, `rfe_dead_code`, `rfe_dependency_cycles`, `rfe_solid_audit`, `rfe_design_patterns`, `rfe_quality_gate`, `rfe_test_quality`, `rfe_rubycritic_report` and `rfe_external_quality_report`.

`rfe_external_quality_report` (optional `configPath`) returns per-tool RuboCop, Brakeman and bundler-audit reports with explicit `ok`, `unavailable`, `failed` or `disabled` status, versions, normalized findings, summaries and sanitized diagnostics. It runs enabled providers independently of the quality gate and never spawns disabled ones; providers that succeed are listed in `providers` and described in `evidence`, while non-`ok` providers are called out in `unverifiedNotes`.

`rfe_rails_checks_report` (optional `configPath`) runs RSpec/Minitest, SimpleCov coverage, Zeitwerk, migration and Packwerk checks and returns per-check status, findings, summaries and sanitized diagnostics. It runs enabled checks independently of the quality gate and never spawns disabled ones. Packwerk runs only when `packwerk.yml` or `packwerk.yaml` is present.

`rfe-mcp --stop-hook` reads a hook event from stdin, runs the changed-files quality gate in ratchet mode against the repository baseline, and emits `{"decision":"block","reason":...}` (exit code 2) when the gate fails, or exits 0 silently when it passes or the directory is not a Rails/Ruby repository.

`rfe-mcp --verify-patch` runs the changed-files quality gate (with baseline ratchet) and, when enabled, the Rails checks, emitting a JSON verdict with `passed`, `exitCode`, `changedFiles`, `revision`, `qualityGate` and (when enabled) `railsChecks`.

`rfe_refresh_graph` is the one exception. It rewrites the cached index for a repository. The kit grants it under its own capability, `code_index.refresh`, and never as a read-only tool.

One tool call may carry at most 100,000 list items and object keys. A larger one is refused before it is validated, so it can't use up the server's memory.

`rfe_get_changed_impact` with `sourceOnly: true` answers from the Ruby source alone, without starting rails-ai-context: the changed classes, their confirmed direct callers and their tests. It takes about a second where the full answer takes several. The lists it can't give are left out and named in `notComputed`. Ruby with Prism is required.

A direct caller that the reference check added to what the application graph held carries `addedFromSource: true`, and `verification.addedFromSource` counts them. Read the field, not the caller's id: the id may name the class or file it holds.

## Optional external quality providers

RuboCop, Brakeman and bundler-audit are optional and disabled by default; the server never installs gems or writes to the analyzed repository. Install them separately (`gem install --user-install --no-document rubocop brakeman bundler-audit`, then `bundler-audit --update` to populate the advisory database) and ask for any subset in `.rfe.yml` with `quality.rubocop_enabled`, `quality.rubocop_required`, `quality.rubocop_timeout_ms` (and the matching `brakeman_*` and `bundler_audit_*` keys) or the `RFE_RUBOCOP_*`, `RFE_BRAKEMAN_*` and `RFE_BUNDLER_AUDIT_*` environment variables. Repository config is untrusted: it never chooses an executable (only `RFE_*_PATH` does), and RuboCop, tests and Zeitwerk run repository code, so they start only when the operator sets `RFE_RUBOCOP_ENABLED`, `RFE_TESTS_ENABLED` or `RFE_ZEITWERK_ENABLED`. Required tools emit explicit error violations when unavailable or failed; optional tools report `unavailable`/`failed` without failing the gate. All providers run with argument arrays, sanitized environments, bounded timeouts and external scratch directories, and expose findings as `rubocop_<cop>`, `brakeman_<check>` and `bundler_audit_<advisory>` rules in the gate and SARIF output, plus the `externalQuality` section of the quality overview. Compatibility tests exercise real installed tools and skip honestly when absent; see the root `README.md` for installation, compatibility versions and CI usage (including the action's `external-tools` input).

## Quality gate CLI

```bash
rfe-mcp --quality-gate --repo /path/to/app --format sarif --output rfe.sarif
```

`--format` accepts `json` (default) or `sarif` (SARIF 2.1.0); `--config-path` selects an explicit `.rfe.yml`/`.rfe.yaml`/`.rfe.json`; `--markdown-output` writes the Markdown summary (also appended to `GITHUB_STEP_SUMMARY` when set); `--allow-failures` makes the command exit 0 even when the gate reports errors. Thresholds default to the code-quality guide and can be overridden in the repository's `.rfe.yml`.

For changed-files and baseline workflows: `--changed` scopes findings to files changed in Git (working tree, staged, untracked) against `--base <ref>` (default `HEAD`, requires `--changed`); `--changed-file <path>` (repeatable) scopes to explicit files and overrides `--changed`; `--baseline <file>` suppresses findings whose stable fingerprints already exist in a baseline document; `--baseline-write <file>` writes a baseline from the current full report. Counts and exit status reflect only visible findings, and the JSON report includes optional `scope` and `baseline.suppressed` metadata. The `rfe_quality_gate` MCP tool accepts the read-only equivalents `changedOnly`, `base`, `changedFiles` and `baselinePath` (repository-relative).

## Agent workflow

`rfe-mcp --print-agent-rules` prints a markdown rules snippet to paste into an analyzed repository's `AGENTS.md` or `CLAUDE.md`. It covers grounding edits through the `rfe_*` tools, fixing new violations found by a scoped `rfe_quality_gate`, and honest reporting of static-analysis limits. See `docs/agents/rfe-rails-quality-rules.md`, the `rails-quality` skill at `docs/agents/skills/rails-quality/SKILL.md`, and the Claude Code Stop hook example at `docs/agents/hooks/claude-stop-quality-gate.sh`.

## Quality workbench export

```bash
rfe-mcp --quality-workbench --repo /path/to/app --output rfe-quality-workbench.html
```

Writes a self-contained offline HTML workbench built from the real quality overview (gate, complexity, SOLID, dead code, coupling, patterns, tests, dependency cycles and the SARIF export). `--query` selects the graph query (default `routes`), `--refresh` rebuilds the graph, `--config-path` selects an explicit config file, and `--include-undocumented-patterns` includes low-confidence single-signal pattern matches. `--views` accepts a comma-separated subset of views (`gate,complexity,solid,dead_code,coupling,patterns,tests,cycles,sarif`) to reduce payload size. The command exits 0 whenever analysis completes; gate pass/fail is shown inside the report.

## Security

- Reads are confined to the registered repository root. A path that resolves outside it is refused.
- Files that look like secrets are never read: `.env*`, credential files and key files.
- The server starts child processes with an allowlisted environment only.

## Upgrade and rollback

Upgrade:

```bash
npm install -g rfe-mcp@<version>
rfe-mcp --check
```

Roll back by installing the previous version the same way. Published versions are never unpublished: a bad release is deprecated and replaced by a corrected version.

## Troubleshooting

- `rails-ai-context` is not reachable: install the gem with the Ruby your project uses, then run `rfe-mcp --check` again.
- `repository` fails: pass `--repo <dir>` or set `RFE_DEFAULT_REPO` to a Rails root (a directory with `config/routes.rb`).
- `cache` is not writable: set `RFE_DB_PATH` to a writable file.
- The kit reports `rfe-mcp is not on PATH`: check `npm config get prefix` and make sure its `bin` directory is on `PATH`.

## License

MIT. See [LICENSE](./LICENSE).
