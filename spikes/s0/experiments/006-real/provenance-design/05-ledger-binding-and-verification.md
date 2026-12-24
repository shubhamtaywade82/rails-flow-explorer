# 5. Ledger binding and independent verification (revised in F.7.1)

This section is the ledger-binding specification. It defines how a run is bound to one claim, how the verifier checks that binding, and how the trusted scorer uses the result (§14.4). Refusal codes are defined in §06.3.

## 5.1 Binding protocol (F.7.2)

The protocol binds one run to exactly one claim. Every step is published or recorded before the next step uses it. The order is fixed by §17.7, and the states are defined in §18.

**B0. Authorization.** `authorizeLiveRun` verifies the authorization with the pinned key. It reads recorded digests, and it starts no process (OI-11).

**B1. Claim (local).** `consumeAuthorization` appends the claim to the local ledger, with its `not_after`. The local ledger is an input, and it is not the authority for run state (§18.1).

**B1a. Claim publication.** The claim event is published to the transparency log. The collector verifies its inclusion in a witnessed tree head `STH_c`, under the witness policy (D14). A failed or late publication leaves the claim in state C until `start_deadline`. Then the outcome is ABANDONED (§18.4).

**B1b. Run start.** The collector measures E1 to E8 at `pre_spawn`, against the release manifest. It publishes the run start event, keyed by `claim_entry_hash` (AI-4), and the event carries the digest of the pre-spawn measurements. No process starts until the event is included in a tree head `STH_s`, which the collector verifies.

**B2. Open.** The collector creates the run directory, named by `run_id`, in storage the collector controls. It writes the open frame, whose `prev_entry_hash` is `claim.entry_hash`. It spawns the server with pipes the collector owns (§12.3). E3 is measured at `post_spawn`. A spawn failure is terminal for the claim, and there is no re-spawn (§18.3).

**B3. Capture.** Each stdout and stderr chunk is written as a frame before it is parsed (§12.4). Each request is written to the request log before it is sent. The stream chains are rooted in the claim (§17.3).

**B4. Body.** The collector determines completeness (§12.7), re-measures E2 and E8 at `pre_seal`, and assembles the body `B`. The body references only objects of lower rank (§17.7). The collector computes `body_digest`.

**B4a. Commitment and signature.** The collector publishes the seal commitment event, which carries `body_digest`, and verifies its inclusion in `STH_k`. It then asks the signing gateway for the signature (§19.4). The gateway verifies the commitment, signs `S_in` with the acquisition key, and records the signature as a published event. If no signature is obtained, the request is retried with the same body digest until `seal_deadline` (D23).

**B5. Anchor.** The timestamp token is obtained over `manifest_digest`. The manifest event is published, with its inclusion proof in `STH_m` and a consistency proof from the ledger head recorded at claim time. The anchors are written into the envelope. Each external step retries with the same digest until `anchor_deadline` (§18.6).

**B6. Verify and score.** The verifier runs V0 to V13 (§5.3). `scoreTrusted` runs only on a VERIFIED bundle, and it accepts a run reference, not a path (§14.4). Its output names the `manifest_digest`, the claim's `entry_hash`, the verifier's fingerprint, and the roots' fingerprints, and it carries the class TRUSTED.

### Relationships

```
local ledger claim ──B1a──> K4 log: claim event ──> STH_c
                                                      │ B1b
                                                      ▼
K4 log: run start (key = claim_entry_hash) ──> STH_s ──> K1 spawns the server
                                                            │ frames (chains rooted in the claim)
                                                            ▼
body B (refs: frames, STH_s, E1–E8, claim-time ledger head) ──B4a──> commitment ──> STH_k
                                                            │
                                  K9 gateway signs S_in with the acquisition key ──> attestation
                                                            │ manifest_digest = H(B ∪ attestation)
                             ┌──────────────────────────────┴────────────────────────┐
                             ▼                                                       ▼
            K3 TSA token over manifest_digest                 K4 manifest event ──> STH_m
                             └──────────────────────────┬────────────────────────────┘
                                                        ▼
                     K6 verifier (V0–V13) ──VERIFIED──> K7 scoreTrusted (class TRUSTED)
```

## 5.2 Binding failures and codes

| Failure | Check | Code |
|---|---|---|
| Claim not published before spawn | Inclusion of `entry_hash` in a signed tree head (B1a) | `ROLLBACK` |
| Ledger rollback: the ledger does not contain `entry_hash`, or its head is behind the anchored head | Find the claim by `entry_hash`; compare with the anchored head | `ROLLBACK` |
| Ledger fork: two heads claim the same sequence | The anchored head's hash must equal the ledger's hash at that sequence | `ROLLBACK` |
| Edited ledger entry | Recompute each `entry_hash` from its canonical text | `CHAIN` |
| Claim inclusion or manifest inclusion invalid | Inclusion proof under the signed tree head and witnesses | `INCLUSION` |
| Log consistency fails | Consistency proof from the ledger head to the anchored head | `CONSISTENCY` |
| Cross-run replay: any `run_id` that differs | Equality of `run_id` across the claim, the directory, every frame, and the seal | `RUN_MISMATCH` |
| Open entry's `entry_hash` differs from the claim | Equality in V5(c) | `RUN_MISMATCH` |
| Replaced file: bytes differ from the recorded digest | Recompute the digest | `MODIFIED` |
| Unlisted file, including a temporary file | Directory listing compared with the capture log | `EXTRA` |
| Listed file absent | Capture log compared with the directory | `MISSING` |
| Frame defect: truncated, length mismatch, bad terminator, extra bytes | §12.6 | `FRAME` |
| Gap, reordering, or non-contiguous `stream_seq` (dropped or reordered frames) | §12.6 | `ORDER` |
| Duplicated frame | §12.6 | `DUPLICATE` |
| Planned reply not parseable as a JSON object or array, or invalid UTF-8 | Verifier's own parse (V11) | `PARSE` |
| Parsed view disagrees with the verifier's parse | V11 | `PARSE` |
| Missing reply with no error frame, or no seal | §12.7 | `INCOMPLETE` |
| Attempt stopped before a seal | State S3 | `INTERRUPTED` |
| Attestation missing, invalid, or from an unknown key | V2 | `UNATTESTED` |
| Scope lacks `acquisition` or `execution_environment`, or is `submission` or `receipt` | V2, §11.3 | `SCOPE` |
| Collector eligibility not C4 (or C6 under a future schema) | V3, derived from custody and proofs | `INELIGIBLE_COLLECTOR` |
| Executable measurement differs from the release manifest | V4 | `EXEC_PACKAGE_DIGEST`, `EXEC_INSTALL_MISMATCH`, `EXEC_PATH_MISMATCH`, `EXEC_TREE_CHANGED` |
| Measurement absent | V4 | `UNMEASURED` |
| Timestamp token absent, or no anchor | V7 | `UNANCHORED` |
| Timestamp outside the window | V7 | `TIME` |
| Freeze not FROZEN, or covered digest differs | Scorer step 3 | `FREEZE` |
| Plan or matrix digest differs, or a call differs from the plan | V12 | `PLAN` |
| Envelope structurally invalid (unknown member, wrong type, value outside the JSON domain) | V1 | `SHAPE` |
| Schema version not accepted | V1 | `UNKNOWN_VERSION` |
| Trust root invalid or fingerprint mismatch | V0 | `ROOTS` |
| Same run or manifest already scored with a different result | §5.6.1 | `REPLAY` |

Refusal codes are stable names. The verifier may report several codes for one run and reports all of them, but it never upgrades a refusal to a pass.

## 5.3 Verifier sequence

The verifier runs its steps in order. A failure stops the run for scoring, but later steps still run where they can, so that the report is complete. Each step names its codes.

- **V0. Roots.** Load the out-of-band bundle: the attestation key table, the TSA key, the log and witness keys, the release manifest (§3.7), the approval verifying key, and the verifier's and scorer's fingerprints. A root that cannot be reached is `UNAVAILABLE` (non-final). A root that is present but unsigned, unmatched, or with a mismatched fingerprint is `ROOTS` (final).
- **V1. Envelope.** Parse strictly. Refuse unknown members, a wrong `schema` (`UNKNOWN_VERSION`), a missing mandatory member, or any value outside the JSON domain (`SHAPE`).
- **V2. Attestation.** Verify the signature over `S_in` (§17.8), with `key_id` from the out-of-band table. The table binds `key_id` to one scope, and the header's `attestation_scope` must equal it. The key must have custody in KMS or HSM (D2), and the principal must be the one the key policy names (§19.5). Through the table, the scope must contain `acquisition` and `execution_environment` (§11.3). Failures: `UNATTESTED`, `SCOPE`.
- **V3. Eligibility.** Derive the configuration from the checks: C4 holds when V2 and V4 hold and the proofs of V5 and V6 hold. The label `collector.configuration_label` is compared with the derived value. A mismatch is recorded as a diagnostic. An ineligible derivation is `INELIGIBLE_COLLECTOR`. Schema v1 accepts C4 only. C6 needs a hardware-quote member, which v1 does not define, so a v1 verifier classifies C6 as ineligible.
- **V4. Executable identity.** Compare E1 to E8 with the release manifest. Compare `collector.release_fingerprint` (E5) with the out-of-band table. Require measurements at `pre_spawn`, `post_spawn`, and `pre_seal` for E2 and E3, with E3 equal at the two points of the spawn. Absent values are `UNMEASURED`. Mismatches use the EXEC codes in §06.3.
- **V5. Ledger, claim, and run order.** (a) Find the claim by `entry_hash` in the local ledger, and verify the ledger's chain from genesis to the head published at B1a. (b) Compare the claim's fields with the envelope's `claim` object. (c) Require that the open frame's `prev_entry_hash` equal `claim.entry_hash`, and that the body name the claim-time ledger head. (d) Verify `claim_inclusion` under the log's tree head and witness policy (D14). (e) Verify the order by log position: the claim event precedes the run start, the run start precedes the commitment, and the commitment precedes the manifest event, each with a consistency proof between their tree heads. Failures: `ROLLBACK`, `CHAIN`, `INCLUSION`, `RUN_MISMATCH`, and `DUPLICATE` when two run starts exist for one claim.
- **V6. Publication and checkpoints.** Recompute `manifest_digest`. Verify the inclusion of the commitment and of the manifest event under a witnessed tree head. Verify the consistency proof from the verifier's stored checkpoint, or from the claim-time ledger head, to that head (§17.10). Failures: `INCLUSION`, `CONSISTENCY`, `ROLLBACK`.
- **V7. Time.** Verify the TSA token over `manifest_digest` under the TSA root, and require its time to be at or after `signed_at`. Require every `received_wall` and `sealed_at` to lie in `[claimed_at, token_time + tolerance]`, with the tolerance set by D5. If no token exists, the result is `UNANCHORED`.
- **V8. Run identity and paths.** Require `run_id` to be equal in the claim, the envelope, the directory name, every frame header, and the seal. Require no symbolic links in the run directory tree, and no `relpath` with `..` or an absolute path.
- **V9. Files and digests.** Enumerate the directory. Refuse extra files (`EXTRA`, including temporary files). Recompute the digest and length of each capture-log artefact, the request log, the parsed view, and each stream file. Require equality with the capture log and the seal. Recompute each stream's chain and require equality with `chain_head`.
- **V10. Frames.** Check each frame against §12.4 and §12.6: the header line, `payload_len`, `byte_offset`, the terminator, `frame_sha256`, `stream_seq` contiguity, duplicates, `received_mono` order, and the absence of extra bytes after the last frame.
- **V11. Parse.** Parse each verified payload with the verifier's pinned parser. The stored `parsed_view` must equal the verifier's result, or the result is `PARSE`. A planned reply that does not parse as an object or array, or that is invalid UTF-8, is `PARSE`. A non-planned frame is recorded without refusal.
- **V12. Completeness and plan.** Require `seal.completeness` to be `complete`, and the seal's counts to equal the recomputed counts (`INCOMPLETE`). Require each planned call to have exactly one correlated reply or error frame (§12.7), and `requests.count` to equal `calls_planned`. Recompute `plan_digest` and `matrix_sha256` from the committed files, and compare each call's name and arguments with `expectedPlan` (`PLAN`).
- **V13. Verdict.** VERIFIED only if every step passed. Otherwise REFUSED, with every code collected.

## 5.4 Trust boundaries of inputs

The verifier does not accept any input as evidence of its own correctness.

| Input | Trusted for | Not trusted for | Required check |
|---|---|---|---|
| Caller flags, such as `verified: true` or `trusted` | Nothing | Everything | Ignored. The verifier has no parameter that bypasses a check. |
| Digests stored in the envelope | Nothing until recomputed | Anything | Recomputed from the bytes (V9, V10) |
| Repository-local trust-root declarations, such as a key or pin in a tracked file | Nothing | Anything | Ignored. Roots come only from the out-of-band bundle (V0). |
| Collector assertions: `local-checks.json`, `run-status.json`, the release fingerprint, `collector.configuration_label` | Claims | Any decision on their own | Compared with measurements and proofs, or recorded as unverified |
| The ledger file | Only the entries that match the published head | The head, unpublished | V5 chain and proof checks |
| The TSA token | The time it proves, under its root | Content | V7 root check |
| The stored `parsed_view` | A diagnostic | Scoring | Replaced by the verifier's parse (V11) |
| The scorer's `code_sha256` | Diagnostics | Trust in the scorer | Not used for any decision |
| Any file in the run directory | Its bytes, once recomputed and matched to an entry | Its content's correctness | Digest and chain checks |

## 5.5 Verdicts

The verifier has two verdicts. **VERIFIED** means every step passed, and the bundle may be scored. **REFUSED** means at least one step failed, and the bundle may not be scored. A run that is partly verifiable is REFUSED, with the codes that show which part.

A verifier's output is itself a claim. It is trusted only when the verifier release is the one whose fingerprint is in the out-of-band table, and when the scorer records that fingerprint. Each verifier output also states its trust class (§14.3). A bundle that passes V0 to V4 and V8 to V12 is ACQUISITION_ATTESTED at most. Only a bundle that passes every step, and that `scoreTrusted` records, is TRUSTED.

## 5.6 Mapping to the trusted checks (§14.4)

| §14.4 check | Performed by | Verifier steps | Codes |
|---|---|---|---|
| 1. Roots | K6 | V0 | `ROOTS`, `UNAVAILABLE` |
| 2. Verifier and scorer fingerprints | K6 | V0 | `ROOTS` |
| 3. Experiment identity and freeze | K7 gate, and V1 | V1 (experiment); gate (freeze) | `SHAPE`, `FREEZE` |
| 4. Run identity | K6 | V8 | `RUN_MISMATCH` |
| 5. Evidence manifest | K6 | V9, V10 | `MODIFIED`, `EXTRA`, `MISSING`, `FRAME`, `CHAIN` |
| 6. Ledger claim | K6 | V5 (a, b) | `ROLLBACK`, `CHAIN` |
| 6a. Pre-run publication and order | K6 | V5 (d, e) | `INCLUSION`, `ROLLBACK`, `DUPLICATE` |
| 7. Manifest-to-claim association | K6 | V5 (c), V2 | `RUN_MISMATCH`, `UNATTESTED` |
| 8. Sequence and completeness | K6 | V10, V12 | `ORDER`, `DUPLICATE`, `INCOMPLETE` |
| 9. External anchor and inclusion proof | K6 | V5 (d), V6, V7 | `INCLUSION`, `CONSISTENCY`, `UNANCHORED`, `TIME` |
| 10. Replay prevention | K7 scoring ledger | §5.6.1 | `REPLAY` |
| 11. Plan and matrix | K6 | V12 | `PLAN` |
| 12. Scoring | K7 | After 1 to 11 pass | none |

### 5.6.1 Scoring ledger (replay prevention)

The scoring ledger is a separate append-only store. Its records are keyed by `(manifest_digest, run_id)`, and each holds `claim_entry_hash`, `verifier_fingerprint`, `scorer_fingerprint`, `roots_fingerprint`, `verdict`, `codes`, `output_digest`, and `recorded_at`.

- **Final results only.** A SCORED result is recorded. A REFUSED result is recorded when its codes are final. The codes `UNAVAILABLE` and `UNANCHORED` (while anchors may still arrive) are not final and are not recorded. A later verification may then reach a different verdict.
- **Identical repeats.** A request whose fields match a stored record returns the stored output, without recomputation.
- **Conflict.** A request whose verifier, scorer, or roots fingerprint differs from the stored record, or whose verdict differs, returns `REPLAY`. So does a second `manifest_digest` for a `run_id` that already has one.
- **Anchoring.** The scoring ledger's head is published to K4 after each record, in the same way as K5.
- **Limit.** The initialisation and partial-write recovery of this store are F.8 items (D13). Until D13 is decided, a rewritten scoring ledger before its first publication is not detected, and the residual is R12 (§07.2).

## 5.7 The scoring input

`scoreTrusted` accepts a bundle only if V13 returns VERIFIED for it. Its output records:

- the envelope's `manifest_digest`,
- the claim's `entry_hash`,
- the verifier's release fingerprint and verdict,
- the fingerprints of the roots used,
- the scorer's own release fingerprint.

The scorer must not accept a directory path. The existing `scoreRawDir({ rawDir, freezePath })` accepts one (`run-score-real.mjs:15`), so the design replaces it. That replacement is part of any implementation, and §14.6 tests it.

## 5.8 Assurances the verifier cannot give in the current environment

The verifier is only as strong as its roots and anchors.

- **The roots cannot be made independent here.** Every root would be generated and held by the operator, so V0 could be satisfied by a fabricated bundle.
- **No publication exists.** Without a published head, V5(d) and V6 have nothing to check against, and the verifier refuses with `INCLUSION` or `UNANCHORED`.
- **No independent collector exists.** V2 and V4 could be satisfied by the operator.

**Predicted result for the present environment.** K1 refuses at B1a before any server starts, because no claim is published. Any directory that exists is REFUSED. This is the correct outcome. A verifier that returned VERIFIED here would be wrong.
