# E-REAL thresholds and decision rule

**Status: REVISION 2. Approved items are marked in section 3. New quality gates are not approved. Nothing here is frozen.**

## 1. Approved criteria (reproduced from `ground-truth/thresholds.yml`, RFE-CAP-S0-v1, APPROVED)

```yaml
mandatory_for_go:
  real_query_coverage:
    denominator: 5
    minimum_numerator: 4
    rule: query returns at least one documented implementation in the top 30 on the base commit
  real_implementation_recall:
    minimum: 0.80
    denominator: count of expected_implementations across REAL-01..05, base commit only
```

Interpretation to approve (protocol section 8.2): the recall rule is read as **found within the top 30**, the same rank as query coverage. The approved text does not name a rank.

Denominators: 5 queries, and 31 (query, file) pairs.

## 2. Margin recorded before any run

The pre-run prediction (`real-prediction-base.json`, a prediction and not evidence) gives:

| Measure | Predicted | Threshold | Note |
|---|---|---|---|
| Recall at 30 | 25 / 31 = 0.806 | 0.80 | 25 is the minimum passing count (0.80 × 31 = 24.8). Zero headroom: 24 / 31 = 0.774 fails |
| Query coverage (top 30) | 5 / 5 | 4 / 5 | Every query has a documented implementation in its top 30 |
| Recall at 10 | 7 / 31 = 0.226 | none approved | Reported, see section 3 |

The prediction sits exactly at the minimum passing count, so the approved recall result is sensitive to the ranking: one pair lost fails. The reviewer should decide whether to accept that margin before approval. Changing the threshold after results are seen is not permitted.

## 3. Proposed additions (not in effect)

| ID | Proposal | Status proposed | Rationale |
|---|---|---|---|
| P-1 | Recall at 10 is reported for every query and for the whole set. | **Informational. Not approved as a gate.** Any gate needs separate approval and freezing (A-9) | Reviewer: a new ranking or quality metric that could change GO/NO_GO is separately approved |
| P-2 | An incomplete pair never counts as absence; the decision rule uses the completeness bound (section 4). | **Validity safeguard, approved (A-9).** The bound rule needs explicit confirmation (section 4) | Reviewer: an incomplete pair cannot automatically become a confirmed retrieval miss |
| P-3 | Role coverage per query (roles proposed in `ground-truth-real-spec.md` section 5). | **Informational. Not approved as a gate.** Gating needs separate approval (A-9) | Makes capability discovery visible per role; the role annotation itself is not yet approved |
| P-4 | Invariants that protect validity (section 5). | **Validity safeguards, approved (A-9)** | Reviewer: fail closed on unexpected formats; no missing or refused scope read as zero matches |
| P-5 | Irrelevant candidates in the top 10 and top 30, per query. | **Informational.** Never changes a verdict | Reported as the review requested |
| P-6 | Truncation counts per root and per token, and every truncated call explicitly classified. | **Validity safeguard, approved (A-9)** for classification; the counts are informational | Reviewer: truncated responses must be explicitly classified |

## 4. Completeness bound and decision rule

> **Confirmation requested.** The completeness bound below implements the safeguard that an incomplete pair cannot become a confirmed miss (A-9). It can turn a recall NO_GO into INCONCLUSIVE, which changes the verdict mapping. The review must confirm it explicitly. It is not approved by implication.

Let `F` be the number of pairs found in the top 30, and `I` the number of pairs with incomplete evidence (section 7 of the protocol). Let `N = 31`.

- **Recall bound.** The best-case recall is `(F + I) / 31`. If that bound is below 0.80, the approved recall rule fails for every possible completion, so the failure is decidable. Likewise for query coverage, per query: a query with no found pair and an incomplete pair could still pass.

**Verdicts.**

- **GO** iff every approved criterion passes (on found pairs) and every invariant holds. Incomplete pairs do not block a GO, because a found pair is positive evidence. The report states the count `I`.
- **NO_GO** iff at least one approved criterion fails **and** that failure holds for the best-case bound (`F + I`). In particular, a failed recall with `I > 0` is NO_GO only when `(F + I) / 31 < 0.80`.
- **INCONCLUSIVE** otherwise, and whenever any of the following holds: an approved criterion fails but the best-case bound would pass; an invariant fails; the call count or consistency check fails; a static response, a transport error or an unparsed line occurs; an oracle disagreement is detected (protocol 7.3); the minimum sample is not met (fewer than 5 queries or 31 pairs).

No verdict may be read as absence of a capability that falls under an incomplete pair or an incomplete query.

## 5. Proposed invariants (gated)

| Invariant | Required value |
|---|---|
| static-tier responses | 0 |
| unparsed lines | 0 |
| transport errors and missing records | 0 |
| calls made equal to planned (78 search calls, plus the tier probe, recorded separately) | equal |
| consistency check (position, name, seq, arguments) | no problem |
| out-of-scope paths in any token list (for example a `lib/` path inside the `app` arm) | 0 |
| test paths in any token list | 0 |
| phantom paths (a listed path absent at the base commit) | 0 |
| duplicate paths within one token list after collapse | 0 (duplicates are collapsed by design; the count of collapsed duplicates is reported) |
| provenance present for every found pair | 100% |
| oracle disagreements | 0 |

## 6. Stated limits of the thresholds

- The thresholds measure lexical retrieval with the ratified D1 mapping. They do not measure semantic discovery (E-SEM).
- They measure the 31 expected pairs only. A passing result is not coverage of the application.
- The margin in section 2 means a pass on the approved recall rule is fragile. A pass should be reported with the margin, not as a strong result.
