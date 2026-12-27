---
name: rails-quality
description: Use before and after editing Ruby or Rails code with the rails-flow-explorer MCP server. Grounds edits in the feature graph, scopes the quality gate to changed files, and keeps static-analysis claims honest.
---

# Rails quality workflow (rails-flow-explorer)

Use this workflow when a repository has the `rails-flow-explorer` MCP server configured (`rfe_*` tools) or the `rfe-mcp` CLI on `PATH`.

## 1. Ground the change before editing

1. Call `rfe_search_feature` with the feature name, route or class name.
2. Read the target with `rfe_get_symbol` and `rfe_get_source`; do not guess code from names.
3. Call `rfe_impact_analysis` for the symbol and `rfe_get_changed_impact` for local edits. Use `sourceOnly: true` when you only need fast confirmed Ruby callers and tests.
4. Note any `unverifiedNotes`: dynamic dispatch, metaprogramming and runtime callbacks are not resolved.

## 2. Edit with measurable rails conventions

- Keep methods <= 30 lines, files <= 300 lines, nesting <= 3, parameters <= 4 unless `.rfe.yml` overrides them.
- Search for an existing service, job, concern or helper before adding a new one (YAGNI/KISS).
- Follow Rails conventions: thin controllers, domain logic outside views, explicit strong parameters, scoped queries and RESTful routes.

## 3. Verify changed files

- Prefer the MCP tool: call `rfe_quality_gate` with `changedOnly: true`; when `.rfe-baseline.json` exists pass `baselinePath: ".rfe-baseline.json"`. Use `changedFiles` to scope explicitly.
- CLI equivalent:

```bash
rfe-mcp --quality-gate --repo . --changed --baseline .rfe-baseline.json --format json
```

- If no baseline exists, create one from the current tree once: `rfe-mcp --quality-gate --repo . --baseline-write .rfe-baseline.json --allow-failures`.
- Fix new errors on changed files. Never loosen `.rfe.yml` thresholds, add exclusions or write a baseline just to silence new findings.
- Run the project's tests, RuboCop and type checks as the final proof; the gate is a static heuristic, not correctness proof.

## 4. Report honestly

- Say that RFE analysis is static and note unresolved dynamic dispatch.
- `rfe_solid_audit` implements SRP plus a dependency-inversion heuristic; do not claim OCP, LSP or ISP coverage.
- Treat dead-code, coupling, pattern and test-smell results as leads to verify.

## Stop conditions

Stop and ask the user when: the repository is not registered and cannot be (missing `config/routes.rb`), `rails-ai-context` is unreachable, changed-file detection fails, or new violations require an architecture decision (splitting a class, changing a public API, altering thresholds).
