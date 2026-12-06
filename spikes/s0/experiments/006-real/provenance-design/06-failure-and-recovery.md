# 6. Failure and recovery semantics (revised in F.7.1)

This section defines what each failure means and what may be done about it. The governing rule: **evidence that is incomplete or unverifiable is refused and kept. It is never repaired, re-run into, resealed, or scored in part.**

Ledger initialisation recovery and ledger partial-write recovery are not designed here. They are F.8 items (D13). The evidence-side semantics below stand on their own, and they name the ledger only where the evidence depends on it.

## 6.1 States

| State | Meaning | Scoring allowed |
|---|---|---|
| S0 `UNCLAIMED` | No claim consumed. No evidence exists. | No |
| S1 `CLAIMED` | A claim is consumed, and its publication is not yet verified. No capture has been written. | No |
| S2 `CAPTURE_OPEN` | The `open` entry is written, and the server is running under K1. | No |
| S3 `INTERRUPTED` | The attempt stopped before a sealed record: a crash, an error, a timeout, a failed publication check, or a failed signing. | No |
| S4 `UNSEALED` | Every planned capture is written, and the body is assembled, but it is not yet signed. | No |
| S5 `SEALED` | The seal is signed. Anchors do not yet exist. | No |
| S6 `ANCHORED` | The timestamp token and the log publication exist. | Only if V13 returns VERIFIED |
| S7 `VERIFIED` | V13 has returned VERIFIED for the bundle. | Yes, through `scoreTrusted` |
| S8 `REFUSED` | V13 has returned REFUSED, with codes. The bundle is retained and quarantined (§6.4). | No |

## 6.2 Transitions (F.7.2)

The authoritative transitions are in §18.3. The table maps the F.7.1 state names S0 to S8 onto the F.7.2 states of §18.2. The second table lists the transitions whose failure semantics changed in F.7.2.

| F.7.1 state | F.7.2 state or states | Meaning |
|---|---|---|
| S0 `UNCLAIMED` | U | No claim consumed |
| S1 `CLAIMED` | C, then P | Claim consumed locally, then published |
| S2 `CAPTURE_OPEN` | R, then K | Run started and capturing |
| S3 `INTERRUPTED` | ABANDONED or INTERRUPTED (terminal) | Stopped before sealed evidence |
| S4 `UNSEALED` | F, M, Q, G | Captured, committed, and signed, as applicable |
| S5 `SEALED` | T, then A (pending) | Signed and timestamped, not yet anchored |
| S6 `ANCHORED` | A, then V | Anchored, and being scored |
| S7 `VERIFIED` | Terminal, class TRUSTED | Verifier returned VERIFIED, and `scoreTrusted` recorded it |
| S8 `REFUSED` | Terminal, class REFUSED | Verifier returned REFUSED |

| From | To | Trigger | Allowed |
|---|---|---|---|
| R | INTERRUPTED | Spawn fails, or no commitment by `seal_deadline` | Yes. **No re-spawn under the same claim.** |
| P | ABANDONED | No run start by `start_deadline` | Yes |
| K | F, with incomplete reasons | Crash, absent stream, or process exit (§18.6) | Yes |
| K | Recovery seal, REFUSED | Crash during capture, with durable frames (D24) | Yes, recorded as incomplete |
| Q | G | Signature obtained | Yes |
| Q | Q | Signature failed. Retried with the same body digest. | Yes, until `seal_deadline` (D23) |
| Q | INTERRUPTED | `seal_deadline` passes with no signature | Yes. Final for that body. |
| Any | U | Re-claim of the same run | **No** |

**Change from F.7.1.** F.7.1 made a signing failure final at once. F.7.2 permits a retry with the identical body digest, within the seal deadline, through the gateway's one-body-per-claim rule. After the deadline the outcome is fail-closed. The change is recoverable operation, and it does not weaken the fail-closed outcome. It is decision D23, and the owner decides it.

S3 is terminal for the claim. The ledger's rule, that "a claim is never undone", applies (`real-ledger.mjs` header).

## 6.3 Refusal code registry

This is the single list of codes. §05.2 uses these names. Class: O is operational, A accidental, M malicious (§01.3). A code is raised by the component named in the last column.

| Code | Meaning | Class | Raised by |
|---|---|---|---|
| `INCOMPLETE` | No seal, or a seal that is not complete | O | V12 |
| `INTERRUPTED` | The attempt ended in S3 before a sealed record | O | K1 |
| `MISSING` | A planned capture or a listed file is absent | A, O | V9, V12 |
| `EXTRA` | An unlisted file, including a temporary file | A, M | V9 |
| `DUPLICATE` | A repeated `capture_id`, `relpath`, or frame | A, M | V10 |
| `ORDER` | A gap or reordering in `seq`, `stream_seq`, or `received_mono` | A, O, M | V10 |
| `CHAIN` | An entry hash or stream chain differs from its recomputed value | M | V5, V9, V10 |
| `MODIFIED` | A file's digest differs from its entry | M | V9 |
| `FRAME` | A frame's header, length, terminator, or offset is inconsistent, or bytes extend past the last frame | A, O | V10 |
| `PARSE` | A planned frame is not parseable, or the stored parse disagrees with the verifier's | A | V11 |
| `RUN_MISMATCH` | A run identifier differs between the claim, the directory, an entry, or the seal | M | V5, V8 |
| `UNATTESTED` | No valid attestation | M | V2 |
| `SCOPE` | The attestation scope is `submission` or `receipt`, or lacks `acquisition` or `execution_environment` | M, A | V2 |
| `INELIGIBLE_COLLECTOR` | The derived collector configuration is not C4 | M, A | V3 |
| `UNANCHORED` | No valid timestamp or publication (pending or final, §5.6.1) | O | V6, V7 |
| `INCLUSION` | A claim or manifest inclusion proof is invalid | M | V5, V6 |
| `CONSISTENCY` | A consistency proof from the ledger head is invalid | M | V6 |
| `ROLLBACK` | The ledger does not contain the claim, its head is behind the anchor, or it forks | M | V5, V6 |
| `TIME` | A timestamp is outside its window | M, A | V7 |
| `ROOTS` | A root is invalid, unmatched, or has a mismatched fingerprint | M | V0 |
| `UNAVAILABLE` | A root, log, TSA, KMS, or scoring ledger cannot be reached. Not final. | O | V0, K1, K2, K3, K4, K7 |
| `UNKNOWN_VERSION` | The envelope's `schema` is not one the verifier accepts | A | V1 |
| `SHAPE` | The envelope or manifest is not strictly well-formed | A, M | V1 |
| `UNMEASURED` | A measurement is absent | O | V4 |
| `EXEC_PACKAGE_DIGEST` | E1: the `.gem` digest differs from the release manifest | M | V4 |
| `EXEC_INSTALL_MISMATCH` | E2, E4, E6, E8, or an E7 variable value: the installed tree, runtime, dependency, target checkout, or environment value differs | M | V4 |
| `EXEC_PATH_MISMATCH` | E3 or E7: a resolved executable path differs, or a forbidden variable is present | M | V4 |
| `EXEC_TREE_CHANGED` | E2 or E3: the installed tree changed between two measurements | M | V4 |
| `FREEZE` | The freeze is not FROZEN, or its covered digest differs | A | K7 |
| `PLAN` | The plan or matrix digest differs, or a call differs from the plan | M, A | V12 |
| `REPLAY` | The same run or manifest has a different recorded result | M | K7 |

**Status of the E4 to E8 assignment: provisional (OI-7).** F.7.2 introduces no new code. ABANDONED and INTERRUPTED are outcome names computed from the log (§18.4), and INTERRUPTED is the existing code.

**Mapping of the E4 to E8 codes.** §13.3 defines codes for E1, E2, and E3 only. This registry assigns E4, E6, and E8 to `EXEC_INSTALL_MISMATCH`, E7 to `EXEC_INSTALL_MISMATCH` for values and `EXEC_PATH_MISMATCH` for paths, and E5 to `ROOTS`. The assignment is a choice made here. It needs review with §13.3 (§09, OI-7).

## 6.4 Allowed and forbidden actions

**Allowed.**

- **Quarantine.** The run directory is left exactly as it is. A separate, append-only incident record, outside the directory, names the run, the state, and the codes. Moving the directory is not allowed, because the directory name is part of the identity.
- **Retention.** Refused and interrupted runs are kept for review, indefinitely, unless a policy says otherwise (D7).
- **Reporting.** The state and the codes are reported. The reason text is the verifier's, not the operator's.
- **Anchor retry.** A failed publication may be retried with the same digest until the deadline (D4).
- **Commitment-bound signing retry.** A failed signature may be retried with the identical body digest, until `seal_deadline` (D23).

**Forbidden.**

- Editing, deleting, or overwriting any file in a run directory after the `open` entry is written.
- Re-running into an existing directory. The live path already refuses an existing directory (`real-live.mjs:74`), and the design extends that rule to every writer.
- Resealing. The seal is written once. A corrected seal for the same run is not a seal, and the verifier refuses it.
- Requesting a signature for a body that has no published commitment, or a signature for a second body for one claim (§19.4).
- Backfilling. A missing record is not recreated from memory, from the oracle, or from a second run.
- Changing a claim's state, reusing a claim after a failed publication, or starting a new run under the same claim.
- Starting a server outside K1. A server started by any other process is not evidence under this design, and no code path in the supported interface may do it (D10).
- Scoring a partial bundle, or scoring a bundle the verifier has not returned VERIFIED for.
- Treating a REFUSED verdict as a request to fix the bundle and re-verify. The same bytes give the same verdict. A fixed bundle is a different bundle, with its own run.

## 6.5 Partial writes in the evidence

Non-frame artefacts (the open entry, the capture log, the request log, the parsed view, the status, and the seal) use a fixed procedure:

1. Write the bytes to a temporary name in the same directory.
2. `fsync` the file.
3. Rename it to the final name.
4. `fsync` the directory.

Frame files are different. They are append-only, and they are never renamed or rewritten. Each frame is written in one `write` where the platform allows, and then `fsync`ed before the next request (§12.8).

- A crash during step 1 of a non-frame artefact leaves a temporary file, which the verifier treats as `EXTRA`.
- A crash between steps 3 and 4 leaves a complete file whose directory entry may not be durable. The verifier treats it as a file that the capture log does not confirm, which is `MISSING` or `EXTRA`.
- A crash during a frame write leaves a truncated tail. The verifier records it as a `FRAME` defect (§12.6) and refuses.
- A final entry that is not newline-terminated, or that does not parse, is an `INCOMPLETE` capture, not a truncation to be repaired. The verifier never truncates a file to make it parse.

The current code does not follow this procedure. It writes each record directly to its final name with `writeFileSync` (`real-execution.mjs:58`), so a crash can leave a partial file under a valid name. The change belongs to the implementation stage.

## 6.6 Interrupted captures by stage

| Interruption point | State | Consequence |
|---|---|---|
| Before the claim is published (B1a) | S1 to S3 | No spawn. The attempt is recorded. The claim stays consumed. |
| After publication, before the `open` entry | S1 to S3 | No evidence. The attempt is recorded. |
| During capture, between a frame's header and its payload | S3 | `FRAME`. No seal. |
| During capture, after a complete frame but before its `fsync` | S3 | The frame may be absent or complete. Either way no seal, so `INTERRUPTED`. |
| After the last capture, before the seal | S3 | No seal. The verifier refuses for `INCOMPLETE`. |
| During the seal write | S3 | A partial seal fails to parse. Refused as `INCOMPLETE`. |
| During signing | Q, then Q or INTERRUPTED | No signature yet. Retried with the same body digest until `seal_deadline` (D23). |
| After the seal, before the anchor | S5 | Retried with the same digest. Refused as `UNANCHORED` if the deadline passes. |
| After the anchor, before scoring | S6 | No effect on the evidence. The verifier returns the same verdict on the same bytes. |

## 6.7 Operational failure against malicious change

The two need different responses, and the state machine keeps them apart.

- **Operational failure** (S1, S3, S4 signing, a timeout, a dropped connection, an unavailable service) is recorded as an interrupted attempt. It is expected, it is not an accusation, and it is not repaired.
- **Malicious or unexplained change** (`MODIFIED`, `CHAIN`, `ROLLBACK`, `RUN_MISMATCH`, `EXTRA`, `INCLUSION`, `EXEC_*`, or `REPLAY` on a sealed bundle) is recorded as a verification failure, is quarantined, and is reported for review. The response includes checking the other runs that share the same collector release, the same roots, and the same ledger.

A verifier must never reduce a malicious-looking refusal to an operational one. The codes differ, and the reports say so.

## 6.8 Relationship to the ledger and the scoring ledger

The evidence depends on two stores: the consumption ledger, at the claim (S0 to S1) and at the publication check (B1a), and the scoring ledger, at replay prevention (§5.6.1). When either is damaged, the evidence cannot be verified, and the verifier returns `ROLLBACK` or `CHAIN` for every run that depends on it. Ledger recovery would decide whether a damaged ledger can be restored. That decision is F.8's (D13), and this section does not make it. Until D13 is decided, a damaged ledger means every run that depends on it stays REFUSED.

## 6.9 Accounting rule

Every consumed claim must end in a recorded state: S3 (interrupted), or S5 to S8 (sealed, anchored, verified, or refused). No claim may be left without an accounted state. A claim with no sealed envelope is recorded as an interrupted attempt, and the published ledger shows it. The rule stops an operator from making an attempt disappear without rewriting a published head, which the publication in B1a and B5 is designed to prevent (§04.6, §07.2 R3, R9). The start window and the deadlines are policy values (D4, D6).

## 6.10 Unavailability of the attestor, the KMS, the log, the timestamp authority, and the witnesses

No component falls back to an operator-run collector, to a local key, or to an unpublished claim. Each unavailable component stops the step that needs it, and the effect is recorded. The table gives the behaviour.

| Component unavailable | When | Effect | State | Code | Retry rule |
|---|---|---|---|---|---|
| Collector host or attestor | Before claim consumption | Nothing is consumed. The readiness check that precedes consumption is a convenience and does not guarantee the later steps. | S0 | none | Ordinary. No run exists. |
| Collector | After consumption, before spawn | No evidence | P, then ABANDONED | `UNAVAILABLE` (pending) | The run start may be published until `start_deadline` (D6). Then ABANDONED (§18.4). No re-spawn after a run start. |
| Log (claim publication, B1a) | Before spawn | The claim is not verified as published. No spawn. | S1 to S3 | `UNAVAILABLE` (then `ROLLBACK` if the window passes) | Retried within the start window. The first verified publication is the only one that counts. |
| Collector | During capture | The attempt is interrupted. No seal. | S3 | `INTERRUPTED` | None. The claim is accounted (§6.9). |
| KMS or HSM | At signing | No signature yet | Q | `UNAVAILABLE` (pending) | Retried with the same body digest until `seal_deadline`. Then INTERRUPTED (D23). |
| Log or timestamp authority | After seal, before anchor | Seal is valid for integrity but has no anchor | S5 | `UNANCHORED` (pending) | Retried with the same `manifest_digest` until the deadline (D4). Then `UNANCHORED` (final). |
| Witness set | At anchoring or verification | A tree head without the required witnesses is not accepted | S5 or S6 | `UNAVAILABLE` (pending), then `INCLUSION` if it never reaches the threshold | Retried with the same head. No head is accepted without the threshold (D14). |
| Verifier roots | At verification | The roots cannot be read | S6 | `UNAVAILABLE` (not final) | Retried. The verdict is not recorded (§5.6.1). |
| Scoring ledger | At scoring | Scoring is not performed | S7 not reached | `UNAVAILABLE` | Retried. Nothing is recorded. |

**Consequences.**

- A run that is never anchored is REFUSED. Nothing shows that it was run correctly, and nothing shows when.
- A delayed anchor widens the time window, which is the residual R11. The window is bounded by the deadline of D4.
- An operator who runs the collector without the independent components produces a run labelled C2 or C3, which is not scored (§4.3). That is a refusal to use the design, not a fallback within it.

## 6.11 What this section does not decide

It does not decide the deadlines (D4, D6), the window tolerance (D5), or the witness threshold (D14). It does not decide ledger initialisation or partial-write recovery (D13). Those decisions are recorded in §09 and remain open.
