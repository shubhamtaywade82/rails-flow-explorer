# FEAT-018: Optional test, coverage and Rails checks

## Overview
Add optional execution and static checks for Ruby/Rails repositories: RSpec/Minitest test execution, SimpleCov line-coverage ingestion, Rails Zeitwerk autoload checks, and migration/schema consistency checks. The new module follows the RubyCritic/external-provider contract: explicit `ok`/`unavailable`/`failed`/`disabled` statuses, sanitized environment and diagnostics, bounded subprocesses, external scratch directories, stable repository-relative findings, fingerprints, excluded-path filtering, quality gate, baseline, changed-file scope, SARIF, unified quality overview, and a read-only MCP report tool.

## Problem
1. RFE already checks static graph, quality gate, and optional RuboCop/Brakeman/bundler-audit findings, but it does not execute or verify the repository's own test suite or runtime Rails checks.
2. AI coding agents and CI need test failures, low coverage, Zeitwerk autoload problems and pending migrations in the same gate, baseline and SARIF stream rather than in separate unstructured command output.
3. Executing repository code is inherently less deterministic than static analysis, so the checks must remain opt-in, bounded, honest about failures, and must never claim runtime checks passed when they did not run.

## Reuse Decisions
| Capability | Decision | Evidence |
|---|---|---|
| Bounded subprocess runner, sanitized env, timeout, diagnostics sanitizer, run dirs, report reader | reuse | `packages/core-services/src/externalQuality/runner.ts:28`, `:90`, `:105`, `packages/core-services/src/externalQuality/diagnostics.ts:14` |
| Line-independent fingerprints, repository-relative paths, finding comparison and summaries | reuse | `packages/core-services/src/externalQuality/normalize.ts:40`, `:53`, `:81` |
| Optional provider config/env resolution, required implies enabled, state roots | extend | `packages/core-services/src/externalQuality/settings.ts:73`, `packages/core-services/src/configLoader.ts:175`, `packages/core-services/src/runtime.ts:120` |
| Quality gate violations, summaries, baselines, changed-file scope | extend | `packages/core-services/src/qualityGate.ts:241`, `packages/core-services/src/qualityGateReport.ts:67` |
| SARIF rule descriptions | extend | `packages/core-services/src/sarifExporter.ts:101` |
| Unified quality overview and RepoService | extend | `packages/core-services/src/qualityOverview.ts:57`, `packages/core-services/src/repoService.ts:434` |
| MCP tool registration and contract snapshots | extend | `packages/mcp-server/src/tools.ts:806`, `packages/mcp-server/src/toolHelpers.ts:20` |
| External provider run orchestration and disabled report shape | extend | `packages/core-services/src/externalQuality/run.ts:56` |
| Static graph coverage and test-quality analyzer | compose | `packages/core-services/src/testQualityAnalyzer.ts`, `packages/core-services/src/testQualityScanner.ts` |
| RSpec JSON report, Minitest verbose output, SimpleCov `.resultset.json`, `bin/rails zeitwerk:check`, migration filenames and `db/schema.rb` version | new contract | External tool output contracts verified by fixture and compatibility tests |

## Scope

### In Scope
- New `packages/core-services/src/railsChecks/` module with types, constants, normalize helpers, RSpec and Minitest runners, SimpleCov coverage parser, migration scanner, Zeitwerk runner, settings resolution and run orchestration.
- RSpec runs `rspec --format json --out <external report> --no-color` with parsed example counts, failed examples as `rails_test_failed` findings, version, duration and sanitized diagnostics.
- Minitest runs through `bin/rails test` or `ruby -Ilib:test <discovered test files>`, parses the `N runs, ...` summary and numbered failure/error blocks into findings.
- SimpleCov `.resultset.json` is parsed and merged across suites, with repository-relative paths, per-file line coverage, summary percentage and threshold findings.
- Migration scan validates filenames, duplicate versions, pending migrations against `db/schema.rb`, and reports schema version and counts.
- Zeitwerk check runs `bin/rails zeitwerk:check` or a configured executable, bounded and sanitized, as an opt-in execution check.
- Config fields and environment variables for each check, default disabled, with `*_required` implying enabled.
- Quality gate integration: findings become gate violations; required unavailable/failed checks emit explicit error violations; optional non-ok checks emit no violation.
- Quality overview includes a `railsChecks` section; SARIF exports findings with readable descriptions; MCP adds read-only `rfe_rails_checks_report`.
- Tests cover normalizers, malformed reports, missing executables, timeouts, sanitization, external scratch cleanup, no RFE writes, path normalization/exclusions, fingerprints, gate integration, overview and MCP envelope.
- Compatibility tests exercise real RSpec and Minitest when installed and skip honestly when absent; documentation covers installation, config, env, behavior, limitations and CI usage.

### Out of Scope
- Installing RSpec, Minitest, SimpleCov or Rails, or modifying analyzed Gemfiles.
- Guaranteeing that project-defined test code never writes files; RFE's own reports and scratch dirs stay external and source files are never modified.
- Automatic test or dependency repair, coverage generation configuration, or Rails database setup.
- Replacing the existing static `rfe_test_quality` report.

## Acceptance Criteria
- ACC-001: Existing analysis, quality gate, overview and tests work unchanged when all Rails checks are disabled; default config never spawns them.
- ACC-002: Each check is independently callable through the core API and returns explicit `ok`, `unavailable`, `failed` or `disabled` status, version when available, findings and summary counts.
- ACC-003: RSpec JSON and Minitest output normalize into repository-relative findings with stable line-independent fingerprints, severity mapping, excluded-path filtering and deduplication; SimpleCov reports are merged and validated; migration scans detect invalid names, duplicate versions and pending migrations.
- ACC-004: When configured, check findings participate in the quality gate, baselines, changed-file scope and SARIF; `*_required` reports an explicit error-level violation when tests, coverage or Zeitwerk cannot run.
- ACC-005: All subprocess checks use allowlisted environments, bounded timeouts, argument arrays, external scratch/report directories removed after run, and RFE writes no files into the analyzed repository; diagnostics are sanitized and secrets redacted.
- ACC-006: The unified quality overview exposes `railsChecks` with per-check reports, and MCP adds `rfe_rails_checks_report` to tool list, contracts and capabilities.
- ACC-007: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `kit verify` pass with no regressions.
- ACC-008: Documentation covers installation, configuration, environment variables, runner detection, coverage report contract, migration/Zeitwerk behavior, limitations, execution caveats and CI usage; compatibility tests run against real tools when installed.
