# FEAT-021: Packwerk boundary checks

## Overview

Add optional Packwerk boundary checking to the Rails checks module. RFE runs `packwerk validate` and `packwerk check` (or a configured executable) against a repository that has a `packwerk.yml`/`packwerk.yaml`, normalizes validation and boundary violations into stable Rails findings, and feeds them through the quality gate, baseline, changed-file scope, unified quality overview, SARIF export and MCP report.

## Problem

1. RFE already executes optional test, coverage, Zeitwerk and migration checks, but it does not verify Packwerk package boundaries, layers, privacy or manifest integrity.
2. Packwerk output is a Ruby CLI with non-structured text, so agents cannot rely on it without normalization.
3. Packwerk configuration and tool availability vary by repository; the check must stay opt-in, bounded, honest about missing/unavailable tools, and never modify the analyzed repository.

## Reuse Decisions
| Capability | Decision | Evidence |
|---|---|---|
| Bounded subprocess runner, sanitized env, timeout, diagnostics sanitizer, run dirs | reuse | `packages/core-services/src/externalQuality/runner.ts:28`, `:90`, `:105`, `packages/core-services/src/externalQuality/diagnostics.ts:14` |
| Line-independent fingerprints, repository-relative paths, finding comparison and summaries | reuse | `packages/core-services/src/externalQuality/normalize.ts:40`, `:53`, `:81`, `packages/core-services/src/railsChecks/normalize.ts:16` |
| Optional provider config/env resolution, required implies enabled, state roots | extend | `packages/core-services/src/railsChecks/settings.ts:57`, `packages/core-services/src/configLoader.ts:175`, `packages/core-services/src/runtime.ts:170` |
| Rails check run orchestration and disabled report shape | extend | `packages/core-services/src/railsChecks/run.ts:47`, `:26` |
| Quality gate violations, summaries, baselines, changed-file scope | extend | `packages/core-services/src/qualityGate.ts:306`, `packages/core-services/src/qualityGateReport.ts:67` |
| SARIF rule descriptions | extend | `packages/core-services/src/sarifExporter.ts:101` |
| Unified quality overview and RepoService | extend | `packages/core-services/src/qualityOverview.ts:105`, `packages/core-services/src/repoService.ts:459` |
| MCP tool registration, evidence and notes | extend | `packages/mcp-server/src/tools.ts:838`, `packages/core-services/src/repoService.ts:459` |
| Existing Zeitwerk executable/config detection pattern | compose | `packages/core-services/src/railsChecks/zeitwerk.ts:44`, `packages/core-services/src/railsChecks/constants.ts:25` |
| Packwerk CLI `validate`/`check` text output and exit codes | new contract | `/home/nemesis/.gem/ruby/4.0.0/gems/packwerk-3.4.0/lib/packwerk/commands/check_command.rb`, `validate_command.rb`; verified by fake-executable tests |

## Scope

### In Scope
- New `packages/core-services/src/railsChecks/packwerk.ts` module implementing `runPackwerk`.
- Config fields `packwerkEnabled`, `packwerkRequired`, `packwerkTimeoutMs`, `packwerkPath` in `RfeQualityConfig` and `.rfe.yml`/JSON.
- Environment variables `RFE_PACKWERK_ENABLED`, `RFE_PACKWERK_REQUIRED`, `RFE_PACKWERK_TIMEOUT_MS`, `RFE_PACKWERK_PATH`.
- Detection of `packwerk.yml` or `packwerk.yaml` in the repository root; missing config makes the check unavailable.
- Bounded `packwerk validate` then `packwerk check` runs using `runBoundedProcess`, sanitized environment, external scratch directories and no repository writes.
- Normalized findings with rules `rails_packwerk_validation_failed`, `rails_packwerk_dependency_violation`, `rails_packwerk_privacy_violation`, `rails_packwerk_layer_violation`, `rails_packwerk_violation`, `rails_packwerk_stale_violation`, `rails_packwerk_strict_violation`, and `rails_packwerk_failed`.
- Explicit `ok`, `unavailable`, `failed`, `disabled` statuses and summary details (validate result, violation counts, stale/strict counts).
- Integration with `RailsCheckName`, `RailsChecksReport`, settings, run orchestration, quality gate (including required unavailable/failed violations), quality overview, SARIF descriptions, MCP provider list/evidence/notes, verify-patch CLI, agent rules and docs.
- Tests for disabled default, config/env resolution, missing config/executable, successful check, validation failure, check violations, timeout, malformed output, excluded paths, fingerprints, gate integration, overview, MCP envelope and documentation contract.

### Out of Scope
- Installing Packwerk or project gems, or modifying analyzed source or Packwerk todos.
- Parsing every Packwerk extension message beyond dependency/privacy/layer heuristics.
- Running `packwerk update-todo` or changing package manifests.
- Guaranteeing Packwerk can run in repositories without a loadable Rails environment.

## Acceptance Criteria
- ACC-001: Default config never enables Packwerk and never spawns it.
- ACC-002: Config and environment resolution follow the existing `*_required` implies enabled contract.
- ACC-003: `runPackwerk` returns `disabled`, `unavailable`, `failed` or `ok` with sanitized diagnostics, repository-relative findings, fingerprints, summary details and no repository writes.
- ACC-004: Missing Packwerk config or executable makes the check unavailable; timeout or malformed output makes it failed; validation failure or boundary violations become findings.
- ACC-005: Packwerk findings participate in the quality gate, baselines, changed-file scope, quality overview, SARIF and `rfe_rails_checks_report`.
- ACC-006: Required Packwerk emits `packwerk_unavailable` or `packwerk_failed` when it cannot run.
- ACC-007: Agent rules, README, MCP README and documentation contract tests mention Packwerk.
- ACC-008: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `kit verify` pass with no regressions.
