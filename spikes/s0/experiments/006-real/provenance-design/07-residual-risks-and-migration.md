# 7. Security assumptions, residual risks, historical evidence, and migration (revised in F.7.1)

## 7.1 Security assumptions

The design holds only while these assumptions hold. Each row states what happens if the assumption fails.

| ID | Assumption | If it fails |
|---|---|---|
| A1 | The attestation key is non-exportable, held in KMS or HSM, and used only under its policy (D2) | Every signature by the key is suspect. Revocation with an effective time (D17) is required. |
| A2 | The collector's release is pinned out of band, and its host, operator, and key administration are not the repository operator's (D1) | M5 reduces to M7 or M2. Fabrication before the seal becomes possible. |
| A3 | The timestamp authority is trusted, and its clock is correct within the tolerance (D5) | Backdating within the tolerance cannot be excluded. |
| A4 | The out-of-band roots are authentic, and their fingerprints were checked by a named person through a second channel (D19) | Every verdict is worthless. A forged root validates forged evidence. |
| A5 | The log is append-only and witnessed, and its operator does not collude with the producer (D3, D14) | Rollback and forks are no longer detected. |
| A6 | SHA-256 is collision-resistant for the lifetime of the evidence (D15) | Digest-based integrity fails for old evidence. |
| A7 | The server's installed files are those measured, and they are the files executed (E2, E3; §13.5) | A server modified after the second measurement is indistinguishable from the measured one. |
| A8 | The verifier and scorer are separate code, and the verifier cannot be changed by the producer after its fingerprint is pinned (D11) | Repository-level changes weaken verification silently (T10). |
| A9 | The collector owns the server's stdio pipes exclusively, and no other process on its host can read or write them (TB2) | A process on the independent host can inject or read frames (T22). |
| A10 | The KMS policy names the collector's principal and the envelope prefix, and the KMS administrator does not hold that principal (P4, TB4) | A KMS administrator can sign a body. This is a separation-of-duties failure. |
| A11 | The signing gateway enforces one body per claim, and it refuses a body without a published commitment (§19.4). Decision D29. | A second or unbound signature for one claim is produced |
| A12 | The log refuses a second run start for one claim key (AI-4). Decision D25. | Duplicate runs are detected by the verifier, not prevented |
| A13 | The collector's workload identity is non-transferable and bound to its host (AI-K2, §19.3). Decision D26. | A copy of the identity runs elsewhere, and its signatures cannot be told apart |
| A14 | Every signature by the acquisition key has a published event, and the independent operator reconciles them (§19.8). Decision D29. | An unpublished signature goes undetected |

## 7.2 Residual risks

The design does not eliminate these. Each needs an explicit acceptance before any scoring is trusted. The last column names the decision that owns the acceptance (§09).

| ID | Residual risk | Why it remains | Mitigation that reduces it | Owner |
|---|---|---|---|---|
| R1 | Collusion or compromise of the independent operator, its administrators, or the KMS administrator | No cryptographic control stops a party from signing what it was asked to sign | Separation of duties (D1, D2); audit of the KMS log; multiple witnesses (D14) | D1, D18 |
| R2 | A faithful transcript of a compromised or incorrect server | The server's correctness is not attested. A measured server that lies is attested as a server that lied. | Measured identity on an approved list (D8); independent reproduction of the base oracle (D12) | D8, D12, D18 |
| R3 | Runs performed outside the collector | They produce no evidence and no record, so they cannot be scored and cannot be seen | The collector refuses to start without a published claim (B1a). A run outside it is a non-result. | D6 |
| R4 | A bug in the collector's capture or seal before signing | The collector is trusted to capture correctly | Verbatim capture (§12); the transport tests (§08 P-series); independent review | D11 |
| R5 | Denial: the operator refuses to run | No evidence and no result. This is a denial of service, not a fabrication. | None needed for integrity. The protocol states that a refusal to run is a non-result. | none |
| R6 | Confidentiality of raw evidence. Replies contain excerpts of the upstream code. | The evidence is stored locally | Storage policy, retention policy, and the git-ignore boundary already in place | D7 |
| R7 | Algorithm lifetime. SHA-256 and Ed25519 are not permanent. | Cryptographic lifetime | Algorithm identifiers in the envelope, and a v2 path | D15 |
| R8 | Verifier defects. The verifier is new code. | New code has bugs | The test catalogue (§08), mutation testing, and an independent review before any VERIFIED result is used | D11 |
| R9 | Repeated attempts and selection | Several runs under one authorisation, or several authorisations, can be compared selectively | The accounting rule (§6.9); the scoring ledger (§5.6.1); the publication of heads | D6, D13 |
| R10 | Legacy artefacts cannot be authenticated retroactively | They were produced without any of this design | The classification of §7.4, and the migration classes of §7.5. They are never scored. | D9 |
| R11 | Time before the first publication or anchor | Evidence with no anchor has only the collector's clock | Publish and anchor as early as possible. The verifier refuses unanchored evidence. The deadline is set by D4. | D4, D5 |
| R12 | The consumption ledger or the scoring ledger is rewritten before its first publication | The rewrite is not visible until a head is published | Early publication; the recovery design is F.8 | D13 |
| R13 | Witness collusion, or a log fork that the witnesses do not detect | A witness threshold is a bound, not a proof | A threshold of independent witnesses (D14); consistency proofs checked by the verifier (V6) | D14 |
| R14 | A log presents different heads to different parties, and no comparison is made | Comparison is an action, and nothing in the protocol forces it | Witness single-head rule; checkpoints; gossip (D34, D35) | D34, D35 |
| R15 | The holder of the collector's workload identity obtains one signature per claim, for a body it built | The signature does not prove acquisition, and the identity is held on the collector's host | Non-transferable identity (D26); a measured collector (C6 where available); one body per claim (§19.4) | D26, D18 |
| R16 | The analysed application's runtime state (database contents, fixtures, environment outside the checkout) is not measured | E8 measures the code tree only | Measure or pin the state (D32). Until then, claims are limited to the code tree. | D32 |
| R17 | Two implementations of CJ1 diverge | The profile can be read in more than one way | Shared test vectors; a second implementation (AC-5) | D33 |
| R18 | Infrastructure assumptions AI-K1 to AI-K5, and AI-4, are not met | No key service, workload identity, gateway, or keyed log is available | No trust claim until they are met. The trusted interface refuses. | D25, D26, D28, D29 |
| R19 | The collector's host is lost after capture and before sealing, so the frames are lost | The durable frames exist only on that host until they are sealed | Publish frame digests to the log at intervals, within the scope of D24 | D24 |
| R20 | A downstream consumer presents an UNATTESTED or SYNTHETIC number as a verdict | Reporting is outside the verifier's reach | The reporting contract R1 to R6 (§14.6), and review | D18 |

## 7.3 What the residuals mean for a freeze

The candidate freeze covers the artefacts that the gate and the scorer read. Once the verifier, the envelope schema, the release manifest format, the collector, and `scoreTrusted` are part of the covered set, a freeze reviewed under this design would cover them. The residuals in §7.2 would still be open, so a freeze could not be presented as establishing the authenticity of evidence. Any freeze memo must state the residuals it accepts, and the owner's written acceptance of each (D18).

## 7.4 Historical evidence classes H1 to H4

The classes below apply to every item that exists in the repository and in the residue. They are the authority for how each item may be described. The classes do not change any byte.

| Class | Items | What the item establishes | What it does not establish | Association and qualification | Treatment |
|---|---|---|---|---|---|
| **H1. Base-only boot and tier probe** | `base-preflight-summary.json` (covered); `captures/raw/006-real-base-preflight/preflight-summary.json`, `tier-probe-raw.json`, `server-stderr.log` | One boot of the base checkout, and one tier probe, returned served responses in this environment, with zero search calls. The record is the output of the preflight function at HEAD (`3c014b7`, produced first by commit `47ee985`). | That the boot ran under a consumed claim. That the server's responses were correct. That the record is authentic. | Produced by a function that is not gated by a claim (`preflight-real-base.mjs:106` at HEAD). The covered summary is byte-identical to the residue copy. | Keep the bytes. Describe as operational history. Never a scoring input (D9). |
| **H2. Historical post-boot parity evidence** | Covered `rg-parity-base-post-boot.json` (schema v1, 78 results, `all_equal: true`, sha256 `8e2ab6ac…`); residue copy `captures/raw/006-real-base-preflight/rg-parity-post-boot.json`; covered `rg-parity-base-effective-ignore.json` (schema v2) | Parity between `rg` results and the recorded oracle, as the record states it | That the record was produced in the same run as the boot in any verifiable sense. The v2 record's association with any boot is not established. | The v1 record is associated with H1 **by co-location in one directory and by timestamps only**: the residue copy was written 16 s after the boot summary (17:48:27, then 17:48:43). No identifier, digest, or signature in either record names the other. It was written by an undocumented invocation. The v1 producer exists in `47ee985`. The current producer emits v2 and cannot reproduce v1. | Keep the bytes, unchanged. Do not rewrite or regenerate. The phrase "post-boot" is kept as a name with this qualification, and never as an attestation. |
| **H3. Synthetic and test evidence** | `captures/raw/006-real-e2e/` (606 files, fake-server output); `006-real-gate-tests/` (431); `006-real-review-d/` (129); other directories (178); the positive-control output of `test-real.mjs` | That the scorer's arithmetic and the test seams work | Anything about the upstream server | Written by tests, fake servers, or fixtures. The 560-file fingerprint covers the gate and review directories. The other directories are indexed with their digests (§7.5). | Non-evidence. Excluded from scoring. |
| **H4. Live evidence** | None | Nothing | Nothing | No `run-status.json` from a live run is present. No run directory exists under a consumed claim. | None to migrate. The first authorised run is born under this design. |

**Corrections to F.7.** F.7 said that the base preflight "establishes that the server boots and serves in this environment". That is replaced by the H1 statement above. The record shows what the boot returned. It does not show that the boot was authorised, that it was measured, or that it is authentic.

## 7.5 Migration classes A to E

Migration changes no bytes. It adds an index that records the class and digest of each item, and the H-class of §7.4.

**Class A: reproducible base artefacts.** `real-ground-truth.json` (regenerable by `extract-real-ground-truth.mjs`), `real-oracle-base.json` (`oracle-real.mjs`, from the base checkout), `call-matrix-real.json` (`make-call-matrix-real.mjs`, byte-identical on regeneration, verified in F.6.1), and `real-prediction-base.json` (a planning artefact). **Treatment:** keep. Deterministic regeneration is a correctness property, not authenticity. These items may be plan inputs, because any party can reproduce them. D12 decides whether an independent reproduction is required before any of them is used.

**Class B: operator-produced, unattested records (H1, and H2).** **Treatment:** keep the bytes. Index each item with its class, its digest, and the statement "operator-produced, unattested". Do not use any of them as a scoring input. Do not re-attest them in place. Re-attestation would be a new authorised run under this design, and it produces new evidence, not new labels on old evidence.

**Class C: test and synthetic residue (H3).** **Treatment:** keep, unchanged, because the residue is preserved. Classify as non-evidence. The verifier refuses any directory without a valid envelope, so these directories cannot be scored. The index records the digests of the directories that the 560-file fingerprint does not cover.

**Class D: live run evidence (H4).** None exists. Nothing needs migrating.

**Class E: the candidate.** `freeze-candidate-real.json` is stale (its recorded entries and the current covered set differ, as recorded in the register). It is regenerated only after the design, the implementation, and their tests are approved, and then reviewed as its own artefact.

## 7.6 Migration steps, once authorised

Each step is gated by its own approval. No step is taken by this design.

0. **Providers.** The owner selects the release authority, the independent operator, the KMS or HSM provider, the log, and the timestamp authority, each under a separate review (§15). No selection is made here.
1. **Index.** Write a legacy index that lists the Class A to C items with their digests and their H-classes. It changes no existing file.
2. **Registry.** Add an evidence-class registry that the verifier and the scorer both read. It names the classes and the verifier's acceptance rule. Residue directories are registered as H3, and nothing in H1 or H2 is accepted as scoring input.
3. **Removal of the dormant start (D10) and the correction of protocol §13 (D20).** Each is a separate, reviewed change, with its regression tests (§08, D10 series).
4. **Implementation.** Build the release manifest format, the collector (K1, with the frame writer), the verifier (K6), and `scoreTrusted` (K7). Each is its own reviewed change, with its tests (§08).
5. **Test run.** Run the full catalogue (§08) against the implementation, with test keys and roots injected through the seam and never pinned.
6. **Authorised run.** One run, under a new authorisation and a new claim, in a new directory named by its run identifier, with K1 on the independent host. If no independent host exists, the run is labelled `configuration_label: C2` or `C3`, and it is not scored.
7. **Seal, anchor, verify.** The seal, the timestamp token, the publication, and the verifier's verdict.
8. **Candidate.** Regenerate the candidate over the new covered set, and review it as a separate artefact.

## 7.7 Coverage implications

Adding the verifier, the envelope schema, the registry, the release manifest format, the collector, and `scoreTrusted` to the covered set changes the covered digest. A candidate regenerated before that change would not cover them, which is why the candidate must be regenerated after the implementation, not before. The removal of D10 changes covered files, and so does the correction of protocol §13 (D20). The protocol, the register, and the design documents are covered or not as their role decides. This design directory is not covered: it is a design, and a covered design would make every edit to it invalidate the candidate.
