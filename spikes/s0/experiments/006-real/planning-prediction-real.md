# E-REAL planning prediction (not evidence)

**Status: PREDICTION_NOT_EVIDENCE.** This file is planning evidence for the reviewer. It is not an upstream result, not an oracle expectation, and not a threshold. Nothing in the scorer may read it as an expectation (protocol §9.2, scoring design M18).

## What it is

`predict-real.mjs` applies the protocol's candidate construction to the base oracle (`real-oracle-base.json`). It uses:
- the per-token windows of the 78 calls, as the tool would return them under `limit: 200`, in path order, with the root arms `app` then `lib`;
- the ratified E-LEX round-robin ranking, with 30 slots and skip-not-substitute (`roundRobin` from the frozen E-LEX module);
- Recall@30 as defined in protocol §8.2.

Its result is `real-prediction-base.json`.

## What it predicts

| Measure | Predicted | Approved threshold |
|---|---|---|
| Recall@30 (pairs in the top 30) | 25 of 31 = 0.8065 | 0.80 |
| Recall@10 (informational) | 7 of 31 = 0.2258 | not gated |
| Query coverage in the top 30 | 5 of 5 | at least 4 of 5 |
| Outcomes | found in top 10: 7; found in top 30: 18; retrieved outside top 30: 6; unknown: 0; confirmed misses: 0 | not gated |

## The arithmetic the reviewer must see

- 0.80 × 31 = 24.8, so the minimum passing count is **25 of 31**.
- The prediction is **exactly 25**. It sits at the minimum, with zero headroom.
- Losing one pair (24 of 31, 0.7742) fails the approved rule.
- Gaining one pair (26 of 31, 0.8387) passes.

Earlier drafts called this a "one-pair margin". That was imprecise. The correct statement is "zero headroom above the minimum passing count".

## What it does not establish

- It does not show that the upstream returns the predicted rows. The tool's behaviour was validated at the level of a capped, path-ordered window in E-SCOPE run 2, and the prediction assumes the same ordering for these calls.
- It does not show that any pair will be found. A pass or a fail is decided only by the run, against the frozen ground truth and protocol.
- It is not a threshold, and it may not be used to choose one.

## Isolation rules

1. The scorer does not read this file or `real-prediction-base.json`.
2. No ground-truth entry is derived from the prediction. `ground-truth-real-spec.md` lists oracle facts only.
3. An upstream result is compared with the frozen ground truth and protocol, never with the predicted ranking.
4. If the report discusses the prediction, it is labelled as a prediction, shown separately, and never presented as the result.

## Sensitivity note for the reviewer

The result sits at the minimum for a 25 of 31 pass. The prediction uses the ratified ranking exactly as the protocol specifies. The outcome depends on the ordering of the first 200 rows of each call and on the round-robin merge. Any difference between the tool's real output and the base oracle's window, for example a path or line that the tool shows differently, could move one pair across the threshold. That is the kind of sensitivity the run must report, not hide.
