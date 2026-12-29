# FEAT-017: Optional RuboCop, Brakeman and bundler-audit quality providers

## Overview
Add three optional, bounded subprocess providers alongside the existing RubyCritic provider: RuboCop for Ruby/Rails lint and correctness offenses, Brakeman for Rails security warnings, and bundler-audit for known gem vulnerabilities. Each provider follows the RubyCritic normalization contract: explicit `ok`/`unavailable`/`failed`/`disabled` states, sanitized environment and diagnostics, external scratch directories, stable repo-relative paths and line-independent fingerprints, and normalized findings that flow into the existing RFE quality gate, baseline suppression, changed-file scope, SARIF export, unified quality overview, and a read-only MCP report tool.

## Problem
1. RubyCritic covers Reek smells, Flay duplication and Flog complexity, but RFE still lacks RuboCop lint/style findings, Brakeman security warnings and known dependency vulnerabilities from bundler-audit.
2. AI coding agents and CI need those Ruby/Rails findings in the same gate, baseline and SARIF stream rather than in separate tool outputs they must reconcile by hand.
3. External tools must never break analysis when absent, must not silently report success when a tool fails, and must not write into the analyzed repository.

## Reuse Decisions
| Capability | Decision | Evidence |
|---|---|---|
| Bounded subprocess runner, sanitized env, timeout, diagnostics sanitization and external scratch dirs | reuse pattern | `packages/core-services/src/rubyCritic/adapter.ts:1-200`, `packages/core-services/src/rubyCritic/diagnostics.ts:1-46`, `packages/core-services/src/runtime.ts:1-80` |
| Optional provider config/env parsing and required-mode semantics | extend | `packages/core-services/src/configLoader.ts:1-190`, `packages/core-services/src/runtime.ts:40-80`, `packages/core-services/src/rubyCritic/settings.ts:1-55` |
| Normalized finding model, line-independent fingerprints and path normalization | extend | `packages/core-services/src/rubyCritic/normalize.ts:1-140`, `packages/core-services/src/rubyCritic/types.ts:1-100` |
| Quality gate violations, summaries, baselines and changed-file scope | extend | `packages/core-services/src/qualityGate.ts:1-300`, `packages/core-services/src/qualityGateReport.ts:1-78`, `packages/core-services/src/qualityGateScope.ts:1-160` |
| SARIF 2.1.0 rule descriptions and result export | extend | `packages/core-services/src/sarifExporter.ts:1-110` |
| Unified quality overview, RepoService and MCP tool registration | extend | `packages/core-services/src/qualityOverview.ts:1-100`, `packages/core-services/src/repoService.ts:370-450`, `packages/mcp-server/src/tools.ts:720-790`, `packages/mcp-server/src/toolHelpers.ts:20-45` |
| RuboCop JSON, Brakeman JSON and bundler-audit JSON output contracts | new fixture-backed contract | RuboCop `--format json --out` (`metadata`, `files[].offenses[]`), Brakeman `-f json -o` (`scan_info`, `warnings[]`), bundler-audit `check --format json --output` (`version`, `results[].{type,gem,advisory}`) |

## Scope

### In Scope
- New `packages/core-services/src/externalQuality/` module with shared types, constants, diagnostics sanitizer, bounded process runner, settings resolver, and three provider adapters/normalizers: `rubocop`, `brakeman`, `bundler-audit`.
- Provider CLI contracts: RuboCop runs with `--no-server --cache false --format json --out <external path> --force-exclusion`; Brakeman runs with `-q --format json --output <external path> --no-pager --no-exit-on-warn`; bundler-audit runs `check --format json --output <external path> --no-update`; all use sanitized environments, bounded timeouts, external per-run scratch dirs that are removed afterward, and write no files into the analyzed repository.
- Config and environment fields per tool: `rubocop_enabled`/`rubocop_required`/`rubocop_timeout_ms`/`rubocop_path`, `brakeman_*`, `bundler_audit_*` (like RubyCritic, default disabled, required implies enabled) plus `RFE_RUBOCOP_*`, `RFE_BRAKEMAN_*`, `RFE_BUNDLER_AUDIT_*`.
- Quality gate integration: normalized findings become `rubocop_<cop>`, `brakeman_<check>` and `bundler_audit_<advisory>` rule violations with fingerprints, excluded-path filtering and changed-file/baseline compatibility; required-provider failures emit explicit error violations.
- Quality overview includes an `externalQuality` section with per-tool status, version, summary and findings; MCP adds read-only `rfe_external_quality_report` returning all three provider reports.
- SARIF exports normalized provider findings with readable rule descriptions.
- Tests cover normalizers, malformed JSON, missing executables, non-zero exits, timeouts, sanitized env/diagnostics, external scratch cleanup, path normalization/exclusions, fingerprints, gate/baseline integration, SARIF, overview and MCP tool envelope; a CI-gated compatibility test exercises real installed tools when available and skips honestly when absent.
- README, `packages/mcp-server/README.md` and `.github/workflows/ci.yml` document installation, configuration, compatibility, read-only guarantees and optional tool usage.

### Out of Scope
- Installing RuboCop, Brakeman or bundler-audit gems or modifying analyzed Gemfiles.
- Auto-correcting offenses (`rubocop -A`) or updating the advisory database (`bundler-audit --update`).
- New workbench/web dashboard visualizations for these providers; findings surface through the existing gate view and SARIF output.
- RSpec/Minitest execution and coverage collection (tracked separately).

## Acceptance Criteria
- ACC-001: Existing analysis, quality gate, overview and tests work unchanged when all three tools are disabled; default config never spawns them.
- ACC-002: Each provider is independently callable through the core API and returns explicit `ok`, `unavailable`, `failed` or `disabled` status with sanitized diagnostics, version when available, findings and summary counts.
- ACC-003: Normalizers strictly validate RuboCop, Brakeman and bundler-audit JSON and produce repo-relative findings with stable line-independent fingerprints, severity mapping, excluded-path filtering and deduplication.
- ACC-004: When configured, normalized findings participate in the quality gate, baselines, changed-file scope and SARIF; `*_required` reports an explicit error-level violation when a tool is unavailable or failed.
- ACC-005: All provider subprocesses run with allowlisted environments, bounded timeouts, argument arrays, external scratch directories outside the repository, and write zero files into the analyzed repository; failures and timeouts are reported honestly.
- ACC-006: The unified quality overview exposes `externalQuality` per-tool reports, and MCP adds `rfe_external_quality_report` to the tool list, contracts and capabilities.
- ACC-007: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `kit verify` pass with no regressions.
- ACC-008: Documentation covers installation, configuration, env vars, compatibility, limitations, read-only guarantees and CI usage; compatibility tests run against real tools when installed.
