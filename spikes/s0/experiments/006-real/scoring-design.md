# E-REAL scoring design

**Status: DESIGN, for review. No scorer is implemented or run by this document.** The scorer is built after approval, from this design, and must pass the mutation tests in section 5 before it scores any run.

## 1. Inputs

| Input | Source | Check |
|---|---|---|
| Raw call records (one per planned call, plus the tier probe) | the probe, written to a git-ignored raw directory | Every record names a planned call, in order, with its planned arguments |
| Run status | the v2.2.1 runner | `calls_planned` = 78; `calls_made` = number of records; `stop` is null for a complete run |
| Call matrix | `call-matrix-real.json` | Its sha256 equals the frozen value |
| Ground truth | `real-ground-truth.json` (from the approved manifest) | Its source sha256 equals the manifest |
| Base oracle | `real-oracle-base.json` (from `oracle-real.mjs`) | Regenerates byte-identically on the base |
| Base checkout | the fresh clone at `6b5d0f7` | Clean, at the base SHA |

The scorer reads no response text except to parse it. Committed evidence holds structured fields only.

## 2. Stages

**Stage 1 — record validity.** The v2.2.1 consistency rule, extended to 78 calls: position, name, sequence and arguments must match the plan at every position. A problem is INCONCLUSIVE (`consistency_failed`).

**Stage 2 — response parsing.** The v2.2 grammar, which is the registered form set from E-SCOPE section 6: count header with `in <root>` and the `+` floor and scan note, entries `<path>:<line>: <source>`, empty result labelled by the root, and the refusal forms. No pagination hint is expected, because `limit: 200` returns the whole window. Any other line is unparsed, and the call is INCONCLUSIVE. A static banner or static stderr line stops the run before scoring.

**Identity (review).** The `# Search` header pattern equals the request pattern. The root label of a count header or an empty result equals the request root. `Path not found` is a text reply (isError false); `Path not allowed` is an error reply (isError true). A refusal is the whole reply and has no `# Search` header. A reply failing any of these is invalid, never a result.

**Stage 3 — call state.** Each call is `ok` or not. An ok call is `complete` (header without `+`) or `truncated` (header with `+`, scan note, and 200 rows). A refused or errored call is not ok. The state is compared with the oracle: a call the header calls complete while the oracle shows more than 200 visible lines is an oracle disagreement (INCONCLUSIVE).

**Stage 4 — candidate lists.** For each token, the list is the `app` window's unique paths in first-occurrence order, followed by the `lib` window's. Each path is checked:
- the path must start with the call's root (a `lib/` path in the `app` arm is a scope leak, INCONCLUSIVE);
- the path must pass the E-LEX in-scope rule (not a test path, not under the excluded prefixes);
- the path must exist at the base commit (phantom check, `git cat-file`). A phantom occupies a slot and is never a match.
Duplicates collapse to one entry and are counted.

**Stage 5 — query selection.** `roundRobin` from the frozen E-LEX module, over each query's token lists in distinct-token order, with 30 slots and skip-not-substitute. It returns `position`, `selected_by` and `token_rank`. Provenance is built from every token list, not only the top 30, with the root and the call's state attached to each record.

**Stage 6 — pair outcome.** One outcome per pair, by the first rule that applies. The rules are mutually exclusive by construction (`score-real.mjs`, `pairOutcome`):

| Order | Condition | Outcome |
|---|---|---|
| 1 | matches none of its query's tokens, and no list returned it | `no_matching_token` |
| 2 | a list returned it, but no matching token at base | `oracle_disagreement` (INCONCLUSIVE) |
| 3 | selected at position 10 or less | `found_top10` |
| 4 | selected at position 30 or less | `found_top30` |
| 5 | returned by a list, not selected | `retrieved_outside_top30` |
| 6 | not returned; some matching call is complete (its window must contain the file) | `oracle_disagreement` (INCONCLUSIVE), whatever its siblings did |
| 7 | not returned; no matching call complete, and a matching call is truncated, refused, missing or invalid | `unknown_incomplete` (counted once in I) |

Correction (review round C, S-4): rules 6 and 7 were previously ordered the other way, so a complete matching call that omitted the file, with a truncated sibling, was counted as unknown. A complete window contains every visible row, so that omission is a tool-versus-oracle disagreement and no sibling state can rescue it.

There is no `not_retrieved_complete` outcome.

**Stage 7 — aggregates and verdict.** Per query: found pairs, query coverage (at least one pair found in the top 30), incomplete pairs, role coverage (informational). Overall: `F`, `I`, recall at 10 and at 30, and the best-case bound `(F + I) / 31`. The verdict follows `thresholds-real-proposed.md` section 4.

## 3. Determinism and reproducibility

- Every stage is a pure function of its inputs. The only I/O is reading inputs and writing the output.
- The output includes the sha256 of every input, the scorer's own code hash, and the verdict. Running the scorer twice on the same inputs must give byte-identical output.
- The oracle is regenerated from the base commit and must match the frozen `real-oracle-base.json` byte-for-byte before scoring. A mismatch is INCONCLUSIVE.

## 4. Output

A JSON evidence file with: the verdict and its reason; the input hashes; the call table (name, arguments, state, counts, positions); the per-pair table (outcome, position, provenance count); per-query aggregates; the invariant results; the completeness counts. It contains no response text.

## 5. Mutation tests (required before any run)

Each mutation must produce the stated result, and the unmutated synthetic run must produce the stated positive control. The synthetic run is built from the oracle and the frozen ranking. It is for testing the scorer only and is never evidence.

| # | Mutation | Required result |
|---|---|---|
| M1 | Remove one entry from a call's response | INCONCLUSIVE (count or shape mismatch) |
| M2 | Duplicate one call record | INCONCLUSIVE (`consistency_failed`) |
| M3 | Remove one call record | INCONCLUSIVE (`consistency_failed`) |
| M4 | Swap the arguments of two calls | INCONCLUSIVE (argument mismatch at both positions) |
| M5 | Change a truncated call's header to report complete | INCONCLUSIVE (`oracle_disagreement`) |
| M6 | Insert a `lib/` path into the `app` arm response | INCONCLUSIVE (scope leak) |
| M7 | Insert a test path into a token list | INCONCLUSIVE (test path) |
| M8 | Insert a path that does not exist at base | the path is a phantom; it takes a slot and never matches |
| M9 | Move one target from position 11 to position 9 | `found_top10` count +1; recall@10 changes by exactly 1/31 |
| M10 | Remove one target from the top 30 | recall@30 drops by exactly 1/31; with 25 found the gate passes; with 24 it fails |
| M11 | Mark one matching call as refused or invalid | the pair becomes `unknown_incomplete`, never a miss; no invariant fails for a refusal |
| M12 | A static banner in one call | the run stops; INCONCLUSIVE with the stop reason |
| M13 | Header count that disagrees with its entries | INCONCLUSIVE (shape) |
| M14 | A visible oracle match missing from a complete reply | INCONCLUSIVE (`oracle_disagreement`) |
| M15 | An `isError` refusal for the `lib` arm | every pair that depends on `lib` only becomes `unknown_incomplete` |
| M16 | The same, with `app` refused instead | the `app`-dependent pairs become `unknown_incomplete` |
| M17 | A shared token (`broker` or `tax`) read for two queries: remove one query from `used_by`, or merge the two queries into one denominator | The shared call is read through each query's own list; the denominators stay 31 in total and each query's count is independent. A merged or lost association is INCONCLUSIVE |
| M18 | The scorer is given `real-prediction-base.json` as an expectation | The scorer rejects the input (INCONCLUSIVE, `prediction_used_as_expectation`). It never scores against a prediction |
| M19 | A response with an unexpected format (for example new header wording, or an unregistered line inside an otherwise valid response) | INCONCLUSIVE (fail closed). Never a verdict, and the line is never repaired |
| M20 | A refused `app` root in one call, with the `app` pairs otherwise found | Pairs found remain found. Pairs that depend only on the refused root become `unknown_incomplete`, never misses |
| PC | Positive control: a conforming synthetic run, built from the base oracle and the frozen ranking | reproduces the predicted recall of 25 / 31 and the predicted outcome counts |

The boundary test (M10) is the one that matters most: it checks that the gate flips exactly between 25 and 24 found pairs.

## 6. What the scorer does not do

- It does not adjudicate irrelevant candidates. They are reported.
- It does not add, remove or re-weight ground-truth entries.
- It does not infer scope from response labels (E-SCOPE section 3.1).
- It does not read response text for anything other than the registered grammar.

## 7. Cause classes for the report (protocol section 8.4)

Every pair that is not found is reported with one cause, mapped from its outcome and the state of its calls:

| Cause | Pair outcome | Meaning |
|---|---|---|
| ranking | `retrieved_outside_top30` | the file was returned by a token, but the round-robin merge did not select it in the top 30 |
| truncation | `unknown_incomplete`, where a call that could return the file was truncated | the file may lie beyond the 200-row window; it is not a miss |
| scope | `unknown_incomplete`, where a root for the file was refused, missing or invalid | the search of that root did not complete; it is not a miss |
| oracle | `oracle_disagreement` | the tool and the oracle disagree; the run is INCONCLUSIVE and the pair is not reported as a miss |
| retrieval failure (lexical) | `no_matching_token` | the file contains none of its query's tokens; the method cannot reach it by construction |

A pair's cause is never reported as absence of the capability. The report states the count of each cause next to the missed pairs.

## 8. Implemented tests (`test-real.mjs` 28, `test-real-review-c.mjs` 26, `test-real-e2e.mjs` 15; all passing)

- Positive control: a conforming run built from the base oracle's visible rows scores GO with 25 found pairs (the predicted count, checked in the test file only; the scorer never reads the prediction).
- M1 to M20: the mutations in section 5, each asserting its stated result.
- Review tests: query-coverage bound transitions (3/5 against 4/5); the precedence of `no_matching_token`, `oracle_disagreement` and `found_top10`; an invariant failure is INCONCLUSIVE whatever the counts; header pattern and root-label identity; refusal text with the wrong error flag; visibility guards (ignore rules and oversize files); an incomplete pair across several token calls counted once in I.

## 9. Review round C: additional mutations and the end-to-end test

Status: implemented and passing. The scorer is not frozen and no run has been scored.

**S-1 (the plan is derived, the matrix is checked).** `real-plan.mjs` derives the 78 calls from the ground truth. The matrix must equal that derivation call for call, in order, with exact arguments, `used_by`, `calls_by_query` and the pinned counts.

| # | Mutation of the matrix | Result |
|---|---|---|
| M21 | a call dropped | INCONCLUSIVE (`plan_matches_matrix`) |
| M22 | a call duplicated | INCONCLUSIVE (`plan_matches_matrix`) |
| M23 | two calls swapped | INCONCLUSIVE (`plan_matches_matrix`) |
| M24 | one argument changed (limit 100) | INCONCLUSIVE (`plan_matches_matrix`) |
| M25 | one root changed | INCONCLUSIVE (`plan_matches_matrix`) |
| M26 | `used_by` changed | INCONCLUSIVE (`query_token_association`, `plan_matches_matrix`) |
| M27 | a count pin changed | INCONCLUSIVE (`plan_matches_matrix`) |
| M28 | a ground-truth term changed, matrix unchanged (stale) | INCONCLUSIVE (`plan_matches_matrix`) |

**S-2 (invalid replies fail closed).** An ordinary reply with `isError` true parses as `invalid` (M29). A JSON-RPC error, a missing result, or an empty text reply each fail `no_transport_failure` or `replies_in_registered_format` (M30).

**S-3 (base identity is pinned).** `real-pins.mjs` pins the base SHA, the manifest hash, and the counts (31 pairs, 29 unique files, 5 queries, 39 tokens, 78 calls, 145 universe, cap 200).

| # | Mutation | Result |
|---|---|---|
| M31 | oracle from another commit | INCONCLUSIVE (`base_identity`) |
| M32 | matrix from another commit | INCONCLUSIVE (`base_identity`) |
| M33 | ground truth with another manifest hash | INCONCLUSIVE (`ground_truth_identity`) |
| M34 | ground truth with one expected pair removed | INCONCLUSIVE (`ground_truth_identity`) |
| M35 | oracle with another in-scope universe | INCONCLUSIVE (`base_identity`) |

**S-4 (pair states, on real base data).** No expected pair rests on truncation alone: all 31 pairs have a complete matching window that contains the file (test 'base data'). The cases are:

| # | Case | Result |
|---|---|---|
| M36 | both matching windows refused, neither returns the file | `unknown_incomplete`, cause `scope`, counted once in I; the bound is below 25, so NO_GO by the bound rule |
| M37 | one matching token returns the file, the other is refused | `found` (positive evidence wins) |
| M38 | a complete window omits the file, with a truncated sibling | `oracle_disagreement`, INCONCLUSIVE (rule order corrected above) |
| M39 | the truncated window omits the file, the siblings are refused | `unknown_incomplete`, cause `truncation` |

**End-to-end (`test-real-e2e.mjs`, 15 passing).** The real runner (`run-real.mjs`) drives a fake stdio server (`fake-real-server.mjs`) that answers from the base oracle's rows and contacts no upstream server. The raw directory is then scored by the CLI (`run-score-real.mjs`).

- Conforming run: the probe, then exactly the 78 planned calls in order, each with the planned arguments (checked on the server's request log); run status complete; raw directory scores GO at 25 of 31 (the prediction is compared in the test file only).
- Tampered raw directories, each INCONCLUSIVE: a missing record; a duplicated record; a changed argument (`record_consistency`); a record whose content disagrees with its file name (`boundary_check_failed`); a manifest that does not hash to its pin (`boundary_check_failed`).
- Server failure modes: a wrong response identity at call 10 (`replies_in_registered_format`); an ordinary reply with `isError` true at call 10; a transport error at call 20 (partial run, `run_completed_without_stop`); a static tier probe (zero search calls, `preflight_served`); a static banner at boot (zero tool calls).
- The live runner refuses to start without `--run`, and the refusal creates nothing.
