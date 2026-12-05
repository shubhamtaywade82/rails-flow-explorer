# FEAT-008: Agentic SDLC Kit Code Intelligence Provider Integration

## Overview
Make Rails Flow Explorer (RFE) the first provider behind a provider-neutral code-intelligence contract in `agentic-sdlc-kit`. The kit consumes RFE exclusively through the existing read-only `rfe-mcp` stdio server. RFE supplies repository structure, source evidence, and impact analysis; the kit owns workflow, approvals, editing, and verification gates.

## Current State
- FEAT-007 already ships `packages/mcp-server` / `rfe-mcp` with 10 read-only tools: `rfe_list_repositories`, `rfe_search_feature`, `rfe_get_feature_graph`, `rfe_get_symbol`, `rfe_get_source`, `rfe_find_path`, `rfe_impact_analysis`, `rfe_explain_edge`, `rfe_get_changed_impact`, and `rfe_refresh_graph`.
- `packages/core-services` already centralizes the cache, repository registry, source reader, and changed-impact calculation shared by the REST API and MCP server.
- The earlier review statement that RFE exposes only an outbound MCP client is outdated. The missing work is the kit-side provider contract, reusable skills, lifecycle hooks, and a versioned response envelope that makes every tool result auditable.
- The API already enforces loopback binding, an origin allowlist, and a per-process session token; reindex already refreshes the stored Git revision; `has_one`, namespaced constants, and callback extraction are already covered by parser tests.

## Problem
The kit has no stable way to request repository intelligence. Without a contract:
- skills must hardcode RFE tool names and response shapes;
- results lack a common envelope carrying revision, confidence, evidence, and truncation;
- there is no capability or health handshake before a run;
- there is no test-target query for planning and review;
- provider failures have no documented fallback;
- architectural claims cannot be reproduced from run artifacts.

## Scope

### In Scope
- RFE: define a versioned `ContextEnvelope` and apply it to every `rfe_*` success response.
- RFE: add `rfe_get_capabilities`, `rfe_health`, and `rfe_get_test_targets`.
- RFE: define stable error codes and redact absolute paths and secret values from errors.
- RFE: add contract/conformance tests for envelopes, read-only annotations, bounds, confidence, and error codes.
- RFE: document stdio setup for Claude Code, Cursor, OpenCode, Antigravity, and the kit.
- Kit (separate repository, specified here and implemented there): add `CodeIntelligenceProvider` and `RailsFlowExplorerProvider`.
- Kit: add six provider-neutral skills, lifecycle hooks, run snapshots, a fake provider, and fallback behavior.

### Out of Scope
- Modifying the separate `agentic-sdlc-kit` repository from this repository.
- Streamable HTTP transport, MCP Apps `ui://` resources, runtime tracing, and `observed` execution edges.
- Non-Rails providers.
- Any RFE capability that edits files, runs shell commands, executes Ruby, or opens a console.
- Treating inferred static relationships as proven runtime execution.
- Production database access.

## Actors
- Developer: requests a feature, reviews the plan, and approves changes.
- CodingAgent: consumes bounded repository context while implementing.
- AgenticSdlcKit: orchestrates skills, hooks, approvals, and verification gates.
- RailsFlowExplorer: serves read-only repository intelligence over MCP.

## Functional Requirements
- REQ-001: RFE shall wrap every successful `rfe_*` response in a versioned `ContextEnvelope`.
- REQ-002: RFE shall expose `rfe_get_capabilities` and `rfe_health` as read-only tools.
- REQ-003: RFE shall expose `rfe_get_test_targets` for a focus symbol or a changed-file list.
- REQ-004: RFE shall bind every graph, impact, source, and test-target response to the Git revision used to build it.
- REQ-005: RFE shall return stable error codes and redact absolute paths, environment values, and secret contents.
- REQ-006: RFE shall annotate every `rfe_*` tool with `readOnlyHint: true`.
- REQ-007: The kit shall define `CodeIntelligenceProvider` and `RailsFlowExplorerProvider` without importing RFE internals.
- REQ-008: The kit shall provide six provider-neutral skills with mandatory calls, evidence rules, and fallbacks.
- REQ-009: The kit shall invoke provider hooks at pre-plan, pre-implement, post-implement, pre-verify, and run-completed.
- REQ-010: The kit shall persist revision-bound snapshots under `.ai-kit/runs/<run-id>/code-intelligence/`.
- REQ-011: The kit shall reject a revision mismatch with `REVISION_MISMATCH` unless `allowStale` is set.
- REQ-012: The kit shall degrade to ordinary repository inspection when the provider is unavailable.

## Non-Functional Requirements
- NFR-001: Graph responses shall be bounded to at most 250 nodes with `maxDepth` at most 10.
- NFR-002: Provider calls shall have a 60-second timeout and retry only when the error code is marked retryable.
- NFR-003: Provider results shall be deterministically ordered for a fixed repository revision and input.
- NFR-004: RFE shall remain read-only; no tool may write files, run shell commands, or execute Ruby.
- NFR-005: Provider failure shall not fail the kit run; it shall be recorded as unverified context.
- NFR-006: Snapshots shall be JSON-serializable and carry a `schemaVersion`.
- NFR-007: Contract tests shall cover every registered `rfe_*` tool.
- NFR-008: Error responses shall not leak absolute filesystem paths, environment values, or secret contents.

## Contract

### Provider interface (kit side)
```ts
export interface CodeIntelligenceProvider {
  capabilities(): Promise<ProviderCapabilities>;
  health(): Promise<ProviderHealth>;
  discoverProject(): Promise<ProjectProfile>;
  searchFeature(query: string): Promise<FeatureSearchResult>;
  getFeatureGraph(input: FeatureGraphQuery): Promise<FeatureGraphResult>;
  getSymbol(input: SymbolQuery): Promise<SymbolResult>;
  getSource(input: SourceQuery): Promise<SourceEvidenceResult>;
  findPath(input: PathQuery): Promise<PathResult>;
  analyzeImpact(input: ImpactQuery): Promise<ImpactAnalysisResult>;
  getTestTargets(input: ChangedFilesQuery): Promise<TestTargetResult>;
  explainEdge(input: EdgeQuery): Promise<EdgeExplanation>;
  analyzeChangedImpact(input: ChangedFilesQuery): Promise<ChangedImpactResult>;
  refreshIndex(): Promise<IndexRefreshResult>;
}
```

`RailsFlowExplorerProvider` implements the interface by spawning `rfe-mcp --transport stdio` and calling tools. It must not import RFE packages or read RFE storage directly.

### MCP mapping
| Provider method | MCP tool | Notes |
|---|---|---|
| `capabilities` | `rfe_get_capabilities` | New; schema version, provider version, tools, kinds, limits |
| `health` | `rfe_health` | New; process, cache, and provider reachability |
| `discoverProject` | `rfe_list_repositories` + `rfe_get_capabilities` | Compose repository list and limits |
| `searchFeature` | `rfe_search_feature` | Bounded matches only |
| `getFeatureGraph` | `rfe_get_feature_graph` | Bounded slice plus UI deep link |
| `getSymbol` | `rfe_get_symbol` | Node plus incoming/outgoing edges |
| `getSource` | `rfe_get_source` | Bounded, secret-checked line range |
| `findPath` | `rfe_find_path` | Directed shortest path |
| `analyzeImpact` | `rfe_impact_analysis` | Callers, data dependents, tests |
| `getTestTargets` | `rfe_get_test_targets` | New; direct and inferred tests |
| `explainEdge` | `rfe_explain_edge` | Confidence plus evidence |
| `analyzeChangedImpact` | `rfe_get_changed_impact` | Git diff or explicit files |
| `refreshIndex` | `rfe_refresh_graph` | Revision and cache refresh |

### Response envelope
Every successful `rfe_*` response uses one shape:
```ts
export interface ContextEnvelope<T> {
  schemaVersion: "1.0";
  repository: string | null;
  revision: string | null;
  generatedAt: string;
  providers: string[];
  truncated: boolean;
  data: T;
  evidence: GraphEvidence[];
  unverifiedNotes: string[];
}
```
Repository-scoped tools return the registered repository ID and the Git revision the graph was built from. System-scoped tools (`rfe_list_repositories`, `rfe_get_capabilities`, `rfe_health`) return `null` for both fields. `confidence` on each edge remains `explicit`, `inferred`, or `observed`; `observed` is reserved for runtime traces and must never be synthesized from static analysis.

### Error model
Errors return `{ code, message, retryable, details? }` with stable codes:
`UNKNOWN_REPOSITORY`, `REVISION_MISMATCH`, `SYMBOL_NOT_FOUND`, `EDGE_NOT_FOUND`, `SOURCE_OUT_OF_BOUNDS`, `SECRET_FILE_DENIED`, `PROVIDER_UNAVAILABLE`, `INVALID_INPUT`, `INTERNAL`.
Messages must not include absolute filesystem paths, environment values, or secret contents.

### Limits and security
- Graph responses: at most 250 nodes; `maxDepth` at most 10.
- Source responses: bounded line range and byte size enforced by the existing reader.
- Tool annotations: `readOnlyHint: true` on every `rfe_*` tool.
- Transport: stdio only in this feature.
- Child MCP processes inherit the existing sanitized allowlisted environment.
- The kit rejects a response whose `revision` does not match the working tree unless `allowStale` is explicitly set.

## Skill Changes (kit side)
| Skill | Required provider calls | Output | Fallback |
|---|---|---|---|
| `codebase-discovery` | `capabilities`, `health`, `discoverProject` | Project profile and architecture summary with evidence | Ordinary repository inspection |
| `feature-exploration` | `searchFeature`, `getFeatureGraph`, `getSymbol`, `getSource` | Feature flow and source references | Search plus file reads |
| `architecture-context` | `getFeatureGraph`, `getSymbol`, `findPath` | Boundaries, dependencies, and data relationships | Manual dependency review |
| `change-impact-analysis` | `analyzeChangedImpact`, `getTestTargets`, `explainEdge` | Direct/transitive callers, data dependents, tests, unverified notes | Diff review plus test search |
| `implementation-context` | `getFeatureGraph`, `getSource`, `getTestTargets` | Bounded context pack for the implementation agent | Targeted file reads |
| `post-change-analysis` | `refreshIndex`, `analyzeChangedImpact`, `getFeatureGraph` | Drift, new impact, and verification context | Re-run tests without graph comparison |

Each skill must state which provider calls are mandatory, how evidence is cited, and what the agent must not claim when a provider is unavailable.

## Lifecycle Hooks (kit side)
| Phase | Action | Artifact |
|---|---|---|
| `pre-plan` | Capabilities, health, discovery, feature search | `provider.json`, `project-profile.json` |
| `pre-implement` | Feature graph, symbol, bounded source, test targets | `implementation-context.json` |
| `post-implement` | Changed impact and test targets for modified files | `impact-analysis.json` |
| `pre-verify` | Refresh index and assert revision match | `verification-context.json` |
| `provider-failure` | Record the error and continue with normal repository inspection | `provider-error.json` |
| `run-completed` | Persist the evidence chain under the run directory | `.ai-kit/runs/<run-id>/code-intelligence/` |

Provider failure must never fail the run by itself; it degrades context and is reported as unverified.

## Delivery Tickets

### RFE repository (tracked in `docs/plans/FEAT-008/plan.json`)
| Ticket | Deliverable |
|---|---|
| RFE-01 | Versioned envelope, `rfe_get_capabilities`, `rfe_health` |
| RFE-02 | `rfe_get_test_targets` and revision binding |
| RFE-03 | Stable error codes and redaction |
| RFE-04 | Contract/conformance tests and fixtures |
| RFE-05 | Integration documentation and client configs |

### Kit repository (tracked in the kit repository)
| Ticket | Deliverable |
|---|---|
| KIT-01 | `CodeIntelligenceProvider` interface and shared result types |
| KIT-02 | `RailsFlowExplorerProvider` stdio adapter and revision guard |
| KIT-03 | Fake provider and provider contract test suite |
| KIT-04 | Six provider-neutral skills with eval fixtures |
| KIT-05 | Lifecycle hooks and run snapshot writer |
| KIT-06 | Provider health, fallback, and configuration documentation |

KIT tickets depend on RFE-01 and RFE-02. KIT-03 must pass against both the fake provider and `RailsFlowExplorerProvider` before KIT-04 ships.

## Acceptance Criteria
- ACC-001: `rfe_get_capabilities` and `rfe_health` are registered as read-only tools and return schema version, provider version, tool list, supported kinds, and limits.
- ACC-002: Every `rfe_*` success response uses the `ContextEnvelope` with `repository`, `revision`, `generatedAt`, `providers`, `truncated`, `data`, `evidence`, and `unverifiedNotes`; system-scoped tools use `null` repository and revision, and no tool returns a bare payload.
- ACC-003: `rfe_get_test_targets` returns direct and inferred test nodes with `unverifiedNotes` for a focus symbol or changed-file list.
- ACC-004: Every response carries the Git revision; the kit adapter rejects a mismatch with `REVISION_MISMATCH` unless `allowStale` is set.
- ACC-005: Errors use the documented stable codes and never include absolute paths, environment values, or secret contents.
- ACC-006: All `rfe_*` tools are annotated `readOnlyHint: true`; no tool writes files, runs shell commands, or executes Ruby.
- ACC-007: The kit defines `CodeIntelligenceProvider` and `RailsFlowExplorerProvider` without importing RFE packages; the fake provider passes the same contract tests.
- ACC-008: Six provider-neutral skills exist with mandatory calls, evidence rules, output shape, and fallback behavior, each with an eval fixture.
- ACC-009: Lifecycle hooks write revision-bound snapshots under `.ai-kit/runs/<run-id>/code-intelligence/` and degrade gracefully when RFE is unavailable.
- ACC-010: An end-to-end fixture proves discovery, feature graph, impact, and snapshot generation, and asserts that inferred edges remain labeled `inferred`.
- ACC-011: Documentation covers stdio setup for Claude Code, Cursor, OpenCode, Antigravity, and the kit, plus the read-only security limits.
- ACC-012: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `kit verify` pass; `kit validate-spec` and `kit validate-plan` pass for this feature.

## Edge Cases
- The provider process exits or times out mid-call.
- The repository revision changes between two provider calls.
- A symbol query maps to multiple graph nodes.
- A changed file resolves outside the registered repository root.
- A graph slice exceeds the node or depth bound.
- A tool is called with an unknown repository ID.
- A caller requests a secret file or a line range outside the file.
- Feature search returns no matches.
- An edge explanation contains only inferred evidence.
- The kit runs without an RFE installation.

## Dependencies
- FEAT-007 `rfe-mcp` server and `@rails-flow-explorer/core-services` (already delivered).
- `@modelcontextprotocol/sdk` stdio transport.
- Git CLI for revision resolution and changed-file detection.
- `agentic-sdlc-kit` provider and skill extension points.
- Claude Code, Cursor, OpenCode, and Antigravity MCP client configuration formats.

## Risks
- RISK-001 (medium): Revision drift between graph build and implementation can mislead planning.
- RISK-002 (medium): Rails metaprogramming, `send`, callbacks, and conditional branches limit static inference.
- RISK-003 (medium): The envelope changes existing tool payloads before a 1.0 release.
- RISK-004 (low): MCP client configuration formats differ across the four supported assistants.
- RISK-005 (low): Kit and RFE release cadences can drift, so the MCP contract must be versioned independently.

## Open Questions
- Q-001: Should `rfe_get_test_targets` remain separate from `rfe_get_changed_impact`? (resolved)
- Q-002: Which kit release owns the provider interface? (resolved)
- Q-003: Should the envelope be opt-in through a format parameter? (resolved)

Decisions: keep test targets separate so tests can be queried without a Git diff; the kit owns the provider interface in a minor release while RFE guarantees only the MCP `schemaVersion`; ship one envelope shape before 1.0 and test it.

## Verification
- `kit validate-spec docs/specifications/features/FEAT-008/SPEC.md`
- `kit validate-plan docs/plans/FEAT-008/plan.json`
- `pnpm test`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`
- `kit verify`
