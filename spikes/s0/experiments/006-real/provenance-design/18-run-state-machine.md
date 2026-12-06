# 18. Run lifecycle: the authoritative state machine (F.7.2)

This section is the one authoritative state machine for a run. It supersedes the state tables of §02 and §06 where they differ. The lifecycle stages of §02 map onto these states in §02's F.7.2 correspondence table.

## 18.1 Authority

**The published log, and the collector's durable records, are the authority for run state. The local ledger is an input, and it is never the authority for run state.** A terminal outcome is a function of published events and deadlines. Any party can compute it from the log, so an operator cannot erase an outcome by editing a local file, and no operator writes a terminal state by hand.

Three deadlines govern the transitions, and each is set by policy (D6, D4, D23):
- `start_deadline` is the latest time at which a run start may be published for a claim. It is no later than the claim's `not_after`.
- `seal_deadline` is the latest time at which a commitment may be published for a run that has started.
- `anchor_deadline` is the latest time at which the timestamp token and the manifest event may be published for a committed body.

Each deadline is compared with the log's signed tree-head time, under the tolerance of D5. The log's clock is a claim, so the deadlines are residual R11.

## 18.2 States

| State | Meaning | Authoritative evidence |
|---|---|---|
| **U** `UNCLAIMED` | No claim consumed | Ledger has no entry for the `run_id` |
| **C** `CLAIMED_LOCAL` | Claim consumed in the local ledger. Not yet published. | Local ledger entry only |
| **P** `CLAIM_PUBLISHED` | Claim event included in a witnessed tree head `STH_c`, verified by the collector | Claim event and `STH_c` |
| **R** `RUN_STARTED` | Run start event included in `STH_s`. The spawn is permitted, and has not been confirmed. | Run start event and `STH_s` |
| **K** `CAPTURING` | Process spawned under the collector, pipes owned, open frame written, frames being appended | Run start event, and the collector's durable frames |
| **F** `CAPTURE_CLOSED` | Capture ended: complete, or incomplete with reasons | Durable frames, completeness record |
| **M** `MANIFESTED` | Body `B` assembled. Its digest is computed. Not published. | Body, body digest |
| **Q** `COMMITTED` | Commitment event included in `STH_k`. No signature requested yet. | Commitment event and `STH_k` |
| **G** `SIGNED` | Attestation over `B` and `A_h` produced by the gateway, and recorded | Attestation, gateway record |
| **T** `TIMESTAMPED` | Timestamp token over `manifest_digest` obtained | Token |
| **A** `ANCHORED` | Manifest event included in `STH_m`, with proofs to the ledger head | Manifest event, `STH_m`, proofs |
| **V** `SCORING` | Verifier running (V0 to V13) | Verifier's trace |

**Terminal outcomes.** Each is one of four, and each is computed from the log and the deadlines (§18.4).
- **VERIFIED.** `scoreTrusted` returned `TRUSTED`.
- **REFUSED(codes).** The verifier returned REFUSED, with codes from §06.3. The bundle is kept.
- **ABANDONED.** A claim was published, or consumed, and no run start for it was published by `start_deadline`. No run occurred, and the claim is not reusable.
- **INTERRUPTED.** A run start was published, and no commitment was published by `seal_deadline`. The run started, and no sealed evidence exists for it.

## 18.3 Transitions

| From | To | Trigger and guard | Action | Failure behaviour | Retry |
|---|---|---|---|---|---|
| U | C | Verified authorization, with the pinned key, and an unused `run_id` (`consumeAuthorization`) | Append the claim to the local ledger, with `fsync`, then release the lock | Refusal before the append leaves no entry | Ordinary |
| C | P | Claim event published, and its inclusion verified by the collector against `STH_c`, under the witness policy (D14) | Publish the claim event. Verify the proof. | Publication fails: remain in C. Retry until `start_deadline`. After it, ABANDONED. | Retry with the same event, until `start_deadline` |
| P | R | Pre-spawn measurements E1 to E8 match the release manifest (§13.3). Run start event is accepted by the log, keyed by `claim_entry_hash` | Publish the run start event, which carries `pre_spawn_identity_digest` | Measurement fails: no run start. Remain in P until `start_deadline`. Log refuses a duplicate key: the run does not start, and the duplicate is raised (§18.5). | Measurement and publication retried with identical content, until `start_deadline` |
| R | K | `STH_s` verified. Spawn succeeds. The open frame is durable. | Spawn the server with pipes the collector owns. Write the open frame. | Spawn fails: no process. **No re-spawn under the same claim.** The run is INTERRUPTED at `seal_deadline`, with no evidence. | None |
| K | F | Every planned request has a reply or an error frame. Or the capture is closed for a reason in §18.6. | Determine completeness (§12.7). Record the reasons. | Crash: §18.6 | None for the same claim |
| F | M | Capture closed | Assemble the body. Compute `body_digest`. | None: the step is local | Ordinary |
| M | Q | Commitment event published (B4a), and included in `STH_k`, within `seal_deadline` | Publish `real-seal-commitment-v1` with `body_digest` | Log unavailable: retry the same event until `seal_deadline`. Then INTERRUPTED. | Retry with the identical event |
| Q | G | Gateway verifies the commitment's inclusion, and that the claim has no other body (§19.4). The KMS signs. | Gateway signs `S_in`, records `(claim_entry_hash, body_digest, signature)`, publishes a signature event | KMS unavailable: retry with the same body digest until `seal_deadline`. A different body is refused. At the deadline: INTERRUPTED. | Retry with the same body digest only (D23) |
| G | T | Timestamp token over `manifest_digest` obtained | Request the token | TSA unavailable: retry until `anchor_deadline`. Then REFUSED(UNANCHORED). | Retry with the same digest |
| T | A | Manifest event included in `STH_m`, with proofs to the ledger head | Publish `real-manifest-leaf-v1` | Log unavailable: retry until `anchor_deadline`. Then REFUSED(UNANCHORED). | Retry with the same digest |
| A | V | Anchors complete | Run V0 to V13 | Verifier cannot reach roots: UNAVAILABLE (not final) | Retry |
| V | Terminal | V13 | Record the result in the scoring ledger (§5.6.1) | Scoring ledger unavailable: no result recorded | Retry |

**Forbidden transitions.** No transition returns to U. No transition leaves P, R, or K for a second spawn. No transition signs a second body for a claim. No transition changes a published event.

## 18.4 Terminal outcomes are computed from the log

| Condition on the published log, at the given time | Outcome |
|---|---|
| Claim event present, no run start by `start_deadline` | ABANDONED |
| Run start present, no commitment by `seal_deadline` | INTERRUPTED |
| Commitment present, no signature by `seal_deadline`, where the signature is required (D23) | INTERRUPTED. The body is kept unsigned. |
| Signed, no manifest event by `anchor_deadline` | REFUSED(UNANCHORED) |
| Manifest event present, verifier returns REFUSED | REFUSED(codes) |
| Manifest event present, verifier returns VERIFIED | VERIFIED, with trust class TRUSTED |

Because each row depends only on published events and deadlines, a reviewer can reproduce every outcome from the log, without the operator's files.

## 18.5 Duplicate run attempts

Two attempts for one claim are prevented in two layers.

1. **Prevention.** The run-start event is keyed by `claim_entry_hash`. The log must refuse the second publication (assumption AI-4). The second collector then does not spawn.
2. **Detection.** If the log does not enforce keyed uniqueness, two run starts can both be published. The verifier finds both, and refuses both runs with `DUPLICATE`. Neither run is scored, and both are recorded.

A claim is never reusable after its run has started, whether the run succeeded, failed, or was refused. A new run needs a new authorisation (§06.2).

## 18.6 Failure scenarios

Each row is a scenario named by the review, with its state path and its outcome.

| Scenario | State path | Outcome | Notes |
|---|---|---|---|
| Crash before the claim is published | U → C | C until `start_deadline`, then ABANDONED | The claim stays consumed. No run occurred. |
| Claim published, collector crashes before the run start | P | ABANDONED at `start_deadline` | Not reusable. |
| Run start published, crash before spawn | R | INTERRUPTED at `seal_deadline` | No re-spawn under the same claim. |
| Spawn fails | R | INTERRUPTED | Same as above |
| Crash during capture | K | INTERRUPTED. **A recovery seal is permitted only as incomplete** (D24): the durable frames are sealed with `completeness: incomplete` and reason `collector_crash`, and the verifier returns REFUSED(INCOMPLETE, INTERRUPTED). | The recovery seal is written by the same collector identity, on the same host. If the host is lost, no seal exists, and the run is INTERRUPTED from the log alone. |
| Crash after capture, before the body | F | Treated as crash during capture | |
| Missing stdout | K → F | Incomplete. Reason `stdout_absent`. Refused with `INCOMPLETE`. | A stream file that does not exist, or that has no frames for a planned request, is a capture defect (§12.6). |
| Missing stderr | K → F | Incomplete. Reason `stderr_absent`. Refused with `INCOMPLETE`. | Stderr is a stream too. Absence is recorded, not assumed empty. |
| Server exits before all replies | K → F | Incomplete. Reason `process_exit`. Refused with `INCOMPLETE`. | The exit code and the signal are recorded as a frame, as a status object. |
| Malformed frames | K | Recorded as frames with parse status. Blocking when the frame is a planned reply: `PARSE`. Frames with a broken header or length: `FRAME`. | Never dropped (§12.5, §12.6) |
| Signing failure | Q → Q | Retry with the same body digest until `seal_deadline`. Then INTERRUPTED. | D23. The fail-closed outcome is retained. The change is only the retry, and it is limited to the committed body. |
| Timestamp service unavailable | G → G | Retry until `anchor_deadline`. Then REFUSED(UNANCHORED). | Sealed, not anchored: integrity holds, scoring does not. |
| Post-run anchor failure (log) | T → T | Retry with the same manifest digest until `anchor_deadline`. Then REFUSED(UNANCHORED). | |
| Post-run anchor failure after a valid timestamp | T | As above | |
| Duplicate run attempt | R | Second start refused by the log, or both refused by the verifier with `DUPLICATE` | §18.5 |
| Expired claim | C or P | ABANDONED at `start_deadline` | Not reusable. A new authorisation is required. |
| Expired claim, run started | R, K, F, Q | INTERRUPTED at `seal_deadline` | Not reusable |

## 18.7 Answer to the review's question: execution starts, evidence publication fails

The run has a published run start (R) and a spawned process (K). Evidence publication then fails. The outcome depends on where the failure occurs, and it is always fail-closed:

- If the frames are durable and the collector can seal them, a recovery seal records the incompleteness, and the verdict is REFUSED. The incompleteness is itself a published fact.
- If the frames are lost with the host, no seal exists, and the outcome is INTERRUPTED. It is computed from the log alone (§18.4).

In neither case is the claim reusable, and in neither case does the operator write the outcome.

## 18.8 Assumptions

| ID | Assumption | If it fails |
|---|---|---|
| AI-1 | The log accepts a run start, and refuses a duplicate key (AI-4) | §18.5 layer 2 applies, and both runs are refused |
| AI-2 | The collector's identity is bound to its host, and the host's measurement is attested (§19.3) | A run can be started elsewhere under the collector's name |
| AI-3 | The deadlines are fixed in policy before the claim is consumed | An outcome depends on a deadline the operator chose |
| AI-4 | The log supports keyed uniqueness: a second publication for an existing key is refused | Duplicate runs are detected, not prevented |
| AI-5 | The log's tree-head time is a bounded clock (R11) | Deadlines drift |
