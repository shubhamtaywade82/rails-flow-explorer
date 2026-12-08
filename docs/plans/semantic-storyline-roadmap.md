# Semantic Storyline roadmap

Status (2026-12-06): proposed, nothing built. Each phase below becomes its own kit feature (`docs/specifications/features/FEAT-0xx/`) and its own PR, in order. Start a new session per phase.

Goal: RFE shows how a Rails feature is put together — entry point, business operation, data, jobs, integrations, tests — as semantic blocks joined by typed, evidence-backed relationships. Storyline becomes the main view; Architecture Map, Call Graph, Data Flow and Runtime Storyline are filters and layouts over the same graph.

## Hard rule

A static path is never presented as a proven execution. Every edge shows one label: `static structure`, `resolved call`, `inferred`, `runtime observed` or `unresolved`. Why: a clean diagram of a path that never runs misleads more than no diagram.

## What already exists

Checked against `packages/graph-core/src/schema.ts` and `docs/graph-schema.md` on 2026-12-06.

| Proposal item | In RFE today | Gap |
|---|---|---|
| Canonical typed graph | `FeatureGraph`, one schema for all providers | add `resolution` per edge |
| Confidence | `explicit` / `inferred` / `observed` | map to the five labels above |
| Evidence | `GraphEvidence[]` with file and lines | make line ranges complete (S0) |
| Edge kinds | `routes_to`, `calls`, `depends_on`, `tested_by` and others | add `contains`, `enqueues`, `inherits`, `includes`, `reads`, `writes`, `associates_with`, `observed_calls` |
| Ruby parsing | via `rails-ai-context` over MCP | add a Prism AST adapter (S2) |
| UI | React Flow (`@xyflow/react`) in `apps/web` | Storyline layout, expandable blocks, source inspector |

## Constraints from S0 spike evidence

Source: `spikes/s0/reports/S0-validation-report.md` on branch `s0/e-real` (PR #8, not merged). Tested against `rails-ai-context` 5.39.1.

- Qualified symbol identity is not provided upstream. `rails_search_code` returns `file:line: source` for `definition` and `class` matches, so `Billing::InvoiceService` comes back as `class InvoiceService`. RFE must not depend on upstream for qualified identity. S1 (`resolution` on edges) and S4 (method-level symbols and call resolution) own it, resolving from source through the S2 Prism adapter.
- Source locations are reliable: all 25 required hits came back at the correct file and line. Use the upstream `file:line` as a locator, then confirm the symbol from source.
- Trace-mode precision is unmeasured. The spike did not run `match_type: "trace"`, which `packages/mcp-adapters/src/railsAiContext/adapter.ts:60` uses for caller and test edges, so its results do not transfer to trace mode. Measure trace-mode precision against the adjudicated set in `docs/ACCEPTANCE_REPORT.md` (provider-only precision 12.9%) before a caller or clarity rule relies on it.

## Phases

Each phase is done when its kit feature passes `kit feature <ID> verify`.

| Phase | Deliverable |
|---|---|
| S0 | Correctness first: sequence traversal limited to flow-relevant edges; impact separates calls from dependencies and associations; complete source locations |
| S1 | `resolution` on edges and the five-label mapping |
| S2 | Prism AST adapter beside `rails-ai-context` |
| S3 | Rails extractors: jobs (`enqueues`), modules (`includes`, `inherits`), data access (`reads`, `writes`) |
| S4 | Method-level symbols and call resolution |
| S5 | Storyline projection: group 5–12 blocks per feature by block type |
| S6 | Storyline View in React Flow, overview level only |
| S7 | Expand a block to methods; source inspector with callers and tests |
| S8 | Integration blocks (S3, Redis, external APIs) from capability discovery |
| S9 | Runtime Storyline from collected traces (`observed_calls`) |
| S10 | Incremental indexing and large-graph performance |
| S11 | Source-backed explanations: a symbol card that answers responsibility, reason (only where a source states it), callers, dependencies, side effects and verification. Every sentence cites a node or edge. Missing evidence is shown as "not established". Intent inferred from names is labelled `inferred`. Needs S0–S7. |
| S12 | Rails clarity rules, each with fixtures and a false-positive budget: `RAILS-HIDDEN-SIDE-EFFECT` (needs S4), `RAILS-BROAD-RESCUE`, `RAILS-DYNAMIC-DISPATCH` (report only, no verdict on correctness). A rule ships only after S13 reports its precision. |
| S13 | Evaluation harness: adjudicated clarity findings measure precision; comprehension tasks, with and without RFE, measure accuracy and time. Extends the acceptance-report method. |

S0 comes before any Storyline UI. Why: S0 fixes the paths the Storyline would draw.

First milestone: one real Rails feature rendered as a Storyline, with source references a reviewer can open and confirm.

## Not in scope yet

- TypeScript or Tree-sitter parsers: add one when a non-Ruby repo needs RFE.
- AI-written block descriptions: source-backed metadata first; an on-demand explanation comes after S7.

## Next action

Open a new session in this repo and write the S0 spec: `kit feature FEAT-010 start` after `docs/specifications/features/FEAT-010/SPEC.md` and `docs/plans/FEAT-010/plan.json` validate.
