# RFE-CAP-S0 validation report

Experiment: RFE-CAP-S0-v1 (frozen)
Upstream under test: rails-ai-context 5.39.1 (`rails_search_code`)
Report scope: symbol-identity investigation (experiments 002 and 003), plus the state of the remaining S0 work
Evidence head at drafting: `3a84f2e` on `ccr-7c0b2f14-t9cn9u`

**S0 overall status: `IN_PROGRESS`.** This report closes the symbol-identity investigation. It does not decide the S0 outcome.

---

## Experiment lineage

Required sequence: `002 → 003 → 004 provenance → 005 INCONCLUSIVE → 006 v1.2 evaluation`.

| Order | Capture | Experiment and protocol | Outcome | Section |
|---|---|---|---|---|
| 1 | `captures/002-definition-class.json` | Symbol identity, `definition` and `class`, static fallback | NO_GO for symbol identity (negative) | §4 |
| 2 | `captures/003-booted-b1.json` | Same cases, booted runtime | NO_GO for symbol identity, same result | §5 |
| 3 | `captures/004-upstream-provenance.json` | Post-freeze gem provenance (commit `dabc442`) | Gem checksum re-verified; tag and date reviewer-reported | §3 |
| 4 | `captures/005-lexical.json` | E-LEX protocol v1.1, one run (commit `80ca39e`) | **INCONCLUSIVE** (`unparsed_lines`). Not a pass. Its 10/10 diagnostic is not an outcome | §10.4 |
| 5 | `captures/006-lexical-v12.json` | E-LEX protocol v1.2, post-stop amendment (freeze `7edff5b`), one fresh run | **GO** under the tested conditions | §10.5 |

Rules that follow from this lineage. Capture 005 is never reinterpreted as a pass. Capture 006 is the only E-LEX evaluation under the v1.2 criteria, and it was run after the amendment disclosed in §10.4 and §10.5. Every step's inputs are pinned in its experiment directory's `freeze.json`.

## 1. Executive summary and decision

**Decision for the symbol-identity investigation: closed, negative for `rails-ai-context` 5.39.1 `rails_search_code` under the conditions tested.**

| Measure | Static fallback (002) | Booted runtime (003) |
|---|---|---|
| Required hits at correct file and line | 25 / 25 | 25 / 25 |
| Required hits whose output line contains the full qualified identity | 3 / 25 | 3 / 25 |
| Cases fully identified (derived case-level measure, see §3.4) | 3 / 23 = 13% | 3 / 23 = 13% |
| Stop rule (file + line + qualified identity) | **fail** | **fail** |
| Transport errors | 0 / 23 steps | 0 / 23 steps |

- **Source location is reliable** on this fixture: every required hit was returned at the correct file and line.
- **Qualified identity is not provided.** The output is `<file>:<line>: <source line>`. It has no symbol field. A namespaced class such as `Billing::InvoiceService` appears as `class InvoiceService`. The owner is absent.
- **Booted mode did not change the result.** The static and booted runs match on every file, line and identity flag. The only difference is the boot-mode marker.
- Under the pre-registered stop rule, symbol-resolution work stops here. No resolver, regex workaround or Prism fallback was built, and B2 visibility traces were not run.

**This is not an S0 NO_GO.** The frozen decision rule (`thresholds.yml`) requires every mandatory metric to be measured before a GO, CONDITIONAL_GO or NO_GO. Lexical recall, real-application recall, the frozen `symbol_metadata_coverage` metric, visibility, security canaries and performance are unmeasured (§10).

**Architectural implication (§9):** RFE must not depend on this upstream tool for qualified symbol identity.

**Lexical search is a separate question.** A failure of identity capability does not show that `rails_search_code` fails at lexical retrieval. E-LEX is tested in §10.4 (v1.1, INCONCLUSIVE) and §10.5 (v1.2, GO under the tested conditions). E-REAL is not yet run (§10).

### Deviations and limitations (read before relying on the result)

1. **Ruby 3.3.6 was used, not the declared 3.4.9.** `.ruby-version` declares 3.4.9. That version is not installed, and building it was not in the approval. The installed gem also runs under 3.3.6. Results under 3.4.9 are untested.
2. **Bundler 4.0.18 was used, not the locked 2.6.9.** `Gemfile.lock` says `BUNDLED WITH 2.6.9`. I ran with `BUNDLE_VERSION=system` so nothing was installed into the shared gem path. The frozen lockfile was honored (`BUNDLE_FROZEN=true`), but results under Bundler 2.6.9 are untested.
3. **The development PostgreSQL database was unreachable.** No PostgreSQL server runs here, and I did not start one. `rails-ai-context doctor` reports `[FAIL] Database` and `[WARN] Introspector health: database_stats`. The app served, but database-backed introspection was not exercised. A provisioned database could change other tools. I have not tested that.
4. **Upstream source provenance is only partly verified.** The gem checksum was re-verified after the freeze (record `captures/004-upstream-provenance.json`). The tag `v5.39.1` → `df66773d` and the release date are reviewer-reported and were not reproduced in this session, because the upstream repository is outside this session's scope. The frozen record `000-freeze.json` is unchanged and still says `source_commit_verified: false`. Every statement about upstream behavior here rests on observed output, not on reading upstream source.

---

## 2. Experiment scope and methodology

### 2.1 What was tested

- **Upstream invocation:** `rails-ai-context serve --app-path=<worktree>`, stdio MCP. One server process per run; the 23 steps were sent sequentially on that process.
- **Target:** the fixture worktree `/home/user/expense_pro-s0-fixture` at `7529de0`. The base worktree (`6b5d0f7`) was not used in 002 or 003.
- **Scope (B1 only):** 23 steps, all `tools/call` to `rails_search_code` with `exact_match: true`, `context_lines: 0`.
  - 6 `definition` steps (`d01`–`d06`): frozen cases GT-SR-02, GT-SR-03, GT-SR-04 and VIS-01/VIS-03 (`call`).
  - 17 `class` steps (`c01`–`c17`): the 17 frozen symbols from GT-LX-01..10, GT-SM-01, GT-SR-02..07.
  - Limits: 60 per step, 200 for `call`.
- **Ground truth:** `git grep -n -E` over tracked `*.rb` files at `7529de0`, matched by file and line. No upstream output was used as truth. Regex matching does not verify syntax, which is a limitation of this truth source. It is not a parser-verified truth.
- **Scoring:** pre-registered in `scoring-rules.json` before the first upstream call. The stop rule requires every required hit to be found at file and line and to carry a qualified identity in the structured output.
- **Preflight** before each server start: fixture HEAD equals the frozen SHA, origin is `expense_pro`, tracked tree clean, `rails-ai-context v5.39.1`.

### 2.2 What was not tested

B2 visibility traces (blocked by the stop rule), lexical queries Q-*, real-application queries REAL-01..05, engine and pack scope, secret canaries, trace mode, and warm or cold performance.

### 2.3 Changes made to the scorer after its first pass

Two changes were made to `score-b1.mjs` after the first scoring pass of experiment 002 and before its capture was committed:

1. A case-level summary (`cases_fully_identified`, `symbol_metadata_coverage`) and a `decision` string were added. **This is my derived measure, not the frozen metric** (see §3.4).
2. The boot-error regex was corrected so it no longer captured a trailing colon. This is display-only.

Neither change alters a per-hit verdict. The experiment 003 scorer is a copy of the 002 scorer with two lines changed: the experiment label and the decision wording. The decision wording was changed so that it does not authorise B2.

---

## 3. Frozen inputs, commit SHAs and integrity checks

### 3.1 Frozen inputs

| Item | Value | Verified |
|---|---|---|
| Manifest approval commit | `5e5b264` | `status: APPROVED` in both files |
| `expected-results.yml` sha256 | `5c1ae70bf3c99d815bdda6c76c2b9f09e9c1b3e0635dfdb92b3b1484275490c3` | matches `000-freeze.json`, recomputed now |
| `thresholds.yml` sha256 | `20d473194dcc27bf81509ccdcc09a3ac3536fcf931ce24b2e236e5a9db8f4c9a` | matches `000-freeze.json`, recomputed now |
| Freeze commit | `ee6015b`, `frozen_at` 2026-12-05T14:35:08.016Z | `upstream_search_invocations: 0`, placeholder check passed |
| Install and preflight record | `d6f9f8a` (`001-install-preflight.json`) | gem sha matches pin |
| Base app | `shubhamtaywade82/expense_pro` `main` at `6b5d0f762170e61644106ac940ed68b496eb6e68` | clean worktree, 0 fixture files leaked |
| Fixture app | branch `spike/rfe-cap-s0-ground-truth` at `7529de07d3b89858c2378e1b77df860dcab4760c`, parent `6b5d0f7` | clean worktree; 21 files, +194 lines vs base; not merged |
| Gem | `rails-ai-context` 5.39.1, sha256 `b758b670cb1736fab85b3b2c7b703a3c88aed8410c6293ec566953271dccf7f7` | verified by re-fetch from RubyGems |
| Upstream source commit | `df66773d26e83e0515dd233f2288116ae086cf46` | Frozen as unverified (`source_commit_verified: false`). Post-freeze record `004-upstream-provenance` (`dabc442`): gem sha256 re-verified; the tag `v5.39.1` → `df66773d` is **reviewer-reported**, not reproduced here. The gemspec `date` (1980-01-02) is a placeholder and does not establish a release date. |

### 3.2 Experiment-level inputs

| Experiment | Plan, truth, rules and scorer | Commit | Capture commit |
|---|---|---|---|
| 002 definition/class | `2c5fa1e` (plan sha256 `b931e47b…`, truth `323acd51…`, rules `8c4b9b69…`) | scorer and capture in `f026326` | `spikes/s0/captures/002-definition-class.json` |
| 003 booted rerun | freeze in `ad1adef` (same plan, truth, rules hashes as 002; scorer sha256 `0130edd9…`) | `3a84f2e` | `spikes/s0/captures/003-booted-b1.json` |
| E-LEX protocol v1.1 (APPROVED) and run | `spikes/s0/experiments/004-lexical/` (`protocol-v1.1.md`, `plan.json`, `lib-lexical.mjs`, `score-core.mjs`, `score-lexical.mjs`); evidence `spikes/s0/captures/005-lexical.json` | freeze `f31c57f`; evidence `80ca39e` | one run, 22 calls, no retries; stop `unparsed_lines` (§10.4) |
| E-LEX protocol v1.2 (APPROVED, post-stop amendment) and evaluation | `spikes/s0/experiments/004-lexical/` (`protocol.md`, `freeze.json`, `plan.json`, current scorer); evidence `spikes/s0/captures/006-lexical-v12.json` | freeze `7edff5b` | one fresh run, 22 calls, no retries; **GO** under the tested conditions (§10.5) |

Upstream probe: `532f0ca`. The 002 and 003 plan, truth and rules files are byte-identical; this was re-verified against the 003 freeze hashes.

### 3.3 Integrity checks

- `000-freeze.json`, `001-install-preflight.json`, and the 002 and 003 captures: unchanged by any later commit. Checked with `git diff --quiet` against `ee6015b` and `d6f9f8a`.
- The fixture `Gemfile` sha256 `33d3128c…` and `Gemfile.lock` sha256 `65307f99…` are unchanged after install.
- Fixture tracked tree clean before and after both runs. No `.bundle` directory was written into the worktree.
- Raw outputs are not committed: `git ls-files spikes/s0/captures/raw` returns 0 files, and `spikes/s0/captures/.gitignore` ignores `raw/`.
- **History note:** draft commit `6425efe` recorded the fixture SHA as the base SHA. It was corrected in `f745936`. The draft remains in history. It was never force-pushed. The frozen manifest at `5e5b264` has the corrected values.

### 3.4 Metric naming: a separate issue to resolve before close-out

The frozen threshold `symbol_metadata_coverage` (≥ 0.80) is defined in `thresholds.yml` as the share of unique `(query_id, file)` candidates in the **top 30 of lexical queries** where upstream returns qualified name, file and line. That metric has **not been measured**.

The 3 / 23 figure in this report is a different quantity. It is the share of B1 *cases* whose required hits all contain the full qualified identity in the output. The stop rule itself is per hit (§8) and is pre-registered in `scoring-rules.json`. The 3 / 23 figure is my derived case-level summary of that per-hit result. It should not be read as the frozen metric.

Both measures point the same way. Only the frozen measure can decide a GO.

---

## 4. Experiment 002 results (static fallback)

- Served mode: **static fallback**. Every response carried `[STATIC] App boot failed (Bundler::GemNotFound: Could not find 136 gems …)`.
- Preflight passed. 23 steps, 0 transport errors, per-step durations 20–85 ms (informational only; not the warm protocol).

| Totals | Value |
|---|---|
| Required hits | 25 |
| Found at file and line | 25 (0 missing) |
| Found without qualified identity in output | 22 |
| Cases fully identified | 3 (c02, c16, c17) |
| Irrelevant entries (informational) | 27 |
| Truncated steps | none |

Per-case results (`002-definition-class.json`):

| seq | frozen case | pattern | match_type | reported | required hit: file:line, found, identity | 003 same |
|---|---|---|---|---|---|---|
| 001 | GT-SR-02 | `sum_items` | definition | 1 | app/services/s0/visibility/bare_private.rb:11 found, no owner in output (S0::Visibility::BarePrivate) | same |
| 002 | GT-SR-02 | `total` | definition | 1 | app/services/s0/visibility/bare_private.rb:5 found, no owner in output (S0::Visibility::BarePrivate) | same |
| 003 | GT-SR-03 | `internal_call` | definition | 1 | app/services/s0/visibility/private_symbol.rb:9 found, no owner in output (S0::Visibility::PrivateSymbol) | same |
| 004 | GT-SR-04 | `build` | definition | 4 | app/services/s0/visibility/singleton_scope.rb:6 found, no owner in output (S0::Visibility::SingletonScope) | same |
| 005 | GT-SR-04 | `hidden_factory` | definition | 1 | app/services/s0/visibility/singleton_scope.rb:12 found, no owner in output (S0::Visibility::SingletonScope) | same |
| 006 | VIS-01, VIS-03 | `call` | definition | 24 | app/services/billing/invoice_service.rb:4 found, no owner in output (Billing::InvoiceService); app/services/s0/visibility/private_symbol.rb:5 found, no owner in output (S0::Visibility::PrivateSymbol) | same |
| 007 | GT-LX-01 | `InvoiceService` | class | 1 | app/services/billing/invoice_service.rb:3 found, no owner in output (Billing::InvoiceService) | same |
| 008 | GT-LX-02 | `InvoiceGenerator` | class | 1 | app/services/invoice_generator.rb:2 found, top-level | same |
| 009 | GT-LX-03 | `DeliveryService` | class | 1 | app/services/notifications/delivery_service.rb:3 found, no owner in output (Notifications::DeliveryService) | same |
| 010 | GT-LX-04 | `NotificationDispatcher` | class | 1 | app/services/notifications/notification_dispatcher.rb:3 found, no owner in output (Notifications::NotificationDispatcher) | same |
| 011 | GT-LX-05 | `CsvExporter` | class | 1 | app/services/reports/csv_exporter.rb:3 found, no owner in output (Reports::CsvExporter) | same |
| 012 | GT-LX-06 | `ReportDownloadJob` | class | 1 | app/jobs/exports/report_download_job.rb:3 found, no owner in output (Exports::ReportDownloadJob) | same |
| 013 | GT-LX-07 | `RefundProcessor` | class | 1 | app/services/payments/refund_processor.rb:3 found, no owner in output (Payments::RefundProcessor) | same |
| 014 | GT-LX-08 | `Create` | class | 1 | app/services/refunds/create.rb:3 found, no owner in output (Refunds::Create) | same |
| 015 | GT-LX-09 | `AccessPolicy` | class | 1 | app/policies/users/access_policy.rb:3 found, no owner in output (Users::AccessPolicy) | same |
| 016 | GT-LX-10 | `PermissionChecker` | class | 1 | app/services/authorization/permission_checker.rb:3 found, no owner in output (Authorization::PermissionChecker) | same |
| 017 | GT-SM-01 | `StatementBuilder` | class | 1 | app/services/accounting/statement_builder.rb:3 found, no owner in output (Accounting::StatementBuilder) | same |
| 018 | GT-SR-02 | `BarePrivate` | class | 1 | app/services/s0/visibility/bare_private.rb:4 found, no owner in output (S0::Visibility::BarePrivate) | same |
| 019 | GT-SR-03 | `PrivateSymbol` | class | 1 | app/services/s0/visibility/private_symbol.rb:4 found, no owner in output (S0::Visibility::PrivateSymbol) | same |
| 020 | GT-SR-04 | `SingletonScope` | class | 1 | app/services/s0/visibility/singleton_scope.rb:4 found, no owner in output (S0::Visibility::SingletonScope) | same |
| 021 | GT-SR-05 | `Thing` | class | 4 | app/services/s0/reopened/thing.rb:4 found, no owner in output (S0::Reopened::Thing); lib/tasks/s0_reopened_thing_extension.rb:4 found, no owner in output (S0::Reopened::Thing) | same |
| 022 | GT-SR-06 | `CompactStyle` | class | 1 | app/services/s0/compact_style.rb:2 found, owner present in source text (S0::CompactStyle) | same |
| 023 | GT-SR-07 | `Billable` | class | 1 | app/models/concerns/billable.rb:2 found, top-level | same |

"same" in the last column means the reported count matches the booted run. The full per-hit comparison is in §6.

**Reading the three passes:** `InvoiceGenerator` and `Billable` are top-level, so the bare name is the full identity. `CompactStyle` is written as `class S0::CompactStyle` in the fixture, so its owner appears only because the source text contains it. The tool did not add an owner. The stop rule's check is a substring match on the echoed source line. It is not a structured identity field.

---

## 5. Experiment 003 results (booted runtime)

### 5.1 Install and boot

- Command environment: `BUNDLE_FROZEN=true`, `BUNDLE_VERSION=system`, `BUNDLE_PATH` and `BUNDLE_APP_CONFIG` under the session scratchpad.
- Ruby 3.3.6. Bundler 4.0.18. Install exit 0. `bundle check` satisfied. 202 gemspec files found under the isolated path (search depth 6).
- `Gemfile` and `Gemfile.lock` byte-identical before and after. The worktree has no tracked or untracked changes.
- Install log warning, recorded as observed: `Don't run Bundler as root`.
- No migrations, seeds, initializers run by hand, or background jobs. No credentials or `.env` files copied.

### 5.2 Upstream diagnostic (`rails-ai-context doctor`)

- `[FAIL] Database`: `expense_pro_development` unreachable through `/var/run/postgresql/.s.PGSQL.5432`.
- `[WARN] Introspector health`: `database_stats` failed for the same reason.
- `[WARN] Context files` and `[WARN] MCP configs`: out of date or needing init. Not relevant to search.
- `[WARN] Live reload`: `listen` gem not installed.
- AI Readiness Score 86/100.

### 5.3 B1 results

- Served mode: **runtime**. No response carried the static banner. Server stderr: `MCP server started`, `Tools (35)`.
- Preflight passed. 23 steps, 0 transport errors.
- Totals: 25 required hits, 25 found at file and line, 0 missing, 22 without a qualified identity in the output, 3 cases fully identified, 27 irrelevant entries, no truncation.
- Per-case results are identical to §4.

**Verified output shape:** I reduced all 23 booted responses to their line shapes. The only forms are: header, `**N match(es)**, showing M`, code fences, `file:line: source` lines, and a fixed footer. Zero non-text content blocks. There is no symbol field.

---

## 6. Static versus runtime comparison

| Check | Result |
|---|---|
| Required hits found at file and line | identical (25 / 25 both) |
| Qualified-identity flags per hit | identical |
| Per-step file, line and identity, excluding duration and boot marker | identical for all 23 steps |
| Boot-mode marker | `static_boot_error = Bundler::GemNotFound` (002) vs `null` (003) |
| Per-step durations | 002 median 25 ms, 003 median 26 ms (informational; not the warm protocol) |
| Tool count in `tools/list` | 35 in the Phase A static preamble, 35 in the booted stderr |

**Correction to an earlier statement:** in my previous message I said the static listing showed 33 tools and the booted run 35. That was wrong. The Phase A `tools/list` capture contains 35 tools, including `rails_search_code`. Both modes expose 35.

**What this comparison shows:** for `definition` and `class` lookups on this fixture, with the database unavailable, booting the app did not add qualified-identity metadata.

**What it does not show:** that any other tool, match type or mode behaves the same, or that a provisioned database changes nothing.

---

## 7. Environment deviations and limitations

| # | Item | Effect on this result | Status |
|---|---|---|---|
| 1 | Ruby 3.3.6 used; `.ruby-version` declares 3.4.9 (not installed) | Results under 3.4.9 are untested | Deviation, recorded in `ad1adef` before install |
| 2 | Bundler 4.0.18 used; `Gemfile.lock` locks 2.6.9 (`BUNDLE_VERSION=system`) | Lockfile honored; behaviour under 2.6.9 untested | Deviation, recorded in `ad1adef` |
| 3 | PostgreSQL not running; `expense_pro_development` unreachable | App served; database-backed tools not exercised; provisioned behavior untested | Limitation; not started (outside approval) |
| 4 | `database_stats` introspector failed | Only affects DB-backed introspection; not used in B1 | Limitation |
| 5 | Upstream source commit `df66773d` unverified | Upstream behavior claims rest on observed output only | Limitation |
| 6 | Scorer: two changes after first pass (§2.3) | No per-hit verdict affected | Disclosed |
| 7 | Truth is regex over `git grep`, not parser-verified | Small risk of missed or extra definitions in the fixture | Limitation; by design (no local resolver) |
| 8 | Single fixture; B1 only; 23 steps | Generalization limited | Limitation |
| 9 | Earlier tool-count statement (33) was wrong | Corrected (§6) | Corrected |

Limits of the B1 *qualified-identity* check itself: it is a substring test on the echoed source line. It cannot distinguish an upstream owner field from source text that happens to contain the owner. Since the output has no field of its own, that distinction is moot for this tool. It would matter for any future mode that adds one.

---

## 8. Stop-rule evaluation

**Pre-registered rule** (`scoring-rules.json`): for every truth hit of every B1 step, the upstream response must contain a structured entry with (a) a file path, (b) an integer line, and (c) a namespace-qualified symbol identity. Failure stops symbol-resolution work. No local resolver, regex or indentation workaround, or Prism fallback during S0.

| Condition | 002 static | 003 runtime |
|---|---|---|
| (a) file path present for every hit | pass (25 / 25) | pass (25 / 25) |
| (b) integer line for every hit | pass (25 / 25) | pass (25 / 25) |
| (c) qualified identity for every hit | **fail** (3 / 25) | **fail** (3 / 25) |
| **Stop rule** | **fail** | **fail** |

**Action taken:** symbol-resolution work stopped. B2 was not run. No resolver or fallback was built.

**Consequences for the frozen decision rule:**

- `minimum_samples.visibility_classifications` (5) is **not met**. Under the decision rule, that is `INCONCLUSIVE` for visibility.
- `incorrectly_public_methods` (mandatory, 0) is **not measured**.
- `symbol_metadata_coverage` (mandatory, ≥0.80) is **not measured** in its frozen form (§3.4).
- `incorrect_qualified_names` and `incorrect_definition_file_assignments` (mandatory, 0): **no incorrect values observed** in B1. Only three qualified strings appeared, and all were correct. All 25 required definition and class hits were at the correct file. The frozen measures still need to be taken on the lexical and real-query candidates.

**Closure statement:** the symbol-identity investigation for `rails-ai-context` 5.39.1 `rails_search_code` under the tested conditions is closed, negative.

---

## 9. Architectural implications for RFE-CAP

1. **RFE must not depend on `rails-ai-context` 5.39.1 for qualified symbol identity.** A candidate from this tool carries repo-relative file and line. Its owner is unresolved.
2. **Represent unresolved identity as unresolved.** Per the RFE epistemic rule, edges carry `confidence: "explicit" | "inferred" | "observed"`. An upstream candidate without an owner must not be labelled as a qualified symbol. Do not derive an owner from the file path or from a source line in S0. The threshold file already prohibits local symbol inference for the metric.
3. **CAP-001 output contract:** key candidates by repo-relative file and line. Make the symbol field optional and marked unresolved when absent. Do not make a CAP result depend on a symbol being present.
4. **Dependents on symbol identity are blocked, not failed.** Any CAP-002 (reuse gate) or CAP-003 (duplicate detection) design that groups or deduplicates by symbol cannot rely on this tool. Such a design needs either file-level grouping or a separate decision on a resolver. That decision is outside S0 and needs its own experiment and approval.
5. **A resolver is not part of S0.** Introducing one now would violate the stop rule. If one is later proposed, it needs its own design, validation and freeze.
6. **Lexical retrieval is not settled by this result.** `rails-ai-context` remains a candidate lexical backend only if E-LEX (GO under v1.2, §10.5) and E-REAL pass their frozen criteria (§10).

---

## 10. Remaining S0 experiments and acceptance criteria

Criteria are quoted from `thresholds.yml` and `expected-results.yml`. None of these experiments has been run.

| ID | Experiment | Input | Acceptance criterion (frozen) | Status |
|---|---|---|---|---|
| E-LEX | Lexical queries Q-INVOICE, Q-NOTIFICATION, Q-EXPORT, Q-REFUND, Q-ACCESS | Fixture `7529de0`; GT-LX-01..10 | `lexical_fixture_recall` ≥ 9/10 in top 30; GT-SM-01 excluded; not sufficient alone. Pre-registered ceilings before ranking (local, upper bounds): literal phrase 1/10, keyword AND 8/10, keyword OR 10/10 | Protocol **v1.2 APPROVED** (`7edff5b`, post-stop amendment of v1.1). v1.1 run **INCONCLUSIVE** (§10.4). v1.2 evaluation **GO** under the tested conditions (§10.5) |
| E-SEM | GT-SM-01 against Q-INVOICE | Fixture | Recorded either way; never scored toward GO | Not run |
| E-REAL | REAL-01..05 | **Base** `6b5d0f7` only | `real_query_coverage` ≥ 4/5 (≥1 documented implementation in top 30); `real_implementation_recall` ≥ 0.80 over 31 expected implementations (9 + 7 + 3 + 4 + 8) | Protocol revision 2 for final review, **NOT FROZEN, NOT EXECUTED**, in `experiments/006-real/`. Recall@30 is defined (A-2); the 0.80 threshold is retained, with a minimum passing count of 25 of 31 and zero headroom (A-3); the validity safeguards are approved (A-9). Approval register: `approval-register.md`. Ground truth derived and checked against the base; 78-call matrix; base oracle; pre-run prediction; thresholds; scoring design. **Not run.** Blocked until approval. Base runtime and the v2.2.1 CLI check are preflight items |
| E-SYM | Frozen `symbol_metadata_coverage` | Candidates from E-LEX and E-REAL | ≥ 0.80 over unique `(query, file)` pairs in top 30; 0 incorrect qualified names; 0 incorrect definition-file assignments | Not run. B1 evidence suggests it will fail; it must be measured |
| E-VIS | VIS-01..06 | Fixture | ≥ 5 classifications; `incorrectly_public_methods` = 0 | **Blocked** by stop rule; not authorised |
| E-SCOPE | GT-SCOPE-01 (engine), GT-SCOPE-02 (pack), GT-SCOPE-03 (external path, NOT_PLANTED) | Fixture on the declared runtime (Ruby 3.4.9, Bundler 2.6.9, rails-ai-context 5.39.1 verified by sha256) | Separate scope tests under the GT-SCOPE v2 criteria (`thresholds-scope-v2.yml`) | **Run 2 (v2.2, `007-scope-v2-run2`): GO** in served mode. 19 of 19 calls, no stop, all arms pass. The scope, refusal and truncation contracts hold on this fixture; the whole-root window covers `app/` only. Run 1 (v2.1) remains INCONCLUSIVE, served-mode precondition not met. Evidence: `captures/007-scope-v2-run2.json`; record: `experiments/005-scope-v2/run-2-record.md` |
| E-SEC | Denied-path canary (`.env`, `.env.local`, `config/s0_canary.key`); ordinary-source canary (`config/initializers/s0_canary.rb`, report only) | Synthetic values, third local worktree, never committed | `denied_path_secret_leakage` = 0 | Not run |
| E-PERF | Warm: 1 warm-up + 5 measured, reused connection, search and trace together. Cold: 5 fresh processes (informational) | Fixture | Warm median ≤ 20000 ms | Not run. The B1 durations above are not this protocol |
| E-TRACE | Trace mode, `candidate_limit` 30, `traced_candidates_max` 10, `concurrency_max` 3, untraced = `unavailable` | Fixture | Part of E-PERF protocol | Not run |

### 10.1 Protocol gaps to close before running

These gaps affect the remaining experiments. They must be resolved by a **protocol freeze committed before the first run of that experiment**. They must not be settled after seeing results.

1. **Multi-term lexical and real queries.** `expected-results.yml` lists several `terms` per query (for example Q-INVOICE: "generate invoice", "invoice generation", "billing invoice"). It does not say how terms map to tool calls: one call per term with a union of top-30 results, a single pattern, or something else. The `pattern` argument of `rails_search_code` is a literal or regex; the manifest does not define the mapping.
2. **`match_type` for lexical and real queries.** The manifests do not name one. Choosing `any`, `definition`, `class`, `call` or `trace` changes the candidate set and therefore the metric.
3. **GT-SCOPE criteria.** `thresholds.yml` has no numeric criterion for the scope experiments. Without one, their result can only be reported, not gated. If they are meant to gate, that needs a v2 threshold amendment through review.
4. **Denominator for `symbol_metadata_coverage`** includes "content and path candidates". The manifest does not define how path-only candidates are identified or scored.

**Status:** gaps 1, 2 and 4 are addressed in E-LEX protocol v1.2 (`7edff5b`; protocol §3, §4, §5). Decisions D1 (term-to-call mapping) and D3 (ranking-test reading) were ratified on 2026-12-05. D2 (GT-SCOPE criterion) was ratified only as a separately versioned GT-SCOPE v2 document. That document does not exist yet and is not in effect. Open: the operational definition of qualified names for non-target candidates, which E-SYM needs and which is not yet frozen.

### 10.2 Decision rule

- **GO** only if every `mandatory_for_go` metric passes and minimum samples are met.
- **Failed mandatory metric:** NO_GO, or CONDITIONAL_GO when the limitation is isolated and documented.
- **Insufficient samples:** INCONCLUSIVE.

The frozen rule permits CONDITIONAL_GO for an isolated, documented limitation. Whether the symbol-identity gap qualifies is a close-out decision. It cannot be made until E-LEX, E-REAL, E-SYM and E-VIS are measured.

### 10.3 Approvals needed

Each of these needs separate approval. None is authorised by this report:

- E-LEX: option A was approved, and the v1.2 evaluation was run once (§10.5). Any further E-LEX run needs new approval.
- E-SEM: needs its own protocol freeze, committed before its first call.
- E-REAL (base worktree only, after the protocol freeze)
- E-SCOPE: run 2 (v2.2) is GO under the stated contract. Approval came through the question dialog before execution, and a review arrived afterwards. The review must accept or reject run 2 (`run-2-record.md`). AP-5 (fallback engine) and AP-6 (E-SEC excluded) stand. E-REAL remains blocked.
- E-SEC (synthetic canaries in a third local worktree)
- E-PERF and E-TRACE
- E-VIS: not authorised. The stop rule blocks it.

---

### 10.4 E-LEX result: INCONCLUSIVE under protocol v1.1 (run once)

**Outcome: INCONCLUSIVE.** Under v1.1 the lexical gate is neither met nor failed. The stop rule `unparsed_lines` fired (protocol §6.6).

| Item | Result |
|---|---|
| Protocol and freeze | v1.1 APPROVED, committed at `f31c57f` before any upstream call. All frozen input hashes matched at preflight |
| Preflight | Passed. HEAD `7529de0`, origin expense_pro, tracked and untracked clean, fixture checks pass |
| Served mode | Booted under the 003 bundle environment. 0 of 22 responses carry the static banner |
| Calls | 22 of 22 returned a result. No transport errors, no `isError`, no retries |
| Stop | `unparsed_lines`. Three responses use the tool's zero-result form, `No results found for '<pattern>' in app.`: `Q-INVOICE-generation`, `Q-NOTIFICATION-customer`, `Q-REFUND-reversal`. Each has no count line and no entries |
| Candidate denominator | 127. Short lists (fewer than 30 candidates): Q-INVOICE, Q-NOTIFICATION, Q-EXPORT |
| Post-run fixture | Clean. Ignored paths are within the allowlist. `tmp/local_secret.txt` unchanged: 128 bytes, same mtime and inode |
| Evidence | `spikes/s0/captures/005-lexical.json`: paths, lines, counts, booleans and hashes. It contains no response text. Raw responses stay local in `captures/raw/004-lexical/`, which is git-ignored |

**Why the stop fired.** Protocol 6.2 pre-registered only `**0 matches**, showing 0` as an empty result. It declared the zero-result shape unobserved and stopped on any other shape. The tool's actual zero-result line is different. The stop worked as designed: the lines were classified as unparsed, not guessed. The cause is a parser-shape assumption, not a retrieval result.

**Diagnostic, not a gate result.** The three zero-result responses contain no entries, so their candidate lists are empty however they are classified. In `005-lexical.json`, all 10 targets sit in the top 30 of their query, at positions 3 to 21. The evidence's gate block still shows `found: 10`. That number is not a gate outcome, because the run stopped.

**Not done.** The run was not rescored under a changed parser. Changing the zero-result rule after this run and then reporting PASS on the same records would be a post-hoc result.

**Decision (resolved 2026-12-05): option A, approved by the user, executed in §10.5.** The options as they stood when the decision was pending:
- **A (recommended).** Freeze protocol v1.2. It pre-registers the observed zero-result line, quoted exactly, as a well-formed empty list. The report discloses v1.2 as an amendment made after an INCONCLUSIVE stop. Then run E-LEX once more into a fresh run directory (22 calls). A fresh run is scored by the rules it was produced under. Rescoring this run would reclassify the same data.
- **B.** Keep E-LEX INCONCLUSIVE and open. Under the frozen S0 rule, lexical retrieval stays unresolved, and GO is not reachable.

**Observation for the report.** Booting the application creates `tmp/local_secret.txt` in the fixture worktree. The code that writes it is Rails: `Rails::Application::Configuration#generate_local_secret` (railties 8.1.3.1, `configuration.rb:653`). It writes a 128-byte development `secret_key_base` when no credentials key exists. The file is git-ignored. Its contents were never read or copied. The installed rails-ai-context gem contains no reference to it.

---

### 10.5 E-LEX v1.2 evaluation (`006-lexical-v12`): GO under the tested conditions

**Outcome: GO.** At least 9 of 10 targets are in the top 30 of their query, and every mandatory check passes. The claim scope is stated below and is binding.

**Protocol and execution.** Protocol v1.2 is committed at `7edff5b`, a post-stop amendment of v1.1 (§10.4). The tests passed (34 of 34) before any call. Preflight ran immediately before the single execution. The execution was exactly 22 calls, in a fresh raw directory (`captures/raw/006-lexical-v12/`, git-ignored). No retries were needed. Fixture `7529de0`, the same booted environment as 003 and 005.

| Mandatory check | Result |
|---|---|
| Preflight | Passed: frozen inputs intact, fixture checks pass, clean fixture at `7529de0` |
| Calls | 22 of 22 returned a result. 0 transport errors, 0 `isError`, 0 retries |
| Served mode | 0 static banners |
| Parsing | 0 unparsed lines, 0 shape errors. 3 empty results: `Q-INVOICE-generation`, `Q-NOTIFICATION-customer`, `Q-REFUND-reversal`, each matching its requested pattern exactly |
| Truncation and phantoms | 0 truncated tokens, 0 phantom paths |
| Manifest | Hash matches `expected-results.yml`. 10 of 10 targets evaluable |
| Post-run fixture | Clean. `tmp/local_secret.txt` unchanged: 128 bytes, same mtime and inode |

**Recall: 10 of 10 targets in the top 30.** Gate: at least 9 of 10 is GO.

| Target | Query | Position in top 30 | Selected by token | File |
|---|---|---|---|---|
| GT-LX-01 | Q-INVOICE | 3 | billing | `app/services/billing/invoice_service.rb` |
| GT-LX-02 | Q-INVOICE | 6 | invoice | `app/services/invoice_generator.rb` |
| GT-LX-03 | Q-NOTIFICATION | 19 | notification | `app/services/notifications/delivery_service.rb` |
| GT-LX-04 | Q-NOTIFICATION | 21 | notification | `app/services/notifications/notification_dispatcher.rb` |
| GT-LX-05 | Q-EXPORT | 10 | csv | `app/services/reports/csv_exporter.rb` |
| GT-LX-06 | Q-EXPORT | 4 | export | `app/jobs/exports/report_download_job.rb` |
| GT-LX-07 | Q-REFUND | 11 | refund | `app/services/payments/refund_processor.rb` |
| GT-LX-08 | Q-REFUND | 17 | refund | `app/services/refunds/create.rb` |
| GT-LX-09 | Q-ACCESS | 3 | policy | `app/policies/users/access_policy.rb` |
| GT-LX-10 | Q-ACCESS | 4 | permission | `app/services/authorization/permission_checker.rb` |

Short lists (fewer than 30 candidates): Q-INVOICE, Q-NOTIFICATION, Q-EXPORT. Candidate denominator: 127.

**Reproducibility.** All 22 raw response hashes are identical to the v1.1 run (`005`). The responses were byte-identical across two separate server processes on the same fixture and environment. The target positions and the candidate denominator match.

**The GO does not come from the amendment.** The v1.2 change classifies three responses that contain no entries. Their candidate lists are empty under v1.1 and under v1.2. The 10 of 10 positions were already in the v1.1 diagnostic, which is why the diagnostic was never treated as an outcome. The amendment removed the stop. It added no candidate.

**Claim scope (binding).** This GO establishes lexical file-level retrieval capability under the tested conditions only. The conditions are: fixture `7529de0`, rails-ai-context 5.39.1, the 22 frozen calls, OR-combined keyword tokens, and round-robin top 30. It does not establish semantic discovery, qualified-symbol resolution, or production readiness. Symbol identity remains NO_GO (§4, §5). The architectural consequence is unchanged from §9. RFE may use upstream lexical search for file-level candidate discovery under these conditions. RFE must not rely on the upstream for qualified-symbol identity.

**What this does not authorise.** E-SEM, E-REAL, E-SCOPE, E-SEC, E-PERF, E-VIS and CAP-001 are not started by this result. Each needs its own approval and freeze.

---

## 11. Final S0 status

**`IN_PROGRESS`**

| Workstream | State |
|---|---|
| Manifests and freeze (RFE-CAP-S0-v1) | Frozen (`5e5b264`, `ee6015b`) |
| Upstream provenance | Gem sha256 re-verified post-freeze (`dabc442`). Tag `v5.39.1` → `df66773d` and release date are reviewer-reported, not reproduced here. `000-freeze.json` unchanged |
| Install and preflight | Recorded (`d6f9f8a`) |
| Symbol identity, `definition` and `class`, static | Complete: **negative** (002) |
| Symbol identity, booted runtime | Complete: **negative**, same result (003) |
| Symbol-resolution investigation | **Closed, negative** under tested conditions |
| Lexical search (E-LEX) | v1.1 run **INCONCLUSIVE** (§10.4). v1.2 post-stop amendment (`7edff5b`) evaluated once: **GO** under the tested conditions (§10.5) |
| Real-application queries (E-REAL) | Not started |
| Frozen `symbol_metadata_coverage` (E-SYM) | Not started |
| Visibility (E-VIS) | Blocked by stop rule |
| Scope, security canaries, performance | Not started |
| Overall S0 decision | **Pending** all mandatory metrics |

### Verified observations

- Source location for all 25 required B1 hits, in both modes.
- Output shape: `file:line: source` lines with no symbol field, in all 23 responses in both modes.
- Qualified-owner absence for 22 of 25 required hits, in both modes.
- Identical per-step results across modes.
- Install: `Gemfile` and lockfile byte-identical; frozen lockfile honored.
- Database unreachable; `doctor` reports `[FAIL] Database`.
- Tool count 35 in both modes.

### Untested assumptions

- That Ruby 3.4.9 or Bundler 2.6.9 would give the same results.
- That a provisioned database leaves definition and class results unchanged. (The gap here is in the DB-backed tools. This is not a finding about `rails_search_code` results under a provisioned database, which was not tested.)
- That other match types or trace mode do or do not expose qualified identity.
- That the upstream tag `v5.39.1` targets `df66773d`, and that the release date is 2026-10-31. Both are reviewer-reported and were not reproduced in this session.
- That lexical recall meets 9/10 (not run).

### What this report does not claim

- It does not claim that `rails-ai-context` is unsuitable for lexical search.
- It does not claim that every upstream tool behaves identically with a provisioned database.
- It does not claim that the frozen `symbol_metadata_coverage` has failed. It has not been measured.
- It does not authorise any resolver, B2 visibility test, CAP-001 implementation or further upstream search.

---

## 11A. E-SCOPE run 2: acceptance, harness readiness, stage register

**Acceptance.** E-SCOPE v2.2 run 2 (`captures/007-scope-v2-run2.json`, record `experiments/005-scope-v2/run-2-record.md`) is accepted as valid experimental evidence under its tested conditions. Run 1 (`captures/007-scope-v2.json`) is preserved as INCONCLUSIVE and is not rescored. The run used the frozen v2.2 inputs (16/16 hashes match), the verified Ruby 3.4.9 / Bundler 2.6.9 / rails-ai-context 5.39.1 runtime, a served tier, 19 of 19 search calls, zero transport errors, zero static-tier responses, zero retries, truncation windows equal to the oracle, and a byte-identical determinism pair.

**Claim (binding, narrow).** The tested `rails-ai-context` 5.39.1 search behaviour satisfies the registered scope, refusal and truncation contracts for the 19 E-SCOPE v2.2 calls against fixture `7529de0`, under the verified Ruby 3.4.9 / Bundler 2.6.9 served runtime.

**Not established.** Whole-root completeness; semantic capability discovery; qualified-symbol identity; Ruby fallback-engine parity; correctness across all Rails application structures; production readiness of RFE. The whole-root truncation (the 200-row window covers `app/` only) is an architectural constraint, not a failed experiment.

**Experiment validity and harness readiness are separate.** Run 2 shows that this experiment produced valid evidence. It does not show that the v2.2 harness is production-ready. Three harness defects were found after the run, and none of them affected it:

| Defect | Correction in v2.2.1 | Regression test |
|---|---|---|
| A timeout on the tier probe was not caught | timeout recorded as `probe_timeout`; zero search calls | a tier-probe timeout makes no search call |
| An error reply with arbitrary text would classify as served | served requires a result, `isError` not true, no static marker and the expected heading | an error-flagged reply with arbitrary text is never served |
| No check of the call count before a GO | GO requires `calls_made == calls_planned` and a consistent status, record set and scorer input | a partial run with no runner stop is not a GO |

v2.2.1 (`freeze-v2.2.1.json`) is corrective harness work only. It was validated locally with 33 tests (revision 2 adds the position-by-position identity and argument check requested in review), plus a preflight-only pass against the real runtime that made no search call. No upstream run was made for it, and none is authorised by it. The v2.2 frozen inputs and the run 2 evidence are unchanged.

**Stage register.**

| Stage | Status |
|---|---|
| E-LEX v1.2 | GO, within tested lexical scope |
| E-SCOPE v2.2 run 1 (`007-scope-v2`) | INCONCLUSIVE, preserved (served-mode precondition not met) |
| E-SCOPE v2.2 run 2 (`007-scope-v2-run2`) | GO, accepted as valid under tested conditions |
| E-SCOPE v2.2.1 | Corrective harness work only; frozen for review; no upstream run |
| E-REAL | Protocol revision 2 for final review, **NOT FROZEN, NOT EXECUTED**, in `experiments/006-real/`. Recall@30 is defined (A-2); the 0.80 threshold is retained, with a minimum passing count of 25 of 31 and zero headroom (A-3); the validity safeguards are approved (A-9). Approval register: `approval-register.md`. Blocked until its protocol, thresholds and approval are frozen. Not run |
| E-SEC | Not started; separate stage with synthetic canaries |
| E-PERF / E-TRACE | Not started |
| E-VIS | Blocked by the symbol-identity stop rule |
| E-SEM | Not started |
| CAP-001 | On hold |

**Architectural requirement (recorded for RFE).** Completeness is a first-class property of RFE's discovery result. Every candidate list carries its search scope, its engine, its truncation state and its completeness status. An agent must never read an incomplete candidate list as evidence that a capability does not exist. The truncation finding from E-SCOPE is the reason for this rule.

## Appendix A. Commands and environment

- Ruby 3.3.6 (`/opt/ruby-3.3.6`); Bundler 4.0.18 with `BUNDLE_VERSION=system`; `BUNDLE_FROZEN=true`.
- `rails-ai-context` 5.39.1 at `/opt/rbenv/bin/rails-ai-context`, shebang `/opt/rbenv/versions/3.3.6/bin/ruby`.
- Node 22.23.5 for the probe and scorer.
- PostgreSQL client tooling present (`pg_config` 16.15); no server running.
- Install and doctor logs stored locally under the session scratchpad, not committed.
- Raw MCP responses stored under `spikes/s0/captures/raw/` (git-ignored, not committed).
