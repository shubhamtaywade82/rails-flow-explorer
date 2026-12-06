# 14. Trusted scoring interface and trust classes (F.7.2)

## 14.1 Requirement

Scoring must never accept an arbitrary directory as trusted evidence. Every output must state its trust class, and no downstream consumer may present an output as an E-REAL verdict unless its class is TRUSTED. The supported surface must make the wrong call impossible to write, and the trust class must be computed from the inputs, not supplied by the caller.

## 14.2 The current surface, and why it does not meet 14.1

The inventory of `16-side-effect-inventory.md` shows the following.
- `scoreRawDir({ rawDir, freezePath })` (`run-score-real.mjs:15`) accepts any directory. The trusted path is selected only by the pinned key being non-null. Nothing else distinguishes a result.
- `evaluateRawDir` (`real-score-core.mjs:103`) is exported. It accepts a caller-supplied freeze and a caller-supplied verifying key. Its output is trusted only when that key is the pinned key, which is a value comparison, not a boundary.
- `scoreWithTestAuthority` (`real-test-seam.mjs:41`) is exported from a test seam, and it scores with a caller key. Its output is labelled diagnostic in a comment only.
- The HEAD `scoreRawDir` accepted caller-supplied ground truth, matrix, oracle, and input paths.

The separation of synthetic, exploratory, and trusted outputs is therefore by convention and by a single equality test. F.7.2 replaces that with separate functions, separate schemas, and a class field that is part of the output digest.

## 14.3 The five trust classes

Each class is a closed enumeration value. Each output carries exactly one. The class is computed from the inputs by the function that produces the output, and it is included in the output's digest (§14.6, R3).

| Class | Meaning | Required inputs | Producer | Schema | Reportable as an E-REAL verdict |
|---|---|---|---|---|---|
| **SYNTHETIC** | Built from fixtures, a fake server, oracle-derived replies, a test seam, or a test key. Not a result about the experiment. | Any input that carries a test marker: a test seam, a test root, a test key, or an oracle-derived reply set | `scoreSynthetic`, in a test-only module (§16.8, tier 3) | `real-synthetic-v1` | Never |
| **UNATTESTED** | Scored from an arbitrary directory or caller-supplied records. No attestation was verified. | Any directory, or records held in memory | `scoreExploratory`, in a non-trusted module that no trusted module imports | `real-exploratory-v1`, with `trusted: false` and banner `EXPLORATORY_NOT_EXPERIMENT_OUTCOME` | Never |
| **RECEIPT_ATTESTED** | A verified signature whose scope is `receipt` or `submission`. Shows that a key holder signed bytes it received. Shows no acquisition. | A verified attestation with scope `receipt` or `submission`, under a key the out-of-band table binds to that scope | `verifyAttestation` | `real-attestation-v1` | Never. It may be reported as "submission signature verified", and nothing more. |
| **ACQUISITION_ATTESTED** | Acquisition and execution-environment scope verified under an eligible collector, with frames, plan, and executable identity consistent. The ledger binding, the log inclusion, or the timestamp is incomplete or absent. | Verifier steps V0 to V4 and V8 to V12 pass. V5 (claim and publication), V6 (log inclusion and consistency), or V7 (timestamp) does not pass completely. | `verifyAttestation` | `real-attestation-v1` | Never |
| **TRUSTED** | Every verifier step V0 to V13 passed, and the scoring ledger recorded the result. | All of V0 to V13, the scoring ledger record (§5.6.1), and the trusted interface's twelve checks (§14.4) | `scoreTrusted` only | `real-trusted-score-v1` | **Yes, and only this class** |

**What each class proves, and what it does not.** SYNTHETIC proves only that the scorer's arithmetic runs. UNATTESTED proves only that the given bytes produce the given numbers. RECEIPT_ATTESTED proves that a key holder signed the bytes. ACQUISITION_ATTESTED proves that a collector observed the bytes from a measured process, under the limits of §11 and §13.5. TRUSTED proves all of that, and that the observation is bound to one witnessed claim and one anchored manifest. None of the five classes proves that the server's answers are correct (§11.1, S level).

## 14.4 The trusted interface

`scoreTrusted({ runRef, freezeRef, rootsRef, scoringLedgerRef })` is the only function in the supported surface that can produce TRUSTED.

- **`runRef`**: `{ run_id, manifest_digest, claim_entry_hash, log_id }`. It names a run. It is not a directory, and the scorer resolves the evidence directory from `run_id` in its own store. A caller cannot supply a path.
- **`freezeRef`**: the approved freeze's covered digest and status, from the existing gate.
- **`rootsRef`**: the out-of-band roots bundle, identified by its fingerprint (§05.3 V0).
- **`scoringLedgerRef`**: the replay store (§05.6.1).

The output is `real-trusted-score-v1`. It carries `classification` (always TRUSTED on success), `verdict` (`SCORED` or `REFUSED`), `refusal_codes`, `manifest_digest`, `claim_entry_hash`, and the fingerprints of the verifier, the scorer, and the roots. Scoring numbers appear only when `verdict` is `SCORED`.

**Twelve mandatory checks, in order** (§05.6 gives the verifier steps for each):
1. Roots: `rootsRef` fingerprint matches the out-of-band value.
2. Verifier and scorer fingerprints match the out-of-band values.
3. Experiment identity: `experiment` is `E-REAL`, the freeze's covered digest matches, and the freeze status is FROZEN.
4. Run identity: `run_id` is equal in the envelope, every frame, the directory name, and `runRef`.
5. Evidence manifest: `manifest_digest` equals `runRef.manifest_digest`, and every frame digest and chain value is recomputed.
6. Ledger claim: the claim's `entry_hash` is found in the ledger, and the authorisation digest equals the one the gate verified.
6a. Pre-run publication: the claim event and the run start event are included in witnessed tree heads, in that order by log position (§17.6), and the run start precedes the first frame.
7. Manifest-to-claim association: the open frame carries the claim's `entry_hash`, the body names the claim's ledger head, and the signature covers both.
8. Sequence and completeness: frames are contiguous, counts equal the plan, and completeness is `complete` (§12.7).
9. Post-run anchor: the commitment and the manifest event are included in witnessed tree heads, with consistency proofs. The timestamp token verifies.
10. Replay prevention: the scoring ledger holds no conflicting record for this `manifest_digest` or `run_id` (§05.6.1).
11. Plan and matrix: the digests, recomputed from the committed files, equal the envelope's values.
12. Scoring: only after steps 1 to 11 pass.

If any step fails, the verdict is `REFUSED`, with every code collected, and no numbers are produced.

**What the interface cannot do.** It cannot make a run TRUSTED when the roots are unavailable, the log is unreachable, the attestor is absent, or the scoring ledger is damaged. In the current environment every call returns REFUSED. That is the expected result.

## 14.5 Synthetic scoring contract

- **Purpose.** Development, the test suites, and the reviewer's inspection of the arithmetic.
- **Location.** A test-only module (§16.8, tier 3). A static test proves that no production module imports it.
- **Inputs.** Any input is accepted, and the output is labelled SYNTHETIC if it contains a test marker. An input with no marker is labelled UNATTESTED and handled by §14.6.
- **Output.** `real-synthetic-v1`, with `classification: "SYNTHETIC"`, the banner `SYNTHETIC_NOT_EXPERIMENT_EVIDENCE`, and no field named `verdict` that uses the E-REAL vocabulary.
- **Rule.** Synthetic output cannot be converted to any other class. The trusted interface refuses its schema, and it checks the fixed `classification` value as well as the schema name.

## 14.6 Downstream reporting contract

These rules apply to every consumer of scoring outputs, including reports, dashboards, and reviews.

- **R1.** An E-REAL verdict (GO, NO-GO, INCONCLUSIVE, or REFUSED for the experiment) may be rendered only from a `real-trusted-score-v1` object whose `classification` is `TRUSTED`.
- **R2.** Before rendering, the consumer checks the schema, the classification, `manifest_digest`, `claim_entry_hash`, the verifier and scorer fingerprints, and the object's `output_digest`. Any check that fails means that the object is not an E-REAL verdict.
- **R3.** The `classification` field is part of the object's digest. Relabelling an object changes its digest, so an upgraded or downgraded class is detectable.
- **R4.** Every output that is not TRUSTED states its class in its first line. A report that includes a SYNTHETIC or UNATTESTED number must say so beside the number, and it may not present the number as recall, a verdict, or a GO or NO-GO.
- **R5.** An object with a missing or unknown class is refused.
- **R6.** No function in the supported surface converts an output of a lower class into TRUSTED. The only producer of TRUSTED is `scoreTrusted`, and it computes the class from its own verification.

**Answer to the question "can an untrusted result be mistaken for a trusted one?"** On the supported surface, no. The class is computed by the producer, it is in the digest, and the reporting contract refuses an object without the TRUSTED class. Off the supported surface, yes, for any module that still exports the functions of §16.5. That is finding F-10, and it is closed by the export tests in §08 (I-series), not by this section alone.

## 14.7 Export and surface tests

- The supported surface exports exactly `scoreTrusted`, `verifyAttestation`, and the collector entry (reachable only through its CLI and capability).
- `scoreRawDir`, `evaluateRawDir`, `loadRawDir`, `loadScoringArtifacts`, `scoreWithTestAuthority`, `scoreExploratory`, and `scoreSynthetic` are not exported from any module reachable from the supported surface.
- No production module imports a test seam, a fixture, or a fake server (§16.8).
- `scoreExploratory` is imported by no trusted module.

## 14.8 Assumption

A downstream consumer that does not apply R1 to R6 can present an UNATTESTED number as a verdict. The design cannot prevent that, and it records it as residual R20 (§07.2).
