# FEAT-016: Optional RubyCritic Ruby quality analysis provider

## Overview
Add RubyCritic as an optional, independent Ruby static-analysis provider that runs through a bounded subprocess adapter, normalizes its JSON report, feeds normalized findings into the existing RFE quality gate/SARIF/baseline flow, adds an offline workbench view, exposes a dedicated MCP report tool, and participates in the unified quality overview when configured.

## Problem
1. RFE's Prism/graph-based quality analyzers do not include RubyCritic's Reek code smells, Flay duplication, Flog complexity, file ratings, or churn.
2. RFE needs an optional provider that cannot break existing analysis when RubyCritic is absent, never writes into the analyzed repository, and never silently reports a successful RubyCritic run when the executable is unavailable.
3. RubyCritic findings must reuse RFE's stable fingerprints, baseline suppression, changed-file scope, excluded paths, and SARIF output rather than introducing a parallel quality system.

## Reuse Decisions
| Capability | Decision | Evidence |
|---|---|---|
| Subprocess isolation, sanitized environment, timeout and structured scan states | reuse pattern | `packages/core-services/src/yardDocs/scan.ts:1-136`, `packages/mcp-adapters/src/envSanitizer.ts:1-72` |
| Optional provider configuration and runtime env parsing | extend | `packages/core-services/src/configLoader.ts:4-131`, `packages/core-services/src/runtime.ts:1-47` |
| Quality gate violations, fingerprints, deduplication and summaries | extend | `packages/core-services/src/qualityGate.ts:1-235`, `packages/core-services/src/qualityGateReport.ts:1-78` |
| Changed-file scope and baseline suppression | reuse | `packages/core-services/src/qualityGateScope.ts:1-160` |
| SARIF 2.1.0 rule/result export | extend | `packages/core-services/src/sarifExporter.ts:1-106` |
| Unified quality overview orchestration and API | extend | `packages/core-services/src/qualityOverview.ts:1-83`, `packages/core-services/src/repoService.ts:408-425` |
| Offline self-contained workbench views, details and analyzer registration | extend | `packages/core-services/src/qualityWorkbench/index.ts:1-143`, `packages/core-services/src/qualityWorkbench/shell.ts:1-152`, `packages/core-services/src/qualityWorkbench/detailModel.ts:1-100` |
| MCP versioned tool registration and quality gate CLI | extend | `packages/mcp-server/src/tools.ts:640-780`, `packages/mcp-server/src/toolHelpers.ts:20-42`, `packages/mcp-server/src/qualityGateCli.ts:1-230` |
| RubyCritic 5.0.0 JSON/CLI behavior | new fixture-backed contract | JSON fields `metadata.rubycritic.version`, `analysed_modules[].{name,path,rating,complexity,duplication,churn,methods_count,cost,smells}`, `locations[{path,line}]`, top-level `score`; CLI `--no-browser --format json --path <external dir> <paths>` |

## Scope

### In Scope
- New `packages/core-services/src/rubyCritic/` module with typed normalized report models, strict JSON validation, repo-relative path normalization, exclusion filtering, duplicate smell deduplication, analyzer inference (Reek/Flay/Flog), stable fingerprints, and a `spawn`-based adapter with sanitized environment, configurable executable, explicit timeout, external scratch/output directory cleanup, `--no-browser`, bounded sanitized stderr diagnostics, and `ok`/`unavailable`/`failed` states.
- Config and environment fields: `rubycritic_enabled` (default false), `rubycritic_required` (default false; implies enabled), `rubycritic_timeout_ms` (default 120000), `rubycritic_path` (default `rubycritic`) plus `RFE_RUBYCRITIC_ENABLED`, `RFE_RUBYCRITIC_REQUIRED`, `RFE_RUBYCRITIC_TIMEOUT_MS`, `RFE_RUBYCRITIC_PATH`; required mode reports an explicit error-level violation when RubyCritic is unavailable or fails.
- Quality gate integration: RubyCritic smells become `rubycritic_<analyser>_<snake_type>` violations with context/file/locations, deduplicated stable fingerprints, excluded-path filtering, changed-file scope compatibility, baseline suppression, and SARIF locations/rule descriptions; existing Prism complexity remains unchanged and distinct from Flog complexity.
- Unified quality overview includes a `rubyCritic` report section (status `ok`/`unavailable`/`failed`/`disabled`, score, files, smells, summary, version, revision, diagnostics).
- Offline workbench adds an independent RubyCritic view showing status, overall score/derived rating, lowest-rated files, smells grouped by type, duplication hotspots, Flog complexity hotspots, churn vs complexity, and file/smell findings with source locations and inspector details.
- MCP adds read-only `rfe_rubycritic_report`; `rfe_quality_gate` and quality overview include RubyCritic findings where configured; `RFE_TOOL_NAMES` and capabilities reflect the new tool.
- Web quality dashboard exposes RubyCritic metrics and file-level findings from the overview API.
- Tests cover parser/normalization, malformed JSON, missing executable, non-zero exit, timeout, path normalization/exclusion, duplicate findings, fingerprints/baselines, SARIF, workbench rendering, fake executable integration, and a CI-gated compatibility test against pinned real RubyCritic 5.0.0.
- Documentation covers installation, configuration, compatibility (Ruby >= 3.2, RubyCritic 5.0.0), limitations, operational behavior, CI usage and read-only guarantees.

### Out of Scope
- Automatically installing RubyCritic gems or modifying the analyzed repository's Gemfile/bundle.
- Replacing or removing Prism-based complexity metrics or existing analyzers.
- Automatically opening RubyCritic HTML/browser reports.
- Enforcing arbitrary RubyCritic score-degradation policies beyond optional/required provider gating and existing violation baselines.
- Mutating or writing any file inside the analyzed repository.

## Acceptance Criteria
- ACC-001: Existing RFE analysis, quality gate, overview and tests work without RubyCritic installed; default config keeps RubyCritic disabled for automatic gate/overview participation and never spawns it.
- ACC-002: RubyCritic analysis is independently callable through the core API and `rfe_rubycritic_report` MCP tool, returning versioned evidence with RubyCritic version and analysis revision.
- ACC-003: RubyCritic JSON is strictly validated and normalized to typed repo-relative files, ratings, Flog complexity, duplication, churn, smells, locations, score, summary and deduplicated stable fingerprints; malformed JSON/shape, missing executable, non-zero exit and timeout produce honest `failed`/`unavailable` states with sanitized diagnostics.
- ACC-004: When configured, normalized RubyCritic findings participate in the quality gate, respect excluded paths and changed-file scope, work with baseline suppression, and fail explicitly when `rubycritic_required` is true and RubyCritic is unavailable or failed.
- ACC-005: SARIF output contains normalized RubyCritic findings with locations, rules, fingerprint mapping and distinct Reek/Flay/Flog/Prism rule identities.
- ACC-006: The offline workbench renders an independent RubyCritic view with overall score/rating, lowest-rated files, smells by category, duplication hotspots, complexity hotspots, churn vs complexity and file-level findings with source locations; unavailable/disabled states are shown honestly.
- ACC-007: RubyCritic execution uses `child_process.spawn` with argument arrays, runs from an external scratch working directory with report output outside the repository, passes `--no-browser`, uses a sanitized environment, cleans scratch directories, and writes zero files into the analyzed repository.
- ACC-008: A fake executable integration test verifies invocation, timeout/error states and zero repository writes without a globally installed RubyCritic; a CI-gated compatibility test pins real RubyCritic 5.0.0 output behavior.
- ACC-009: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `kit verify` pass with no regressions.
- ACC-010: Documentation describes installation, configuration, compatibility, limitations, operational behavior, diagnostics and read-only guarantees.
