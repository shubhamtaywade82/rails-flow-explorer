# BUG-001: Mixin includes edges are misclassified as invocation callers

## Overview
`computeImpact` treats `includes` edges as invocation callers. A controller that includes a concern is therefore reported as a caller of that concern, which overstates the blast radius and mislabels mixin usage as a call.

## Problem
The impact report has one caller bucket and treats every edge in `CALL_EDGE_KINDS` as an invocation. Because `includes` is in that set, mixin consumers are indistinguishable from real callers. Consumers of the report cannot tell whether a controller invokes the focus symbol or merely mixes in its behavior.

## Expected Behavior
- `includes` edges are reported separately as `mixinConsumers`.
- `includes` sources never populate `directCallers` or `transitiveCallers`.
- `calls`, `routes_to`, and `enqueues` remain invocation/upstream edges.
- Changed-impact, MCP, and UI surfaces expose mixin consumers separately.

## Actual Behavior
- `CALL_EDGE_KINDS` contains `"includes"`, so `collectCallersForTargets` traverses `controller --includes--> concern` as if the controller called the concern.
- `ImpactReport` has no separate mixin-consumer category, so consumers cannot tell mixin usage from a call.

## Reproduction
1. Build a graph with `controller:OrdersController --includes--> concern:Auditable` and `service:Orders::Create --calls--> concern:Auditable`.
2. Run `computeImpact(graph, "concern:Auditable")`.
3. Observe that `directCallers` contains both the controller and the service.

## Scope

### In Scope
- `packages/graph-core` impact traversal and `ImpactReport`.
- `packages/core-services` changed-impact aggregation.
- `packages/mcp-server` impact-analysis response.
- `apps/web` impact panel rendering.
- Regression tests for the affected packages.

### Out of Scope
- `inherits`, `renders`, `depends_on`, and data-association semantics.
- Runtime tracing or `observed` execution edges.
- New provider parsers that emit `includes` edges.
- Downstream includes edges where the focus node includes another concern.

## Functional Requirements
- REQ-001: `CALL_EDGE_KINDS` shall contain only `routes_to`, `calls`, and `enqueues`.
- REQ-002: `ImpactReport` shall expose `mixinConsumers?: GraphNode[]`.
- REQ-003: `computeImpact` shall collect direct `includes` sources as `mixinConsumers`.
- REQ-004: `computeImpact` shall exclude `mixinConsumers` from `directCallers` and `transitiveCallers`.
- REQ-005: `ChangedImpactReport` shall expose and aggregate `mixinConsumers` separately.
- REQ-006: `rfe_impact_analysis` shall return `mixinConsumers` alongside the existing envelope.
- REQ-007: The impact panel shall render mixin consumers as a separate group.

## Non-Functional Requirements
- NFR-001: No new edge kind or graph-schema validation change.
- NFR-002: Existing `calls`, `routes_to`, and `enqueues` impact results shall remain unchanged.
- NFR-003: A node that both includes and calls the focus node shall appear only in `mixinConsumers`.
- NFR-004: All four repository verification commands shall pass.

## Acceptance Criteria
- ACC-001: A controller `includes` a concern and a service `calls` the concern; `directCallers` contains only the service.
- ACC-002: The controller appears in `mixinConsumers`.
- ACC-003: `computeChangedImpact` aggregates the controller into `mixinConsumers` and not into `directCallers`.
- ACC-004: `rfe_impact_analysis` returns `mixinConsumers` in its envelope data.
- ACC-005: The impact panel shows a separate "Mixin Consumers" group.
- ACC-006: Existing impact, changed-impact, MCP, lint, typecheck, and build checks pass.

## Edge Cases
- Multiple controllers include the same concern.
- A node both includes and calls the focus node.
- The focus node is the including controller; no upstream mixin consumers are reported.
- The `includes` edge confidence is `explicit` or `inferred`.

## Dependencies
- graph-core impact traversal.
- core-services changed-impact aggregation.
- mcp-server versioned envelope from FEAT-008 TASK-001.

## Risks
- RISK-001 (low): Consumers that relied on `includes` appearing in `directCallers` must read `mixinConsumers` instead.
- RISK-002 (low): The impact panel gains one additional group and may need layout adjustment.

## Open Questions
- Q-001: Should downstream `includes` edges be exposed as `mixinDependencies`? Decision: no, out of scope for this defect. (resolved)
- Q-002: Should transitive mixin consumers be traversed? Decision: no, report direct consumers only. (resolved)
