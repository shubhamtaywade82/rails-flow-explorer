# FEAT-020: Closed agent loop and patch verification harness

## Overview
Add a single machine-readable patch verification command, `rfe-mcp --verify-patch`, that combines the changed-files quality gate (with baseline ratchet) and the optional Rails checks into one verdict an agent or CI can act on, and wire it into the agent stop loop and CI so a change cannot be declared complete while it still fails. This closes the loop between editing, verification and the stop hook introduced in FEAT-019.

## Problem
1. Agents must currently run `rfe_quality_gate`, `rfe_rails_checks_report` and the hook separately and reconcile their outputs by hand.
2. CI has no single command that produces a pass/fail verdict spanning both static quality and optional test/coverage/runtime checks.
3. The stop hook blocks completion, but there is no documented "verify before declaring done" command that an agent can run proactively to get the same verdict.

## Reuse Decisions
| Capability | Decision | Evidence |
|---|---|---|
| Changed-files quality gate, baseline ratchet and scope filtering | reuse | `packages/core-services/src/qualityGateScope.ts:51`, `packages/mcp-server/src/qualityGateCli.ts:149` |
| Optional Rails checks (tests, coverage, Zeitwerk, migrations) | reuse | `packages/core-services/src/railsChecks/run.ts:60`, `packages/core-services/src/repoService.ts:447` |
| Agent stop hook and host JSON decision | reuse | `packages/mcp-server/src/stopHook.ts:44` |
| Composite Action gate invocation | extend | `action.yml:33` |
| Agent rules and Claude Code hook example | extend | `docs/agents/rfe-rails-quality-rules.md`, `docs/agents/hooks/claude-stop-quality-gate.sh` |

## Scope

### In Scope
- `rfe-mcp --verify-patch` CLI command that runs the changed-files quality gate (baseline + ratchet when a baseline exists) and, when enabled, the Rails checks, and emits a JSON verdict with `passed`, `exitCode`, `changedFiles`, `revision`, `qualityGate`, `railsChecks` (when run) and `generatedAt`.
- `--allow-failures` (exit 0 even on failure), `--base`, `--baseline`, `--ratchet`, `--ratchet-strict`, `--config-path`, `--output`, `--markdown-output`.
- Exit code 0 when the verdict passes (or `--allow-failures`), 1 otherwise.
- Documentation in README, MCP README, agent rules and the hook example describing the closed loop: verify before declaring done, stop hook enforces at completion.
- Action input `verify-patch` (default false) that runs `--verify-patch` instead of the plain gate when enabled.
- Tests for verdict shape, pass/fail exit codes, ratchet propagation and documentation contracts.

### Out of Scope
- Automatically running test suites from the patch verifier beyond the configured Rails checks.
- Signed or persisted verdict files; the command is stateless and writes only its report output.
- Replacing the existing `--quality-gate` or `--stop-hook` commands.

## Acceptance Criteria
- ACC-001: `--verify-patch` runs the changed-files quality gate and returns a JSON verdict with `passed`, `exitCode`, `changedFiles`, `revision`, `qualityGate` and `generatedAt`.
- ACC-002: When Rails checks are enabled, the verdict also includes `railsChecks` and fails when any check fails.
- ACC-003: `--ratchet`/`--ratchet-strict` propagate to the gate and a new finding or stale baseline makes the verdict fail.
- ACC-004: `--allow-failures` exits 0 even when the verdict fails; otherwise a failing verdict exits 1.
- ACC-005: The composite Action accepts `verify-patch` and runs the verifier when enabled; documentation describes the closed loop and the stop hook.
- ACC-006: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `kit verify` pass with no regressions.
