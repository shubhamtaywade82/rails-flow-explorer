# 9. Unresolved decisions and open items (revised in F.7.1)

Each decision has an owner's answer before the stage that needs it. Nothing here is decided by this design, except where the status says so.

**Status values.** ADOPTED: an architecture default, adopted in F.7.1, whose party or provider is not yet selected. DECIDED: decided in F.7.1, not implemented. RECOMMENDED: a default proposed here, for the owner to confirm. OPEN: the owner must decide. The owner column names a role, not a person.

## 9.1 Register

| ID | Decision | Status | Recommended default or position | Blocks | Owner |
|---|---|---|---|---|---|
| D1 | Evidence acquisition and attestation are controlled by an independent operator (K1 host, administration, deployment) | ADOPTED (default). Party not selected. | The independent operator is not the repository operator (P2). It runs the collector and holds no repository write access. | Any implementation review; trusted scoring | Owner (P1) |
| D2 | The attestation key is non-exportable, in KMS or HSM, controlled by the independent operator | ADOPTED (default). Provider not selected. Strengthened in F.7.2 by §19. | Non-exportable keys, operation-level policy, and audit (AI-K1). Gateway-enforced signing rules (§19.4). Scope bound to the key (D27). | Implementation; trusted scoring | Owner (P1), with the independent operator |
| D3 | Append-only transparency log with externally verifiable timestamping, controlled independently | ADOPTED (default). Log, witnesses, and timestamp authority not selected. | A witnessed log for tree heads, and a timestamp authority as a separate party. A network call to either is an upstream call and needs its own authorisation. | Trusted scoring | Owner (P1) |
| D4 | Deadlines: the anchoring deadline (R11, §6.10) and the first-anchor policy | OPEN | No scoring before the first anchor. Publish each claim and each seal immediately. A fixed anchoring deadline in the verifier's policy. | Trusted scoring | Owner |
| D5 | Clock tolerance for the window check (A3, V7) | OPEN | A fixed tolerance recorded in the verifier's policy and reviewed. This design does not choose the value. | Implementation | Owner |
| D6 | Claims, attempts, and the start window (R3, R9, §6.9, B1a) | OPEN | The accounting rule is mandatory. The start window is fixed by policy. A second run needs a second authorisation and is kept as a separate attempt. | Any second run; B1a | Owner |
| D7 | Retention and confidentiality of raw evidence (R6) | OPEN | Inside `captures/raw`, git-ignored, with a stated retention rule | First run | Owner |
| D8 | Which E1 to E8 measurements the verifier accepts: the accepted server identities (T04, R2) | OPEN | A signed allowlist per release, reviewed before use | Implementation; any scoring | Owner, with the release authority |
| D9 | Whether legacy H1 to H4 artefacts may ever be inputs | RECOMMENDED | Never scoring inputs. Re-attestation is a new run (§7.4). | Migration | Owner to confirm |
| D10 | Remove the dormant server-start function from the supported execution interface | DECIDED (F.7.1). Not implemented. | Remove HEAD `preflight({ evidenceDir })` and the HEAD `run-real.mjs` live writer, through a separate reviewed change. Keep `preflightLocal` and `preflightRecord`, keep history, and add the tests of §8.3.8. Requirements are in §15. | Any covered change to those files | Owner (timing) |
| D11 | Independent review of the verifier and of the implementation (R4, R8) | OPEN | A second reviewer, with the review recorded. The reviewer is not the author. | Any VERIFIED result used; any freeze | Owner |
| D12 | Independent reproduction of the base oracle and plan artefacts (Class A, R2) | OPEN | A second party reproduces the artefacts from the base checkout, byte for byte | Use of Class A as a plan input | Owner |
| D13 | Ledger initialisation, partial-write recovery, and scoring-ledger recovery (F.8; R9, R12) | OPEN. Blocks trusted scoring. | To be designed in F.8. Until then, a damaged ledger refuses every dependent run (§6.8). | Trusted scoring; any freeze that relies on it | Owner, through F.8 |
| D14 | Witness policy for the log: threshold, identity, monitoring (T25, R13) | OPEN | A threshold of independent witnesses, checked by the verifier (V6) | Trusted scoring | Owner |
| D15 | Algorithm lifetime (R7) | OPEN. Default accepted for v1. | SHA-256 and Ed25519 for v1, with algorithm identifiers and a v2 path | v2 only | Owner |
| D16 | Publication channel for key rotation and revocation | OPEN | A signed revocation list through the second channel, with effective times | First rotation | Owner |
| D17 | Refusal for evidence signed by a compromised key | OPEN | Refuse from the earliest time the compromise could have occurred, if known. If unknown, refuse all evidence signed by the key, and re-examine. | First revocation | Owner |
| D18 | Acceptance of each residual in §7.2, in writing | OPEN | The owner's written acceptance, residual by residual | Any freeze | Owner (governance; the design cannot decide it) |
| D19 | Out-of-band root distribution and the named fingerprint checker (TB6, A4, OI-4) | OPEN | A signed bundle through a second channel, with a named human checker | Any verification result used | Owner (governance) |
| D20 | Correction of protocol §13's row for `preflight-real-base.mjs`, accurate for the working tree and wrong for HEAD | OPEN | Correct it with the next covered change, and record the coverage consequence | The next covered change | Owner |
| D21 | Frame-level byte capture, with unparseable frames kept (§12) | ADOPTED as design requirement | Required. Implementation pending. | Implementation | Owner |
| D22 | Canonical encoding by `real-canon.mjs` (§3.2) | ADOPTED as design requirement | Required | Implementation | Owner |

### Open items carried from F.6.1 and F.7

| ID | Item | Status | Recommended position | Blocks | Traceability |
|---|---|---|---|---|---|
| OI-1 | `clearStaleLock` race: two concurrent operator clears can remove a newly acquired lock | OPEN (F.8) | A lock owner token, and compare-before-remove, with a race test | Ledger writes | W31 |
| OI-2 | The unexpected-validation branch of `consumeAuthorization` is unreachable and untested | OPEN | Test it with an injected validator fault | Implementation review | W32 |
| OI-3 | Owner and approval key model: the approval verifying key is an out-of-band root, and its custody and rotation are the owner's | OPEN | Treat the verifying key as an out-of-band root (V0). Custody and rotation are the owner's decision. | B2; any freeze | W26, W34 |
| OI-4 | Trust-root fingerprint process | OPEN. Same decision as D19. | See D19 | Any verification result used | W35 |
| OI-5 | Authorised preflight: the H1 boot was not produced under a consumed claim | OPEN | No server starts outside K1. Any future preflight is gated by a claim, and D10 applies. | Any new boot evidence | W36 |
| OI-6 | Line-by-line review of `protocol.md` | OPEN | Review before the next covered change, with D20 | The next covered change | W37 |
| OI-7 | Review of the E4 to E8 code assignment in §6.3 against §13.3 | OPEN | Review with §13.3, and extend §13.3 where a code is missing | Implementation review | §6.3 |
| OI-8 | Status inconsistency: `call-matrix-real.json` says `DRAFT_NOT_APPROVED`, while register row A-4 is an approval | OPEN | Reconcile in a separate covered change | Nothing in the design | W38 |

## 9.2 Blocking sequence

1. **D1, D2, D3: provider and party selections.** These come first. Without an independent collector, an independent key, and an external publication, the verifier can only refuse, and every later decision is academic. Each selection needs its own review, and no selection is made here.
2. **D13 (F.8).** Trusted scoring stays blocked until ledger and scoring-ledger recovery is designed.
3. **D19 and OI-3: out-of-band roots and the approval key.** Without them, V0 cannot be satisfied.
4. **D4, D5, D6: deadlines, tolerance, and the start window.** These are policy values that the verifier needs.
5. **D8, D14: accepted identities and witnesses.**
6. **D11: independent review.** A VERIFIED result is not used before it.
7. **D10 and D20, with OI-5 and OI-6.** These come before any covered commit that touches the affected files.
8. **D18: residual acceptance.** It comes before any freeze.

## 9.3 Decisions that can wait

D7, D9, D12, D15, D16, D17, D21, and D22 can be settled during implementation, with the defaults above. The review of the implementation can revisit them.

## 9.4 Decisions that a design cannot make

D1, D2, D3 (provider selections), D18, and D19 are governance decisions. A design cannot take them, and this one does not pretend to. Recording them as open is the correct state.

## 9.5 Renumbering from F.7

F.7 numbered the decisions differently. The table maps each F.7 number to its F.7.1 position, so that every F.7 reference can be traced. §07 and §08 use the F.7.1 numbers only.

| F.7 | Subject in F.7 | F.7.1 |
|---|---|---|
| D1 | Who operates the relay attestor | D1 (ADOPTED) |
| D2 | Where the attestor's key is held | D2 (ADOPTED) |
| D3 | Which timestamp authority | D3 (ADOPTED, with the log) and step 1 of §9.2 |
| D4 to D7 | Anchor, tolerance, claims, retention | D4 to D7 (unchanged subjects) |
| D8 | Distribution of the out-of-band roots | D19 |
| D9 | Legacy artefacts | D9 |
| D10 | HEAD `preflight()` | D10 (DECIDED) |
| D11 | Protocol §13 row | D20 |
| D12 | The gem hash check before start | Absorbed into B2 and §13.7. Not a decision in F.7.1. |
| D13 | Keeping the bytes and the unparseable lines | D21 (ADOPTED) |
| D14 | The canonical serialiser | D22 (ADOPTED) |
| D15 | Algorithm lifetime | D15 |
| D16 | Reviewer of the verifier | D11 |
| D17 | Rotation and revocation publication | D16 |
| D18 | Refusal after a compromise | D17 |
| D19 | Acceptance of residuals | D18 |
| (new) | Accepted server identities | D8 |
| (new) | Independent reproduction of the oracle | D12 |
| (new) | Ledger and scoring-ledger recovery | D13 (F.8) |
| (new) | Witnesses | D14 |

The F.7 use of "§09 D12" for the oracle reproduction in §07.2 is now D12, and the F.7 use of "§09 D10" for independent review is now D11. The F.7 numbering is not used anywhere in F.7.1.

## 9.6 F.7.2 additions

| ID | Decision | Status | Recommended default or position | Blocks | Owner |
|---|---|---|---|---|---|
| D23 | Retry of a failed signature | OPEN | A commitment-bound retry with the identical body digest, until `seal_deadline`. Fail-closed after the deadline. The alternative is final at once, as in F.7.1. | Implementation of §18.3 | Owner |
| D24 | Recovery seal of durable frames after a crash during capture | OPEN | Permit a recovery seal recorded as incomplete, with the verdict REFUSED. The alternative is no seal, and INTERRUPTED from the log alone. | Implementation of §18.6 | Owner |
| D25 | Keyed uniqueness of the run start at the log (AI-4) | OPEN | Require it. If the log cannot provide it, duplicate runs are detected and both are refused (§18.5). | Trusted scoring | Owner |
| D26 | Workload identity mechanism and host binding (AI-K2) | OPEN | A hardware-backed or platform-attested identity where available. The minimum is a non-transferable identity bound to the host. C6 when the host is attested. | Trusted scoring | Owner, as governance |
| D27 | Scope bound to the key, not to a signed field (§19.6) | ADOPTED (F.7.2). Owner confirmation required. | Separate keys per scope. The verifier's table binds each `key_id` to one scope. | Implementation | Owner |
| D28 | Signature scheme: Ed25519, or ECDSA over P-256 of a prehashed digest | OPEN | Ed25519, if the key service offers it. Otherwise ECDSA P-256, with the change in §17.8. | Implementation | Owner |
| D29 | The signing gateway: who runs it, and its append-only record (AI-K3) | OPEN | The independent operator, as a role separate from the collector operator and the repository operator. Its record is published (§19.8). | Trusted scoring | Owner |
| D30 | Capability tiers and export-list enforcement (§16.8) | ADOPTED (F.7.2). Implementation pending. | Three tiers. Export tests (§08, I-series). Removal of the listed functions from the supported surface. | Implementation, and any covered change to those modules | Owner (timing) |
| D31 | Entry guards on the five unguarded script modules (§16.5) | ADOPTED (F.7.2). Implementation pending. | A guard on every module that writes or spawns on import. `make-freeze-real.mjs` first. | Any covered change to those files | Owner (timing) |
| D32 | Measurement or pinning of the target's runtime state (R16) | OPEN | Pin the analysed data (fixtures, seeds, a database snapshot) and record its digest. Until decided, claims are limited to the code tree. | Claims about behaviour | Owner |
| D33 | Canonical profile: CJ1, or the existing serialiser with refusals | RECOMMENDED | CJ1 (§17.2), with shared test vectors (AC-5). `real-canon.mjs` gains the refusals. | Implementation | Owner to confirm |
| D34 | Equivocation and split-view detection: witness rule and checkpoint frequency | OPEN | The witness single-head rule. A verifier checkpoint at every verification. A comparison at every publication. | Trusted scoring | Owner |
| D35 | The gossip custodian: who holds and compares checkpoints | OPEN | The independent operator, the repository verifier, and the witnesses. Each holds every checkpoint it sees. | Trusted scoring | Owner |

### Open items (F.7.2)

| ID | Item | Status | Recommended position | Blocks | Traceability |
|---|---|---|---|---|---|
| OI-9 | `consumeAuthorization` accepts a caller key, and appends a chain that verifies under it to the production ledger. The header does not show whether the claim record distinguishes pinned claims. | OPEN | Take the key from the module, not from the caller. Check the content of `appendClaim`'s record before any safety claim is made. | Any use of the production ledger | W42, F-4 |
| OI-10 | `localChecks` runs `bundle check`, which evaluates the checkout's Gemfile as Ruby | OPEN | Remove the check from the preflight, or run it in isolation with no repository-controlled code path | Preflight | W45, F-7, T42 |
| OI-11 | `authorizeLiveRun` starts a child process and writes a temporary workspace (oracle regeneration) | OPEN | Make the authorization check a pure read of recorded digests. Regeneration becomes an operator action, with a record. | Any live authorization | W44, F-6 |
| OI-12 | The HEAD exports (`preflight`, `runReal`, `signTransition`, and the HEAD `scoreRawDir`) are removed in the working tree, and the removal is not committed | OPEN | Confirm the removal in the D10 review. Keep the history. | D10; any commit | W27, W28, F-12 |
| OI-13 | Five unguarded script modules. `make-freeze-real.mjs` overwrites the candidate on import. | OPEN | Guards (D31). The candidate is regenerated only by the owner's CLI. | Any use of those scripts | W47, F-9 |

### Blockers added by F.7.2

- **Trusted scoring** now also needs D25 (keyed run start), D26 (workload identity), and D29 (gateway), in addition to §9.2.
- **Implementation of §18** needs D23 and D24, the retry and recovery decisions.
- **Any use of the production ledger or preflight** needs OI-9 and OI-10 resolved, because both currently accept inputs or run code that the design does not allow.
- **Any covered change to the affected modules** needs D30 and D31, and it needs OI-12 and OI-13 decided.
