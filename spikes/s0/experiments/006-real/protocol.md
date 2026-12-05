# E-REAL protocol: capability discovery on the real ExpensePro base

**Status: DRAFT_NOT_APPROVED. Review only.** This document defines the experiment. It does not run it. It makes no upstream search call, changes no ExpensePro file, and does not touch the E-SCOPE freezes or captures. Execution requires the approval checkpoint in section 11, and the freeze in section 10. The companion documents are `ground-truth-real-spec.md`, `thresholds-real-proposed.md` and `scoring-design.md`.

## 1. Objective and claims

**Objective.** Establish whether RFE's candidate discovery, which is lexical retrieval through `rails_search_code` over the implementation roots, can find the existing implementations of five real ExpensePro capabilities. The experiment measures capability discovery, not filename lookup. A capability is discovered when the implementations that realise it are retrieved, and the completeness of each search is reported with the result.

**What a passing run would establish**, on the base commit, under the conditions in section 2:
- for each of REAL-01..05, at least one documented implementation is in the top 30 of that query's candidate list (approved `real_query_coverage`);
- the share of the 31 expected (query, file) pairs found in the top 30 meets the approved `real_implementation_recall` threshold;
- every search that the result relies on is reported as complete or as truncated, and no incomplete search is read as absence.

**What it does not establish.** Whole-root completeness. Semantic discovery, which is the subject of E-SEM. Qualified-symbol identity, which remains NO-GO. Fallback-engine parity. Correctness for any capability outside REAL-01..05. Readiness of RFE's production discovery, the `REUSE`/`EXTEND`/`COMPOSE`/`ADAPT`/`NEW` gate, or CAP-001.

## 2. Environment

| Item | Value | Status |
|---|---|---|
| Base commit | `6b5d0f762170e61644106ac940ed68b496eb6e68` | Verified: exists in the local ExpensePro repository (`git cat-file -t` = commit) |
| Not used | fixture branch `7529de0` | It is base plus 19 planted files in `app/` and `lib/` (178 lines). E-REAL must never search it |
| Base in-scope universe | 145 `.rb` files under `app/` and `lib/`, after the E-LEX scope rule | Verified by `oracle-real.mjs` |
| Runtime pins | `.ruby-version` 3.4.9; `Gemfile.lock` `BUNDLED WITH` 2.6.9 | Verified from the base tree |
| Bundle | The base `Gemfile.lock` installed with Bundler 2.6.9 at an isolated path outside the checkout, `BUNDLE_FROZEN=true` | **Not yet installed or verified for the base.** This is a blocking preflight item |
| Served tier | The base must boot in served mode under the v2.2.1 runner rules: a served tier-probe result, and no static-tier line | **Not yet verified for the base.** Blocking |
| Engine | ripgrep 14.1.0 on PATH | Same as E-SCOPE run 2 |
| Gem | rails-ai-context 5.39.1, sha256 `b758b670cb1736fab85b3b2c7b703a3c88aed8410c6293ec566953271dccf7f7` | Same as E-SCOPE run 2 |

**Checkout rule.** Create the checkout as a fresh clone of the local repository, with `git clone --no-checkout`, then detach at the base commit. Do not change the source repository, its branches or its working tree. A separate directory is required so the planted fixture cannot be used by accident. The local ExpensePro checkout at `/home/user/expense_pro` currently has HEAD `7529de0`, the planted fixture commit, so its working tree must never be used for E-REAL.

## 3. Ground truth

3.1 **Preserved.** REAL-01..05 are read from `spikes/s0/ground-truth/expected-results.yml` (`real_application_queries`, approved in review with amendments applied) by `extract-real-ground-truth.mjs`. The extraction checks five queries, 31 pairs, 29 unique files, and the per-query counts 9, 7, 3, 4, 8. The derived file `real-ground-truth.json` records the manifest's sha256. Nothing in the manifest is rewritten, reordered or re-scored to make retrieval look better.

3.2 **Denominator.** 31 (query, file) pairs. Two files appear under two queries: `app/models/broker_credential.rb` (REAL-01 and REAL-03) and `app/services/ai/tools/tax_handler.rb` (REAL-04 and REAL-05). Each pair is scored under its own query. A file retrieved for one query is not a hit for the other.

3.3 **Documented implementation.** The expected list. A file outside that list is an irrelevant candidate, and is reported as such. It is never adjudicated after the run.

3.4 **Test files never count.** Tests are excluded by the tool (`exclude_tests: true`) and by the E-LEX scope rule. A test hit could only ever be evidence, never implementation recall.

## 4. Search scope

4.1 **Implementation search**: `app/**/*.rb` and `lib/**/*.rb`, as approved in the manifest (`measurement_scope.implementation_search`).

4.2 **Exclusions**, preserved from E-LEX section 4.2: `.claude/`, `.agents/`, `.opencode/`, `docs/`, `frontend/`, `itr_service/`, and test paths. The tool's own `excluded_paths` and test-directory exclusions also apply.

4.3 **Path arms, not a whole-root call.** Each call names one root: `path: "app"` or `path: "lib"`. A path-less whole-root call is not used. E-SCOPE run 2 established that a whole-root call returns only the first 200 matches in path order, which for a common token lies entirely under `app/`. Searching by root keeps `lib/` reachable and makes each arm's completeness separately visible.

4.4 **Scope is decided by the request.** As established in E-SCOPE section 3.1, the request's `path` argument decides the scope. The label in a response is checked against the request, never used to infer it.

## 5. Query matrix

5.1 **Terms** are verbatim from the manifest.

5.2 **Tokens** follow E-LEX D1, unchanged. Lowercase the term. Each maximal run of `[a-z0-9]` is a token. Distinct tokens are kept in first-appearance order. Terms therefore yield 6, 9, 9, 8 and 9 tokens for REAL-01..05 (41 token slots, 39 distinct tokens; `broker` and `tax` are shared).

5.3 **Calls.** One call per distinct (token, root): 39 tokens × 2 roots = **78 search calls**, generated by `make-call-matrix-real.mjs` into `call-matrix-real.json`. A call shared by two queries is made once and used by both.

5.4 **Parameters**, identical for all 78 calls: `pattern` = the E-LEX caseless character-class pattern of the token; `path` = the root; `file_type: "rb"`; `match_type: "any"`; `exact_match: false`; `exclude_tests: true`; `group_by_file: false`; `context_lines: 0`; `limit: 200`. `limit: 200` returns the whole scanned window of one call. `offset` is not used.

5.5 **Ordering.** Fixed: `RA-001` to `RA-078`, in the order of first appearance across REAL-01..05 with `app` before `lib`. No adaptive ordering, no retries, no argument changes, no query changes.

5.6 **Known token behaviour, recorded before the run.** Under the base oracle, eight tokens return more than 200 matching lines in `app/`: `broker`, `trade`, `tax`, `ais`, `current`, `user`, `service` and `ai`. No token truncates in `lib/`. Substring matching is retained as in E-LEX, so short tokens such as `ai` are noisy. Changing to whole-word matching would be a new mapping decision and is not made here.

## 6. Candidate construction and evaluation

6.1 **Per-token list.** Each call returns a window of at most 200 rows in the tool's order (path, then line). A token's list is its `app` window's unique paths in first-occurrence order, followed by its `lib` window's unique paths. Paths outside scope are excluded and counted.

6.2 **Per-query top 30.** Round-robin over the query's token lists in its distinct-token order. At rank r each token contributes its rank-r path, unless that path is already selected, in which case the slot is skipped and not substituted. Stop at 30 selected or when all lists are exhausted. This is the ratified D1 procedure, with the reading of D3 that the gate is a ranking test.

6.3 **Recall at 10 and at 30.** A pair is found at 10 iff its file is among the first 10 selected for its query. It is found at 30 iff it is among the 30 selected. Recall@k is the number of found pairs divided by 31.

6.4 **Pair outcomes.** Exactly one of:
- `found_top10`, `found_top30`: selected at that position.
- `retrieved_outside_top30`: present in a token list, but not selected. This is a ranking outcome.
- `unknown_incomplete`: not retrieved, and at least one matching call (one that could return the file) was truncated, or was not `ok`. The file may have been hidden. It is not a miss.
- `not_retrieved_complete`: not retrieved, and every matching call completed. This is a true lexical miss. It is valid only if the oracle agrees that no matching row is visible (section 7.3).
- `no_matching_token`: the file contains none of the query's tokens. This is a lexical miss by construction, reported with its reason.

6.5 **Irrelevant candidates.** Selected paths not expected for their query, counted in the top 10 and the top 30. Reported only.

6.6 **Provenance.** Every selected candidate records: query, token, token rank in its own list, root, selected position and `selected_by` token. Every target records every retrieval across its query's complete token lists, with token, token rank, root and line. Each record carries the truncation state of the call that produced it.

6.7 **Truncation is measured separately.** Per call: `complete` or `truncated` (header `N+`, scan note). Per query: the number of matching calls truncated. Truncation is never folded into a retrieval-quality figure.

## 7. Completeness

7.1 **A call is ok** when it has a result, no `isError`, no static-tier marker, and a header of the registered form. A call that is not ok is recorded and its tokens are incomplete for every query that uses them.

7.2 **Completeness states.** A pair's evidence is `complete` when every call that could return its file is ok and not truncated. Otherwise it is `incomplete`. The result is never read as absence for an `incomplete` pair.

7.3 **Oracle guard.** For every `complete` pair that is not found, the base oracle must show that the file has no visible matching row for any of its tokens in that root. If it has one, the tool and the oracle disagree, and the run is INCONCLUSIVE (`oracle_disagreement`). The oracle is `oracle-real.mjs`, a `git grep` at base with the same visibility rules as the tool.

7.4 **Scope and refusals.** A missing or refused scope (for example a refused `path`) makes every pair that depends on it `incomplete`.

7.5 **Whole-root completeness is not claimed.** The per-root arms are complete or truncated individually. No result in this experiment says that the application as a whole has been searched completely.

## 8. Acceptance criteria

8.1 **Approved, reproduced from `ground-truth/thresholds.yml` (RFE-CAP-S0-v1, APPROVED):**
- `real_query_coverage`: at least 4 of 5 queries have at least one documented implementation in their top 30.
- `real_implementation_recall`: at least 0.80 over the 31 expected pairs, base commit only.

8.2 **Interpretation to approve.** The approved recall rule does not name a rank. This draft reads it as found within the top 30, the same rank as query coverage. The reviewer must confirm this reading before the freeze. It is not chosen after seeing results.

8.3 **Margin, recorded before any run.** The base oracle and the frozen E-LEX ranking, applied to the base, predict 25 of 31 pairs in the top 30, which is recall 0.806 (`real-prediction-base.json`, a prediction and not evidence). A recall of 0.80 needs 25 pairs (0.806), so the predicted margin is one pair. Losing one pair fails the recall rule. The reviewer should weigh that margin before approving execution.

8.4 **Proposed additions** (not in effect, see `thresholds-real-proposed.md`): recall at 10 (informational), role coverage for each capability (proposed annotation), unknown-pair handling, provenance completeness, and invariants.

## 9. Scoring

Specified in `scoring-design.md`. In short: a pure scorer over the raw records, with the verdict rules in `thresholds-real-proposed.md`. It is deterministic and reproducible from the raw records, the call matrix, the ground truth and the base oracle. It is checked against mutation tests before any run.

## 10. Execution procedure (for later approval; not run)

1. **Freeze.** Commit the approved drafts, the ground truth, the call matrix, the oracle, the scorer, the tests and the thresholds, with their hashes, in a freeze record marked as approved for one run.
2. **Preflight, with zero search calls.**
   - base checkout at `6b5d0f7`, clean, not the fixture;
   - base bundle installed and `bundle check` passes;
   - base served-tier boot and tier probe, under the v2.2.1 runner rules;
   - rails-ai-context and ripgrep identity;
   - the call matrix hash and the oracle regenerate byte-identically.
   Any failure is a stop, with zero search calls.
3. **Run once.** One server process. The tier probe first (a non-search call, recorded separately). Then the 78 calls in matrix order, no retries, no argument changes. Stop at the first static response, static stderr line or transport error. The stop rules are those of v2.2.1.
4. **Evidence.** Raw records stay in a git-ignored directory. The committed capture holds structured fields only: call names, arguments, counts, truncation states, positions, pair outcomes and hashes. No response text.
5. **Consistency.** The v2.2.1 consistency rule is extended to 78 calls. Every planned call must be present once, in order, with its planned arguments. A status that disagrees with the records is INCONCLUSIVE.
6. **Post-run.** Base checkout still clean at the base SHA.

**Harness readiness gate.** Before this protocol is executed, the v2.2.1 CLI end-to-end check (review item) must be completed, because the harness has not yet been validated end to end on a real raw directory.

## 11. Approval checkpoint

| ID | Decision | Reviewer note |
|---|---|---|
| A-1 | Approve the ground truth as derived (REAL-01..05, 31 pairs, 29 unique files) and the duplicate-pair rule (section 3.2). | |
| A-2 | Approve the recall rank: top 30 (section 8.2). | |
| A-3 | Accept the predicted margin of one pair (section 8.3), or request a different decision before approval. Changing a threshold after seeing results is not permitted. | |
| A-4 | Approve the 78-call matrix and its token mapping (section 5). | |
| A-5 | Approve path arms `app` and `lib`, with no whole-root call (section 4.3). | |
| A-6 | Approve the completeness states and the oracle guard (section 7). | |
| A-7 | Approve the base runtime requirement (section 2). Installing the base bundle and booting the base is a blocking preflight. | |
| A-8 | Confirm that the v2.2.1 CLI end-to-end check is completed before execution. | |
| A-9 | Decide which proposed additions in `thresholds-real-proposed.md` are gated, if any. | |

## 12. Not claimed, and out of scope

- No claim about whole-root completeness, semantic discovery, qualified symbols, fallback-engine parity, production RFE behaviour, or any capability other than REAL-01..05.
- No test-association, trace or runtime-behaviour evidence (E-TRACE and E-PERF).
- No secret-handling evidence (E-SEC), and no probe of sensitive paths. Source lines can appear in responses, so raw responses stay local.
- No edits to ExpensePro, no change to E-SCOPE freezes or captures, and no CAP-001 work.

## 13. Files in this stage

| File | Role |
|---|---|
| `protocol.md` | this document (DRAFT) |
| `ground-truth-real-spec.md` | the ground truth as derived, the per-pair table and the role proposal |
| `thresholds-real-proposed.md` | approved criteria reproduced, and proposed additions for review |
| `scoring-design.md` | the scorer design, the classification rules and the mutation tests |
| `extract-real-ground-truth.mjs`, `real-ground-truth.json` | derived ground truth, with the source hash and count checks |
| `make-call-matrix-real.mjs`, `call-matrix-real.json` | the 78-call matrix |
| `real-lib.mjs`, `oracle-real.mjs`, `real-oracle-base.json` | the base oracle, read with git only |
| `predict-real.mjs`, `real-prediction-base.json` | the pre-run prediction, labelled as a prediction |
