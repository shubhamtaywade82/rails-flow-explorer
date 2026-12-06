# 17. Cryptographic protocol precision (F.7.2)

This section defines every hashed, signed, and published object, and the order in which they are created. It corrects two statements of F.7.1, and it is the authority for the envelope (§03), the ledger binding (§05), and the state machine (§18).

## 17.1 Conventions

- Digests are SHA-256, written as 64 lowercase hexadecimal characters in text and as 32 raw bytes in concatenation.
- Text is UTF-8, with no byte order mark.
- Domain tags are ASCII strings followed by LF (0x0A). Each tag is unique to one object type.
- A signature is Ed25519 (`algorithm: "ed25519"`), unless D28 selects another scheme, in which case the identifier changes and nothing else does.
- Integers in hashed or signed objects are base-10 integers, as §17.2 defines.

## 17.2 Canonical profile CJ1

**CJ1** is the canonical encoding of every object that is hashed or signed. It is a strict subset of RFC 8785 (JSON Canonicalization Scheme), restricted so that a verifier in any language produces the same bytes.

1. **Whitespace.** None outside strings.
2. **Members.** Sorted by the UTF-16 code units of their keys, at every depth. Duplicate keys are refused.
3. **Arrays.** Order is preserved.
4. **Strings.** Escaped exactly as ECMAScript `JSON.stringify` escapes them, which is the set RFC 8785 uses: `"` and `\` are escaped, U+0000 to U+001F are escaped (with `\b`, `\t`, `\n`, `\f`, `\r` for those five, and `\u00xx` in lowercase hexadecimal for the rest), and every other character is written as UTF-8. A lone surrogate is refused, because I-JSON forbids it.
5. **Numbers.** Integers only, with absolute value at most 2^53 − 1. Negative zero is refused. Text is the minimal base-10 form, with a leading `-` for negatives and no leading zeros. Fractions, exponents, `NaN`, and infinities are refused.
6. **Literals.** `true`, `false`, `null`.
7. **Refused values.** `undefined`, functions, symbols, accessors, non-enumerable members, sparse arrays, arrays with extra properties, non-plain objects, and cycles.

**Relation to `real-canon.mjs`.** The working-tree serialiser sorts keys by UTF-16 code unit (`real-canon.mjs:47`, `keys.sort()`), escapes strings with `JSON.stringify`, and refuses the same structural values. It does not refuse fractions, exponents, or negative zero. For those it emits `JSON.stringify(value)`, whose text depends on ECMAScript number formatting, and `JSON.stringify(-0)` is `"0"`. So the current serialiser agrees with CJ1 for integers and strings, and it is not sufficient for a signed object. The implementation must add the number refusals of rule 5 or adopt CJ1 explicitly (D33). Test vectors (§08, V-series) must be generated for CJ1 and reproduced by a second implementation.

## 17.3 Frame, stream, and request objects

- **Frame header line.** The CJ1 text of the header object (§12.4), followed by one LF. Call its bytes `H_line`.
- **Payload.** The exact bytes between the transport's delimiters. Call them `P`.
- **Frame hash.** `frame_sha256 = SHA-256(P)`.
- **Header digest.** `header_digest = SHA-256(H_line without its LF)`. The header contains `frame_sha256`, so the header digest covers the payload, the terminator, the offset, the sequence number, and the received times.
- **Stream chain.** Let `claim_entry_hash` be the 64-character lowercase text of the claim's hash, and let `stream` be `stdout` or `stderr`.
  - `chain_0 = SHA-256( "real-stream-chain-v1\n" || claim_entry_hash || "\n" || stream )`, where `||` is byte concatenation and the text is ASCII.
  - `chain_i = SHA-256( chain_{i-1} || header_digest_i )`, with both operands as 32 raw bytes.
  The chain is rooted in the claim, and it is separate for each stream, so a stdout frame cannot be moved into the stderr chain.
- **Stream manifest.** `stream_manifest_sha256 = SHA-256(CJ1(list))`, where `list` holds one object per frame: `{stream_seq, byte_offset, payload_len, terminator, frame_sha256, header_digest}`.
- **Request log.** A file of JSON Lines. Each line is the CJ1 text of one request object, followed by LF. `requests.sha256` is the digest of the file's bytes. Each request object holds its `request_id`, its `name`, its arguments digest, and `written_at`. The `written_at` value is recorded before the bytes are written to the pipe (§12.3).
- **Capture log entry.** `entry_hash = SHA-256( prev_entry_hash_raw || CJ1(entry without entry_hash) )`. Entry 1 takes the claim's `entry_hash` as its `prev_entry_hash`.

## 17.4 Events published to the transparency log

Each event is a CJ1 object. The log stores its leaf as described in §17.5. The four events are created in the order of §17.7.

| Event | Schema tag | Members | Published |
|---|---|---|---|
| Claim event | `real-claim-leaf-v1` | `claim_entry_hash`, `run_id`, `ledger_id`, `ledger_seq` | After the local claim is consumed (B1a) |
| Run start | `real-run-start-v1` | `claim_entry_hash`, `run_id`, `pre_spawn_identity_digest`, where the digest is `SHA-256(CJ1(E1–E8 measurements at pre_spawn))`, and `claim_inclusion_sth_size` | Before the spawn (B1b). Keyed by `claim_entry_hash`. |
| Seal commitment | `real-seal-commitment-v1` | `claim_entry_hash`, `run_id`, `body_digest` | Before any signature is requested (B4a) |
| Manifest | `real-manifest-leaf-v1` | `claim_entry_hash`, `run_id`, `manifest_digest` | After the signature and the timestamp (B5) |

A signed tree head is `CJ1({"schema":"real-sth-v1","log_id":…,"tree_size":…,"root_hash":…,"timestamp_ms":…})`, where `timestamp_ms` is an integer. The log signs `"real-sth-v1\n" || sth_bytes` with its tree-head key. A witness cosigns `"real-witness-cosig-v1\n" || sth_bytes`. The timestamp is the log operator's claim and is not a proof of time (§17.6).

## 17.5 Tree construction

The tree follows RFC 9162 §2.1: a Merkle tree over leaves with the leaf hash `SHA-256(0x00 || leaf_bytes)` and the node hash `SHA-256(0x01 || left || right)`. Here `leaf_bytes` is the CJ1 text of the event. Inclusion proofs follow RFC 9162 §2.1.3, and consistency proofs follow §2.1.4. The signed tree head encoding is the profile above, which is a deviation from the RFC's own encoding, and it is recorded as such.

## 17.6 Timestamp and ordering semantics

Three different kinds of time are used, and the design never mixes them.

1. **Order by log position.** Two events on one log lineage are ordered by their leaf indices. A consistency proof shows that the earlier head is a prefix of the later one. This ordering uses no clock.
2. **Upper bound by the timestamp authority.** The timestamp token is an RFC 3161 token whose message imprint is `SHA-256(manifest_digest)`. Its `genTime` is the authority's clock when it issued the token. Because the imprint covers the signature, `genTime` is later than the signature. The token is therefore an upper bound on when the manifest existed (A3).
3. **Window check for collector claims.** `received_wall` and `signed_at` are collector claims. The verifier checks them against the run's log window, with the tolerance of D5. A violation is `TIME`.

The guarantee the design gives is therefore: the run start precedes the commitment, which precedes the signature, which precedes the timestamp, which precedes the manifest's log position, and each step is bounded by log positions or by the authority. The collector's clock is used only for the window check.

## 17.7 Dependency order: no circular reference

Each object below references only objects in earlier rows. The row order is the creation order, and the rank column gives the value used in the proof.

| Rank | Object | References (all of earlier rank) |
|---|---|---|
| 0 | Local ledger claim entry | Ledger head before the claim |
| 1 | Claim event, and its signed tree head `STH_c` | Claim entry |
| 2 | Run start event, and `STH_s` (size greater than `STH_c`) | Claim event (through `STH_c`), E1–E8 pre-spawn measurements |
| 3 | Frames, request log, capture log, stream manifests | Claim entry hash, run start (through `STH_s`), payload bytes, the executable measurements |
| 4 | Body `B` | Rank 3 objects, the ledger head recorded at claim time, the release manifest digest. **It must not reference rank 5 or above.** |
| 5 | `body_digest = SHA-256(CJ1(B))`, the commitment event, and `STH_k` | Body `B` |
| 6 | Attestation | Body `B` and the attestation header `A_h` (§17.8) |
| 7 | `manifest_digest = SHA-256(CJ1(B ∪ {attestation}))` | Body and attestation |
| 8 | Timestamp token | `manifest_digest` |
| 9 | Manifest event, and `STH_m` (size greater than `STH_k`), with an inclusion proof and a consistency proof from the ledger head | Rank 7 and earlier |

**Proof of acyclicity.** Assign each object its rank. Every reference listed above goes to an object of strictly lower rank, so no cycle exists. The forbidden back-edges are the ones that would make the body depend on its own commitment, signature, timestamp, or manifest: `B` must not contain `body_digest`, `attestation`, `manifest_digest`, `anchors`, any timestamp token, or any tree head of size greater than `STH_s`. The verifier checks each of these absences, and a test (§08, V-series) builds a body that contains each one and expects `SHAPE`.

The body carries the ledger head as recorded at claim time, not the head at seal time. A later claim therefore cannot change the body's references.

## 17.8 Attestation construction

- **Attestation header.** `A_h = {"key_id": …, "algorithm": "ed25519", "attestation_scope": …, "signed_at": …}`, with `signed_at` an integer in milliseconds. `attestation_scope` is informational. It must equal the scope that the out-of-band key table binds to `key_id` (§19.6), and a mismatch is `SCOPE`.
- **Signing input.** `S_in = "real-evidence-envelope-v1\n" || CJ1(B) || LF || CJ1(A_h)`. Both CJ1 texts are followed by a raw LF only as a separator. A CJ1 text cannot contain a raw LF, because LF is escaped inside strings and never appears between members. The separator is therefore unambiguous.
- **Signature.** `signature = Ed25519-Sign(key_id, S_in)`, base64 with padding.
- **Attestation.** `attestation = A_h ∪ {"signature": …}`.

Signing `A_h` as well as `B` means that the key identifier, the scope, and the signing time are all covered. Without that, a relabelled scope would leave the signature valid.

**Scheme alternative (D28).** If the key service signs only prehashed digests, the alternative is ECDSA over P-256 with `S_in' = SHA-256(S_in)`, and `algorithm` becomes `"ecdsa-p256-sha256"`. The construction is otherwise the same.

## 17.9 Digests of the signed object

- `body_digest = SHA-256(CJ1(B))`. The commitment event uses it (§17.4).
- `manifest_digest = SHA-256(CJ1(B ∪ {attestation}))`. The timestamp token and the manifest event use it.

Both digests are computed from objects that exist when they are computed, so neither depends on itself.

## 17.10 Equivocation, split views, and rollback

**Equivocation.** A log equivocates when it signs two tree heads with the same `tree_size` and different `root_hash`. Two lineages that disagree after a common size are a **split view**.

**Detection rules.**
1. A witness signs at most one tree head per `(log_id, tree_size)`. A second, conflicting head is refused and raised as an alarm. This is the only rule that stops equivocation before it reaches a verifier.
2. Each verifier stores its latest accepted checkpoint, `(log_id, tree_size, root_hash)`. It accepts a new head only with a consistency proof from that checkpoint. A failed proof is `CONSISTENCY`, and it is evidence of rollback or fork.
3. The collector includes the heads it saw in the run-start, commitment, and manifest events. The verifier checks that all of them lie on one lineage, with a consistency proof between each pair.
4. Checkpoints are exchanged between the independent operator, the repository's verifier, and the witnesses at each publication (gossip, D35).

**What this does not detect.** A log that shows one head to one party and a different head to another, and never allows the two to be compared, is undetected until comparison happens. That is residual R14. A ledger rewritten before its first publication is also undetected (R12), because no published head yet exists to compare against.

**Rollback.** Removing published entries makes the next consistency proof from any stored checkpoint fail. Rollback is detected by any party that holds an earlier checkpoint. It is not detected by a party that has never seen the log before, which is why the verifier's first checkpoint is an out-of-band root (A4, D19).

## 17.11 Replay prevention in the protocol

- The claim's `entry_hash` is unique in the local ledger (existing single-use rule).
- The run-start event is keyed by `claim_entry_hash`. The log must refuse a second run start for the same key (assumption AI-4). If it does not, the verifier detects two run starts for one claim and refuses both with `DUPLICATE`.
- The commitment is keyed by `claim_entry_hash`. The signing gateway returns the stored signature for an identical body digest and refuses any different one (§19.4).
- A manifest is keyed by `run_id`. Two manifests for one run are `REPLAY`.
- `signed_at` and the wall-clock fields are not used for uniqueness.

## 17.12 Assumptions introduced

| ID | Assumption | If it fails |
|---|---|---|
| AC-1 | SHA-256 is collision-resistant for the evidence's lifetime (A6) | Digest integrity fails for old evidence |
| AC-2 | Ed25519 is available from the key service, or D28 is decided | The algorithm identifier changes; the construction does not |
| AC-3 | RFC 9162 proof algorithms are implemented correctly by the verifier | Proofs are accepted or refused incorrectly. Test vectors from RFC 9162 are required. |
| AC-4 | The RFC 3161 token is verified against the out-of-band authority root | Timestamps are not established |
| AC-5 | CJ1 is implemented identically in every verifier. Test vectors are reproduced by a second implementation. | Two verifiers disagree on the same bytes |
