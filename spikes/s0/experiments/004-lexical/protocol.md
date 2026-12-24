# E-LEX protocol v1.2: lexical discovery, RFE-CAP-S0-v1

**Status: APPROVED** (2026-12-05). This is a **post-stop amendment** of v1.1. v1.1 ran once (capture `005-lexical.json`) and stopped as INCONCLUSIVE on `unparsed_lines`. The user approved "Option A": freeze v1.2, then perform one fresh evaluation under it. D1 and D3 remain ratified. D2 is ratified only as a separately versioned GT-SCOPE v2 document, outside this protocol.

Preserved, unchanged:
- `protocol-v1.1.md` (this directory), byte-identical to the v1.1 protocol at commit `f31c57f` (sha256 `e4b464f8ac48ff59af104480c648a5f9c3f9d688daa24a3896b241e92dbe1d74`).
- v1.1 code at `f31c57f`. The v1.1 execution record is `captures/005-lexical.json` (sha256 `8d1fb73ff19120022f006d062efdd711e78cd926a75b03829ab86738a91f51f4`), committed at `80ca39e`. Its result remains INCONCLUSIVE.

The binding input hashes for v1.2 are in `freeze.json`, committed with this document before any v1.2 upstream call.

Companion files: `plan.json` (22 frozen calls), `fixture-checks.json` and `.mjs`, `lib-lexical.mjs` (parsing, candidates, gate), `score-core.mjs` (pure scoring), `score-lexical.mjs` (file IO and evidence), `preflight-lexical.mjs`, `test-lexical.mjs`, `freeze.json`.

---

## 1. Question and evaluation scope

Does `rails-ai-context` 5.39.1 `rails_search_code` (match_type `any`) place at least 9 of the 10 lexical targets GT-LX-01..10 in the top 30 candidate files of their query, on the fixture at `7529de0`, with complete valid evidence?

Targets are matched at file level (section 5.1). Symbol identity is not part of this gate.

**Outcomes.** E-LEX is one of:
- **GO:** at least 9 of 10 targets in the top 30, and every mandatory check passes.
- **NO_GO:** fewer than 9 of 10, with complete valid evidence.
- **INCONCLUSIVE:** any transport, parsing, completeness or other mandatory evidence failure (section 6.6).

**Claim scope.** A GO establishes lexical retrieval capability under the tested conditions only: this fixture, this tool version, these 22 calls. It does not establish semantic discovery, qualified-symbol resolution or production readiness. A NO_GO is evidence that this upstream lexical retrieval does not meet the frozen gate on this fixture under these calls. It is an input to the RFE architecture decision, not a verdict on the tool in general.

## 2. Fixed inputs, served mode and preflight

**2.1 Fixture.** `/home/user/expense_pro-s0-fixture` at `7529de07d3b89858c2378e1b77df860dcab4760c`. The base worktree is not used.

**2.2 Served mode.** `upstream-probe.mjs` starts the server under the same isolated bundle environment as experiments 003 and 005:

```
BUNDLE_FROZEN=true BUNDLE_VERSION=system BUNDLE_PATH=/tmp/claude-0/s/105748935303/scratchpad/s0-003/bundle BUNDLE_APP_CONFIG=/tmp/claude-0/s/105748935303/scratchpad/s0-003/bundle-config
```

Served mode is verified per response (6.4). The boot definition is the same as in 003.

**2.3 Preflight.** Both parts run immediately before the first v1.2 call. Any failure stops the run.
- Probe preflight, written by `upstream-probe.mjs` to `preflight.json`: HEAD, origin, tracked tree clean, `rails-ai-context v5.39.1`.
- Lexical preflight, written by `preflight-lexical.mjs` to `preflight-lexical.json` in the run directory before the probe starts: `frozen_inputs_intact` (every hash in `freeze.json` still matches), `fixture_checks_pass`, `fixture_clean` (2.4), and `head_is_revision`.

**2.4 Clean-fixture definition.** Unchanged from v1.1. HEAD equals `REVISION`, and origin matches `shubhamtaywade82/expense_pro`. There are no tracked modifications and no non-ignored untracked files. Every ignored path is under the allowlist `log/`, `tmp/cache/`, `tmp/local_secret.txt`. `tmp/local_secret.txt` is the Rails development `secret_key_base`, written by `Rails::Application::Configuration#generate_local_secret` (railties 8.1.3.1, `configuration.rb:653`). Its contents are never read, hashed or copied. Only its size, mtime and inode are recorded.

## 3. Term-to-call mapping (D1, ratified; unchanged)

**3.1 Normalization.** Lowercase the term. Each maximal run of `[a-z0-9]` is a token, and every other character is a separator. Terms are verbatim from `expected-results.yml` `lexical_queries`. Per query, distinct tokens are taken in first-appearance order.

**3.2 Calls.** One call per distinct token: 22 calls (Q-INVOICE 4, Q-NOTIFICATION 5, Q-EXPORT 4, Q-REFUND 4, Q-ACCESS 5). Names are `<query>-<token>`. The plan is `plan.json`, sha256 `c51c6ec2e8373e96f258608674642fc6e151e47114c535b6b48b70f0f3ac3e58`.

**3.3 Pattern.** Each ASCII letter becomes a two-character class such as `[gG]`. Other characters are literal. The pattern is case-insensitive by construction.

**3.4 Parameters**, identical for all 22 calls: `match_type: "any"`, `file_type: "rb"`, `exclude_tests: true`, `exact_match: false`, `group_by_file: false`, `context_lines: 0`, `limit: 2000` (lines). `path` is omitted, so the tool's default whole-app scope applies. Scope filtering is scoring (section 4), not a tool parameter.

**3.5 Mapping.** Keyword OR, one call per token. Ceilings before the top-30 cut, from `fixture-checks.json`: literal phrase 1/10, keyword AND 8/10, keyword OR 10/10. OR is the only mapping whose gate depends on the tool's ordering. It was chosen before any call (D1).

## 4. Candidate construction (unchanged)

**4.1 Identity.** A candidate is a normalized repo-relative path with any leading `./` removed. Line numbers are carried but are not identity.

**4.2 Scope (scoring).** A path is in scope iff it matches `^(app|lib)/.*\.rb$`, is not under `.claude/`, `.agents/`, `.opencode/`, `docs/`, `frontend/` or `itr_service/`, and is not a test path (`test/` or `spec/` segment, or a `_test.rb` or `_spec.rb` suffix). Out-of-scope paths are counted per token as `excluded` and never enter a list.

**4.3 Per-token list.** Unique in-scope paths in response order. A repeated path keeps its first position. A path-only entry is replaced by a later content entry for the same path.

**4.4 Per-query top 30.** Round-robin over the query's token lists in distinct-token order. For rank r = 0, 1, 2, …: each token in order contributes its rank-r path unless that path is already selected, in which case the slot is skipped and not substituted. Stop at 30 selected, or when all lists are exhausted. `position` is 1-based in selection order. `token_rank` is the 0-based index in the token's own list. `selected_by` is the token that took the slot.

**4.5 Short lists.** A query with fewer than 30 unique candidates is marked `short_list` and is not padded.

**4.6 Denominators.** The recall denominator is the fixed count of 10 targets. The candidate denominator is the number of selected entries across the five top-30 lists.

## 5. Scoring

**5.1 Recall.** A target is found iff its file is in its own query's top-30 list. Targets are scored under their own query only.

**5.2 Gate.** `evaluable` is the number of targets whose query is complete, meaning every one of its token calls succeeded after the retry in 6.3. GO iff `evaluable` = 10 and found ≥ 9. NO_GO iff `evaluable` = 10 and found ≤ 8. Otherwise INCONCLUSIVE. `sufficient_alone: false`.

**5.3 Irrelevant results.** Top-30 candidates that are not targets of their query. The first 10 per query are reported as informational. They never change the gate.

**5.4 Truncation.** A header `N matches, showing M` with M < N marks the token `truncated`. The list is scored as returned, with no paging.

**5.5 Phantoms.** A selected path absent at `REVISION` is recorded as `phantom: true`. It occupies a slot and counts in the candidate denominator. It is never a target match.

**5.6 Path-only.** A line whose entire content is one in-scope repo-relative path is a path-only entry. Any other line containing a path is unrecognised (6.2).

**5.7 Provenance.** Each target records every retrieval of its file across the complete token lists of its query, not only the top 30: token, token_rank, line and kind. It also records `selected_by` and `selected_position` when selected. Outcome is `found_in_top_30`, `retrieved_outside_top_30`, `not_retrieved_by_any_token` or `not_evaluable`.

**5.8 Duplicates.** Handled by 4.3 and 4.4. Duplicate entries in one response count toward that response's header (6.2) and collapse to one candidate. Duplicates never change the numerator or either denominator.

## 6. Parsing, shape, stop and retry rules

**6.1 Recognised lines.** Blank lines; `# Search: …`; code fences; `---`; the count line `**N match(es)**, showing M`; entries `<path>:<line>: <source>`; path-only lines (5.6); the empty-result line (6.2); the footer `_Something wrong, missing or failing in rails-ai-context itself …`; and the static banner `_[STATIC] App boot failed …`. Any other footer or line is unrecognised.

**6.2 Shape (amended in v1.2).** A response is well formed in exactly one of three forms:
- **(a) Entries.** Exactly one count line, and the number of entries (content and path-only) equals M.
- **(b) Empty result, observed form.** One line exactly equal to `No results found for '<P>' in app.`, where `<P>` is byte-identical to the pattern argument of this call. No count line and no entries. This form was observed in experiment 005 for `generation`, `customer` and `reversal`, verbatim.
- **(c) Empty result, explicit count.** `**0 matches**, showing 0` with no entries. This form was pre-registered in v1.1 and has not been observed.

Malformed responses stop the run: `empty_with_entries` (an empty-result line alongside any entry or count line), `multiple_empty_lines`, `no_count_line`, `multiple_count_lines`, and `count_mismatch`. An empty-result line that names another pattern, another scope, or carries extra text is unrecognised and stops the run as `unparsed_lines`. Nothing is repaired or guessed.

**6.3 Failures and retry (unchanged).** A record is `failed` if it has no response, a JSON-RPC error, an `isError` result, or a tool name or arguments that differ from `plan.json` (`arguments_mismatch`). A record that does not exist for a step is `missing`. Each failed or missing step is retried once. The retry runs in a new server process, on a plan containing only those steps in plan order, written to `captures/raw/006-lexical-v12-retry1/`, and its sha256 is recorded in the evidence. Records are matched to steps by name. A step that fails again is `error`. Its query is incomplete, its targets are not evaluable, and the run is INCONCLUSIVE (`retry_exhausted`). There is no second retry round.

**6.4 Served mode.** Any response containing the static banner stops the run (`served_mode_violation`).

**6.5 Post-run check.** The clean-fixture definition (2.4) is re-checked after the last call. Failure stops the run (`post_run_fixture_changed`).

**6.6 Stop precedence.** Reasons are evaluated in this order: `manifest_mismatch`, `preflight_failed`, `retry_exhausted`, `served_mode_violation`, `unparsed_lines`, the shape errors of 6.2, and `post_run_fixture_changed`. Any stop yields INCONCLUSIVE. The evidence still records every row.

**6.7 Run procedure.**
1. Commit this protocol, its inputs and `freeze.json`. Run all tests before the first upstream call.
2. Create a fresh directory `captures/raw/006-lexical-v12/`. Run `preflight-lexical.mjs` into it.
3. Run `upstream-probe.mjs` with the environment of 2.2, `--plan experiments/004-lexical/plan.json`, `--out captures/raw/006-lexical-v12`. This is the single execution: exactly 22 calls.
4. Apply 6.3 only if a step failed or is missing.
5. Run `score-lexical.mjs` with `--run` for each run directory. The output is `captures/006-lexical-v12.json`.
6. Commit the evidence only. The raw directory stays git-ignored.

**6.8 Call discipline.** Exactly 22 calls, the frozen plan, fixture `7529de0`, the same booted environment. No additional calls. No query, term, pattern, parameter, ordering, limit or ranking change. No retry outside 6.3.

## 7. Thresholds (unchanged)

- `lexical_fixture_recall`: at least 9 of 10 in the top 30, `sufficient_alone: false`.
- `irrelevant_hits_top10`: informational.
- No threshold in `thresholds.yml` is edited.

## 8. GT-SCOPE: outside this protocol

D2 was ratified only as GT-SCOPE v2, a separately versioned document. Under v1 (`thresholds.yml`), GT-SCOPE has no numeric criterion and cannot gate. This protocol does not authorize E-SCOPE.

## 9. Decisions and approvals

| ID | Decision | Status |
|---|---|---|
| D1 | Keyword tokens, OR-combined, round-robin. Per-token results and token-level provenance retained. | Ratified 2026-12-05 |
| D2 | GT-SCOPE numeric criterion | Ratified only as GT-SCOPE v2, a separate document. Not part of this protocol. |
| D3 | Under D1 the gate is a ranking test | Ratified 2026-12-05 |
| A | Freeze v1.2 after the v1.1 stop and perform one fresh evaluation | Approved 2026-12-05, with conditions: preserve v1.1; freeze and test before execution; exactly 22 calls; fresh raw directory; same fixture, terms, ordering, limits and environment |

## 10. Amendment record: v1.1 to v1.2 (post-stop)

**Trigger.** The v1.1 run (`005-lexical.json`) stopped with `unparsed_lines`. Three responses were the tool's empty-result line, `No results found for '<pattern>' in app.`, for `Q-INVOICE-generation`, `Q-NOTIFICATION-customer` and `Q-REFUND-reversal`. v1.1 pre-registered only `**0 matches**, showing 0` as an empty result. The stop worked as designed. It is not a retrieval result.

**Diagnostic of 005, not a result.** The v1.1 evidence shows 10 of 10 targets in the top 30 of their query. That figure is not a gate outcome. v1.1 is INCONCLUSIVE and is not reinterpreted. The three responses carry no entries, so their candidate lists are empty whether they are classified as a stop or as empty results.

**Changes in v1.2.**
1. §6.2 adds form (b), the observed empty-result line, with exact pattern equality. Malformed variants are named and stop the run.
2. §5.2 and the evidence use the labels GO, NO_GO and INCONCLUSIVE. v1.1 used PASS and FAIL. The labels change. The criteria do not.
3. The evidence records `empty_result` per call, the code hashes (`code_sha256`), and the protocol version.
4. The test suite grows to 34 tests. It covers the three observed texts verbatim, pattern mismatch, scope mismatch, extra text, entries alongside an empty result, duplicate entries, unexpected footers, and missing records.

**Not changed.** The plan (`plan.json`), the term mapping, the call parameters, the scope rules, the round-robin, the limit, the thresholds, the retry policy, the fixture SHA, the served-mode environment, and the stop precedence for every other reason.

**Effect on candidates.** None. The observed empty-result responses contain no entries. Their candidate lists are identical under v1.1 and v1.2. The amendment changes their classification from a stop to an empty result. It cannot change any candidate, any rank, or any target outcome of any other call.

**What is not done.** `005-lexical.json` is not rescored under v1.2. Its result stays INCONCLUSIVE. v1.2 is evaluated only by the fresh run `006-lexical-v12`. A fresh run is scored by the rules it was produced under. Reclassifying the old records would not meet that requirement.

**Why it is disclosed as post-stop.** The empty-result grammar was learned from the v1.1 run. A reader must be able to see that v1.2 was written after that stop, and why. This section is that record.

## 11. Evaluation criteria (v1.2)

| Result | Decision |
|---|---|
| At least 9 of 10 targets in the top 30, and every mandatory check passes | E-LEX GO |
| Fewer than 9 of 10, with complete valid evidence | E-LEX NO_GO |
| Transport, parsing, completeness or other mandatory evidence failure | INCONCLUSIVE |

Mandatory checks: preflight passed; 22 of 22 calls returned a result (after the retry policy in 6.3); no static banner; no unparsed lines; no shape errors; post-run fixture clean; manifest hash matches.

A GO or NO_GO is reported with its claim scope from section 1. Whether the result is GO or NO_GO, the report must not present it as evidence of semantic discovery, qualified-symbol resolution or production readiness.

## 12. Known limitations

- The tool's `any` order is not documented as relevance-ranked. "Top 30" measures the tool's own order.
- The empty-result grammar rests on three observations in this fixture, all of one form. A different empty-result or error shape on any token stops the run as INCONCLUSIVE.
- The footer grammar rests on the 47 responses recorded in experiments 002 and 003. A new footer stops the run.
- Engine and pack files are outside the default scope, and the scope filter applies regardless.
- Symbol identity and semantic discovery are not measured here.
- The fixture is small and hand-authored. Results do not generalise to production search.
- No change to mapping, scope, parsing, thresholds or calls is permitted after the v1.2 run begins.
