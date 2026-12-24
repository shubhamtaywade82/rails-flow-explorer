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

Approved (A-2): the recall rule is read as **found within the top 30**, the same rank as query coverage, with the definition in protocol section 8.2. The approved text does not name a rank; the amendment names it.

Denominators: 5 queries, and 31 (query, file) pairs.

## 2. Margin recorded before any run

The pre-run prediction (`real-prediction-base.json`, a prediction and not evidence) gives:

| Measure | Predicted | Threshold | Note |
|---|---|---|---|
| Recall at 30 | 25 / 31 = 0.806 | 0.80 | 25 is the minimum passing count (0.80 × 31 = 24.8). Zero headroom: 24 / 31 = 0.774 fails |
| Query coverage (top 30) | 5 / 5 | 4 / 5 | Every query has a documented implementation in its top 30 |
| Recall at 10 | 7 / 31 = 0.226 | none approved | Reported, see section 3 |

The prediction sits exactly at the minimum passing count, so the approved recall result is sensitive to the ranking: one pair lost fails. Accepted by the review (A-3), with the reporting requirements in protocol section 8.4. Changing the threshold after results are seen is not permitted.

## 3. Proposed additions (not in effect)

| ID | Proposal | Status proposed | Rationale |
|---|---|---|---|
| P-1 | Recall at 10 is reported for every query and for the whole set. | **Informational. Not approved as a gate.** Any gate needs separate approval and freezing (A-9) | Reviewer: a new ranking or quality metric that could change GO/NO_GO is separately approved |
| P-2 | An incomplete pair never counts as absence; the decision rule uses the completeness bound (section 4). | **Validity safeguard, approved (A-9).** The bound rule needs explicit confirmation (section 4) | Reviewer: an incomplete pair cannot automatically become a confirmed retrieval miss |
| P-3 | Role coverage per query (roles proposed in `ground-truth-real-spec.md` section 5). | **Informational. Not approved as a gate.** Gating needs separate approval (A-9) | Makes capability discovery visible per role; the role annotation itself is not yet approved |
| P-4 | Invariants that protect validity (section 5). | **Validity safeguards, approved (A-9)** | Reviewer: fail closed on unexpected formats; no missing or refused scope read as zero matches |
| P-5 | Irrelevant candidates in the top 10 and top 30, per query. | **Informational.** Never changes a verdict | Reported as the review requested |
| P-6 | Truncation counts per root and per token, and every truncated call explicitly classified. | **Validity safeguard, approved (A-9)** for classification; the counts are informational | Reviewer: truncated responses must be explicitly classified |

## 4. Completeness bound and verdict (approved: A-9 with the query-coverage amendment)

**Definitions.** `F`: distinct expected (query, file) pairs found in the top 30. `I`: distinct pairs classified `unknown_incomplete`, each counted once. `Qf`: queries with at least one found pair. `Qp`: queries with at least one found or `unknown_incomplete` pair.

**Bounds.** Recall upper bound = (F + I) / 31. Query-coverage upper bound = Qp / 5.

**Verdict**, applied in this order:

| Verdict | Rule |
|---|---|
| INCONCLUSIVE | any validity invariant fails, whatever the counts |
| GO | F ≥ 25 (recall at least 0.80) and Qf ≥ 4 (query coverage at least 4/5), and every validity invariant passes |
| NO_GO | at least one criterion fails and its best-case bound also fails: recall upper bound below 0.80 (F + I < 25), or query-coverage upper bound below 4/5 (Qp < 4) |
| INCONCLUSIVE | otherwise: a criterion fails, and incomplete evidence could still rescue it |

Rules that follow:
- An incomplete pair is never a hit. It enters only the best-case bound.
- Incomplete evidence does not block GO when the positive evidence already meets both criteria and every invariant passes. The report states the count I.
- Integer arithmetic only. 0.80 × 31 = 24.8, so the minimum passing count is 25. No rounding decides a result.
- Recall at 10 and role coverage are not in the verdict (informational; A-9).

Worked points: F = 25 and Qf = 5 is GO. F = 24 and I = 0 is NO_GO. F = 24 and I = 1 is INCONCLUSIVE. Qf = 3 and Qp = 3 is NO_GO. Qf = 3 and Qp = 4 is INCONCLUSIVE.

Precedence assumption, for confirmation: a failed invariant is INCONCLUSIVE even when a criterion is non-rescuable, because the evidence is then not valid.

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
