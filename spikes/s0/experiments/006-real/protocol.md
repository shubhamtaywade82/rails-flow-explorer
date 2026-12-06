# E-REAL protocol: capability discovery on the real ExpensePro base

**Status: REVISION 3. Scorer built and tested locally (28 tests). NOT FROZEN. NOT EXECUTED.** The base preflight is performed under its authorisation (served, one tier probe, no search call). Upstream search calls are not authorised. Revision 2 applies the review decisions on A-2, A-3 and A-9 and the three review concerns (sections 8, 7 and 9, and section 5.3). Upstream search calls are not authorised. The approval register is `approval-register.md`. Execution requires the final review, a freeze with hashes, and an explicit approval of that freeze. The companion documents are `ground-truth-real-spec.md`, `thresholds-real-proposed.md`, `scoring-design.md`, `call-matrix-real.md` and `planning-prediction-real.md`.

## 1. Objective and claims

**Objective.** Establish whether RFE's candidate discovery, which is lexical retrieval through `rails_search_code` over the implementation roots, can find the existing implementations of five real ExpensePro capabilities. The experiment measures capability discovery, not filename lookup. A capability is discovered when the implementations that realise it are retrieved, and the completeness of each search is reported with the result.

**What a passing run would establish**, on the base commit, under the conditions in section 2:
- for each of REAL-01..05, at least one documented implementation is in the top 30 of that query's candidate list (approved `real_query_coverage`);
- Recall@30, defined in section 8.2, meets the approved `real_implementation_recall` threshold of 0.80;
- every search that the result relies on is reported as complete or as truncated, and no incomplete search is read as absence.

**What it does not establish.** Whole-root completeness. Semantic discovery, which is the subject of E-SEM. Qualified-symbol identity, which remains NO-GO. Fallback-engine parity. Correctness for any capability outside REAL-01..05. Readiness of RFE's production discovery, the `REUSE`/`EXTEND`/`COMPOSE`/`ADAPT`/`NEW` gate, or CAP-001.

## 2. Environment and base-readiness checks

| Item | Requirement | Status |
|---|---|---|
| Base commit | exact SHA `6b5d0f762170e61644106ac940ed68b496eb6e68` | Verified (exists in the local repository; the separate checkout is at this SHA) |
| Separate checkout | a clone that is not the fixture and not the local working tree, detached at the base SHA | Done: `/home/user/checkouts/expense_pro-6b5d0f7`, clean. The source repository is unchanged |
| Fixture | not used. It is base plus 19 planted files under `app/` and `lib/` (178 lines) | Untouched |
| Runtime | Ruby 3.4.9 (`.ruby-version`); Bundler 2.6.9 (`Gemfile.lock` `BUNDLED WITH`) | Ruby 3.4.9 and Bundler 2.6.9 active in the checkout |
| Gemfile and lockfile | unmodified; identical to the base tree | Verified: the checkout's `Gemfile` and `Gemfile.lock` sha256 equal the base tree's |
| Dependency bundle | verified against the base lock | `bundle check` passes in the checkout with `BUNDLE_FROZEN=true`. The bundle is the one verified for the fixture, which has the identical lock |
| Application boot | the base boots, with no static-tier line | **Evidence captured** under the authorised preflight: served in 3.4 s, one tier probe, no search call (`base-preflight-summary.json`). Boot created ignored `log/` and `tmp/` files, including the development secret `tmp/local_secret.txt`, whose contents were never read. Awaiting review (A-7) |
| Served-tier confirmation | the tier probe reports served, under the v2.2.1 rules | **Evidence captured**: `tier_probe.tier` = served, first line `# Runtime Info`, no static stderr after the probe. Awaiting review |
| Engine | ripgrep 14.1.0 on PATH | Same as E-SCOPE run 2 |
| Gem | rails-ai-context 5.39.1, sha256 `b758b670cb1736fab85b3b2c7b703a3c88aed8410c6293ec566953271dccf7f7` | Same as E-SCOPE run 2 |
| Local working tree | `/home/user/expense_pro` is at `7529de0`, the planted fixture commit. Its working tree must never be used for E-REAL | Rule |

## 3. Ground truth

3.1 **Preserved.** REAL-01..05 are read from `spikes/s0/ground-truth/expected-results.yml` (`real_application_queries`, approved in review with amendments applied) by `extract-real-ground-truth.mjs`. The extraction checks five queries, 31 pairs, 29 unique files and the per-query counts 9, 7, 3, 4, 8, and records the manifest's sha256. Nothing in the manifest is rewritten, reordered or re-scored.

3.2 **Denominator and pairs.** 31 (query, file) pairs. A file that appears under two queries gives two pairs: `app/models/broker_credential.rb` (REAL-01 and REAL-03) and `app/services/ai/tools/tax_handler.rb` (REAL-04 and REAL-05). Each pair is scored under its own query. A file retrieved for one query is not a hit for the other.

3.3 **Documented implementation.** The expected list. A file outside that list is an irrelevant candidate, reported as such, and never adjudicated after the run.

3.4 **Test files never count.** Tests are excluded by the tool (`exclude_tests: true`) and by the E-LEX scope rule.

## 4. Search scope

4.1 **Implementation search**: `app/**/*.rb` and `lib/**/*.rb`, as approved in the manifest (`measurement_scope.implementation_search`).

4.2 **Exclusions**, preserved from E-LEX section 4.2: `.claude/`, `.agents/`, `.opencode/`, `docs/`, `frontend/`, `itr_service/`, and test paths. The tool's own `excluded_paths` and test-directory exclusions also apply.

4.3 **Independent root arms.** Each call names one root: `path: "app"` or `path: "lib"`, as two independent arms. A path-less whole-root call is not used. E-SCOPE run 2 established that a whole-root call returns only the first 200 matches in path order, which for a common token lies entirely under `app/`. Each arm's completeness is reported separately.

4.4 **Scope is decided by the request.** As established in E-SCOPE section 3.1, the request's `path` argument decides the scope. A response label is checked against the request and never used to infer scope.

## 5. Query matrix

5.1 **Terms** are verbatim from the manifest.

5.2 **Tokens** follow E-LEX D1, unchanged. Lowercase the term. Each maximal run of `[a-z0-9]` is a token. Distinct tokens are kept in first-appearance order: 6, 9, 9, 8 and 9 tokens for REAL-01..05 (41 token slots, 39 distinct tokens).

5.3 **Calls and query association.** One call per distinct (token, root): 39 tokens × 2 roots = **78 search calls**. Each call records `used_by`, the list of every query whose token list contains its token. Four calls are shared: `broker` (REAL-01 and REAL-03) and `tax` (REAL-02 and REAL-04), each in `app` and `lib`. A shared call is made once. Its rows are read through each query's own token list, so each query's candidate list, ranking and recall denominator are computed independently. A shared call never merges two queries' denominators. The full matrix is in `call-matrix-real.md`, and the per-query call lists are in `call-matrix-real.json` (`calls_by_query`).

5.4 **Parameters**, identical for all 78 calls: `pattern` = the E-LEX caseless character-class pattern of the token; `path` = the root; `file_type: "rb"`; `match_type: "any"`; `exact_match: false`; `exclude_tests: true`; `group_by_file: false`; `context_lines: 0`; `limit: 200`. `limit: 200` returns the whole scanned window of one call. `offset` is not used.

5.5 **Ordering.** Fixed: `RA-001` to `RA-078`, in the order of first appearance across REAL-01..05, with `app` before `lib`. No adaptive ordering, no retries, no argument changes, no query changes.

5.6 **Known token behaviour, recorded before any run.** Under the base oracle, eight tokens return more than 200 matching lines in `app/`: `broker`, `trade`, `tax`, `ais`, `current`, `user`, `service` and `ai`. No token truncates in `lib/`. Substring matching is retained as in E-LEX. Whole-word matching would be a new mapping decision and is not made here.

## 6. Candidate construction

6.1 **Per-token list.** Each call returns a window of at most 200 rows in the tool's order (path, then line). A token's list is its `app` window's unique paths in first-occurrence order, followed by its `lib` window's unique paths. Paths outside scope are excluded and counted.

6.2 **Per-query ranking.** Round-robin over the query's token lists in its distinct-token order. At rank r each token contributes its rank-r path, unless that path is already selected, in which case the slot is skipped and not substituted. Stop at 30 selected or when all lists are exhausted. This is the ratified D1 procedure. D3 is read as: the gate is a ranking test.

6.3 **Provenance.** Every selected candidate records: query, token, token rank in its own list, root, selected position and `selected_by`. Every pair records every retrieval across its query's complete token lists, with token, token rank, root, line, and the truncation state of the call that produced it. Provenance is kept for every candidate, selected or not.

6.4 **Irrelevant candidates.** Selected paths not expected for their query, counted in the top 10 and the top 30. Reported only.

6.5 **Truncation is measured separately.** Per call: `complete` or `truncated` (header `N+`, scan note). Per query: the number of matching calls truncated. Truncation is never folded into a retrieval-quality figure.

## 7. Completeness and pair outcomes (mandatory safeguards, A-9)

7.1 **A call is ok** when it has a result, no `isError`, no static-tier marker, and a header of the registered form. Any other call is not ok.

7.2 **Explicit classification.** Every call is classified as `complete`, `truncated`, `refused`, `missing` or `invalid`. A truncated response is marked as truncated in its record, and is never scored as complete. An incomplete search cannot silently count as complete.

7.3 **Pair outcomes.** One outcome per pair. The first rule that applies decides, in this order:
- `no_matching_token`: the file matches none of its query's tokens at base, and no token list returned it.
- `oracle_disagreement`: a token list returned the file while the oracle finds no matching token; or every matching call is complete, the oracle shows the file, and no list returned it. The run is INCONCLUSIVE. The pair is not a miss.
- `found_top10`, `found_top30`: selected in the top 10 or the top 30. Positive evidence wins over any incomplete call.
- `retrieved_outside_top30`: returned by a token list, not selected. A ranking outcome.
- `unknown_incomplete`: not returned by any list, and at least one call that could return the file is truncated, refused, missing or invalid. It counts once in I. It is never a confirmed miss.

There is no `not_retrieved_complete` outcome. A file the oracle shows as visible in complete calls, but the tool does not return, is an oracle disagreement, not a lexical miss.

7.4 **Oracle guard.** A complete call whose reply differs from the oracle window, or whose truncation state differs from the oracle, is an oracle disagreement and makes the run INCONCLUSIVE. The window is compared by a sha256 of its rows, recorded in the oracle.

7.5 **Scope and refusals.** A missing or refused root (for example a refused `path`) makes every pair that depends on it `unknown_incomplete`. It is never read as zero matches.

7.6 **Fail closed.** The scorer rejects any unexpected response format, any unregistered line, and any record that does not match the plan. Each of these is INCONCLUSIVE, never a verdict.

7.7 **Whole-root completeness is not claimed.** The per-root arms are complete or truncated individually. No result says that the application as a whole has been searched completely.

## 8. Acceptance criteria

8.1 **Approved, reproduced from `ground-truth/thresholds.yml` (RFE-CAP-S0-v1, APPROVED):**
- `real_query_coverage`: at least 4 of 5 queries have at least one documented implementation in their top 30.
- `real_implementation_recall`: at least 0.80 over the 31 expected pairs, base commit only.

8.2 **Recall@30 (A-2, approved with this amendment).**

Recall@30 = (number of expected query-file pairs retrieved within the top 30) ÷ (total expected query-file pairs = 31)

Rules:
- Ranking is evaluated independently for each query.
- A file retrieved for two different queries counts as two query-file pairs.
- Duplicate occurrences of a file within one query count only once.
- Candidate position is determined after the frozen round-robin merge (6.2).
- A candidate outside the top 30 does not count toward Recall@30.
- The denominator stays at 31. It is never changed, and no tolerance is added.

8.3 **Threshold and minimum passing count (A-3, retained).** The 0.80 threshold is retained. It is not lowered, and it is not changed after results are seen. The minimum passing count is 25 of 31, because 0.80 × 31 = 24.8 and the count must reach 24.8. 25 of 31 (0.8065) passes, 24 of 31 (0.7742) fails, and 26 of 31 (0.8387) passes. The pre-run prediction (`planning-prediction-real.md`) is exactly 25 of 31, so it sits at the minimum with zero headroom: losing one pair fails. The prediction is planning evidence, never an oracle expectation (section 9.2).

8.4 **Required content of the final report (A-3).** The report states:
- the exact recall numerator and denominator, as integers;
- Recall@30 per query;
- the expected pairs that were not found, one by one;
- for each missed pair, its cause: **ranking** (`retrieved_outside_top30`), **truncation** (`unknown_incomplete` where a call was truncated), **scope** (`unknown_incomplete` where a root was refused or missing), or **retrieval failure** (`no_matching_token`, the lexical case; oracle disagreements are never reported as misses);
- the observed result against the threshold, as a difference in pairs from the minimum passing count of 25 (for example "25 of 31; minimum passing 25 of 31; margin 0 pairs"; "26 of 31; margin 1 pair").

8.5 **Recall at 10.** Reported as informational. It is not a gate (section 4 of `thresholds-real-proposed.md`).

8.6 **Proposed additions.** Only the validity safeguards in section 7 are in effect. Every new numerical recall threshold, ranking threshold or quality metric that could change a GO or NO_GO requires separate approval and freezing before execution (A-9).

## 9. Scoring and the separation of prediction from acceptance

9.1 **Scoring.** Specified in `scoring-design.md`. A pure, deterministic scorer over the raw records, the call matrix, the frozen ground truth and the base oracle. Checked against mutation tests before any run.

9.2 **Prediction isolation (review concern 2).** `real-prediction-base.json` and `planning-prediction-real.md` are planning evidence. They are never an input to the scorer, never a ground-truth entry, and never an expected value. The actual upstream result is scored against the frozen ground truth and this protocol, not against the predicted ranking. A mutation test checks that the scorer rejects a prediction file used as an expectation (scoring design, M18).

## 10. Execution procedure (for later approval; not run)

1. **Final review.** The approval register is closed, and the matrix and this protocol are reviewed.
2. **Freeze and authorisation.** `make-freeze-real.mjs` writes a candidate over every required artifact, hashed from disk, with status `CANDIDATE_NOT_APPROVED` and no approvals. Each later state is a signed transition by the human owner of the signing key, made with `sign-approval-real.mjs` outside this environment: `APPROVED_FOR_FREEZE`, then `FROZEN`, then `AUTHORIZED_FOR_EXECUTION`. No state can be skipped. The approvals must be exactly the signed stages reached, in that order, each once. A missing, repeated, reordered or extra approval refuses the whole chain, and a refused chain yields no authorization (`chainProblems`, `real-gate.mjs`). Each signature covers the stage, the covered digest, the approver and the reference, and verifies against the key pinned in `real-pins.mjs`. That key is null in this revision, so nothing verifies and nothing can be authorised. The gate (`real-gate.mjs`) requires `AUTHORIZED_FOR_EXECUTION` for a live run, bound to one run identifier, and `FROZEN` for scoring. `--run` alone never authorises execution. The execution authorisation is single use: the live path consumes it in the ledger before the server starts, and a second use is refused (`approval-register.md` §I). No freeze exists in this revision, and none is authorised.
3. **Preflight, zero search calls.**
   - separate checkout at `6b5d0f7`, clean, `Gemfile` and `Gemfile.lock` unchanged;
   - Ruby 3.4.9, Bundler 2.6.9, `bundle check`;
   - application boot and served-tier confirmation under the v2.2.1 runner rules (this is the step that needs authorisation);
   - rails-ai-context and ripgrep identity;
   - the call matrix, the ground truth and the oracle regenerate byte-identically.
   Any failure is a stop, with zero search calls.
4. **Run once.** One server process. The tier probe first (a non-search call, recorded separately). Then the 78 calls in matrix order, with no retries and no argument changes. Stop at the first static response, static stderr line or transport error (v2.2.1 stop rules).
5. **Evidence.** Raw records stay in a git-ignored directory. The committed capture holds structured fields only: call names, arguments, call states, counts, positions, pair outcomes, cause classes and hashes. No response text.
6. **Consistency.** The v2.2.1 consistency rule, extended to 78 calls: every planned call is present once, in order, with its planned arguments. A disagreeing status is INCONCLUSIVE.
7. **Post-run.** The checkout is still clean at the base SHA, and the fixture is unchanged.

**Live path (`real-live.mjs`, `executeLive`).** The order is fixed. Each step's result is validated before the next step runs, and a refusal, a malformed result or an exception stops the run at that step (`real-boundary.mjs`). Each step refuses before the next one runs: (1) parse the arguments: `--run`, `--run-id` (matching the run-identifier pattern), `--raw` (absolute, new, under `captures/raw`) and `--ledger` (absolute, outside the repository); (2) identity: the three artefacts are loaded from their covered paths and checked against their pins and the derivation; (3) authorisation: the freeze record, its approval chain verified with the pinned key, the run binding, and the byte-level regeneration of the oracle; (4) local checks, which are network-free and run with the allowlisted environment; (5) the single-use claim, which is verified, appended to the ledger and fsynced, and whose lock is released, before any server exists, and whose token is issued only then; (6) the run directory, then the only process start, which refuses any token that is not a claim verified against the pinned key; (7) the planned calls, with the server stopped in every case. A failure at step 5 or later leaves the authorisation consumed. Nothing restores it.

**Single use.** Each `AUTHORIZED_FOR_EXECUTION` is bound to one run identifier and consumed once. The ledger, its lock and its durable-write rules are in `approval-register.md` §I. A second run with the same identifier, or with the same authorisation, is refused.

**Server environment.** The server receives only the variables in `real-environment.mjs`. `HOME`, `LANG`, `LC_ALL` and `TMPDIR` are inherited when set in the parent. `PATH` (the pinned Ruby 3.4.9 bin directory first, then the parent `PATH`), `BUNDLE_PATH`, `BUNDLE_FROZEN=true` and `RAILS_AI_CONTEXT_BOOT_TIMEOUT` are set explicitly. `GEM_HOME`, `GEM_PATH`, `RBENV_*` and every credential variable are not forwarded. The local commands need none of `GEM_HOME`, `GEM_PATH` or `RBENV_*`, because the default gem paths already contain the installed gem. Whether a served boot needs them is not established. The full inventory, with the evidence for each name, and the list of what is not verifiable without an authorised live preflight, is in `approval-register.md` §L. Any addition to the allowlist is a reviewed change, and none has been made.

**Local checks.** `localChecks` runs local commands only: `git` (read-only), `ruby -v`, `bundle -v`, `bundle check`, `gem list --local`, `rg --version` and `git grep`. It runs no `gem fetch`, no `bundle install` and no server. `networkChecks`, which verifies the gem archive hash with `gem fetch`, is separate. The live path never calls it, and it needs a separately authorised network preflight.

**Harness readiness.** The v2.2.1 wrapper has been checked end to end locally, with a fake server and no upstream call (`e2e-cli-check-v221.mjs`: clean run GO, missing request and duplicate-plus-missing both INCONCLUSIVE). The E-REAL plan is checked against a fake stdio server only, through the test seam (`real-test-seam.mjs`), never through `executeLive` (`test-real-e2e.mjs`, 18 tests, no upstream call). Its live check is part of the preflight in step 3, and it cannot run until the execution gate passes.

## 11. Approval record

The decisions and their status are in `approval-register.md`. Approved as recorded there: A-1, A-2 (with amendment), A-3 (with conditions), A-5, A-6, A-9 (safeguards and the bounded verdict), and the 78-call plan (A-4, parity met for 78 of 78 calls). A-7 and A-8 were accepted in the review of f96d6c9 (base preflight accepted; `base-preflight-summary.json`). Live execution is not granted. Freeze authorisation is not granted. Nothing is frozen and nothing is executed.

## 12. Not claimed, and out of scope

- No claim about whole-root completeness, semantic discovery, qualified symbols, fallback-engine parity, production RFE behaviour, or any capability other than REAL-01..05.
- No test-association, trace or runtime-behaviour evidence (E-TRACE and E-PERF).
- No secret-handling evidence (E-SEC), and no probe of sensitive paths. Source lines can appear in responses, so raw responses stay local.
- No edits to ExpensePro, no change to E-SCOPE freezes or captures, and no CAP-001 work.

## 13. Files in this stage

| File | Role |
|---|---|
| `protocol.md` | this document (revision 3, round F, not frozen) |
| `approval-register.md` | non-authoritative register: decisions, open items, trust root (§G), state model (§H), single-use assumptions (§I), round F findings (§J), test totals (§K). Excluded from coverage |
| `ground-truth-real-spec.md` | the ground truth as derived, the per-pair table from the oracle, and the role proposal |
| `thresholds-real-proposed.md` | approved criteria reproduced, and proposed additions with their approval status |
| `scoring-design.md` | scorer design, outcome rules, cause classes, mutation tests |
| `call-matrix-real.md`, `call-matrix-real.json` | the 78-call matrix, with `used_by`. The JSON is generated by `make-call-matrix-real.mjs` and regenerates byte for byte. The Markdown is a readable rendering of the JSON, checked row by row against the JSON and the base oracle. No script in the repository writes the Markdown (approval-register §Q) |
| `extract-real-ground-truth.mjs`, `real-ground-truth.json` | derived ground truth, with the source hash and count checks |
| `make-call-matrix-real.mjs` | the matrix generator |
| `real-lib.mjs`, `oracle-real.mjs`, `real-oracle-base.json` | the base oracle, read with git only |
| `predict-real.mjs`, `real-prediction-base.json`, `planning-prediction-real.md` | the pre-run prediction, labelled as planning evidence, never an expectation |
| `real-plan.mjs`, `real-pins.mjs`, `real-grammar.mjs`, `real-lib.mjs` | plan derivation and identity checks; pins, including canonical content pins; the response grammar; the shared reader |
| `score-real.mjs` | the scorer (pure): outcomes, invariants and the bounded verdict |
| `real-stdio.mjs`, `real-execution.mjs` | the stdio transport and the plan execution, shared by the live path and the test seam |
| `real-live.mjs`, `run-real.mjs` | `executeLive`, the only live entry point (the sole process start is `startLiveServer`, which refuses any token the claim did not issue); the live CLI is a thin wrapper that refuses without `--run`, `--run-id`, `--raw` and `--ledger` |
| `real-boundary.mjs` | the live path's boundary results: each step's result is validated, and a malformed or throwing result refuses at that step |
| `real-ledger-lock.mjs` | the ledger lock: the owner record, the release, the operator-only stale-lock clearing; a lock is never removed automatically |
| `real-base.mjs`, `real-environment.mjs`, `real-local-checks.mjs`, `real-ledger.mjs` | pinned runtime identity; the server environment allowlist; network-free local checks (the network check is separate and never called by the live path); the single-use consumption ledger |
| `real-score-core.mjs` | the scoring core: loads and pins the artefacts, checks the freeze at FROZEN, and marks any boundary failure as untrusted |
| `real-gate.mjs`, `make-freeze-real.mjs`, `freeze-candidate-real.json` | the execution gate; the candidate freeze record, which is not an approval. `freeze-real.json` does not exist |
| `run-score-real.mjs` | the raw-directory scorer: `scoreRawDir` is the production entry point; it requires FROZEN against the pinned key, and any boundary failure makes the verdict INCONCLUSIVE |
| `rg-parity-real.mjs`, `rg-parity-base-effective-ignore.json` | effective-ignore parity on the base checkout (schema v2, the current producer) |
| `rg-parity-base-post-boot.json` | a historical v1 execution-evidence record, kept unchanged. The current producer emits v2 and cannot reproduce this file. A v1 producer with the same output fields is in commit `47ee985`, but no run record ties this file to a particular execution. Its presence in coverage establishes integrity against later modification, not authenticity of its original execution, and its original provenance is incomplete (approval-register §Q). It must not be represented as independently authenticated evidence |
| `real-canon.mjs`, `real-approval.mjs`, `sign-approval-real.mjs` | strict canonical serialisation; the signed approvals and the state transitions; the signing tool for the owner of the key (it verifies the full chain before it signs, and refuses while the pin is null) |
| `preflight-real-base.mjs` | the local-only base preflight (`preflightLocal`); it starts no server and makes no network request |
| `test-real.mjs`, `test-real-review-c.mjs`, `test-real-review-d.mjs`, `test-real-canon.mjs`, `test-real-approval.mjs`, `test-real-approval-order.mjs`, `test-real-ledger.mjs`, `test-real-live.mjs`, `test-real-gate.mjs`, `test-real-e2e.mjs`, `test-real-ledger-recovery.mjs`, `test-real-boundary.mjs`, `test-real-integrity.mjs`, `test-real-preflight.mjs`, `test-real-ledger-hardening.mjs` | tests: the scorer, review rounds C and D, canonical domain and pins, signatures and transitions, the ledger, the live entry point's static and refusal checks, the gate, and the fake-server end-to-end run. None invokes the live entry point |
| `real-fixtures.mjs`, `real-test-seam.mjs`, `fake-real-server.mjs` | test-only: in-memory test authority (never pinned, never persisted); the test transport, which refuses the real command; the fake stdio server. No production module imports them |
