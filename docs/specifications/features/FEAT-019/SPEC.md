# FEAT-019: Quality gate ratchet, agent stop hook and CI enforcement

## Overview
Turn the existing baseline-suppression quality gate into a monotonic ratchet and wire it into agents and CI. A ratchet run fails on any new (non-baseline) finding regardless of severity, reports baseline entries that no longer match a finding (`stale`), and in strict mode fails while stale entries remain so baselines can only shrink. A host-neutral `rfe-mcp --stop-hook` command runs the scoped, ratcheted gate for an agent's working tree and answers Stop hooks in Claude Code/opencode JSON form; the GitHub Action gains `ratchet`, `ratchet-strict`, `changed-only` and `base` inputs so PR builds enforce the same rule.

## Problem
1. `--baseline` only hides known findings; warnings outside the baseline never fail the gate, and baselines silently accumulate fixed findings, so quality can ratchet downward unnoticed.
2. Agents can read `rfe_quality_gate` but must hand-assemble a Stop hook; there is no single command that reads a hook event, runs the changed-files ratchet and answers the host in the format it expects.
3. The composite Action exposes neither changed-file scoping nor the ratchet, so CI cannot enforce "no new findings on this PR" without custom scripting.

## Reuse Decisions
| Capability | Decision | Evidence |
|---|---|---|
| Baseline parsing, scope filtering, pass/fail recomputation | extend | `packages/core-services/src/qualityGateScope.ts:51`, `:72`, `:88` |
| Scoped gate options and RepoService entry point | extend | `packages/core-services/src/repoService.ts:98`, `:388`, `:400` |
| CLI flag parsing, summary and Markdown rendering | extend | `packages/mcp-server/src/qualityGateCli.ts:43`, `:83`, `:121` |
| MCP `rfe_quality_gate` schema and scope notes | extend | `packages/mcp-server/src/tools.ts:656`, `:679` |
| Composite Action gate invocation | extend | `action.yml:33` |
| Existing Claude Code Stop hook example | extend | `docs/agents/hooks/claude-stop-quality-gate.sh:1` |
| Hook event stdin parsing and host JSON decision | new | Claude Code Stop hook JSON (`decision: "block"`), opencode hook events |

## Scope

### In Scope
- Ratchet semantics in `filterQualityGateReport`: with a baseline and `ratchet`, any visible finding fails the gate and `baseline.stale` counts baseline fingerprints without a current finding; `ratchetStrict` additionally fails while `stale > 0`.
- `QualityGateScopeOptions.ratchet`/`ratchetStrict`, `QualityGateRunOptions` passthrough, and the updated `QualityGateBaselineSummary` shape.
- CLI flags `--ratchet` and `--ratchet-strict` (both require `--baseline`), stale counts in the JSON summary line and Markdown summary, and the matching `ratchet` input on `rfe_quality_gate` with updated contract snapshots and scope notes.
- `rfe-mcp --stop-hook`: reads the hook event from stdin, resolves the repository from `cwd`/`--repo`, runs the changed-files gate against `--base` with the repository baseline when present, applies `--ratchet`/`--ratchet-strict`, and emits `{"decision":"block","reason":...}` plus a non-zero exit when the gate fails; emits nothing and exits 0 when it passes or the directory is not a Rails/Ruby repository.
- Action inputs `ratchet`, `ratchet-strict`, `changed-only` and `base` passed to the gate command; the Claude Code hook example delegates to `rfe-mcp --stop-hook`; opencode hook configuration documented.
- Tests for ratchet filtering, strict mode, CLI validation and summaries, stop-hook stdin/decision behaviour, Action contract and documentation.

### Out of Scope
- Automatically rewriting or committing baseline files from the hook or CI.
- Host-specific plugin packages; the hook speaks documented stdin/JSON contracts only.
- Running test suites or Rails checks from the stop hook (covered by `rfe_rails_checks_report` and FEAT-020).

## Acceptance Criteria
- ACC-001: Without `ratchet`, existing gate, baseline and CLI behaviour is unchanged and all existing tests pass.
- ACC-002: With a baseline and `ratchet`, any finding not in the baseline fails the gate even when it is a warning, and `baseline.stale` reports baseline fingerprints that no longer match a finding.
- ACC-003: With `ratchetStrict`, the gate also fails while `stale > 0`, so a stale baseline cannot pass CI; stale counts appear in the CLI summary line and Markdown summary.
- ACC-004: `--ratchet` and `--ratchet-strict` require `--baseline` and the MCP `rfe_quality_gate` tool exposes `ratchet` with updated contracts and scope notes.
- ACC-005: `rfe-mcp --stop-hook` reads a hook event from stdin, runs the changed-files ratcheted gate for the event directory (or `--repo`), blocks with `decision: "block"` and a reason listing the failing command when the gate fails, and exits 0 silently when it passes or the directory is not a Rails/Ruby repository.
- ACC-006: The composite Action accepts `ratchet`, `ratchet-strict`, `changed-only` and `base`, forwards them to the gate command, and the Claude Code hook example and opencode documentation use `rfe-mcp --stop-hook`.
- ACC-007: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `kit verify` pass with no regressions.
