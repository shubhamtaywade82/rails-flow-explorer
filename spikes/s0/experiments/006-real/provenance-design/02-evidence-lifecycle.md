# 2. Evidence lifecycle (revised in F.7.1)

The lifecycle has ten stages. For each stage this section gives its inputs, outputs, metadata, failure behaviour, its current state (working tree, with references), and the required state under the defaults. The detail for stages 1 to 4 is in `12`, and for stage 5 in `13`. The attestation scope of each stage is in `11.3`.

The lifecycle starts when a claim is consumed (`05`) and the independent acquisition host starts the server (`11.5`, TB2). Under the current code it starts when `startLiveServer` (`real-live.mjs:103`) spawns the server from the operator's checkout.

## Stage 1. Acquisition

- **Purpose.** Receive each reply and each error for each request, as the server sent it.
- **Inputs.** The request written to the server's stdin, and the bytes on stdout and stderr.
- **Outputs.** One stdout or stderr frame for each line received, and an error frame for each request that ends without a reply.
- **Metadata.** The request identifier, the send time, and the receipt times as the collector's claims (`12.4`).
- **Failure behaviour.** A line that does not parse is a frame with a parse status, never a deletion (`12.5`). A timeout is an error frame. No reply is invented.
- **Attestation scope.** `acquisition`, when the collector wrote the request and owns the pipes. Otherwise `receipt` or `submission`, which are not trusted (`11.3`).
- **Current state.** Lossy. `real-stdio.mjs:17-19` discards the original bytes. `real-stdio.mjs:19-20` drops unparseable lines without a trace. `real-execution.mjs:48` takes the start time from the collector's clock, and no receipt time or end time is recorded.
- **Required state.** Every byte received on each stream is captured in order, framed before parsing, and never removed (`12`).

## Stage 2. Capture identity

- **Purpose.** Give every frame an identity that is unique within the run.
- **Inputs.** The run identifier from the claim, the stream, and the stream sequence number.
- **Outputs.** The `stream_seq` for each frame, and the `request_id` for each request. Their pairing with the run identifier forms the frame's identity.
- **Failure behaviour.** A duplicate or a gap refuses the capture (`12.6`).
- **Current state.** Absent. A record is identified by its file name, `<seq>-<name>.json` (`real-execution.mjs:58`), and no record carries a run identifier.
- **Required state.** Identity by run identifier, stream, and sequence, with every frame carrying the run identifier.

## Stage 3. Raw preservation

- **Purpose.** Store the exact bytes the server sent.
- **Inputs.** The payload bytes from stage 1, unchanged.
- **Outputs.** The frame files for each stream (`12.4`).
- **Failure behaviour.** A failed write leaves no complete frame, and the capture is incomplete (`06.5`).
- **Current state.** Not preserved. Each record is `JSON.stringify` of a parsed object, written to its final name (`real-execution.mjs:57-58`).
- **Required state.** Byte-exact frames, written with a temporary name, an fsync, and a rename (`12.8`).

## Stage 4. Content hashing

- **Purpose.** Bind each frame and each stream to a digest, so that later change is detectable.
- **Inputs.** The payload bytes, and the header.
- **Outputs.** `frame_sha256` for each frame, a hash chain across each stream, and the stream manifests whose digests the seal carries.
- **Failure behaviour.** A frame whose digest cannot be computed refuses the capture.
- **Current state.** Absent from the capture path. The only hashes are the scorer's pin checks and its own code fingerprint (`real-score-core.mjs:83`).
- **Required state.** Mandatory for every frame and every stream.

## Stage 5. Collector and environment identity

- **Purpose.** Record which collector, which server, and which environment produced the frames, as measurements and not as claims.
- **Inputs.** The release manifest, the installed package, the installed tree, the loaded executable, the runtime, the dependency set, and the allowlisted environment (`13.3`).
- **Outputs.** The `executable_identity` object of the envelope (`03.3`), with each measurement, its method, and its time.
- **Failure behaviour.** A measurement that fails refuses the spawn. There is no fallback to a looser check (`13.7`).
- **Current state.** Partial and self-reported. `local-checks.json` (`real-live.mjs:147`) records the checkout's HEAD, the lock match, the Ruby and Bundler version strings, and the installed gem's version string (`real-local-checks.mjs:35`). The archive hash check is in `networkChecks`, which the live path never calls (`real-local-checks.mjs:44-45`). The collector's identity is not recorded.
- **Required state.** Measurements taken by the independent operator's collector, compared with the out-of-band release manifest (`13`).

## Stage 6. Provenance attestation

- **Purpose.** Let a party other than the producer state, under a key the producer does not control, that the frames came from the designated server under the designated collector.
- **Inputs.** The sealed envelope.
- **Outputs.** A signature by the attestor's non-exportable key (D2), over the canonical envelope with the scope set to `acquisition` and `execution_environment` (`11.3`).
- **Failure behaviour.** No signature means no scoring (`06`). A signature whose scope is `submission` is recorded and never trusted.
- **Current state.** Absent. Signing exists only for approvals (`sign-approval-real.mjs:66`), and it has not been run for evidence.
- **Required state.** A signature from the acquisition key, through the signing gateway, under §19.

## Stage 7. Run association

- **Purpose.** Tie every frame and the manifest to one run and one plan.
- **Inputs.** The run identifier, the claim's entry hash, the plan digest, the matrix digest.
- **Outputs.** The run identifier in every frame and in the manifest, the claim's entry hash in the `open` frame, and the directory named by the run identifier.
- **Failure behaviour.** Any mismatch is `RUN_MISMATCH`.
- **Current state.** Absent. The operator chooses the directory, which must be new and under `captures/raw` (`real-live.mjs:70-80`). Plan conformance is checked by position and arguments in the scorer (`score-real.mjs:126-149`), and that check does not bind the evidence to a run.
- **Required state.** The binding of §05.1 (B2) and the checks of §14.4 (steps 4 and 7).

## Stage 8. Ledger binding

- **Purpose.** Bind the run's evidence to the single claim that authorised it, and bind the claim to a ledger whose head is anchored externally.
- **Inputs.** The claim's entry, the ledger's head at seal time, and the log's inclusion and consistency proofs.
- **Outputs.** The claim reference and the head reference in the seal, and the inclusion proof in the envelope.
- **Failure behaviour.** A seal without an inclusion proof is UNANCHORED and refused for scoring (`06`). A claim that cannot be found refuses the run.
- **Current state.** Partial. The claim is consumed before the server starts (`real-live.mjs:133`). It records `run_id`, `authorization_digest`, `approval_chain_digest`, and `claimed_at`. Nothing links it to a directory, and the ledger has no external head (`real-ledger.mjs:15-18`).
- **Required state.** The protocol of `05.1`, with the log of D3.

## Stage 9. Independent verification

- **Purpose.** Decide, without trusting the producer, whether the evidence is what it claims to be.
- **Inputs.** The run directory, the envelope, the ledger, the log proofs, the timestamp token, and the out-of-band roots.
- **Outputs.** VERIFIED or REFUSED, with reason codes (`05.5`).
- **Current state.** Absent. The scorer is not a verifier, and it checks the freeze, the pin, and plan conformance, not provenance (`run-score-real.mjs:15-21`).
- **Required state.** The verifier of `05.3`, called in-process by the trusted scorer (`14.3`).

## Stage 10. Completeness

- **Purpose.** Decide whether the run produced every frame the protocol requires, and whether the seal says so.
- **Inputs.** The plan, the request log, the frame manifests, and the seal's counts.
- **Outputs.** `complete` or `incomplete`, with the list of reasons (`12.7`).
- **Failure behaviour.** `incomplete` refuses scoring. The run is kept as an attempt (`06.6`).
- **Current state.** Partial. The scorer counts records against the plan, and the run status counts calls made (`real-score-core.mjs`). It cannot see a dropped line (stage 1), and no seal exists.
- **Required state.** The determination of `12.7`, sealed.

## Summary

| Stage | Current | Quality now | Required |
|---|---|---|---|
| 1 Acquisition | Yes | Lossy: bytes and unparseable lines dropped | Every byte framed (`12`) |
| 2 Identity | No | File names only | Run, stream, sequence (`12.4`) |
| 3 Preservation | No | Re-serialised objects | Exact bytes (`12.4`) |
| 4 Hashing | No | None in the capture path | Digest per frame and per stream (`12.4`) |
| 5 Collector and environment | Partial | Self-reported; gem hash not measured | Measured against the release manifest (`13`) |
| 6 Attestation | No | None | KMS-backed signature, scope checked (`11.3`, D2) |
| 7 Run association | No | Operator-chosen directory | Run identifier everywhere (`05.1`) |
| 8 Ledger binding | Partial | Consumed claim, no anchor | Anchored head and inclusion (`05`, D3) |
| 9 Verification | No | Scorer checks plan and pin only | Verifier (`05.3`) |
| 10 Completeness | Partial | Count against the plan, blind to dropped lines | Sealed determination (`12.7`) |

## F.7.2 correspondence to the state machine

The ten stages of this section map onto the states of §18.2 as follows. Two stages are added at the boundaries, stage 0 before the run and stage 11 after it.

| Stage | F.7.2 states | Note |
|---|---|---|
| 0. Pre-run publication (new) | C, P | The claim event is published and witnessed before any process starts (B1a) |
| 1. Acquisition | K | Frames are written before parsing (§12.4) |
| 2. Capture identity | R, K | The run start binds the run to the claim before capture starts |
| 3. Raw preservation | K | Exact bytes, with a digest per frame |
| 4. Content hashing | K, F | Frame, stream, and request-log digests (§17.3) |
| 5. Collector and environment identity | R (pre-spawn), K (post-spawn), F (pre-seal) | E1 to E8 measured at three points |
| 6. Provenance attestation | Q, then G | The commitment is published, then the gateway signs (B4a) |
| 7. Run association | P, R | The claim and the run start, by log position |
| 8. Ledger binding | C, P, and A for the anchored head | The claim and the anchored head |
| 9. Independent verification | V | V0 to V13 |
| 10. Completeness | F | The determination of §12.7, committed in the body |
| 11. Post-run anchoring (new) | T, A | The timestamp token and the manifest event |
