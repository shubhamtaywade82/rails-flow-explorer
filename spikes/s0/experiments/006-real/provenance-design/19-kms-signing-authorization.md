# 19. KMS and HSM signing authorization (D2, extended in F.7.2)

D2 retained a non-exportable key in KMS or HSM, controlled by the independent operator. That is necessary and not sufficient. A key that cannot be exported can still be used as an oracle by any principal that is allowed to request signatures. This section specifies who may request signatures, for what, how often, and how the request is checked. It is a specification. It selects no provider, creates no key, and makes no call to a service.

## 19.1 The threat

A **signing oracle** is a signing interface that signs content its requester chose, without the signer checking that the content was produced by an authorised process. The threats are:
- **T24** (signing-oracle abuse): the local operator obtains a signature for arbitrary bytes.
- **T21** (scope confusion): a signature over operator-supplied JSON is presented as an acquisition attestation.
- **T12** (key compromise), and **T34** (a duplicate signature for a run).

The defence is not key secrecy alone. It has to limit who can request, what can be requested, how often, and what the request must already contain.

## 19.2 Non-exportability

The key service must provide:
- Keys that cannot be read out. A signing operation returns a signature and nothing else.
- Use only through an authenticated API call, with the key version and the principal recorded.
- Key versions, so that rotation does not change the key identifier used by the verifier.
- An audit record for every operation, including every denied operation.

If the chosen service cannot meet these, D2 is not met, and the design's trust claims for that service are withdrawn.

## 19.3 Workload identity

A signature request must come from a **workload identity** that is bound to the independent collector's host. The binding must have three properties.
1. **Non-transferable.** The identity is issued to the host's workload and cannot be read from a file or environment variable that an operator copies to another machine.
2. **Short-lived.** Credentials are issued per request or per short window, so a stolen credential has a small window of use.
3. **Measured.** The host provides evidence that the workload is the measured collector release (§13.3, E5). Where the platform supports it, this is a hardware-backed or remote attestation, which is configuration C6.

If the platform cannot provide the third property, the identity binds the host but does not attest the collector's code. That is configuration C4, and the residual is R1.

## 19.4 The signing gateway

Requests pass through a **signing gateway** run by the independent operator. The key policy allows only the gateway's workload to sign. The gateway enforces these rules before it calls the key service.

1. **Commitment check.** The request must name a seal commitment event whose inclusion in a witnessed tree head `STH_k` the gateway verifies (§17.4, §17.5). A body that has not been committed is refused. This makes the body fixed before the signature is requested.
2. **One body per claim.** The gateway keeps an append-only record keyed by `(claim_entry_hash, key_id)`. The first request fixes the body digest for that claim. An identical later request returns the stored signature. A different body digest for the same claim is refused, and the attempt is raised as an alarm.
3. **Scope fixed by key.** The gateway chooses the key from the scope it serves. The caller does not name the key identifier (§19.6).
4. **Signing input is domain-separated.** The gateway signs only `S_in` as defined in §17.8, and it refuses any other message.
5. **Signature event.** Each signature is recorded as a published event. The event carries `claim_entry_hash`, `key_id`, `body_digest`, and the signature's digest. An operation without a matching published event is detectable (§19.8).

## 19.5 Authorization policy

| Element | Rule |
|---|---|
| Principal allowed to sign | The gateway's workload identity only (§19.3). No human principal, and no operator principal. |
| Operation | `Sign` only. No `Decrypt`, `Export`, `GetPublicKey`-with-private-material, or key administration. |
| Key version | The current version for the scope. Older versions are for verification only. |
| Context | The scope label, bound to the key. A request whose context differs is denied. |
| Default | Deny. |
| Policy change | Two persons, from two roles (§19.12). Each change is recorded and its policy digest is published. |

## 19.6 Scope-bound keys

F.7.1 placed `attestation_scope` inside the signed header and signed it with one key. A holder of that key could then sign any scope value. The scope was therefore self-asserted, and the statement that a submission signature "produces `submission` scope" was not enforceable.

F.7.2 binds scope to the key, not to a field.

| Key | Scope | Principal allowed to sign |
|---|---|---|
| Acquisition key | `acquisition` and `execution_environment` | The collector's gateway path only |
| Submission key | `submission` | The signing service for operator-supplied JSON |
| Receipt key | `receipt` | The passive relay's workload, if one is used |
| Release-manifest key | Release manifest signatures | The release authority, distinct from the above |
| Approval key | Freeze and approval transitions | The owner. The verifier's approval verifying key is an out-of-band root (OI-3). |

The verifier's out-of-band table maps each `key_id` to exactly one scope. A signature by the submission key cannot satisfy the acquisition requirement, whatever the body claims, because the verifier reads the scope from the table (V2, `SCOPE`). The `attestation_scope` field in the header is informational and must equal the table value.

## 19.7 Replay and substitution

| Attack | Control |
|---|---|
| Replay of an old signature onto a new body | The signature covers the body. A new body has a new digest and needs a new signature. |
| Substitution of the body after the request | The body digest is committed before the request (§19.4 rule 1), and the gateway checks the commitment. |
| Second signature for one claim | Rule 2 (§19.4). |
| Cross-claim replay | The body names `claim_entry_hash`, and the signature covers the body. |
| Cross-key replay | The `key_id` is in the signed header `A_h`. |
| Cross-protocol replay | The domain tag `real-evidence-envelope-v1` is in `S_in`. |
| Request replay to the key service | The gateway's record makes a repeated request idempotent. |

## 19.8 Unauthorized attempts, and the reconciliation invariant

- The key service denies, and records, every request that fails its policy.
- The gateway refuses, records, and raises an alarm for every body that conflicts with a committed one.
- **Invariant.** Every signature the key service produced for the acquisition key has a matching signature event in the published log. The independent operator reconciles the key service's audit records against the log. An audit record without a log event is an unauthorised signature. This does not prevent such a signature, but it detects it, and it names the principal.

## 19.9 Audit trail

Three records must exist and agree: the key service's audit log, the gateway's append-only record, and the published log. Reconciliation runs after each run, and before any verdict is used. A disagreement is recorded as an incident, and the affected run is quarantined (§06.4).

## 19.10 Rotation and revocation

- A rotation creates a new key version with an effective time, and publishes the new version's identifier through the second channel (D16).
- The gateway uses the new version only after its effective time. Signatures by an old version remain valid for evidence whose commitment precedes the rotation.
- A revocation publishes an effective time (D17). The verifier refuses any signature by the revoked version whose body commitment is later than the effective time.

## 19.11 Compromise

If a key version is compromised, every signature by it is suspect after the earliest time the compromise could have occurred (D17). If that time is unknown, every signature by that version is refused, and the affected runs are re-examined (§06.7).

## 19.12 Independent administrative control

Four roles must be held by different principals:
1. **Key service administrator** (P4): sets key policy, rotates versions, reads audit logs. Cannot sign.
2. **Gateway operator**: runs the gateway. Cannot change key policy.
3. **Collector operator** (P3): runs the collector host. Cannot change the gateway's policy.
4. **Repository operator** (P2): holds the repository and the local ledger. Holds no role in the key service, the gateway, or the collector.

A policy change requires two of the first three roles to approve it, and it is published (§19.5).

## 19.13 How the local operator cannot use the attestor as an oracle

The local operator is P2, the repository operator. The controls, each with its residual:

1. **No credential.** P2 holds no workload identity for the gateway or the key service. Residual: none, provided the identity is non-transferable (§19.3).
2. **Only the collector's workload may sign.** The key policy names it. Residual: a P3 operator who controls the collector's host holds the identity (R1).
3. **The body must be committed first.** An unpublished body is refused. Residual: the committed body may still be false, because the collector built it. The signature does not prove acquisition (§11.1). That is R2 and R4.
4. **One body per claim.** A second body is refused and alarmed. Residual: one signature per claim is obtainable by whoever holds the collector identity.
5. **Scope is fixed by key.** A submission cannot be presented as an acquisition. Residual: none, provided the verifier's table is out of band (D19).
6. **Unpublished signatures are detected.** Residual: detection is after the fact, and it needs reconciliation (§19.8).

**Answer to the question "can the signing key be invoked outside the authorised collector?"** Not by P2, and not by any principal outside the collector's workload identity. The collector's identity can invoke it, and any party who can run the collector's code on the collector's host holds that identity. The design therefore bounds the oracle to one signature per claim, and to bodies committed before signing. It does not remove the oracle for the collector's own host. That needs C6.

## 19.14 Infrastructure assumptions

| ID | Capability | Status in the current environment |
|---|---|---|
| AI-K1 | A key service with non-exportable keys, operation-level policy, and an audit log | Not available. No provider is selected. |
| AI-K2 | Workload identity bound to the collector's host, non-transferable and short-lived | Not available |
| AI-K3 | A gateway run by the independent operator, with its own append-only record | Not available |
| AI-K4 | A log that verifies keyed uniqueness (AI-4) | Not available |
| AI-K5 | Ed25519 from the key service, or D28 decided | Unknown |

Each of these is recorded as an unmet assumption. The design makes no claim that depends on one of them being met until it is.
