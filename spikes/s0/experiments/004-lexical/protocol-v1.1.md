# E-LEX protocol v1.1: lexical discovery, RFE-CAP-S0-v1

**Status: APPROVED** (2026-12-05). Decisions D1 and D3 were ratified by the user ("ratify D1"). D2 was ratified only as a separately versioned GT-SCOPE v2 document, which is outside this protocol and is not executed here. This version supersedes v1.0 (PROPOSED, committed at `75a68a7`, sha256 `7cf5191c8b24ce8573eb61048fa2e9d619447428a9cc25492f370e2b8b3a9324`). The frozen input hashes are in `freeze.json`, committed with this document. No upstream call had been made under v1.0 or v1.1 when this version was committed.

Companion files: `plan.json` (22 frozen calls, from `make-plan.mjs`), `fixture-checks.json` and `fixture-checks.mjs` (local checks, no upstream calls), `lib-lexical.mjs` (parsing, candidates, gate), `score-core.mjs` (pure scoring), `score-lexical.mjs` (file IO and evidence), `preflight-lexical.mjs`, `test-lexical.mjs`, `freeze.json`.

---

## 1. Question

Does `rails-ai-context` 5.39.1 `rails_search_code` (match_type `any`) place at least 9 of the 10 lexical targets GT-LX-01..10 in the top 30 candidate files of their query, on the fixture at `7529de0`?

This is the frozen gate `lexical_fixture_recall` (`thresholds.yml`): denominator 10, numerator at least 9, top_n 30, `sufficient_alone: false`. The gate is file-level. Symbol identity is not part of it: the symbol-identity investigation closed as NO_GO (experiments 002 and 003). Each target is matched by its repo-relative file, as listed in `expected-results.yml`.

## 2. Fixed inputs, served mode and preflight

**2.1 Fixture.** `/home/user/expense_pro-s0-fixture` at `7529de07d3b89858c2378e1b77df860dcab4760c`. The base worktree is not used.

**2.2 Served mode.** `upstream-probe.mjs` starts the server under the isolated bundle environment of experiment 003:

```
BUNDLE_FROZEN=true BUNDLE_VERSION=system BUNDLE_PATH=/tmp/claude-0/s/105748935303/scratchpad/s0-003/bundle BUNDLE_APP_CONFIG=/tmp/claude-0/s/105748935303/scratchpad/s0-003/bundle-config
```

Served mode is verified per response (6.4). The boot definition is the same as in 003: no response may carry the static banner.

**2.3 Preflight.** Both parts run before the first call, and any failure stops the run.
- Probe preflight, written by `upstream-probe.mjs` to `preflight.json`: HEAD, origin, tracked tree clean, `rails-ai-context v5.39.1`.
- Lexical preflight, written by `preflight-lexical.mjs` to `preflight-lexical.json` in the run directory before the probe starts. Checks: `frozen_inputs_intact` (every hash in `freeze.json` still matches), `fixture_checks_pass` (`fixture-checks.json`: all targets exist, manifest consistent, GT-LX-01 note file lacks "generate"), `fixture_clean` (2.4), and `head_is_revision`.

**2.4 Clean-fixture definition.** The fixture is clean when all of the following hold:
- HEAD equals `REVISION`, and origin matches `shubhamtaywade82/expense_pro`.
- There are no tracked modifications and no non-ignored untracked files.
- Every ignored path falls under the allowlist `log/`, `tmp/cache/`, `tmp/local_secret.txt`. This is the set observed at freeze: `log/bullet.log`, `log/development.log`, `tmp/cache/bootsnap/…`, and `tmp/local_secret.txt`.

`tmp/local_secret.txt` is written by Rails, not by rails-ai-context. `Rails::Application::Configuration#generate_local_secret` (railties 8.1.3.1, `lib/rails/application/configuration.rb:653`) writes `SecureRandom.hex(64)`, which is 128 bytes, to that path in development and test when no credentials key exists. It is a development `secret_key_base`. Its contents are never read, hashed or copied. The fixture check records only its size, mtime and inode, before and after the run. A hash is not recorded, because hashing would read the contents.

## 3. Term-to-call mapping (D1, ratified)

**3.1 Normalization.** Lowercase the term. Each maximal run of `[a-z0-9]` is a token, and every other character is a separator. Terms are verbatim from `expected-results.yml` `lexical_queries`. Per query, distinct tokens are taken in first-appearance order, and duplicates are removed.

**3.2 Calls.** One call per distinct token: 22 calls (Q-INVOICE 4, Q-NOTIFICATION 5, Q-EXPORT 4, Q-REFUND 4, Q-ACCESS 5). Call names are `<query>-<token>`.

**3.3 Pattern.** Each ASCII letter becomes a two-character class such as `[gG]`. Other characters are literal. The pattern is case-insensitive by construction and does not depend on the tool's case handling.

**3.4 Parameters**, identical for all 22 calls: `match_type: "any"`, `file_type: "rb"`, `exclude_tests: true`, `exact_match: false`, `group_by_file: false`, `context_lines: 0`, `limit: 2000` (lines, the tool's unit). `path` is omitted, so the tool's default whole-app scope applies. Scope filtering is scoring (section 4), not a tool parameter.

**3.5 Ceilings and the choice of OR.** From `fixture-checks.json`, file level, upper bounds before any top-30 cut:

| Mapping | Targets reachable (of 10) | Reading |
|---|---|---|
| Literal phrase | 1 | Measures phrase presence, not discovery. Cannot reach the gate. |
| Keyword AND (all tokens in one file) | 8 | GT-LX-02 and GT-LX-04 are unreachable, so 9/10 fails by construction. |
| Keyword OR (any token) | 10 | The only mapping whose gate depends on the tool's ordering. |

The mapping was chosen before any call (D1, ratified).

## 4. Candidate construction

**4.1 Identity.** A candidate is a normalized repo-relative path, with a leading `./` removed. Line numbers are carried but are not identity.

**4.2 Scope (scoring).** A path is in scope iff it matches `^(app|lib)/.*\.rb$`, is not under `.claude/`, `.agents/`, `.opencode/`, `docs/`, `frontend/` or `itr_service/`, and is not a test path (a `test/` or `spec/` segment, or a `_test.rb` or `_spec.rb` suffix). Out-of-scope paths are counted per token as `excluded`. They never enter any list and never count as irrelevant.

**4.3 Per-token list.** Unique in-scope paths in response order. A repeated path keeps its first position. A path-only entry (5.6) is replaced by a later content entry for the same path, so the line is recorded when one exists.

**4.4 Per-query top 30.** Round-robin over the query's token lists in distinct-token order. For rank r = 0, 1, 2, …: visit the tokens in order. A token contributes its rank-r path unless that path is already selected. In that case the slot is skipped and not substituted. Stop at 30 selected, or when all lists are exhausted. `position` is 1-based in selection order. `token_rank` is the 0-based index in the token's own list. `selected_by` is the token that took the slot. Ties are resolved by token order.

**4.5 Short lists.** A query with fewer than 30 unique candidates is reported with `short_list: true` and is not padded.

**4.6 Denominators.** The recall denominator is the fixed count of 10 targets. The candidate denominator is the number of selected entries across the five top-30 lists, at most 30 each. It is recorded for E-SYM.

## 5. Scoring

**5.1 Recall.** A target is found iff its file is in its own query's top-30 list. Symbol is not required. Targets are scored under their own query only. Appearances under other queries are informational.

**5.2 Gate.** `evaluable` is the number of targets whose query is complete, meaning every one of its token calls succeeded after retry (6.3). PASS iff `evaluable` = 10 and found ≥ 9. FAIL iff `evaluable` = 10 and found ≤ 8. Otherwise INCONCLUSIVE. `sufficient_alone: false`.

**5.3 Irrelevant results.** Top-30 candidates that are not targets of their query. The first 10 per query are reported as `irrelevant_top10`, which is informational. They never change the gate.

**5.4 Truncation.** A header `N matches, showing M` with M < N marks the token `truncated`. The list is scored as returned, with no paging. A target missed under a query containing a truncated token is recorded as `missed_possibly_truncated`. This is informational, and the miss still counts.

**5.5 Phantoms.** A selected path absent at `REVISION` (`git cat-file -e`) is recorded as `phantom: true`. It occupies a slot and counts in the candidate denominator. It is never a target match.

**5.6 Path-only.** A line whose entire content is one in-scope repo-relative path, `^(app|lib)/\S+\.rb$`, is a path-only entry. Any other line that contains a path is unrecognised (6.2).

**5.7 Provenance.** Each target records every retrieval of its file across the complete token lists of its query, not only the top 30: token, token_rank, line and kind. It also records `selected_by` and `selected_position` when selected. Outcome is one of `found_in_top_30`, `retrieved_outside_top_30`, `not_retrieved_by_any_token` or `not_evaluable`.

**5.8 Duplicates.** Handled by 4.3 and 4.4. Duplicates never change the numerator or either denominator.

## 6. Parsing, shape, stop and retry rules

**6.1 Recognised lines.** Blank lines; `# Search: …`; code fences; `---`; the count line `**N match(es)**, showing M`; entries `<path>:<line>: <source>`; path-only lines (5.6); the footer `_Something wrong, missing or failing in rails-ai-context itself …`; and the static banner `_[STATIC] App boot failed …`. The banner is recognised so that 6.4 can report it.

**6.2 Shape.** A response is well formed iff it has exactly one count line and the number of entries (content and path-only) equals M. Shape errors are `no_count_line`, `multiple_count_lines` and `count_mismatch`. Any unrecognised line (`unparsed_lines`) also stops the run. Nothing is repaired or guessed.

A zero-result response is well formed iff its count line reads `**0 matches**, showing 0` and it has no entries. This form is an extrapolation of the observed grammar. A zero-result response has not been observed: none of the 47 recorded responses in experiments 002 and 003 has a zero count, and in the fixture `customer` and `generation` have no in-scope lines. If a zero-result response has any other shape, the run stops with `no_count_line`. Under this protocol nothing is rescored.

The shape rules were checked against the 23 booted responses in experiments 002 and 003. All 23 have one count line, entries equal to `showing M`, and no unparsed lines.

**6.3 Failures and retry.** A record is `failed` if it has no response, a JSON-RPC error, an `isError` result, or a tool name or arguments that differ from `plan.json` (`arguments_mismatch`). Each failed step is retried once. The retry runs in a new server process, on a plan containing only the failed steps in plan order, written to `captures/raw/004-lexical-retry1/`. The retry plan's sha256 is recorded in the evidence. Records are matched to steps by name, not by sequence, because the probe renumbers steps within a retry plan. A step that fails again is `error`. Its query is incomplete, its targets are not evaluable, and the run is INCONCLUSIVE (`retry_exhausted`). There is no second retry round.

**6.4 Served mode.** Any response containing the static banner stops the run (`served_mode_violation`).

**6.5 Post-run check.** The clean-fixture definition (2.4) is re-checked after the last call. Failure stops the run (`post_run_fixture_changed`).

**6.6 Stop precedence.** Reasons are evaluated in this order: `manifest_mismatch`, `preflight_failed`, `retry_exhausted`, `served_mode_violation`, `unparsed_lines`, the shape errors of 6.2, and `post_run_fixture_changed`. Any stop yields INCONCLUSIVE. The evidence still records every row.

**6.7 Run procedure.** (a) Commit this protocol and its inputs. (b) `mkdir -p captures/raw/004-lexical` and run `preflight-lexical.mjs` into it. (c) Run `upstream-probe.mjs` with the environment of 2.2, `--plan experiments/004-lexical/plan.json`, `--out captures/raw/004-lexical`. (d) Apply 6.3 if needed. (e) Run `score-lexical.mjs` with `--run` for each run directory. (f) Commit `captures/005-lexical.json` only. The raw directory stays git-ignored.

## 7. Thresholds (unchanged)

- `lexical_fixture_recall`: at least 9 of 10 in the top 30, `sufficient_alone: false`.
- `irrelevant_hits_top10`: informational.
- No threshold in `thresholds.yml` is edited.

## 8. GT-SCOPE: outside this protocol

D2 was ratified only as GT-SCOPE v2, a separately versioned document. Under v1 (`thresholds.yml`), GT-SCOPE has no numeric criterion and cannot gate. This protocol does not authorize E-SCOPE.

## 9. Decisions

| ID | Decision | Status |
|---|---|---|
| D1 | Keyword tokens, OR-combined, round-robin. Per-token results and token-level provenance are retained. | Ratified by the user, 2026-12-05 |
| D2 | GT-SCOPE numeric criterion | Ratified only as GT-SCOPE v2, a separate document. Not part of this protocol. |
| D3 | Under D1 the gate is a ranking test | Ratified |

## 10. Changes from v1.0

- Status changed from PROPOSED to APPROVED. D1 and D3 ratified. D2 moved out of this protocol.
- 2.4 adds the clean-fixture definition and allowlist. v1.0 said only "clean".
- 2.4 records `tmp/local_secret.txt` as size, mtime and inode only. There is no hash, because hashing reads the contents. Its origin is Rails' `generate_local_secret`.
- 3.1 defines normalization: case, punctuation and duplicates.
- 4.4 defines the tie-breaking and skip-not-substitute rule.
- 4.5 and 4.6 define short lists and denominators.
- 5.2 makes an incomplete query INCONCLUSIVE, not FAIL.
- 5.6 tightens path-only to a whole line. v1.0 accepted any line containing a path.
- 6.2 adds the shape rules, including the count-line requirement and the zero-result form.
- 6.3 defines retry: name-matched, failed steps only, one round.
- 6.4 adds the served-mode check.
- 6.6 defines stop precedence.

## 11. Known limitations

- The tool's `any` order is not documented as relevance-ranked, so "top 30" measures the tool's own order.
- The zero-result shape is not observed (6.2). If it differs, the run is INCONCLUSIVE.
- The footer and path-only grammar comes from the 47 recorded responses of 002 and 003. A new shape stops the run.
- Engine and pack files are outside the default scope, and the scope filter applies regardless.
- Symbol identity is not measured here.
- The fixture is small and hand-authored. Results do not generalise to production search.
- No change to mapping, scope, parsing or thresholds is permitted after the first call under this version.
