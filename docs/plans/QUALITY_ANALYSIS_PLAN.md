# RFE Quality Analysis Implementation Plan

## Vision

Transform RFE from an **observational navigation tool** into a **full-spectrum quality analysis platform** for Ruby and Rails development, covering OOP, SOLID, design patterns, YAGNI, KISS, and end-to-end best practices — while remaining read-only, deterministic, and evidence-backed.

## Principles

1. **Additive only** — existing tools, schemas, cache format remain backward-compatible
2. **Evidence-backed** — every quality finding cites file + line + provider
3. **Honest** — limitations are explicit; static analysis is never presented as runtime truth
4. **Threshold-driven** — configurable but defaults to the code quality guide (30 lines, 300 lines, 4 params, 3 nesting)
5. **Additive enrichment** — quality metrics are metadata on existing nodes, not new node types
6. **Don't duplicate RuboCop** — RFE covers structural quality (coupling, cohesion, patterns, complexity) that RuboCop can't see

## Phases

### Phase 1: Metrics Foundation (Weeks 1-3)

**Goal:** Add complexity metrics to node metadata and expose a complexity report tool.

#### Task 1.1: Complexity analyzer in graph enrichment
- **Files:** `packages/core-services/src/graphEnrichment.ts`, new `packages/core-services/src/complexityAnalyzer.ts`
- **What:** Prism AST-based method/class complexity analysis
- **Metrics per node:**
  - `lines`: method/class body line count
  - `cyclomatic`: branch count (if/elsif/unless/case/when/&&/||/rescue)
  - `parameters`: method parameter count
  - `nestingDepth`: maximum nesting level
  - `assignments`: instance variable write count (responsibility indicator)
- **Implementation:**
  - Parse each Ruby file with Prism
  - Walk AST counting branches, parameters, nesting
  - Map metrics to graph nodes by file + label
  - Store in `node.metadata.complexity`
- **Acceptance:** metrics present on all method/controller/service/model nodes; test with algo_trading_api

#### Task 1.2: Afferent/efferent coupling computation
- **Files:** `packages/core-services/src/couplingAnalyzer.ts`
- **What:** Compute coupling metrics from graph edges
- **Metrics per node:**
  - `afferent`: count of incoming edges (who depends on this)
  - `efferent`: count of outgoing edges (what this depends on)
  - `instability`: efferent / (afferent + efferent) — 0 = stable, 1 = unstable
  - `abstractness`: abstract classes / total classes (for packages)
- **Implementation:** Pure graph traversal — no source parsing needed
- **Acceptance:** coupling metrics on all nodes; verified against manual count

#### Task 1.3: `rfe_complexity_report` MCP tool
- **Files:** `packages/mcp-server/src/tools.ts`, `packages/core-services/src/repoService.ts`
- **Input:** `repoId`, `thresholds?` (override defaults), `sortBy?` (lines|cyclomatic|coupling|afferent)
- **Output:** `{ hotspots: [{ node, metrics, violations: string[] }], summary: { totalMethods, overThreshold, avgComplexity } }`
- **Violations:** method > 30 lines, class > 300 lines, cyclomatic > 10, params > 4, nesting > 3, afferent > 15
- **Acceptance:** tool returns ranked hotspots; test with real repo

#### Task 1.4: `rfe_dead_code` MCP tool
- **Files:** new `packages/core-services/src/deadCodeAnalyzer.ts`
- **What:** Find unused methods, unreferenced classes, orphaned tests
- **Detection:**
  - Method with 0 incoming `calls` edges and not a public API entry point
  - Class with 0 incoming edges (not instantiated anywhere)
  - Test file with no `tested_by` edge target
  - Route with no controller target
- **Acceptance:** reports dead code with evidence; false-positive rate < 5%

#### Task 1.5: `rfe_dependency_cycles` MCP tool
- **Files:** new `packages/core-services/src/cycleDetector.ts`
- **What:** Detect circular dependencies in the graph
- **Detection:** Tarjan's SCC algorithm on the directed graph; report cycles with node lists
- **Acceptance:** finds cycles; reports path; test with known circular dependency

### Phase 2: SOLID & Design Patterns (Weeks 4-7)

#### Task 2.1: SRP analyzer
- **Files:** new `packages/core-services/src/solidAnalyzer.ts`
- **What:** Count responsibilities per class
- **Detection:**
  - Instance variable count > 7 → likely SRP violation
  - Method groups by prefix (save_, validate_, notify_, fetch_) → responsibility clusters
  - Class name contains "And" or "Manager" or "Handler" → naming smell
- **Output:** `{ violations: [{ node, responsibilities: string[], suggestion: string }] }`

#### Task 2.2: Design pattern detector
- **Files:** new `packages/core-services/src/patternDetector.ts`
- **What:** Recognize 10 common Ruby/Rails patterns
- **Detection rules:**
  - Service Object: single public method (`call`/`execute`/`perform`), no AR inheritance, constructor takes params
  - Form Object: includes `ActiveModel::Model` or `ActiveModel::Attributes`
  - Query Object: method returning ActiveRecord relation, no mutation
  - Value Object: defines `==`/`eql?`/`hash`, no setters, frozen
  - Repository: wraps model queries behind domain interface
  - Strategy: multiple classes implementing same method, selected at runtime
  - Observer: `ActiveSupport::Notifications` or callback registration
  - Decorator: delegates to wrapped object, overrides subset
  - Factory: class method returning different types based on input
  - PORO: no AR/AC inheritance
- **Output:** `node.metadata.patterns: string[]` + `node.metadata.patternEvidence: string[]`

#### Task 2.3: `rfe_solid_audit` MCP tool
- **Input:** `repoId`, `principles?` (S,R,O,L,I,D filter)
- **Output:** `{ violations: [{ principle, node, description, suggestion, evidence }] }`

#### Task 2.4: `rfe_design_patterns` MCP tool
- **Input:** `repoId`, `pattern?` (filter), `includeUndocumented?`
- **Output:** `{ patterns: [{ pattern, nodes: [], confidence, evidence }] }`

### Phase 3: PORO / Standalone Ruby Support (Weeks 8-13)

#### Task 3.1: Ruby repo detection
- **Files:** `packages/core-services/src/repoService.ts`
- **What:** Accept non-Rails Ruby projects
- **Changes:**
  - `assertRailsRepo` → `assertRubyRepo`: check for `Gemfile`, `*.gemspec`, or `lib/` directory
  - Add `repoKind: "rails" | "ruby_gem" | "ruby_app"` to RepoRecord
  - Route to appropriate provider based on repo kind

#### Task 3.2: Prism-based graph builder for standalone Ruby
- **Files:** new `packages/core-services/src/rubyGraphBuilder.ts`
- **What:** Build FeatureGraph from Prism AST without rails-ai-context
- **Nodes:** modules, classes, methods, mixins
- **Edges:** includes (mixin), inherits, calls (method invocation), requires (file dependency)
- **Evidence:** Prism source references with line numbers
- **Acceptance:** generates valid FeatureGraph for a gem; schema validates

#### Task 3.3: Gem structure support
- **Files:** `packages/mcp-adapters/src/railsAiContext/naming.ts` (extend or new)
- **What:** `nodeIdentityFromPath` for gem structure
  - `lib/foo/bar.rb` → `Foo::Bar`
  - `lib/foo.rb` → `Foo`
  - `spec/foo_spec.rb` → test node

### Phase 4: CI/CD Integration (Weeks 14-16)

#### Task 4.1: `.rfe.yml` configuration
- **Files:** new `packages/core-services/src/configLoader.ts`
- **What:** Load quality thresholds from repo root
- **Schema:**
  ```yaml
  quality:
    max_method_lines: 30
    max_class_lines: 300
    max_params: 4
    max_nesting: 3
    max_cyclomatic: 10
    max_coupling_afferent: 15
    forbidden_patterns: []
    excluded_paths: []
  ```

#### Task 4.2: `rfe_quality_gate` MCP tool
- **Input:** `repoId`, `configPath?`
- **Output:** `{ passed: boolean, violations: [{ rule, node, file, line, message, severity }], summary: { total, errors, warnings } }`
- **Behavior:** runs all quality checks, returns pass/fail

#### Task 4.3: GitHub Action
- **Files:** new `action.yml` at repo root
- **What:** Runs `rfe_quality_gate` on PRs, posts results as comment
- **Inputs:** repo-path, config-path, fail-on-error

#### Task 4.4: SARIF export
- **Files:** new `packages/core-services/src/sarifExporter.ts`
- **What:** Export violations in SARIF 2.1.0 format for GitHub Code Scanning

### Phase 5: Test Quality (Weeks 17-19)

#### Task 5.1: Test-to-code ratio analysis
- **What:** Count test files per source file, assertion density
- **Detection:** `tested_by` edges count, test method count per test file

#### Task 5.2: Test smell detection
- **What:** Shared mutable state, order dependence, excessive mocking
- **Detection:** Prism AST analysis of test files

#### Task 5.3: `rfe_test_quality` MCP tool
- **Input:** `repoId`, `focus?`
- **Output:** `{ coverage: { tested, untested }, smells: [], suggestions: [] }`

---

## Verification Strategy

### Per-phase
- Unit tests for each new analyzer (mock graph + source)
- Integration tests with algo_trading_api (real Rails app)
- Schema validation (all new metadata must pass FeatureGraphSchema)
- Cache version bump when metadata schema changes

### End-to-end
- `pnpm test` (all packages)
- `pnpm lint` (0 errors)
- `pnpm typecheck` (0 errors)
- `pnpm build` (successful bundle)
- Manual verification against 3 real Rails apps + 1 Ruby gem

### Acceptance criteria
1. Complexity report identifies known hotspots in algo_trading_api
2. Dead code report has < 5% false positive rate
3. Cycle detector finds known circular dependency (if any)
4. Pattern detector recognizes Service Objects, Form Objects, POROs
5. Quality gate passes on clean code, fails on intentionally bad code
6. PORO support works on a standalone Ruby gem (no Rails)
7. All new tools return valid ContextEnvelope responses
8. Cache version bump doesn't break existing cached graphs (graceful migration)

## Risk Assessment

| Risk | Mitigation |
|---|---|
| Prism AST complexity analysis is slow on large repos | Cache results in graph metadata; only recompute on revision change |
| False positives in dead code detection | Conservative thresholds; require 0 incoming edges AND not a public API |
| Pattern detection false positives | Require multiple signals (not just naming); report confidence level |
| PORO graph builder duplicates rails-ai-context logic | Reuse Prism scanner; only build graph from AST for non-Rails repos |
| Cache version bump drops all cached graphs | Acceptable — graphs are derived, not source data; re-fetch on next call |

## Success Metrics

- **Complexity report** identifies ≥ 80% of methods flagged by manual review
- **Dead code** false positive rate < 5%
- **Pattern detection** recognizes ≥ 8 of 10 patterns with ≥ 70% accuracy
- **Quality gate** runs in < 30 seconds on a medium Rails app (500 files)
- **PORO support** generates valid graph for a Ruby gem with ≥ 50 classes
- **Zero regressions** in existing 38+ tests
