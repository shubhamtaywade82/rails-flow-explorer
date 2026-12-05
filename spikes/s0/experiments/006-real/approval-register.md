# E-REAL approval register (revision 2, for final review)

**Status: open for final review. No live execution and no freeze are authorised. No upstream call has been made in E-REAL.** The gate in `real-gate.mjs` refuses until an approved freeze exists. Each entry gives the review's decision, where the protocol implements it, and its status.

## A. Approval items

| ID | Item | Review decision | Where implemented | Status |
|---|---|---|---|---|
| A-1 | Ground truth: REAL-01..05, 31 pairs, 29 unique files, duplicate-pair rule | Approve preservation of the existing ground truth; approve 31 pairs / 29 unique files with a pair-level denominator | protocol §3; `ground-truth-real-spec.md`; `real-ground-truth.json` (strict extraction, source hash) | **Approved** |
| A-2 | Recall rank | Approve recall@30 with an explicit amendment, written into the protocol before freezing | protocol §8.2 (formula and rules) | **Approved with amendment. Implemented in revision 2** |
| A-3 | Threshold 0.80 and the one-pair headroom | Retain 0.80. Accept the narrow margin with transparent reporting. No post-hoc tolerance; no change to the denominator; no change after results are seen | protocol §8.3 and §8.4; `thresholds-real-proposed.md` §1–2 | **Approved with conditions**: the report must show numerator, denominator, per-query recall, misses with causes, and the difference to the threshold. Arithmetic recorded: minimum passing count 25 of 31 (0.80 × 31 = 24.8); the prediction is exactly 25, so losing one pair fails |
| A-4 | 78-call matrix and token mapping | Conditional approval after inspecting the exact generated matrix; the review then approved the 78-call plan with the oracle parity condition | `call-matrix-real.md`; `call-matrix-real.json`; `rg-parity-real.mjs` | **Approved.** Parity: all 78 calls equal on visible set, window and truncation, before and after the base boot |
| A-5 | Independent `app/` and `lib/` scopes | Approve | protocol §4.3 | **Approved** |
| A-6 | Completeness states and the oracle guard | Approve the fail-closed truncation treatment, subject to the outcome clarification | protocol §7.2–7.4 (outcome precedence now defined) | **Approved** |
| A-7 | Base runtime requirement | Required before execution. The review authorised a base-only boot preflight | protocol §2; `preflight-real-base.mjs`; `base-preflight-summary.json` | **Accepted** (review of f96d6c9). Checks met: SHA, separate checkout, Gemfile and lockfile identical to base, Ruby 3.4.9, Bundler 2.6.9, `bundle check`. Served tier in 3.4 s, one tier probe, no search call |
| A-8 | v2.2.1 CLI end-to-end check | Complete before relying on the wrapper; the review's live check is on the base | `e2e-cli-check-v221.mjs` (local, fake server); dedicated base preflight runner | **Wrapper checked locally: pass. Base preflight accepted** (review of f96d6c9). The E-SCOPE check has a destructive cleanup defect (section F); it must not be run until a new revision fixes it |
| A-9 | Proposed additions | Validity safeguards mandatory; new numerical or quality gates need separate approval; completeness bound approved with the query-coverage amendment | protocol §7, §8.6; `thresholds-real-proposed.md` §3–4 | **Approved.** No new quality gate approved. Precedence assumption (invariant failure before a non-rescuable criterion) is recorded for confirmation |

### A-9 detail: the validity safeguards, as approved

1. Incomplete searches cannot silently count as complete.
2. Truncated responses are explicitly classified.
3. A missing or failed scope cannot be treated as zero matches.
4. Every candidate retains query and token provenance.
5. An incomplete pair cannot automatically become a confirmed retrieval miss.
6. The scorer fails closed on unexpected response formats.

### A-9 detail: not approved, needs separate approval

- Any gate on recall at 10 (P-1).
- Any gate on role coverage (P-3).
- Any new ranking threshold or quality metric that could change GO or NO_GO.

## B. Other protocol decisions from the review

| ID | Decision | Status |
|---|---|---|
| B-1 | Preserve REAL-01 through REAL-05 ground truth | **Approved** |
| B-2 | 31 query-file pairs and 29 unique files, with the pair-level denominator | **Approved** |
| B-3 | Base SHA `6b5d0f7` | **Approved** |
| B-4 | Separate base checkout is mandatory | **Approved. Done** (`/home/user/checkouts/expense_pro-6b5d0f7`, clean) |
| B-5 | `app/` and `lib/` as independent scopes | **Approved** |
| B-6 | 78-call matrix | See A-4 (conditional) |
| B-7 | E-LEX D1 keyword OR mapping | **Retained** |
| B-8 | E-LEX round-robin ranking | **Retained** |
| B-9 | Fail-closed completeness rules for truncation | **Approved** (see A-6) |
| B-10 | Generated oracle and prediction | **Accepted as planning evidence, not upstream evidence** |
| B-11 | E-REAL execution | **Not authorised** |

## C. Review concerns and their status

| ID | Concern | Status |
|---|---|---|
| C-1 | The call matrix must preserve query association for shared tokens | **Implemented and tested.** `used_by` per call; shared calls read per query; denominators never merged; test M17 passes |
| C-2 | The prediction must never become an oracle expectation | **Implemented and tested.** The scorer rejects a prediction as an input kind (M18 passes); the positive control compares the prediction in the test file only |
| C-3 | Validate the base checkout independently | **Met for the authorised scope.** Checkout, lockfile identity, bundle check, and the served-tier boot evidence; awaiting review |
| C-4 | S-1: the matrix must not define its own completeness | **Implemented and tested.** The plan is derived from the ground truth (`real-plan.mjs`); the matrix is compared call for call (M21–M28) |
| C-5 | S-2 to S-4: invalid replies, base identity, and pair states | **Implemented and tested.** Error-flag, transport and empty replies (M29–M30); base identity pins (M31–M35); pair states, with the complete-window rule corrected (M36–M39) |
| C-6 | Effective-ignore parity | **Met on the base checkout.** 78 of 78 windows equal; `rg --files` equals the tracked visible set (145 and 145, no difference either way); no tracked visible file under an ignore rule; no `.rb` under scope reported ignored by `rg --debug`. Evidence: `rg-parity-base-effective-ignore.json` |
| C-7 | Execution gate, identity before any server start, and the candidate freeze (round D) | **Implemented and tested locally.** The gate needs an approved, bound and unchanged freeze, plus byte-level regeneration of the ground truth and the oracle (`real-gate.mjs`). `runReal` checks identity, then the gate, before any server start. Tests: `test-real-review-d.mjs`, `test-real-gate.mjs`. Not granted: live execution, freeze |
| C-8 | Approval provenance, the duplicate invariant and the out-of-scope guard (round E) | **Implemented and tested locally.** Four states; each state change is an Ed25519 signature by a pinned key; no key is pinned, so nothing is authorised. Duplicate invariant: uniqueness after collapse, with counts reported. Out-of-scope kept as defence in depth and tested directly. Decisions in D.8 to D.10 |

## D. Open items that block execution

1. Base boot and served-tier confirmation (A-7): accepted in the review of f96d6c9.
2. Live base preflight (A-8): the base preflight is accepted. The live run is part of the execution, which is not authorised.
3. Precedence assumption (invariant-first verdict): confirmed in the review of f96d6c9 (`verdictOf`, unchanged).
4. Final line-by-line review of `protocol.md` against this revision, and of the freeze candidate hashes (`freeze-candidate-real.json`). Open.
5. Scorer and tooling: `score-real.mjs` with the S-1 to S-4 checks and the round-D gates. `test-real.mjs` (28), `test-real-review-c.mjs` (26), `test-real-review-d.mjs` (19), `test-real-gate.mjs` (17) and `test-real-e2e.mjs` (15) pass. The runner (`run-real.mjs`) refuses without `--run` and a passing gate; the scorer CLI (`run-score-real.mjs`) makes no valid verdict without a freeze.
6. Freeze: no freeze exists. The candidate (`freeze-candidate-real.json`, status `CANDIDATE_NOT_APPROVED`) is not an approval. Freezing is a signed transition, and it is not granted.
7. Live execution authorisation: not granted. Freeze authorisation: not granted. Each is a signed transition by the owner of the pinned key (`AUTHORIZED_FOR_EXECUTION`, `FROZEN`), and no pinned key exists yet.
8. Decision recorded (duplicates): enforce uniqueness after collapse; report duplicate-row counts separately. Each candidate path appears at most once in the scored list. Duplicate rows are collapsed deterministically. The collapsed count is diagnostic only: 2,910 on the conforming run, which are repeated matching lines, not 2,910 duplicate candidates. A duplicate path that survives collapse makes the result INCONCLUSIVE. Implemented; tested at the candidate-stage boundary.,9. Decision recorded (out-of-scope): keep the invariant as defence in depth. It is tested directly with constructed candidate data. It is not claimed to be reachable through an ordinary upstream response, because the root check and the `.rb` grammar exclude those rows first.,10. Decision recorded (approval provenance): a separate authorisation requirement, not a reason to weaken the gate. The states are `CANDIDATE_NOT_APPROVED`, `APPROVED_FOR_FREEZE`, `FROZEN` and `AUTHORIZED_FOR_EXECUTION`. Each transition is a signed approval (Ed25519) that verifies against a pinned key the environment does not hold. The pinned key is null, so nothing verifies. A local JSON field or this register is not proof of human authorisation.

## E. Limitation of this register

The review states that it had the reported findings and the document structure, but not the full text of all nine approval items. The decisions above apply to the design as described. They are not a sign-off on every line of `protocol.md`. The final review must check `protocol.md` line by line before the freeze.


## F. Incident record (working tree)

2026-12-05. Running the committed E-SCOPE check `005-scope-v2/e2e-cli-check-v221.mjs` from the experiments directory ran `rmSync(work, { recursive: true, force: true })` on a path that resolved to `spikes/s0/experiments`. That removed the working tree of every experiment folder and the uncommitted E-REAL files (the new files were not in git).
Recovery: the tracked tree was restored from HEAD (`git checkout HEAD -- spikes/s0/experiments`). The uncommitted E-REAL work was rebuilt from the recorded content. Four code files were verified byte for byte against their pre-loss hashes (`score-real.mjs`, `real-plan.mjs`, `real-grammar.mjs`, `real-pins.mjs`); the matrix regenerates to its pre-loss hash. All suites pass with unchanged counts.
The E-SCOPE check is frozen and was not edited. Its cleanup path must be fixed in a new revision before it is run again.
