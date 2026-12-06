# 1. Threat model (revised in F.7.1)

## 1.1 Scope

The assets are the raw evidence of an E-REAL run (the frames of each stream, the request log, the executable measurements, the manifest, the seal, and the attestation), the consumption ledger, the trusted and exploratory scorers and their outputs, the repository that holds the code and the plan, and the independent acquisition path that the architecture defaults require (`11`, `04`).

Out of scope: whether the server's answers are correct. The evidence can show what the server said. It cannot show that the server was right (R2, `07.2`).

## 1.2 Principals

The full principal list, with powers and limits, is in `11.4`. In brief: the owner and approver (P1), the repository operator (P2), the independent operator (P3), the KMS or HSM administrator (P4), the log operator (P5), the timestamp authority (P6), the upstream gem author (P7), platform vendors (P8), the verifier and scorer maintainers (P9), and optional witnesses (P10).

The current environment has a single operator, which is P2. Under the defaults, P2 must not hold the acquisition host, the key, or the anchors.

## 1.3 Classification

- **Class.** Malicious (M), accidental (A), or operational (O). Operational means a failure of a process with no intent: an interrupted run, a timeout, a dropped line, an unavailable service.
- **Impact.** The effect on the validity of a scoring result. **H**: a GO or NO-GO could rest on falsified or incomplete data. **M**: an INCONCLUSIVE, or a misleading diagnostic. **L**: noise.
- **Likelihood** is judged for the current environment, with a reason.
- **Detected today** asks whether the current code would notice the threat.

## 1.4 Threat register

| ID | Threat | Class | Impact | Likelihood (current) | Detected today | Mitigation under the defaults | Residual |
|---|---|---|---|---|---|---|---|
| T01 | Fabrication of run evidence by the repository operator | M | H | H. The operator holds the oracle, the plan, and the scorer. | No. The positive control (`test-real.mjs:2`) scores oracle-built replies as conforming. | Acquisition by the independent operator (D1); a signature by a non-exportable key (D2); publication to the log (D3) | Collusion (R1); a compromised acquisition host (R1) |
| T02 | Modification of records after capture | M, A | H | M–H | No. No digests exist (W02). | Frame digests, a stream hash chain, a sealed manifest, and the log publication made before scoring (`12`, `05`) | Changes made on the acquisition host before the seal (R1) |
| T03 | Replay of records from another run, plan, or session | M, A | H | M | No. No record carries a run identifier (W01). | Run identifier in every frame, the manifest, and the seal; the claim's single use; the scoring ledger (`14.4`) | Collusion (R1) |
| T04 | Substitution of instruments, queries, or environments | M, A | H | M | Partly. Plan arguments are checked by `score-real.mjs:126-149`. The environment is self-reported. | Measured executable identity (`13`), plan and matrix digests in the envelope, manifest pinned out of band | Measurement limits (`13.5`) |
| T05 | Missing, incomplete, or silently dropped evidence | A, O | H | H. Non-JSON stdout lines are dropped (`real-stdio.mjs:19-20`). | Partly. The scorer counts records but cannot see a dropped line. | Every line is a frame, including unparsed ones, with sequence and offset checks (`12.6`) | Silence by the server, which appears as a missing reply (`12.6`) |
| T06 | Ledger tampering | M | H | L–M | Partly. A single-entry edit breaks the hash chain. A rebuilt ledger passes. | Anchored ledger head in the log (`05`, D3) | Rebuild before the first anchor (R11) |
| T07 | Ledger rollback | M | H | M | No. The ledger's own header states that rollback is not detected (`real-ledger.mjs:15-18`, W16). | Consistency proofs against an external log (D3) | Rollback before the first anchor |
| T08 | Ledger truncation or reordering | M, A | H | L–M | Yes for single-entry changes. No for a regenerated ledger. | As T07 | As T07 |
| T09 | Modified collector code | M, A | H | M | Partly. The scorer fingerprints only its own files (`real-score-core.mjs:83`, W25). | The collector's release fingerprint in an out-of-band release manifest (`03.7`, `13.3` E5) | Deployment refusal is not verifiable by the verifier (`13.3`) |
| T10 | Repository modification that weakens verification | M | H | H | Partly. The covered digest covers many files, but the verifier's roots are not in it. | Verifier fingerprint and roots out of band; verifier code in the covered set (`08`) | Unreviewed changes to the covered set |
| T11 | Trust-root substitution inside the repository | M | H | H in principle. Not exploitable while the approval pin is null. | No. | Roots arrive out of band, and their fingerprints are checked through a second channel (TB6) | Compromise of that second channel |
| T12 | Signing-key compromise | M | H | L–M | No. | Non-exportable keys (D2), key versions, and revocation with an effective time | Compromise before revocation; KMS policy misuse |
| T13 | Incorrect attribution to an experiment or claim | A, M | H | M | No. The operator chooses the directory (`real-live.mjs:70-80`, W07). | Attribution only through the run identifier and the claim's entry hash (`05`) | Collusion (R1) |
| T14 | Timestamp manipulation | M, A | M–H | M | No. The start time comes from the collector's clock (`real-execution.mjs:48`, W19). | Log time and a timestamp token bound the times; the verifier checks the window (`05.3`) | Clock error inside the tolerance (A3) |
| T15 | Ungated server start in committed code | O, M | H if reached | L. Nothing imports it. | Not reachable. Absent from the working tree; present at HEAD. | Removal under D10 (`15`) and an inventory test (`08`) | None once D10 is implemented |
| T16 | Gem or server substitution | M, A | H | M | No. Only the installed version string is checked (`real-local-checks.mjs:35`, W11). | Measurement of the package, the installed tree, and the loaded executable against the out-of-band manifest (`13`) | Time of check to time of use (`13.5`) |
| T17 | Residue and test output mistaken for evidence | A, M | M | H. 1,348 files sit under `captures/raw`, 606 of them from the fake server. | Naming only. | An evidence registry (`07.4`). The trusted interface takes a run identifier, not a path (`14`). | Misfiling by someone who ignores the registry |
| T18 | Verifier misuse by implementation | M, A | H | M, during implementation | Not applicable yet. | Explicit refusal rules (`05.4`), enforced by the tests in `08` | Implementation defects |
| T19 | Benign corruption: disk error, partial write, interrupted process | A, O | M | M | Partly. A partial JSON file fails to parse. A complete wrong one does not. | Atomic writes, fsync, digests, and refusal on mismatch (`12.8`, `06.5`) | Corruption that is hashed before it happens |
| T20 | Collusion between the repository operator and the independent operator, the KMS administrator, the log operator, or the timestamp authority | M | H | L–M, depending on separation | No. | Separation of duties across D1, D2, and D3 | Residual by definition (R1) |
| T21 | A signature over operator-supplied JSON presented as proof of server output | M, A | H | M | No. | The `attestation_scope` value `submission` is never accepted for trusted scoring (`11.3`) | Mislabelled reports, which are a reviewer's error |
| T22 | A passive relay's receipt presented as acquisition | A, M | H | M | No. | The acquisition requirement: the attestor issues the request and owns the pipes (`11.2`, C4) | A passive configuration still in use |
| T23 | The executing gem differs from the declared pinned artefact | M, A | H | M | No (W11, W12). | Package, installed-tree, and loaded-executable checks (`13.3`) | TOCTOU; supply-chain compromise of the release |
| T24 | Signing-oracle abuse | M | H | L | No. | Key policy naming the collector's principal and the envelope prefix (D2) | Policy misconfiguration |
| T25 | Log operator collusion or a fork | M | H | L | No. | Witnessed tree heads, consistency proofs, and a pinned log key (D3) | Witness collusion |
| T26 | Parser divergence: scoring uses a different parse than the bytes | A, M | H | M | No. The collector's parse is what is stored (`real-stdio.mjs:17-19`). | Scoring uses only the verifier's parse of verified payloads, with a pinned parser (`12.9`) | A parser bug, which the tests in `08` target |
| T27 | Malformed or non-JSON output hidden | A, O | H | H | No (W05). | Every line is a frame (`12`) | Bytes the server never sends, which appear as missing replies |
| T28 | Exploratory output presented as a trusted experiment outcome | A, M | H | M | No. The positive control's output is a plain number. | A separate function and schema, a fixed `trusted: false`, a banner, and refusal by the trusted pipeline (`14.5`) | A reader who ignores the banner |
| T29 | Public scoring surfaces that accept a directory path | A, M | H | H (present) | No (W09). | Removed from the supported surface, with export tests (`14.6`) | Regression |
| T30 | Silent degradation: an unavailable attestor, KMS, log, or timestamp authority is replaced by an operator-run collector | O, M | H | M | No. | No fallback. Fail closed (`06`). | An operator who chooses not to run |
| T31 | A claim consumed twice, or a second run started under one claim | M, A | H | M | Partly. The local single-use rule is operator-controlled (R12). | Keyed run start (§17.4, AI-4); the verifier refuses duplicates with `DUPLICATE` (§18.5); the gateway signs one body per claim (§19.4) | R9, R12; AI-4 unmet |
| T32 | A run started without a witnessed claim publication or run start | M, A | H | M | No | B1a and B1b; the run start precedes the spawn (§18.3); order check V5(e) | Claim published and then withheld (R3) |
| T33 | Evidence lost after execution starts | A, O | M | M | No | Outcomes computed from the log (§18.4); recovery seal recorded as incomplete (D24) | Host lost with no durable frames (R19) |
| T34 | Duplicate signature, or a second body for one claim | M | H | L–M | No | One body per claim at the gateway (§19.4, rule 2); reconciliation of unpublished signatures (§19.8) | The holder of the collector's workload identity (R15) |
| T35 | An expired or abandoned claim is reused | M, A | H | L | No | `not_after` and `start_deadline` (§18.1); outcome computed from the log (§18.4); no reuse (§06.2) | Clock drift (R11) |
| T36 | An exported function bypasses the authorization boundary | A, M | H | H (present: F-1, F-3, F-4, F-8, F-10) | No | Three-tier surface (§16.8); export tests (§08, I-series) | Internal modules remain importable until D30 is implemented |
| T37 | Canonical encodings diverge across verifiers | A | H | M | No. `real-canon.mjs` accepts non-integers and negative zero. | CJ1 refusals (§17.2); shared test vectors (§08, V-series); a second implementation (AC-5) | Divergence in an implementation that shares no vectors |
| T38 | Log equivocation or split view | M | H | L | No | Witness single-head rule, checkpoints, and consistency (§17.10) | R14: two heads that are never compared |
| T39 | Rollback of the ledger or the published log, undetected | M | H | M | Partly. The ledger header states that rollback is not detected. | Publication and consistency proofs (§17.10); stored checkpoints | R12, before the first publication |
| T40 | An untrusted output relabelled, or presented as TRUSTED | M, A | H | M | No | Trust class in the output digest (§14.3, R3); reporting contract R1 to R6 (§14.6) | R20: a consumer ignores the contract |
| T41 | Target application state not measured: data, fixtures, or environment outside the checkout | A, M | H | M | No | E8 measures the code tree only (§13.3) | R16; D32 |
| T42 | Repository-controlled code executed during preflight: `bundle check` evaluates the Gemfile | M, A | H | M | No | Remove or isolate the check (OI-10, §16.2) | Until OI-10 is resolved |

## 1.5 Coverage of the required threat list

| Required threat | Register entries |
|---|---|
| Evidence fabrication by a local operator | T01 |
| Evidence modification after capture | T02 |
| Evidence replay across experiment runs | T03 |
| Evidence substitution between instruments, queries, environments | T04 |
| Missing or incomplete evidence records | T05, T19, T27 |
| Ledger tampering, rollback, truncation, reordering | T06, T07, T08 |
| Compromised or modified collector code | T09, T15, T16, T23 |
| Repository modifications that weaken evidence verification | T10, T11, T29 |
| Trust-root compromise and signing-key compromise | T11, T12, T20, T24, T25 |
| Incorrect attribution to an experiment or ledger claim | T13, T14 |
| Attestation semantics (added in F.7.1) | T21, T22 |
| Parser divergence (added in F.7.1) | T26 |
| Exploratory and synthetic output (added in F.7.1) | T28 |
| Unavailable independent services (added in F.7.1) | T30 |
| Claim and run lifecycle (F.7.2) | T31, T32, T33, T35 |
| Signing oracle and scope (F.7.2) | T21, T24, T34 |
| Side-effect exports (F.7.2) | T36, T42 |
| Canonical encoding (F.7.2) | T37 |
| Log equivocation and rollback (F.7.2) | T38, T39 |
| Trust-class confusion (F.7.2) | T28, T40 |
| Target state (F.7.2) | T41 |

Malicious threats are marked M. Accidental corruption (T19) and operational failure (T05, T15 when reached by mistake, T30) are kept apart, because the response differs: a malicious change is refused and quarantined, and an operational failure is recorded as an incomplete attempt (`06`).

## 1.6 What the register shows

The principal threat is the operator who holds the run's infrastructure. Every check that the current code runs (plan conformance, oracle agreement, the pin, the freeze) tests internal consistency, and none of them tests origin. The positive control shows that a directory built from the oracle is indistinguishable, to the current scorer, from one the server produced. Any defence therefore has to come from a party the repository operator does not control, or from an artefact it cannot produce.
