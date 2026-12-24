# 11. Attestation semantics, principals, and trust boundaries

## 11.1 Four different assurances

These are different claims. Confusing them is the main source of error in evidence systems, so each is defined here and used with that meaning throughout.

**Content integrity (I).** A digest equals a byte sequence. It proves that the bytes have not changed since they were hashed. It does not prove who produced them, when, from what, or whether anything received them. Anyone can compute a digest, including the operator who wrote the bytes.

**Receipt attestation (R).** A party P asserts that it received bytes B on channel C at time T. It proves that P's channel delivered B to P, and P's signature binds B, C, and T. It does not prove that B was produced by any particular process, that P sent the request that caused B, or that C was not also written by someone else.

**Acquisition attestation (A).** A party P asserts that P itself issued request Q over a channel that P controls to endpoint E, and that B is what E returned in reply to Q. P recorded Q before B arrived, and P recorded B before parsing it. It proves that the reply came from the endpoint P connected to, in response to P's own request. It does not prove that E is the designated server software. That is a claim about execution environment.

**Execution-environment attestation (X).** A party asserts that endpoint E runs executable file F, with measured digest D, inside environment S, at time T, with a measured dependency set. The environment's root of trust is the basis of the claim. It proves that E ran with that identity, if the root of trust is trustworthy. It does not prove that the server's answers are correct.

**Semantic correctness (S).** A party asserts that the server's reply is correct for the request. An attestor that observes the transport cannot establish S. S is never attested under this design, and every trust class of §14.3 states that it is not established.

The four assurances I, R, A, and X are ordered by strength of claim: I ⊂ R, and A requires R plus initiation and exclusive ownership of the channel. X requires a root of trust that the claim relies on. None of the four proves that the server's output is true. That is a separate question, and the design does not answer it (§07.2, R2).

## 11.2 What a passive relay can and cannot establish

A passive relay is a process placed on a channel that the operator's client and the server already use. It records the bytes it sees and signs them.

**What it can establish.** Receipt (R), for the bytes it saw, provided no other path exists between the client and the server.

**What it cannot establish.**
- **Acquisition (A).** It did not issue the request. If the client can also reach the server by another path, the relay sees only part of the exchange.
- **Execution environment (X).** It does not know what the server is, or what it runs on.
- **Exclusivity.** On stdio, the only process that can sit between a client and a child is the child's parent, which in the current code is the operator's process. A passive relay on the operator's host is therefore an operator-controlled component.

**Configurations compared.**

| Configuration | Acquisition | Receipt | Execution environment | Independent | Assessment |
|---|---|---|---|---|---|
| C1. Operator's client spawns the server, and records what it receives (the current code) | No | No | No | No | Content integrity only, and only after the fact |
| C2. Passive relay between the operator's client and the server, on the operator's host | No | Yes, if no bypass exists | No | No | Receipt of submissions. Not acquisition. |
| C3. Active relay on the operator's host, which spawns the server and owns its pipes | Yes, for the operator's host | Yes | Not measured unless the relay measures it | No | Acquisition controlled by the operator. Does not meet D1. |
| C4. Active relay on an independent host, which spawns the server and owns its pipes, with its key in KMS/HSM (D1, D2) and its publication in a log (D3) | Yes, attested by the independent operator | Yes | Only if measured on the independent host (C6) | Yes | **Target architecture.** Meets D1, D2, D3, subject to §13 and §11.5. |
| C5. A signing service that receives operator-supplied JSON | No | Receipt of the submission only | No | Depends on the service | Submission signature only. Never presented as server output. |
| C6. C4 plus a measured boot chain or hardware-backed remote attestation of the independent host | Yes | Yes | Yes, rooted in hardware the operator does not own | Yes | Strongest achievable. Its root is the hardware vendor. |

Only C4 and C6 meet the architecture defaults. C2 and C3 are useful for development and must never be used for trusted scoring.

## 11.3 Scope is a property of the key (F.7.2; supersedes the F.7.1 rule)

A signature proves that the holder of a key signed the bytes. It proves nothing about who produced the bytes, unless the holder acquired them itself. F.7.1 placed `attestation_scope` as a field inside the signed header, under one key. A holder of that key could then sign any scope value, so the scope was self-asserted. F.7.2 binds the scope to the key:

- The out-of-band key table maps each `key_id` to exactly one scope (§19.6).
- The header's `attestation_scope` is informational, and it must equal the table value (V2).
- The header is inside the signed input (§17.8), so a relabelled scope invalidates the signature.

The scopes are:
- `submission`: the signer received bytes from a caller. Never accepted for trusted scoring. The submission key has this scope.
- `receipt`: the signer observed the bytes on a channel. Never sufficient for trusted scoring.
- `acquisition`: the signer initiated the request and recorded the reply, through the collector's gateway path only. Required for trusted scoring, together with the next value.
- `execution_environment`: the signer measured the executable and environment that produced the reply (E1 to E8). Required for trusted scoring under D1.

A service that signs operator-supplied JSON holds the submission key, and nothing else. The verifier reads the scope from the table, so no body that the service signs can satisfy the acquisition requirement. No report, label, or field may describe a submission signature as proof that the designated server generated the evidence.

## 11.4 Principals

| ID | Principal | Holds | Can do | Cannot do under the design |
|---|---|---|---|---|
| P1 | Owner and approver | The approval key (`AUTHORIZATION_PUBLIC_KEY_PEM` pin, currently null) and the freeze authority | Approve freezes and execution authorisations | Acquire evidence, sign evidence, or change the verifier's roots without the release process |
| P2 | Repository operator | The repository, the checkout, the local ledger file, the plan, the scorer's source | Edit any repository file, run any local command, propose claims | Start the independent acquisition, hold the attestation key, or edit the external log or anchors |
| P3 | Independent operator | The acquisition host, its administrative credentials, the collector deployment, the attestation policy | Run acquisition, decide which releases are deployed on the acquisition host | Obtain an exportable key, or change the external log after publication |
| P4 | KMS or HSM administrator | The key policy and the audit log of the attestation key | Set the signing policy, rotate key versions, disable a key | Export the private key, or sign without the collector's principal |
| P5 | Transparency log operator | The log and its signing key for tree heads | Append entries, publish tree heads, serve inclusion and consistency proofs | Remove or alter published entries, if the log is append-only and witnessed |
| P6 | Timestamp authority | Its signing key | Issue timestamp tokens | Set the time of a token it did not issue |
| P7 | Upstream gem author and release channel | The gem's release artefacts | Publish releases | Modify an installed artefact that the measurement checks |
| P8 | Platform vendors | Ruby, RubyGems, the operating system, hardware roots of trust, the cloud provider | Supply the runtime and the root of trust | Be audited by this design. Their trust is an assumption (§07.1). |
| P9 | Verifier and scorer maintainers | The verifier and scorer code | Release new versions | Change the out-of-band release fingerprint without a new release and its review |
| P10 | Witnesses (optional, recommended by D3) | Their own signing keys | Co-sign published tree heads | Change the log |

P2 can be the same person as P9. P3 must not be P2. P4 may be P3 or a separate person, and the design does not require either. P1 must not be P3 for the same run.

## 11.5 Trust boundaries

| ID | Boundary | What crosses it | Control | Residual |
|---|---|---|---|---|
| TB1 | Repository to independent host | The checkout, the gem, the plan, the ground truth | Pinned digests from an owner-approved manifest. The transfer channel is untrusted. | A checkout that matches the digests but was modified before pinning |
| TB2 | Collector to server process | Requests and replies on the stdio pipes | The collector creates and owns the pipes, and records each request before sending it | A process with root on the acquisition host can read or write the pipes |
| TB3 | Collector to the acquisition host's filesystem | Captured frames and the manifest | Frames are written and hashed before the collector seals them | A root user can alter the files before the seal |
| TB4 | Collector to KMS or HSM | Signing requests for the envelope | The key policy names the collector's principal and the envelope type, and the signing operation accepts the digest of a canonical envelope | A collector bug that signs the wrong envelope, and KMS misuse by its administrators |
| TB5 | Collector to log and timestamp authority | Submissions and inclusion requests | Authenticated channels, and proofs checked by the verifier | Log or authority collusion, and delayed publication |
| TB6 | Verifier to the out-of-band roots | The attestor key table, the log's key, the timestamp authority's key, the release fingerprints | Roots arrive through a channel separate from the repository and their fingerprints are checked by a named person | A substituted root that passes the fingerprint check |
| TB7 | Repository to scorer | The scorer's source and its configuration | The verifier's fingerprint is out of band. The scorer's fingerprint is recorded in every output. | A change to the scorer that is not reviewed. A changed scorer makes its outputs distinguishable, not untrusted. |
| TB8 | Local ledger to external anchor | Ledger heads | The anchor is published after each claim. The verifier compares the anchor and the local head. | A ledger rewritten before its first anchor |
| TB9 | Owner approval to freeze | The freeze record and the approval signatures | Unchanged from the existing gate (`real-gate.mjs`) | The owner's own key custody (existing residual, §07) |

## 11.6 Consequences

- **A repository operator cannot produce trusted evidence** under D1, because it holds no collector workload identity (§19.3) and cannot make the attestation key sign its output (§19.13).
- **An independent operator can produce trusted-looking evidence** of anything the server it runs returned. Its trust rests on the honesty of its own administration, which the design does not remove. It removes only the repository operator's ability to substitute itself.
- **The owner's approval is not evidence of acquisition.** It authorises a run. Trusted scoring requires the acquisition, the execution-environment attestation, and the log, which the owner does not control.

## 11.7 Placement, assumptions, and limits (F.7.2)

The review asked what an attestor proves, given where it runs. The table compares five placements, using the configurations of §11.2.

| Placement | Configuration | Attests | Does not attest | Assumptions |
|---|---|---|---|---|
| Independent collector on an independently controlled host | C4 | Acquisition (the collector owned the pipes and wrote each request first), and the execution environment (E1 to E8, measured by the collector) | OS or hypervisor integrity; in-memory modification of the measured executable; the application's correctness; the truthfulness of the reply | The host, its administration, and its key policy are not the repository operator's (D1, D2, §19) |
| Collector on an operator-controlled host | C3 | Acquisition as observed by the operator's collector | Anything the operator controls: the measurement, the pipes, the key's use | The operator is honest. Not eligible for trusted scoring. |
| Passive relay receiving operator-supplied evidence | C2 | Receipt of the bytes the relay saw | Acquisition, since the relay did not issue the request. The execution environment. | The relay sees all the traffic. Not eligible. |
| Signing service receiving operator JSON | C5 | Submission only: the service received and signed those bytes | Acquisition, the execution environment, and the origin of the bytes | The key's scope is `submission` (§19.6) |
| Hardware-backed or isolated execution of the independent collector | C6 | As C4, plus a measured boot chain or remote attestation of the host, rooted in hardware | OS-level compromise that the measured boot does not cover; the application's correctness | The hardware vendor's root (P8). v1 defines no hardware quote member, so a v1 verifier classes C6 as ineligible (§05.3 V3). |

**Limits that apply to every placement.** An attestor that observes stdout and stderr attests the bytes it observed, from the process whose pipes it owned. It does not establish that the process computed the reply correctly, that the reply reflects the target's data state (R16), or that the reply is true. A signed observation is not automatically a truthful observation. The attestor's host matters as much as its key. The verifier therefore derives the collector's eligibility from the placement's evidence (§05.3 V3), and it does not read a label.
