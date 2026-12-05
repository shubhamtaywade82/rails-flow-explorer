# E-REAL approval register (revision 2, for final review)

**Status: open for final review. No upstream call is authorised. E-REAL is not executed.** Each entry gives the review's decision, where the protocol implements it, and its status. "Approved" means approved in the review, as recorded here. "Pending" means not yet met. Nothing here is a freeze.

## A. Approval items

| ID | Item | Review decision | Where implemented | Status |
|---|---|---|---|---|
| A-1 | Ground truth: REAL-01..05, 31 pairs, 29 unique files, duplicate-pair rule | Approve preservation of the existing ground truth; approve 31 pairs / 29 unique files with a pair-level denominator | protocol §3; `ground-truth-real-spec.md`; `real-ground-truth.json` (strict extraction, source hash) | **Approved** |
| A-2 | Recall rank | Approve recall@30 with an explicit amendment, written into the protocol before freezing | protocol §8.2 (formula and rules) | **Approved with amendment. Implemented in revision 2** |
| A-3 | Threshold 0.80 and the one-pair headroom | Retain 0.80. Accept the narrow margin with transparent reporting. No post-hoc tolerance; no change to the denominator; no change after results are seen | protocol §8.3 and §8.4; `thresholds-real-proposed.md` §1–2 | **Approved with conditions**: the report must show numerator, denominator, per-query recall, misses with causes, and the difference to the threshold. Arithmetic recorded: minimum passing count 25 of 31 (0.80 × 31 = 24.8); the prediction is exactly 25, so losing one pair fails |
| A-4 | 78-call matrix and token mapping | Conditional approval after inspecting the exact generated matrix | `call-matrix-real.md` (readable); `call-matrix-real.json` (`used_by`, `calls_by_query`) | **Conditional. Matrix generated and presented. Final inspection pending** |
| A-5 | Independent `app/` and `lib/` scopes | Approve | protocol §4.3 | **Approved** |
| A-6 | Completeness states and the oracle guard | Approve the fail-closed truncation treatment | protocol §7.2–7.4 | **Approved** |
| A-7 | Base runtime requirement | Required before execution: exact SHA; Ruby 3.4.9 and Bundler 2.6.9; verified bundle; successful boot; served-tier confirmation; no Gemfile or lockfile changes; separate checkout; fixture untouched | protocol §2 | **Partly met.** Met: SHA, separate checkout, Gemfile and lockfile unchanged (identical to base), Ruby 3.4.9, Bundler 2.6.9, `bundle check`, fixture untouched. **Pending: application boot and served-tier confirmation.** Blocking. Needs a server start on the base, which is not yet authorised |
| A-8 | v2.2.1 CLI end-to-end check | Complete before relying on the wrapper | `e2e-cli-check-v221.mjs` (local, fake server, no upstream call) | **Wrapper checked locally: pass** (clean GO; missing request INCONCLUSIVE; duplicate-plus-missing INCONCLUSIVE). **Live runner check pending.** It is part of the preflight, and is not yet authorised |
| A-9 | Proposed additions | Approve validity safeguards as mandatory. Any new numerical recall threshold, ranking threshold or quality metric that changes GO/NO_GO needs separate approval and freezing | protocol §7, §8.6; `thresholds-real-proposed.md` §3 | **Safeguards approved. No new quality gate approved.** The completeness bound (`thresholds-real-proposed.md` §4) implements the safeguard and can turn a NO_GO into INCONCLUSIVE: **explicit confirmation requested** |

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
| C-1 | The call matrix must preserve query association for shared tokens; shared tokens must not merge denominators | **Implemented.** Each call records `used_by`; shared calls are read through each query's own lists (protocol §5.3). The scorer test M17 is specified but not yet built |
| C-2 | The prediction must never become an oracle expectation | **Implemented as a rule** (protocol §9.2). The prediction is labelled `PREDICTION_NOT_EVIDENCE` and moved out of the ground-truth table. The scorer test M18 is specified but not yet built |
| C-3 | Validate the base checkout independently; the fixture's runtime does not establish the base boots | **Partly met.** Checkout, lockfile identity, bundle check: done. Boot and served tier: pending (A-7) |

## D. Open items that block execution

1. Application boot and served-tier confirmation for the base checkout (A-7). Needs authorisation for a server start.
2. Live-runner preflight for the v2.2.1 runner on the base (A-8). Needs the same authorisation.
3. Confirmation of the completeness bound (A-9, `thresholds-real-proposed.md` §4).
4. Final inspection of the 78-call matrix (A-4).
5. The scorer is not yet built. Its mutation tests (`scoring-design.md` §5, M1–M18, including the positive control) must pass before any run.
6. Freeze of the protocol, ground truth, matrix, oracle, scorer, tests and thresholds, with hashes, followed by a separate approval of that freeze.

## E. Limitation of this register

The review states that it had the reported findings and the document structure, but not the full text of all nine approval items. The decisions above apply to the design as described. They are not a sign-off on every line of `protocol.md`. The final review must check `protocol.md` line by line before the freeze.
