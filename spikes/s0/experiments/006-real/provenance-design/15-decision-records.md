# 15. Decision records

These records are the full form of the decisions in `09`. Each decision is an architecture decision. None authorises deployment, provider selection, key creation, or a network call. Every decision that blocks implementation says so.

## D1. Independent operator for evidence acquisition and attestation

**Decision (adopted default).** Evidence acquisition and attestation are controlled by an independent operator, not by the repository operator. The independent operator runs the acquisition host, starts the server on it, and runs the attestation process.

**Status.** Architecture default adopted. No operator selected. **Blocks implementation.**

**Required capabilities.**
- A host separate from the repository operator's host, with its own administrative identities and credentials.
- The ability to receive the pinned artefacts (checkout, gem, plan) through the transfer channel of §13.3, and to verify them on arrival.
- The ability to run the collector release named in the release manifest, and to refuse any other.
- Access to the attestation key only through the KMS or HSM of D2.
- Publication to the log of D3 and retrieval of inclusion and consistency proofs.
- Retention of acquisition records, available to verifiers.
- A stated availability target and a documented procedure for refusing a run.

**Trust ownership.**
- The independent operator owns the acquisition host and its root of trust, the collector's deployment, the acquisition records, and the decision to refuse a run.
- The repository operator owns the checkout and the plan. It owns neither the acquisition host nor the key.
- The release authority owns the collector's release manifest.

**Threats mitigated.** T01 (fabrication by the repository operator), T09 (collector modification by the repository operator), T16 (substitution of the gem by the repository operator through the transfer channel), T13 (attribution to a run the repository operator chose), and, in part, T20 (collusion now needs two parties).

**Residual threats.** Collusion between the independent operator and the repository operator (R1). The independent operator's own errors (R4). Its administrators' access to the host (R1, R4). Upstream supply chain of the gem (R2). The root of trust of the host (§13.5).

**Operational cost.** A second host, a second administrative identity, the transfer of checkout, gem and plan (per release, and per run where a new checkout is pinned), coordination for each run, and a procedure for refusing runs. The design does not estimate the independent operator's staffing cost.

**Failure behaviour.** If the independent operator is unavailable, no run starts. There is no fallback to a repository-run collector. A run that starts and then fails is INTERRUPTED (§06).

**Recovery and rotation.** Collector release rotation through the release manifest: a new version and digest are added, and the old version is refused for new runs after a stated effective date. Host re-imaging under a measured boot process, with the old host's records retained. Administrative credential rotation under the independent operator's policy. The role holds no signing key itself. Its keys are under D2.

**Provider-selection criteria** (for a separate review; no provider is selected here).
- Organisational independence from the repository operator: no shared accounts, tenancy, or administrators.
- Audit rights over the acquisition records.
- A documented procedure for host integrity and administrative access.
- A contractual commitment to refuse a run rather than substitute for it.
- A stated jurisdiction and retention policy.
- The ability to attest the host's boot chain, which C6 (§11.2) requires and C4 does not.

## D2. Non-exportable signing key in KMS or HSM controlled by the independent operator

**Decision (adopted default).** The attestor's signing key is non-exportable. It is held in KMS or HSM infrastructure controlled by the independent operator, preferably through a managed KMS or HSM service.

**Status.** Architecture default adopted. No provider selected. No key created. **Blocks implementation.**

**Required capabilities.**
- Asymmetric signing keys that never leave the device or service. A signing operation returns a signature only.
- A key policy that limits use to the collector's principal and to the envelope-signing operation. The operation takes the digest of a canonical envelope, which begins with an envelope-type prefix.
- Key versions, so that rotation and revocation have effective times.
- An audit log of every signing operation, retained and readable by someone other than the signing principal.
- A signature algorithm the verifier supports. The approval layer uses Ed25519. If the chosen KMS does not offer Ed25519, the envelope's algorithm field changes to a supported algorithm. That is a v1 decision (09, D15).
- Export of the public key, so that the verifier's key table can be published out of band.

**Trust ownership.** The independent operator and its KMS administrator own the key policy and the service's availability. The KMS provider owns the protection of the key material (the root of trust for the key). The verifier's maintainers own the out-of-band key table (TB6).

**Threats mitigated.** T12 (key compromise, to the extent the key cannot be exported), T01 (forging a signature without access to the collector's principal), T21 (signing a submission and presenting it as an acquisition, prevented by the envelope type and the policy), and T24 (signing-oracle abuse, limited by policy and the prefix).

**Residual threats.** A KMS administrator who changes the policy (R1). A collector bug that signs the wrong envelope (R4). A compromised KMS provider, which is not mitigated and is an assumption (A1). A signing oracle abused by a process that has the collector's principal, which is mitigated by policy only, and a collector compromise is R4.

**Operational cost.** Key and policy engineering. Per-signature charges, which depend on the provider. Review of the audit log. A rotation procedure. An availability dependency for every seal.

**Failure behaviour.** If the KMS is unavailable, the collector cannot seal, and the run stays unsealed and is REFUSED (§06). No local key is generated as a fallback. No software key is used under any name.

**Recovery and rotation.** Key versions roll forward under a rotation policy. Old versions remain available for verifying evidence sealed before their revocation effective time. On compromise, the key version is disabled at once, a signed revocation with an effective time is published, and runs sealed in the affected period are re-examined (09, D18). The verifier's key table carries key-version identifiers, published out of band.

**Provider-selection criteria** (for a separate review; no provider is selected here).
- Support for non-exportable keys with the chosen algorithm.
- Key policy expressive enough to name the principal, the operation, and the envelope-type prefix.
- Independent audit logs.
- Documented availability, with its own tests.
- The certification the organisation's risk requires, for example a FIPS 140 validation level, if one is required.
- A public-key export path.
- A recovery procedure that does not allow a copy of the key.
- Separation from the repository operator's accounts.

## D3. Independently controlled append-only transparency log with externally verifiable timestamping

**Decision (adopted default).** Evidence publication uses an independently controlled, append-only transparency log with externally verifiable timestamping.

**Status.** Architecture default adopted. No log or authority selected. No submission made. **Blocks implementation.**

**Required capabilities.**
- Append-only storage with inclusion proofs for each entry and consistency proofs between successive tree heads.
- Signed tree heads, signed by a key the verifier pins out of band.
- A log time for each entry, with a stated bound.
- Externally verifiable timestamping: RFC 3161 tokens from a timestamp authority, or an equivalent the verifier can check against an out-of-band root.
- Verifiability by the verifier. Proofs must be available to it, whether or not the log is public.
- Optional witness co-signing of tree heads, by parties independent of both the log and the repository operator.

**Trust ownership.** The log operator owns append-only integrity and availability. The timestamp authority owns its clock and its key. Witnesses own their own assertions of consistency. The verifier's maintainers own the pinned roots.

**Threats mitigated.** T02 (post-seal changes, because the manifest digest is fixed in the log before scoring), T06 and T08 (ledger tampering and reordering, because the ledger head is anchored), T07 (rollback, because a consistency proof detects a head that does not extend the last one), T14 (backdating, bounded by log time and the timestamp), and T03 (replay, because a run's manifest digest is in the log under its run identifier).

**Residual threats.** Collusion between the log operator and the repository operator (R1). An append-only property that holds only by policy, which needs a witnessed log to detect a fork (A5). Error by the timestamp authority inside its tolerance (A3). Delayed publication, which leaves a window before anchoring (R11). The log proves existence and order, not the truth of what was logged.

**Operational cost.** Publication for every seal. Retrieval of inclusion and consistency proofs. Provider fees. Witness operation. Monitoring for consistency and availability.

**Failure behaviour.** If the log is unavailable at seal time, the seal exists and the run is UNANCHORED. Publication can be retried with the same manifest digest. A retry that yields a different digest for the same run is a defect and is refused. If the log is permanently unavailable, the evidence is REFUSED. No alternative log is used silently.

**Recovery and rotation.** Log key rotation through signed key transitions, with the verifier's pinned key set updated out of band. Old heads remain verifiable under their own key. Witness changes are recorded in the log. A detected fork is an incident under §06.7.

**Provider-selection criteria** (for a separate review; no provider is selected here).
- Verifiable inclusion and consistency proofs.
- Signed tree heads with pinned keys.
- A documented append-only guarantee and an independent audit of it.
- An RFC 3161 or equivalent timestamp service with a published policy.
- Independence from the repository operator and from the independent operator.
- Retention, failure transparency, API availability, and the cost of witnessing.

## D10. Remove the dormant server-start function from the supported execution interface

**Decision.** Remove `preflight({ evidenceDir })` from the supported execution interface.

**Facts that the decision rests on.**
- At HEAD (`3c014b7`), `preflight-real-base.mjs` exports `preflight` at line 106.
- It spawns `gem serve` at line 78, and it writes `tier-probe-raw.json` and `preflight-summary.json` at lines 149, 158, and 173.
- Nothing imports it. Its only caller would be a human running a script that calls it directly.
- It is absent from the working tree, where the module exports only `preflightLocal` and `preflightRecord`.

**Status.** Decided. The implementation is not made in this round. **Blocks the commit of the working tree** in the form it currently has at HEAD.

**Why.** A server can be started outside the claim path only if this function is used. Every other start in the design goes through the collector (§11.5, TB2). A dormant export of that power is a standing exception to the design, and it would be an exception nobody noticed.

**Implementation requirements** (not implemented in this round).
1. Remove the `preflight` export and its server-spawning code from `preflight-real-base.mjs` at HEAD. The working tree already removes it. The removal goes into the same commit as the working tree, and the commit message names it.
2. Keep `preflightLocal`, which writes `preflight-local-summary.json` with flag `wx` and runs only local commands.
3. Keep the historical record. Do not delete `base-preflight-summary.json`, the residue preflight files, or `rg-parity-base-post-boot.json`. They are classified under §07.4 and left unchanged.
4. Regression tests:
   a. An export-list test for `preflight-real-base.mjs` that fails if `preflight` is exported again.
   b. A process-start inventory test, by static reading of every production module. Only the collector's spawn point may start a server process. A spawn of the server binary anywhere else fails the test.
   c. `test-real-preflight.mjs` continues to pass with `preflightLocal` only.
   d. The export list of `real-local-checks.mjs` excludes `networkChecks` from the supported surface, a companion item recorded in `09`.
5. Protocol §13's row for `preflight-real-base.mjs` is corrected in the same change, so that it is accurate at HEAD as well as in the working tree. The change is to a covered artefact, so it has a coverage consequence, which is recorded in `09`, D11.
6. The candidate is not regenerated before this change is reviewed, because the change alters the covered set.

**Recovery.** If a future need arises for a server start from preflight, the start may be reintroduced only as part of the collector path under D1, with its own review and its own tests. A preflight that starts a server outside the collector path violates §11.5, TB2, and it is refused by the inventory test in item 4b.

## F.7.2 amendments to D1 to D3, and to the D10 record

These amendments refine the records above. They are architectural. They authorise no provider, account, key, or deployment.

- **D1 (independent operator).** Retained. The collector's placement is configuration C4 only when the collector's host, its administration, and its workload identity are not the repository operator's (§11.7). The collector entry is reachable only through its capability (§16.8).
- **D2 (non-exportable key).** Retained and strengthened. The requirements are: the scope is bound to the key (§19.6); the gateway is the sole signing principal; one body is signed per claim; the body is committed before it is signed; every signature is published and reconciled (§19.4 to §19.8); four roles are held by four principals (§19.12); and the infrastructure assumptions AI-K1 to AI-K5 are unmet in the current environment (§19.14). No provider is selected.
- **D3 (external log and timestamping).** Retained. The additional requirements are: keyed uniqueness of the run start (AI-4, D25); witnesses with the single-head rule (§17.10, D14, D34); a gossip custodian (D35); and the timestamp semantics of §17.6. No log operator, witness, or timestamp authority is selected.
- **B1a (claim publication before execution).** Retained. The crash semantics are in §18.6. A claim is never reusable after its run has started, whether the run succeeded or failed (§18.5).
- **D10 (remove the dormant server start).** Retained as an implementation requirement. It is now one part of the three-tier surface (§16.8, D30), and the export tests are in §08 (I-series). The HEAD exports listed in §16.2 are included in the removal (OI-12).
