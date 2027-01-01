# Rails quality rules (rails-flow-explorer)

Use the `rails-flow-explorer` MCP server (`rfe_*` tools) as read-only evidence before and after editing Rails code.

## Before editing

1. Locate the code with `rfe_search_feature` (query = feature, route, or class name).
2. Confirm the symbol and read the exact source with `rfe_get_symbol` and `rfe_get_source` instead of guessing file contents.
3. Compute the blast radius with `rfe_impact_analysis` and, for local changes, `rfe_get_changed_impact` (or `sourceOnly: true` for a fast source-only answer).

## While editing

- Keep methods short (<= 30 lines), files small (<= 300 lines), nesting <= 3 and parameters <= 4 unless the repository's `.rfe.yml` says otherwise.
- Prefer clear names, small objects and Rails conventions. Do not add abstractions without a current caller (YAGNI) or duplicate an existing capability (search first).

## Before declaring done

1. Run `rfe_quality_gate` with `changedOnly: true` (and `baselinePath` when a baseline file exists) or the CLI equivalent:
   `rfe-mcp --quality-gate --changed --baseline .rfe-baseline.json --format json`
2. Fix new errors reported on changed files. Do not weaken `.rfe.yml` thresholds or add exclusions just to make the gate pass.
3. Run the repository's tests, linter and type checker. Passing the quality gate is not proof of correctness.

## Optional external providers

- RuboCop, Brakeman and bundler-audit are opt-in and disabled by default. When enabled, call `rfe_external_quality_report` (or the quality gate) and treat each tool's `ok`, `unavailable`, `failed` or `disabled` status as part of the evidence.
- A `disabled`, `unavailable` or `failed` provider did not verify the change: never report it as clean. Do not attempt `auto-correct` or dependency fixes automatically; report the findings and status honestly.
- `rfe_rails_checks_report` covers RSpec/Minitest, SimpleCov, Zeitwerk, migrations and Packwerk; treat those statuses as evidence and never claim an unchecked test or runtime check passed.
- Before declaring a change complete, run `rfe-mcp --verify-patch` (changed-files gate with baseline ratchet plus enabled Rails checks) and only proceed when its verdict is `passed: true`; the stop hook enforces the same gate at completion time.

## Honest reporting limits

- Analysis is static. Dynamic dispatch (`send`, `public_send`, metaprogramming, runtime-only callbacks) is not resolved; treat `unverifiedNotes` as open questions.
- `rfe_solid_audit` currently checks SRP and a graph-based dependency-inversion heuristic only. Do not claim OCP, LSP or ISP coverage.
- Dead-code, coupling, pattern and test-smell findings are heuristics; verify them before acting.
- Do not describe static call paths as runtime traces.
