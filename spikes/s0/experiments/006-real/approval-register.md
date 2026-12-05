# E-REAL approval register (revision 2, for final review)

**Status: open for final review. No upstream call is authorised. E-REAL is not executed.** Each entry gives the review's decision, where the protocol implements it, and its status. "Approved" means approved in the review, as recorded here. "Pending" means not yet met. Nothing here is a freeze.

## A. Approval items

| ID | Item | Review decision | Where implemented | Status |
|---|---|---|---|---|
| A-1 | Ground truth: REAL-01..05, 31 pairs, 29 unique files, duplicate-pair rule | Approve preservation of the existing ground truth; approve 31 pairs / 29 unique files with a pair-level denominator | protocol §3; `ground-truth-real-spec.md`; `real-ground-truth.json` (strict extraction, source hash) | **Approved** |
| A-2 | Recall rank | Approve recall@30 with an explicit amendment, written into the protocol before freezing | protocol §8.2 (formula and rules) | **Approved with amendment. Implemented in revision 2** |
| A-3 | Threshold 0.80 and the one-pair headroom | Retain 0.80. Accept the narrow margin with transparent reporting. No post-hoc tolerance; no change to the denominator; no change after results are seen | protocol §8.3 and §8.4; `thresholds-real-proposed.md` §1–2 | **Approved with conditions**: the report must show numerator, denominator, per-query recall, misses with causes, and the difference to the threshold. Arithmetic recorded: minimum passing count 25 of 31 (0.80 × 31 = 24.8); the prediction is exactly 25, so losing one pair fails |
| A-4 | 78-call matrix and token mapping | Conditional approval after inspecting the exact generated matrix; the review then approved the 78-call plan with the oracle parity condition | `call-matrix-real.md`; `call-matrix-real.json`; `rg-parity-real.mjs` | **Approved.** Parity: all 78 calls equal on visible set, window and truncation, before and after the base boot |
| A-5 | Independent `app/` and `lib/` scopes | Approve | protocol §4.3 | **Approved** |
| A-6 | Completeness states and the oracle guard | Approve the fail-closed truncation treatment, subject to the outcome clarification | protocol §7.2–7.4 (outcome precedence now defined) | **Approved** |
| A-7 | Base runtime requirement | Required before execution. The review authorised a base-only boot preflight | protocol §2; `preflight-real-base.mjs`; `base-preflight-summary.json` | **Checks met**: SHA, separate checkout, Gemfile and lockfile identical to base, Ruby 3.4.9, Bundler 2.6.9, `bundle check`, fixture untouched. **Boot and served tier: evidence captured** (served in 3.4 s, one tier probe, no search call). Awaiting review |
| A-8 | v2.2.1 CLI end-to-end check | Complete before relying on the wrapper; the review's live check is on the base | `e2e-cli-check-v221.mjs` (local, fake server); dedicated base preflight runner | **Wrapper checked locally: pass.** The base live check is performed by the dedicated runner, not the fixture runner. Awaiting review |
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

## D. Open items that block execution

1. Application boot and served-tier confirmation for the base checkout (A-7): evidence captured under the authorised preflight; awaiting review.
2. Live base preflight (A-8): performed by the dedicated base runner, not the fixture runner; awaiting review.
3. Confirmation of the precedence assumption: a failed invariant is INCONCLUSIVE before a non-rescuable criterion is considered (`thresholds-real-proposed.md` §4).
4. Final line-by-line review of `protocol.md` and the freeze hashes.
5. Scorer and tooling: `score-real.mjs` with S-1 to S-4 checks; `test-real.mjs` (28), `test-real-review-c.mjs` (26) and `test-real-e2e.mjs` (15) pass. The runner (`run-real.mjs`) and the raw-directory scorer CLI (`run-score-real.mjs`) are built and exercised end to end with a fake server. Live execution is not authorised: `run-real.mjs` refuses without `--run`.
6. Freeze of the protocol, ground truth, matrix, oracle, scorer, tests and thresholds, with hashes, followed by a separate approval of that freeze.

## E. Limitation of this register

The review states that it had the reported findings and the document structure, but not the full text of all nine approval items. The decisions above apply to the design as described. They are not a sign-off on every line of `protocol.md`. The final review must check `protocol.md` line by line before the freeze.


## F. Incident record (working tree)

2026-12-05. Running the committed E-SCOPE check `005-scope-v2/e2e-cli-check-v221.mjs` from the experiments directory ran `rmSync(work, { recursive: true, force: true })` on a path that resolved to `spikes/s0/experiments`. That removed the working tree of every experiment folder and the uncommitted E-REAL files (the new files were not in git).
Recovery: the tracked tree was restored from HEAD (`git checkout HEAD -- spikes/s0/experiments`). The uncommitted E-REAL work was rebuilt from the recorded content. Four code files were verified byte for byte against their pre-loss hashes (`score-real.mjs`, `real-plan.mjs`, `real-grammar.mjs`, `real-pins.mjs`); the matrix regenerates to its pre-loss hash. All suites pass with unchanged counts.
The E-SCOPE check is frozen and was not edited. Its cleanup path must be fixed in a new revision before it is run again.
