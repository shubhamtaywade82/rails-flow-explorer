# 4. Trust model and architecture (revised in F.7.1)

## 4.1 The question

For each candidate trust model: what does it protect against, what can it not protect against, what does it assume, how are its keys held, how are they recovered and rotated, how complex is it, and, decisively, can an operator who controls the repository and the runtime fabricate evidence that the model would trust?

## 4.2 Comparison

| Model | Protects against | Cannot protect against | Assumptions | Key custody | Recovery and rotation | Complexity | Can the operator fabricate trusted evidence? |
|---|---|---|---|---|---|---|---|
| **M1 Local hashing only.** Digests written into a manifest on the same host. | Accidental corruption; changes made by a tool that does not recompute digests | Any operator, who recomputes the digests after editing | The host | None | Not applicable | Low | **Yes, trivially.** Digests carry no secret. |
| **M2 Local signing key.** The collector signs the manifest with a key on the same host. | Post-hoc edits by anyone without the key | The operator, who holds the key or can copy it | The key is not extracted | A file or keystore on the operator's host | A file change, with no effective time and no record of the old key's period | Low to medium | **Yes.** The operator signs what the operator wrote. |
| **M3 Operator-controlled signing service.** A separate process on the same host signs what it is given. | Edits after signing | An operator who submits fabricated content. The service signs what it is given. | The service checks nothing about the content | The service's keystore, reachable by the operator | As M2 | Medium | **Yes.** It signs any submission. Its signature is a `submission` scope (§11.3). |
| **M4 Out-of-band trust roots.** The verifier's roots come from a bundle delivered by a second channel, checked against a fingerprint. | Repository-local substitution of a key or a pin (T11) | A compromised root, or an operator who also controls the second channel | The fingerprint is checked through a channel the operator does not control | The roots are the verifier's, with the custody of the release | A new bundle, with its fingerprint published through the second channel | Medium | Not on its own. It is a root-distribution control and must be combined with an independent signer. |
| **M5 Active relay on an independent host (configuration C4, §11.2).** The collector spawns the server, owns its pipes, measures the executable and environment, and signs the sealed body with a non-exportable KMS/HSM key (D2). | Fabrication of transport-level evidence by the repository operator, since the collector observed the bytes. Undetected edits to captures before the seal, while the collector's host is intact. | A compromised independent host or its administrators (R1). The server's correctness (R2). Collusion between the independent operator and the key administrator. | The collector's host, operator, and key administration are not the repository operator's. The collector's release is pinned out of band. | KMS or HSM, non-exportable, under the independent operator's policy (D2) | Rotation with an effective time; revocation through the second channel (D16, D17) | High | **No, for transport-level fabrication. Yes if the independent operator colludes or runs a modified collector that the measurement does not catch.** |
| **M6 External timestamping and transparency anchors.** The manifest digest is timestamped by an authority and published to an append-only log. | Backdating, and rollback of the ledger after the anchor is published | Authenticity of content on its own. A timestamp says when a digest existed, not who produced the content. | The authority's clock is correct within the tolerance (D5). The log is append-only and witnessed (D14). | Held by the authority and the log operator | Policy-defined (D3) | Medium | **No, against backdating and rollback.** Yes, for content if used alone. |
| **M7 Passive relay on the operator's host (configuration C2).** A process on a channel the operator's client already uses. | Receipt of submissions that pass through it (R) | Acquisition (A): the relay did not issue the request. Execution environment (X). Exclusivity, on stdio. | The only path between client and server is the one relayed | As M5, if signed | As M5 | Medium | **Yes.** The relay is operator-controlled, so it attests receipt of what the operator's own client sent. It must not be used for trusted scoring. |

## 4.3 Recommendation

**Recommended architecture: M5 (active relay on an independent host, configuration C4), combined with M4 (out-of-band roots) and M6 (external timestamp and log).** The three adopted defaults are:

- **D1.** Evidence acquisition and attestation are controlled by an independent operator (§15, D1).
- **D2.** The attestation key is non-exportable, held in KMS or HSM, and controlled by that operator, with a KMS or HSM provider preferred (§15, D2).
- **D3.** Evidence publication goes to an independently controlled append-only transparency log with externally verifiable timestamping (§15, D3).

The defaults are adopted as architecture. They do not select a party, a provider, a log, or a timestamp authority. Those selections need their own review (§09, D1 to D3, status).

Each of the three components covers a gap the others leave open:

- M5 is the only model in the table in which a party other than the repository operator issues the request and owns the pipes. A passive relay (M7) does not qualify, because on stdio the only process that can sit between a client and a child is that client's parent (§11.2).
- M4 stops the repository from supplying its own roots. Without it, an operator can replace a key or a pin and every check passes.
- M6 stops backdating and ledger rollback. Without it, a validly signed envelope can be placed at an earlier time, and a restored ledger can re-admit a consumed claim.

**Models rejected as sufficient.** M1, M2, and M3 are integrity controls against an outsider. They do nothing against the operator, who is the principal threat (§01.6). M4 alone protects only the roots. M6 alone protects only time and order. M7 alone attests receipt, not acquisition.

**Interim configuration, if an independent party cannot be arranged.** The collector runs on the operator's host as an active relay (configuration C3), the key is held locally (M2), and the roots and anchors are external (M4, M6). The envelope labels this `configuration_label: C3`. The verifier derives the custody as local and refuses eligibility (`INELIGIBLE_COLLECTOR`), so the interim configuration is never scored. It defends against post-seal edits and against rollback after an anchor. It does not defend against fabrication before the seal, which is the threat that matters most.

## 4.4 Key custody, rotation, and separation of duties (F.7.2)

**Separate keys by role and by scope (D27).** The acquisition key, the submission key, the receipt key, the release-manifest key, the approval verifying key, the timestamp authority's key, and the log's tree-head and witness keys are distinct, with distinct custodians. A key is never used for a role or a scope other than its own. The approval key must not be reused for evidence. The verifier's out-of-band table binds each key identifier to one scope (§19.6).

**Custody (D2, §19).** The acquisition key is non-exportable and held in KMS or HSM. The signing gateway, which the independent operator runs, is the only principal the key policy allows to sign. The gateway signs only committed bodies, one per claim (§19.4). The collector never holds key material. It holds a non-transferable workload identity, which the gateway accepts (§19.3).

**Rotation (D16).** A rotation publishes a new key version with an effective time, through the second channel. The verifier accepts a signature by an old version only when the body's commitment precedes the effective time (§19.10).

**Compromise (D17, D18).** A revocation is published with an effective time. If the compromise time is unknown, every signature by the version is refused, and the affected runs are re-examined under §06 (§19.11).

**Separation of duties (§19.12).** The key service administrator, the gateway operator, the collector operator, and the repository operator are four principals, and the repository operator holds no role in the other three. The owner must not operate the collector for a run the owner authorised. If one person holds both the collector role and the repository role, the run is not eligible for trusted scoring, and its configuration is C2 or C3.

## 4.5 Architecture

Components are named K1 to K8. The names replace the F.7 component names C1 to C7, because those collided with the configurations C1 to C6 of §11.2.

| Component | Role | Trusted for | Not trusted for |
|---|---|---|---|
| K1 Collector (independent host) | Verifies the claim's publication, measures E1 to E8, spawns the server, owns its pipes, captures frames verbatim, writes the manifests, seals, and requests the signature | Observation of the transport. Measurement on its own host. The seal's construction. | The correctness of the server's content |
| K2 Attestation key (KMS or HSM) | Signs the body of a sealed envelope under the policy of D2 | Attestation that the body was signed by the key holder's policy | Anything the policy does not name |
| K3 Timestamp authority | Timestamps `manifest_digest` | The time the digest existed | Content, origin |
| K4 Transparency log, with witnesses | Publishes the claim's publication proof, the manifest digest, and the ledger head. Serves inclusion and consistency proofs. | Ordering and publication, under witnessed tree heads | Anything unpublished |
| K5 Local ledger | Consumes claims (`consumeAuthorization`, `appendClaim`) and publishes its head to K4 | The claim's existence, once the head is published | Anything unpublished. Its own integrity against rollback before publication (R11). |
| K6 Verifier | Decides VERIFIED or REFUSED from the run directory, the envelope, the log proofs, the TSA token, and the out-of-band roots (§05.3) | Its own decision, given correct roots | Caller flags, local digests, repository roots, collector labels |
| K7 Trusted scorer | Computes the scoring output from a VERIFIED bundle only, through `scoreTrusted` (§14.3) | Scoring logic, given a VERIFIED bundle | Any bundle that is not VERIFIED |
| K8 Repository | Holds the code, the plan, the ground truth, the pins that are not roots, and the candidate | The plan and ground truth, through regeneration checks | Trust roots, anchors, attestation |
| K9 Signing gateway (independent operator) | Verifies the commitment, enforces one body per claim, fixes the scope by key, signs through the key service, and publishes each signature (§19.4) | Enforcement of its own rules | The key service's internal correctness; the collector's measurements |

**Data flow.**

```
K5 ledger ──appendClaim──> claim entry ──publish head──> K4 log
                                                          │ claim_inclusion
                                                          ▼
K1 collector ──verifies claim_inclusion, measures E1–E8──> spawns server
      │ owns stdio pipes; frames written before parsing
      ▼
frames + stream manifests + capture_log ──seal (body)──> K2 KMS signs body
                                                          │ manifest_digest
                              ┌───────────────────────────┴──────────────────┐
                              ▼                                              ▼
                   K3 TSA token over manifest_digest           K4 log leaf = manifest_digest
                              └───────────────────────┬──────────────────────┘
                                                      ▼
                         K6 verifier ──VERIFIED──> K7 scorer (scoreTrusted) ──> output
```

## 4.6 What the recommended model still allows

- **Run the server under modification.** The collector measures the server, so a modified server appears under a different identity. The run is still sealed, so a reviewer can see the change. The verifier refuses it only when the identity is not on the approved list (D8).
- **Refuse to run.** Nothing is produced. This is a denial, not a fabrication (R5).
- **Consume a claim and not run.** The claim stays in the ledger. Under the accounting rule of §06.9, the attempt is recorded as interrupted, and the published ledger head shows it. An attempt cannot disappear without rewriting a published head.
- **Select among attempts.** Every attempt that consumed a claim is visible in the published ledger (D6). Attempts that did not consume a claim cannot produce evidence, because the collector refuses to start without a published claim (B1a).

## 4.7 What is achievable in the current environment

| Assurance | Achievable here? | Why |
|---|---|---|
| Integrity against accidental corruption, within the environment | Yes | Digests, chains, refusal on mismatch |
| Detection of edits after the seal, by a party without the key | Partly, once a seal exists | No seal exists. The key would be local. |
| Authenticity of any record | No | No independent key holder |
| Independent time | No | No timestamp authority without a network call, which this design does not make |
| Rollback resistance | No | No published head |
| Separation of duties | No | One operator |
| Attestation of the server's behaviour | No | The server is operator-controlled local software |
| Out-of-band root distribution | No | The operator controls every channel available locally |
| Detection of fabrication by the operator | No | The positive control shows the scorer cannot tell |

**Configuration reached.** The current code is C1. Running the collector locally as an active relay would reach C3, which the design does not accept for scoring. C4 is not reachable in this environment. The predicted result of the trusted scorer here is REFUSED, for lack of roots, a published head, a KMS-held key, and a measured release.
