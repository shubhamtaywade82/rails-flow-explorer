# E-REAL scoring design

**Status: design, with the scorer and its gates built and tested locally (review round D). Nothing is frozen and nothing is executed.** Local validation is complete. Protocol approval, freeze approval and live-execution authorisation are separate decisions, and none is granted. The scorer must pass the mutation tests in sections 5 and 9, and the gate tests, before it scores any run.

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
| 3 | a list returned it from a token that does not match it | `oracle_disagreement` (INCONCLUSIVE) |
| 4 | a complete matching call did not return it (its window must contain it), whatever any sibling did | `oracle_disagreement` (INCONCLUSIVE) |
| 5 | selected at position 10 or less | `found_top10` |
| 6 | selected at position 30 or less | `found_top30` |
| 7 | returned by a list, not selected | `retrieved_outside_top30` |
| 8 | not returned; no matching call complete; a matching call is truncated, refused, missing, invalid or static | `unknown_incomplete` (counted once in I) |

Correction (review round D). Rules 3 and 4 used to come after the found and ranking outcomes, so a selected position or a retrieval from another token could hide a complete window that omitted the file. Rules 3 and 4 now run first. The code (`pairOutcome`) and the tests (`test-real-review-d.mjs`) follow that order.

Correction (review round C, S-4). Before round C, a complete matching call that omitted the file, next to a truncated sibling, was counted as `unknown_incomplete`. A complete window contains every visible row, so that omission is a tool-versus-oracle disagreement, and no sibling state can rescue it.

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

## 8. Implemented tests (`test-real.mjs` 28, `test-real-review-c.mjs` 26, `test-real-review-d.mjs` 17, `test-real-e2e.mjs` 18; all passing; every suite is listed in `approval-register.md` §K)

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

**End-to-end (`test-real-e2e.mjs`, 18 passing).** The plan is driven through the test transport (`real-test-seam.mjs`) against a fake stdio server (`fake-real-server.mjs`) that answers from the base oracle's rows and contacts no upstream server. The raw directory is then scored by `scoreRawDir` (`run-score-real.mjs`), with the in-memory test authority supplied by the test seam. The suite also checks the production scorer's refusals, with no fake run needed.

- Conforming run: the probe, then exactly the 78 planned calls in order, each with the planned arguments (checked on the server's request log); run status complete; raw directory scores GO at 25 of 31 (the prediction is compared in the test file only).
- Tampered raw directories, each INCONCLUSIVE: a missing record; a duplicated record; a changed argument (`record_consistency`); a record whose content disagrees with its file name (`boundary_check_failed`); a manifest that does not hash to its pin (`boundary_check_failed`).
- Server failure modes: a wrong response identity at call 10 (`replies_in_registered_format`); an ordinary reply with `isError` true at call 10; a transport error at call 20 (partial run, `run_completed_without_stop`); a static tier probe (zero search calls, `preflight_served`); a static banner at boot (zero tool calls).
- The live entry point refuses without `--run`, `--run-id`, `--raw` and `--ledger`, and each refusal creates nothing (`test-real-live.mjs`). No test invokes it.

## 10. Review round D: precedence, gates and the execution gate

Status: implemented and tested locally. Not frozen. Not executed.

- **Precedence (`pairOutcome`).** Rules 3 and 4 of the stage-6 table run before every found and ranking outcome. Tests: `test-real-review-d.mjs`, including the base pair `registry.rb`, where the adapter window omits the file and the exchange window returns it. That pair is INCONCLUSIVE, not found.
- **Candidate-stage invariants.** `no_out_of_scope_candidates` (zero) and `no_duplicate_path_after_collapse` (each path at most once in each token list and in each selected list). Duplicate rows are collapsed deterministically by path and counted separately as `duplicate_rows_collapsed`: on the conforming run, 2,910 rows that are repeated matching lines of one file, not 2,910 duplicate candidates. A duplicate path that survives collapse makes the result INCONCLUSIVE. `candidateInvariants` is exported, and `test-real-review-d.mjs` feeds it constructed candidates. The out-of-scope guard is defence in depth. The root check does not exclude such rows: a `.rb` path under a root prefix passes it. `inScope` cannot reject a root-prefixed `.rb` path either. Test paths are excluded earlier by the scorer's `TEST_PATH` rule, so no ordinary upstream reply reaches the guard.
- **Structural note.** The out-of-scope count is shadowed by the scope-leak and test-path checks. Every visible `.rb` under `app/` or `lib/` passes the in-scope rule unless it is a test path, and a test path is counted first. The invariant is enforced, but no reply can trigger it on its own.
- **Ground-truth identity.** The derived file is pinned by canonical content (`GROUND_TRUTH_CANONICAL_SHA256`) and by bytes (`GROUND_TRUTH_FILE_SHA256`). A swapped expected file keeps every count and fails the content pin. A pair the oracle lacks is an identity failure (`oracle_covers_ground_truth`), not an exception.
- **Identity before any claim or server start.** `executeLive` checks the arguments and paths, then identity (matrix, ground truth, oracle and plan), then the authorisation, then the network-free local checks, then the single-use claim. Only after the claim does the run directory exist, and only then does a server start. Each refusal before the claim leaves zero server starts, zero calls and no run directory. The order is asserted by `test-real-live.mjs`.
- **Execution gate (`real-gate.mjs`).** A live run and a scoring need all of: an approved freeze record (`freeze-real.json`) whose `covered_digest` is the hash of its covered artifacts, with an approval bound to that digest; every covered artifact still matching its recorded hash; every required artifact covered; the ground truth regenerating byte for byte from the manifest; and the oracle regenerating byte for byte from the base checkout. `--run` alone never authorises execution. The production wrappers take no key and verify against the pinned key. The live CLI exits 3 on bad arguments, 4 on an authorisation, identity or preflight refusal, and 2 when a started run stops before it completes.
- **Approval is a human act.** Each state change is a signature by a pinned key that this environment does not hold. The gate verifies the signature, not the person. An editable JSON field, the approval register and a bare hash are not proof of authorisation. `sign-approval-real.mjs` runs on the owner's machine with a key the owner controls.
- **Scoring authority (M2).** `scoreRawDir` is the scoring entry point that the production CLI and library use. `real-score-core.mjs` still exports a function that takes a key, for the test seam; JavaScript cannot stop a direct import of it, so keeping production away from it is a code-review control, and no production module imports it with a key. `scoreRawDir` loads the artefacts from their covered paths, checks their pins and identity, and verifies the freeze at FROZEN against the pinned key. It takes no caller-supplied key, boundary, matrix, oracle or ground truth. Anything short of an authorised FROZEN record, or any boundary failure, gives INCONCLUSIVE with `trusted: false`. The `status` is `NOT_AUTHORISED` (no authorisation), `BOUNDARY_FAILED` (authorised, but a check failed) or `AUTHORISED_FOR_SCORING`. The numbers in that case are untrusted diagnostics.
- **Trust rule (round F.1).** `evaluateRawDir` (`real-score-core.mjs`) sets `trusted: true` only when the verifying key is the pinned key and every check passes. Any other key adds an authorization problem, so the result is `NOT_AUTHORISED` and `trusted: false`, and its diagnostic verdict (`diagnostics.verdict`) is labelled untrusted. The production scorer (`scoreRawDir`) takes a raw directory and a freeze path only, and it passes the pinned key. The test seam passes a test key, and its output is diagnostic only. Architectural limit: JavaScript cannot stop a call that passes a test key, and that call is always untrusted.
- **Tests (round F counts; `approval-register.md` §K lists all suites).** `test-real-approval.mjs` (34): signatures bound to every signed field, the pinned-key refusal, transitions that skip, repeat or reorder a state, replayed and unbound approvals, and the signer's refusals. `test-real-approval-order.mjs` (8): the canonical stage order, every reordering, missing, duplicated and extra stages, and the sites that verify them (the signer and the gate). `test-real-gate.mjs` (36): coverage, the byte binding of the evidence artefacts, the candidate's recorded digest and hashes, state checks, the production wrappers refusing a fully authorised record, and regeneration. `test-real-review-d.mjs` (17): precedence, the candidate-stage boundary, ground-truth identity, and identity and authorisation refusals. `test-real-e2e.mjs` (18): the fake-server run through the test seam, and the scorer's authority checks. `test-real-ledger.mjs` (23): single use, the lock, durable writes and concurrent claims. `test-real-ledger-hardening.mjs` (32): hostile and malformed input to `consumeAuthorization` (refused before any file, with no token), reordered chains, and the clock of `acquireLock`. `test-real-ledger-recovery.mjs` (16): interrupted claims in child processes, lock ownership, stale locks and token pinning. `test-real-integrity.mjs` (15): oracle raw bytes, malformed signatures, the lazy test key and the signer's chain checks. `test-real-preflight.mjs` (4): the local preflight record. `test-real-live.mjs` (34): arguments, paths, identity, the server gate, the environment allowlist, and the static order of `executeLive`. `test-real-canon.mjs` (15): the canonical domain and the pins. No suite invokes the live entry point.
