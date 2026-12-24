# E-REAL raw-evidence provenance: design (F.7, revised in F.7.1 and F.7.2)

**Status: design only.** Nothing here is implemented, authorised, or trusted. Architecture defaults D1 to D3 are adopted as architecture, with no party or provider selected. D10 is decided and not implemented. Trusted scoring remains REFUSED in this environment. No implementation GO is recommended. Nothing is committed or pushed.

## Architecture defaults

- **D1.** Evidence acquisition and attestation are controlled by an independent operator, and the collector runs on its host (configuration C4, §11).
- **D2.** The acquisition key is non-exportable, in KMS or HSM, and signs only through a signing gateway run by the independent operator. The scope is bound to the key. The gateway signs one body per claim, and every signature is published (§19).
- **D3.** Evidence publication goes to an independently controlled, witnessed, append-only transparency log, with an external timestamp. The run start is keyed by claim, and equivocation is detected by the witness rule and by checkpoints (§17.10, §18).
- **B1a and B1b.** The claim is published, and the run start is published, before any process starts (§18).
- **D10.** The dormant server start is removed from the supported interface, as an implementation requirement, within a three-tier export surface (§16.8, D30).

## Documents

| File | Content |
|---|---|
| `01-threat-model.md` | Principals, threats T01 to T42, classification, and the required-threat coverage |
| `02-evidence-lifecycle.md` | The lifecycle stages, with their current and required states, and the correspondence to §18 |
| `03-evidence-envelope.md` | Envelope v1: the signed body, the signing input `S_in`, key-bound scope, run start and commitment, frame manifests, executable identity, and the release manifest |
| `04-trust-model-and-architecture.md` | Trust models M1 to M7, the recommended architecture, key custody and separation (K1 to K9) |
| `05-ledger-binding-and-verification.md` | The binding protocol B0 to B6, the verifier steps V0 to V13, and the mapping to the twelve checks of §14.4 |
| `06-failure-and-recovery.md` | Failure semantics, the complete refusal-code registry, and unavailability (provisional codes marked) |
| `07-residual-risks-and-migration.md` | Assumptions A1 to A14, residuals R1 to R20, the historical classes H1 to H4, and migration |
| `08-test-strategy-and-acceptance.md` | Test layers, the negative-test catalogue (N, P, X, A, U, L, S, D10, K, V, I, C series), and acceptance criteria |
| `09-unresolved-decisions.md` | The decision register D1 to D35, the open items OI-1 to OI-13, and the blockers |
| `10-traceability-matrix.md` | Weaknesses W01 to W56, and the trust guarantees G01 to G13, each with its control, verification, test, criterion, and residual |
| `11-attestation-semantics-and-principals.md` | The assurance levels I, R, A, X, and S; the placements C1 to C6; scope as a property of the key; principals and trust boundaries |
| `12-capture-protocol.md` | Original-byte capture: framing, streams, parse-failure records, and fail-closed completeness |
| `13-executable-identity.md` | Executable identity E1 to E8 |
| `14-trusted-scoring-interface.md` | The five trust classes, the trusted interface, the synthetic contract, and the downstream reporting contract |
| `15-decision-records.md` | D1, D2, D3, and D10 in full, with the F.7.2 amendments |
| `16-side-effect-inventory.md` | Every exported function with a side effect: its reachability, its capability class, and its disposition. Findings F-1 to F-14. |
| `17-cryptographic-protocol.md` | Canonical profile CJ1, byte-level hashing, the event objects, tree construction, timestamp semantics, the dependency order (no circularity), the attestation construction, equivocation and split views |
| `18-run-state-machine.md` | The authoritative state machine, its transitions, the deadline-computed outcomes, and the failure scenarios |
| `19-kms-signing-authorization.md` | D2 extended: non-exportability, workload identity, the gateway, the authorization policy, scope-bound keys, replay, audit, rotation, and independent control |

## Answers to the completion questions (F.7.2)

Each answer is conditional on the defaults and on the infrastructure assumptions AI-K1 to AI-K5 and AI-4, which are unmet in this environment. Where a control is missing, the answer says so.

| # | Question | Answer | Status |
|---|---|---|---|
| 1 | What precisely does the independent attestor prove? | For configuration C4: that the acquisition key signed a body `B`; that the frames of `B` were read from pipes the collector owned, from a process whose E1 to E8 measurements were taken at pre-spawn, post-spawn, and pre-seal and matched the release manifest (within §13.5); that the claim and the run start were witnessed before the spawn; and that the commitment and the manifest were published in that order. It does not prove the process's internal computation; the OS or hypervisor integrity (C6 is required); the correctness or truthfulness of the reply (S is never attested); the target's runtime state (R16); or that the collector's code is the release, unless it is measured (C6). | Conditional, with the stated limits |
| 2 | Can an operator obtain a signature for arbitrary evidence? | **No, for an operator who lacks the collector's workload identity.** The identity holder can obtain one signature per claim, for a body committed before signing. The scope is fixed by the key. Residual R15. | Conditionally no |
| 3 | Can the signing key be invoked outside the authorised collector? | **Not by the repository operator, and not by any principal outside the gateway's policy.** The key policy names the gateway, the gateway accepts only the collector's workload, and every signature is published and reconciled (§19.8). The residual is the holder of the workload identity, who runs on the collector's host. | Conditionally no |
| 4 | Can a published claim be consumed twice? | **Not under the design.** The local ledger is single-use. The run start is keyed by the claim (AI-4). The gateway signs one body per claim. The verifier refuses duplicates with `DUPLICATE`. Without AI-4, both attempts are refused, not prevented. The local single-use rule depends on the local ledger, which is protected only from B1a onward (R12). | Conditionally no. AI-4 unmet. |
| 5 | What happens when execution starts but evidence publication fails? | The run is in state R, then K. If the frames are durable, a recovery seal records the incompleteness, and the verdict is REFUSED (D24). If the frames are lost, the outcome is INTERRUPTED, computed from the log. In either case the claim is not reusable, and no operator writes the outcome (§18.7). | Specified. D23 and D24 decide the retry and recovery. |
| 6 | Can an untrusted result be mistaken for a trusted one? | On the supported surface, **no**: the class is computed by the producer, it is part of the output digest, and the reporting contract refuses any object without the class TRUSTED. Off the supported surface, **yes**, until the export tests and D30 are implemented (F-5, F-10). Residual R20. | No on the supported surface. Yes until D30. |
| 7 | Can an exported function bypass the intended authorization boundary? | **Yes, today.** Fourteen findings (F-1 to F-14, §16.7) list the exports: `run`, `networkChecks`, `clearStaleLock`, `consumeAuthorization` with a caller key, `signApproval` and `approveFreeze` with private keys, `executeLive`, `authorizeLiveRun` with its child process, `localChecks` with `bundle check`, and five unguarded script modules. **After D30 and the I-series, no** on the supported surface. Internal modules remain importable until then. | Yes today. Specified. |
| 8 | Can log equivocation or rollback go undetected? | **Yes, in three cases.** (a) A ledger rewritten before its first publication (R12). (b) A split view that no party compares (R14). (c) Witness collusion (R13). Rollback after publication is detected by any party holding an earlier checkpoint. Equivocation is detected when two heads are compared. | Specified. Three residuals remain open. |

**Conclusion.** The F.7.2 design answers the eight questions with controls, and it names the assumptions and the residuals. The current environment meets none of the infrastructure assumptions, so the trusted interface refuses every input, and the result is REFUSED. The design does not recommend an implementation GO. Its next step is the owner's decisions in §09 §9.2 and §9.6, beginning with the provider and party selections, which need separate review.

## Findings in F.7.2

1. **F.7.1 scope was self-asserted.** The scope was a field signed by the same key that signed everything else, so the key holder could assign any scope. Corrected: scope is bound to the key, and the verifier reads it from an out-of-band table (§19.6, §11.3).
2. **F.7.1 did not define the signing input.** The header was outside the proof of authenticity, so a relabelled scope would have verified. Corrected: `S_in` covers the body and the header (§17.8).
3. **F.7.1 had no run-start publication.** A run could start with no witnessed record. Corrected: B1b and the state machine (§18).
4. **F.7.1 made a signing failure final, with no recovery.** F.7.2 proposes a retry with the identical body digest, within the seal deadline, and keeps the fail-closed outcome. The decision is the owner's (D23).
5. **The canonical serialiser is not signing-safe.** `real-canon.mjs` accepts fractions and negative zero, and it relies on ECMAScript number formatting. Corrected: CJ1 (§17.2), subject to D33.
6. **The side-effect surface is wider than F.7.1 recorded.** The static inventory found fourteen findings (§16.7). Several are exported functions with side effects that were not in F.7.1's list. `make-freeze-real.mjs` overwrites the candidate on import.
7. **Trust classes did not exist.** The separation between synthetic, exploratory, and trusted outputs was a single equality test on a key. Corrected: five classes, computed by their producers, with a reporting contract (§14).
8. **Equivocation and split views were undefined.** Corrected: §17.10.
9. **The target's runtime state is not measured.** E8 covers the code tree only. This is residual R16, with decision D32.

## Boundaries held

No code was implemented. No key was generated, and nothing was signed or approved. No service was deployed, selected, or contacted. No network call was made. The inventory was built by reading source and by `grep` and `git grep` against HEAD, which read the repository and do not change it. No preflight, network-check, signing, oracle-regeneration, or live function was executed. No covered artefact, residue file, or historical evidence was changed. The candidate was not regenerated, and `freeze-real.json` does not exist. The E-SCOPE script was not run. Nothing was committed, pushed, or proposed as a PR.

## How to review

Read `11` first, for the assurance levels, placements, and the scope rule. Then `16`, the inventory, which is the factual basis of the findings. Then `17` (the protocol), `18` (the state machine), `19` (the signing authorization), and `14` (the trust classes). Then `05` (the binding), `10` (the guarantees), and `09` (the decisions).
