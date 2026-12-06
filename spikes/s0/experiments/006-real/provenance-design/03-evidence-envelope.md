# 3. Evidence envelope, version 1 (proposed, revised in F.7.1)

The envelope is the sealed description of one run's evidence. It is a single canonical JSON document, versioned by its `schema` field. It is proposed, not implemented, and nothing in the repository writes or reads it today.

## 3.1 Principles

**A digest is not an authenticity proof.** A SHA-256 digest proves that a byte sequence equals the one that was hashed. It does not prove who produced the bytes, when, or for which run. The integrity members prove integrity against the bytes. The attestation, the claim binding, and the anchors prove origin, time, and run identity. A verifier that accepts a digest as origin has made the error this design exists to prevent.

**Every field is a claim until the verifier confirms it.** The envelope is produced by the party that produces the evidence, so no field is trusted because it is present. A field is believed only when its check passes against material the producer could not have chosen: bytes the verifier recomputes, or values in the out-of-band tables (§05.3).

**Labels are claims.** `collector.configuration_label` is advisory. The verifier derives the collector's eligibility (step V3) from the signing key's custody, the executable measurements, and the log proofs. A producer cannot make an operator-run collector eligible by writing `C4`.

## 3.2 Encoding and signature scope (F.7.2)

- **Canonical profile.** Every hashed or signed object is encoded with profile CJ1 (§17.2). CJ1 is a restricted RFC 8785 encoding: members sorted by UTF-16 code unit, strings escaped as ECMAScript produces them, integers only, no negative zero, no fractions, and no lone surrogates. `real-canon.mjs` is not yet CJ1 (§17.2, D33).
- **Digests.** Frame, stream, and request-log digests are computed over exact stored bytes. Structured values are digested over their CJ1 text (§17.3).
- **Signed body.** `B` contains every mandatory member except `attestation`, `anchors`, and any member that depends on them. It contains no `body_digest`, no `manifest_digest`, no timestamp token, and no tree head of a size greater than the run start's tree head (§17.7).
- **Signature.** `S_in = "real-evidence-envelope-v1\n" || CJ1(B) || LF || CJ1(A_h)`, where `A_h` is the attestation header. The signature covers `A_h` as well as `B`, so the key identifier, the scope, and the signing time are signed (§17.8).
- **Digests of the signed object.** `body_digest = SHA-256(CJ1(B))` is committed to the log before the signature is requested (B4a). `manifest_digest = SHA-256(CJ1(B ∪ {attestation}))` is timestamped and published after the signature (B5).
- **Correction to F.7.1.** F.7.1 did not define the signing input. The header's scope and key identifier were therefore outside the proof of authenticity, and a relabelled scope with an unchanged signature would have verified. F.7.2 signs `A_h` explicitly, and it binds the scope to the key (§19.6).
- **Unknown members.** Refused at the top level and in every mandatory object. Optional extensions live under `metadata` with the prefix `x-`, which the verifier ignores.

## 3.3 Fields

Mandatory fields are required for a VERIFIED verdict. Optional fields are recorded and never used in a decision.

| Field | Type | Mandatory | Asserted by | Verifier check | Trust status |
|---|---|---|---|---|---|
| `schema` | const `"real-evidence-envelope-v1"` | Yes | Producer | Exact match; any other value is `UNKNOWN_VERSION` | Structural |
| `experiment` | const `"E-REAL"` | Yes | Producer | Exact match | Structural |
| `run_id` | string matching `RUN_ID_PATTERN` | Yes | Producer | Equal to the claim's `run_id`, every frame's `run_id`, the directory name, and `runRef` (V8) | Confirmed against the ledger |
| `claim` | `{ledger_id, entry_seq, entry_hash, authorization_digest, approval_chain_digest, claimed_at}` | Yes | Producer | Recomputed from the ledger entry at `entry_seq` (V5) | Confirmed against the ledger and the anchored head |
| `freeze` | `{covered_digest, status}` | Yes | Producer | Equal to the approved freeze; `status` must be `FROZEN` (scorer step 3) | Confirmed against the gate |
| `plan` | `{calls_planned, plan_digest, matrix_sha256}` | Yes | Producer | Recomputed from the committed ground truth and matrix (V12) | Recomputed |
| `collector` | `{software, version, release_fingerprint, configuration_label}` | Yes | Collector | `release_fingerprint` equal to the out-of-band value (V4, E5). `configuration_label` is advisory (V3). | Confirmed against the out-of-band table |
| `executable_identity` | object with E1 to E8 (§13.3, §13.4) | Yes | Collector, measured | Each measurement equal to the release manifest (§3.7) (V4) | Measured on the independent host; self-reported otherwise |
| `streams` | `{stdout, stderr}`, each `{file, byte_length, frame_count, first_stream_seq, last_stream_seq, chain_head, stream_manifest_sha256}` | Yes | Collector | Recomputed from the frame files and the chain (V9, V10) | Recomputed from the bytes |
| `requests` | `{file, sha256, count}` | Yes | Collector | Digest recomputed; count equal to the plan (V12) | Recomputed |
| `parsed_view` | `{stdout, stderr, parser_fingerprint}` | Yes | Collector | Digests recomputed. The verifier derives its own parse and compares (V11). The stored view is never used for scoring. | Diagnostic only |
| `capture_log` | list of entries (§3.4) | Yes | Collector | Chain and digests recomputed (V9) | Recomputed |
| `seal` | `{entry_count, counts_by_kind, last_entry_hash, completeness, incomplete_reasons, sealed_at, ledger_head_at_seal}` | Yes | Collector | Counts equal the captures; `completeness` must be `complete` (V12) | `sealed_at` is a claim until the TSA token confirms it |
| `attestation` | `{key_id, algorithm, attestation_scope, signed_at, signature}` | Yes for VERIFIED | Acquisition key (§19.6) | Signature over `S_in` (§17.8). The table scope of `key_id` must contain `acquisition` and `execution_environment`, and the header's `attestation_scope` must equal it (V2). Custody and principal from the out-of-band table (V2). | Confirmed against the out-of-band key table |
| `run_start` | `{claim_entry_hash, pre_spawn_identity_digest, claim_inclusion_sth_size, leaf_index}` | Yes | Collector | The run start's log position precedes the commitment and the manifest (V5 e) | Confirmed against the log |
| `anchors` | `{claim_inclusion, timestamp, manifest_log}` (§3.3.1) | Yes for VERIFIED. Absent means `UNANCHORED`. | TSA (K3), log (K4) | Proofs and token verified under out-of-band roots (V5 to V7) | Confirmed against external roots |
| `metadata` | object with `x-` members only | No | Any | Ignored | Never trusted |

### 3.3.1 Anchors

- `claim_inclusion`: `{log_id, tree_head: {tree_size, root_hash, signature, witness_cosignatures}, leaf_index, leaf_hash, inclusion_path}`. It proves that the claim's `entry_hash` was published before the collector started (B1a). The collector checks it before spawning. The verifier checks it again.
- `commitment_inclusion`: `{log_id, tree_head, leaf_index, leaf_hash, inclusion_path}`. It proves that the seal commitment (`body_digest`) was published before the signature was requested (B4a). Its position lies between the run start and the manifest event, by log position (§17.6).
- `timestamp`: `{tsa_key_id, policy, token_sha256, token_file}`. The token covers `manifest_digest` under the out-of-band TSA root.
- `manifest_log`: `{log_id, tree_head, leaf_index, leaf_hash, inclusion_path, consistency_from, consistency_path}`. `leaf_hash` equals `manifest_digest`. `consistency_from` names the ledger head at `claim.entry_seq` or later, so the anchored log head is shown to extend the ledger head (§05.3 V6).

### 3.3.2 `executable_identity`

Eight members, one per object E1 to E8 of §13.3. Each carries `value`, `method`, `measured_at` (one of `pre_spawn`, `post_spawn`, `pre_seal`), and `measurer`. The envelope carries the release manifest's digest (`release_manifest_sha256`), so a reader can see which manifest was used. The manifest's fields are in §3.7. E8 is the target checkout, `{path, commit, tree_clean, tree_digest}`, measured at each point.

## 3.4 Capture log

The capture log lists the artefacts that the collector writes as whole files. Frames are not listed one by one here, because each stream is already a chain of frames (§3.2), and a second per-frame index would duplicate §12.4 with a weaker binding.

| Member | Type | Meaning |
|---|---|---|
| `seq` | integer | Contiguous from 1 across the run |
| `kind` | enum | `open`, `request_log`, `stream_manifest`, `parsed_view`, `status`, `local_check` |
| `relpath` | string | Relative to the run directory. No `..`, no absolute paths, no symbolic links (V8). |
| `sha256` | hex | Digest of the stored bytes |
| `bytes` | integer | Length of the stored bytes |
| `prev_entry_hash` | hex | The previous entry's `entry_hash`. Entry 1 takes the claim's `entry_hash`. |
| `entry_hash` | hex | `SHA-256(prev_entry_hash ‖ canonical(entry without entry_hash))` |

The `open` entry records the claim's `entry_hash`, the release fingerprint of the collector, and the measured identity from E1 to E8 at `pre_spawn`. Its `received_wall` values come from the collector's clock, which is a claim until the TSA window check (V7).

## 3.5 Example (structure only, illustrative)

The values are placeholders. The example is not a valid input and must not be used as a fixture for scoring.

```json
{
  "schema": "real-evidence-envelope-v1",
  "experiment": "E-REAL",
  "run_id": "<RUN_ID_PATTERN>",
  "claim": { "ledger_id": "<id>", "entry_seq": "<int>", "entry_hash": "<64 hex>",
             "authorization_digest": "<64 hex>", "approval_chain_digest": "<64 hex>", "claimed_at": "<ISO 8601>" },
  "freeze": { "covered_digest": "<64 hex>", "status": "FROZEN" },
  "plan": { "calls_planned": 78, "plan_digest": "<64 hex>", "matrix_sha256": "<64 hex>" },
  "collector": { "software": "<name>", "version": "<v>", "release_fingerprint": "<64 hex>", "configuration_label": "C4" },
  "executable_identity": { "release_manifest_sha256": "<64 hex>", "E1_package": {}, "E2_install": {}, "E3_loaded_executable": {},
                           "E4_runtime": {}, "E5_collector": {}, "E6_dependencies": {}, "E7_environment": {}, "E8_target_checkout": {} },
  "streams": { "stdout": { "file": "frames/stdout.bin", "byte_length": "<int>", "frame_count": "<int>",
                           "first_stream_seq": 1, "last_stream_seq": "<int>", "chain_head": "<64 hex>", "stream_manifest_sha256": "<64 hex>" },
               "stderr": { "...": "same members" } },
  "requests": { "file": "requests.jsonl", "sha256": "<64 hex>", "count": 78 },
  "parsed_view": { "stdout": { "file": "parsed/stdout.jsonl", "sha256": "<64 hex>" }, "stderr": { "...": "" }, "parser_fingerprint": "<64 hex>" },
  "capture_log": [ { "seq": 1, "kind": "open", "relpath": "open.json", "sha256": "<64 hex>", "bytes": "<int>",
                     "prev_entry_hash": "<64 hex>", "entry_hash": "<64 hex>" } ],
  "seal": { "entry_count": "<int>", "counts_by_kind": {}, "last_entry_hash": "<64 hex>",
            "completeness": "complete", "incomplete_reasons": [], "sealed_at": "<ISO 8601>",
            "ledger_head_at_seal": { "ledger_id": "<id>", "seq": "<int>", "entry_hash": "<64 hex>" } },
  "attestation": { "key_id": "<key id>", "algorithm": "ed25519", "attestation_scope": ["acquisition", "execution_environment"],
                   "signed_at": "<ISO 8601>", "signature": "<base64>" },
  "anchors": { "claim_inclusion": {}, "timestamp": {}, "manifest_log": {} }
}
```

## 3.6 Versioning policy

- The `schema` value changes whenever a mandatory member is added, removed, or changes meaning.
- A verifier accepts exactly the versions it was built for. An unknown version is refused (`UNKNOWN_VERSION`), never downgraded.
- A new version is a new covered artefact, and it needs its own review and its own tests (§08).
- The verifier code and its out-of-band release fingerprint are versioned together.

## 3.7 Release manifest (out-of-band)

The release manifest is the source of every expected value in `executable_identity`. It is produced by the release authority, which is distinct from the approval key and from the attestation key (§4.4). Its fingerprint is delivered through the second channel of TB6 and checked by the named checker of D19. The verifier never takes the manifest from the repository or from the collector.

| Member | Used by | Content |
|---|---|---|
| `release_schema` | V0 | Version of this manifest format |
| `gem` | E1 | Name, version, and `gem_file_sha256` of the `.gem` file |
| `install_tree` | E2 | Digest of the member list of `data.tar.gz`, and the list of allowed install-time generated files with their digests. The list is empty when the release has no native extensions. |
| `executable_paths` | E3, E7 | Absolute interpreter path, absolute path of the gem's executable entry, and the paths of `rg`, `git`, `bundle`, and `gem` |
| `runtime` | E4 | Ruby, RubyGems, and Bundler versions, and the binary digest of the interpreter |
| `collector` | E5 | Software name, version, `bundle_sha256`, and `release_fingerprint` |
| `dependencies` | E6 | `Gemfile` and `Gemfile.lock` digests, and for each gem in the lock, its version and installed-tree digest |
| `environment` | E7 | Allowlisted names, the digest of the non-secret values, and names that must be absent (`RUBYOPT`, `RUBYLIB`, `GEM_PATH`, `GEM_HOME`, `BUNDLE_GEMFILE`, `LD_PRELOAD`, `LD_LIBRARY_PATH`) unless pinned |
| `target_checkout` | E8 | The expected commit (the pinned base SHA), the tree state (clean), and the digest of the tree's file list at each measurement point |
| `signature` | V0 | Release authority's signature over the canonical manifest |

## 3.8 What the envelope does not contain

It contains no raw reply text, because the frames hold the bytes and the envelope holds only their digests and chain heads. It contains no secrets, no credentials, and no environment variable values beyond the allowlist digest. It contains no judgement of the server's correctness and no scoring result. The scoring result is a separate artefact, which names the `manifest_digest`, the claim's `entry_hash`, and the verifier's and scorer's fingerprints (§05.6).
