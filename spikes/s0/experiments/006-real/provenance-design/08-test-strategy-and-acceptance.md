# 8. Test strategy and acceptance criteria (revised in F.7.1)

These criteria apply to an implementation of this design. They do not authorise one. Their purpose is to make the implementation reviewable, and to make any claim of VERIFIED testable.

## 8.1 Test layers

| Layer | What it tests | Where |
|---|---|---|
| Unit | Canonical encoding and digests; each verifier step in isolation; the refusal codes | A new suite, one file per layer, under `006-real/` |
| Property | The frame chain and the stream sequence: any single change, insertion, deletion, duplication, or reordering is detected | Generated sequences, with a fixed seed recorded in the test |
| Capture | Byte-exact framing, terminators, parse results, and fail-closed completeness (§12) | A new suite, with the pipes of a child process |
| Fault injection | Termination at each stage in §02 and §06, including between a frame's header and payload, and an `fsync` failure, in a child process with `SIGKILL` at named points | Child processes |
| Executable identity | E1 to E8 measurements and their mismatches (§13.3), including a tree changed between two measurements | A suite that uses a fixture installation, not the real gem |
| Integration | The verifier on complete synthetic bundles, with test keys injected through a seam | A new suite. The seam is test-only and labelled non-authoritative. |
| Adversarial | The catalogue in §8.3, one test per entry | The integration suite |
| Trusted interface | The export surface, the twelve checks of §14.4, replay, and the exploratory separation (§14.5, §14.6) | A new suite |
| Inventory | Process starts and evidence writers: only the collector's spawn path may start a server, and only the sealed writer may write a run directory | Static reading, as `test-real-live.mjs` does for its own rules |
| Pin | No test key yields VERIFIED under the production roots. The production roots are the out-of-band bundle, not a repository file. | Assertions on the verifier's root loader |
| Protocol vectors | CJ1, domain separation, RFC 9162 hashing and proofs, and the vectors shared with a second implementation (§17) | A new suite, with the vectors committed as data |
| Inventory of exports and side effects | Export lists, guard behaviour, reachability, and the absence of side effects on import (§16) | Static and dynamic tests |
| Trust classes | Classification, the reporting contract, and relabelling (§14) | Unit and integration tests |

## 8.2 Fixture rules

- **Test keys are generated in memory and never written.** They are never pinned, and no fixture is ever presented to the scorer as evidence.
- **Test roots are injected through a named seam** (`TEST_ROOTS_NON_AUTHORITATIVE`). A test that uses the seam asserts that the seam is set. A production build refuses to run with it set.
- **Fixtures never use the oracle as the source of replies** for any test whose subject is provenance. The positive control in `test-real.mjs` remains a scoring test, and it is labelled exploratory, because it proves that structure is not provenance (§14.5).
- **Fixtures are not written under `captures/raw`.** Tests use temporary directories created and removed by the suite.
- **Byte fixtures include hostile bytes.** Capture fixtures include invalid UTF-8, CRLF inside string values, duplicate keys, and numbers with more digits than a double holds.

## 8.3 Negative-test catalogue

Each entry is a test that must pass. It names the threat it covers (§01) and the refusal it must return (§06.3). Where an entry already exists in the working tree's test suites, the existing suite is named.

### 8.3.1 Envelope, ledger, and verifier (N-series)

| # | Test | Threat | Expected verdict and code |
|---|---|---|---|
| N01 | Envelope with an unknown top-level member | T18 | REFUSED, `SHAPE` |
| N02 | Envelope with `schema` of another version | T18 | REFUSED, `UNKNOWN_VERSION` |
| N03 | One byte changed in a frame file | T02 | REFUSED, `MODIFIED` or `FRAME` |
| N04 | One capture file replaced by a file of equal length | T02 | REFUSED, `MODIFIED` |
| N05 | A file deleted from the directory | T05 | REFUSED, `MISSING` |
| N06 | An unlisted file added to the directory | T17 | REFUSED, `EXTRA` |
| N07 | Two captures with the same `capture_id` | T13 | REFUSED, `DUPLICATE` |
| N08 | Two entries swapped in order | T02 | REFUSED, `ORDER` |
| N09 | A gap in `seq` | T05 | REFUSED, `ORDER` |
| N10 | An entry hash altered, with the seal not updated | T02 | REFUSED, `CHAIN` |
| N11 | The seal's `last_entry_hash` altered | T02 | REFUSED, `CHAIN` |
| N12 | A frame carrying another run's identifier | T03 | REFUSED, `RUN_MISMATCH` |
| N13 | The directory named for another run | T03 | REFUSED, `RUN_MISMATCH` |
| N14 | An envelope copied from another run into this directory | T03 | REFUSED, `RUN_MISMATCH` |
| N15 | Envelope whose `claim.entry_hash` is absent from the ledger | T13 | REFUSED, `ROLLBACK` |
| N16 | Ledger truncated before the published head | T07 | REFUSED, `ROLLBACK` |
| N17 | Ledger regenerated with a valid chain but a different head at the published sequence | T06 | REFUSED, `ROLLBACK` |
| N18 | Ledger edited in one entry | T06 | REFUSED, `CHAIN` |
| N19 | Seal with no timestamp token | T11 | REFUSED, `UNANCHORED` |
| N20 | Timestamp token signed by a key outside the out-of-band table | T11 | REFUSED, `ROOTS` |
| N21 | Attestation signed by a key not in the table | T12 | REFUSED, `UNATTESTED` |
| N22 | Attestation signed by a revoked key, for a seal after the revocation time | T12 | REFUSED, `UNATTESTED` |
| N23 | Attestation over bytes other than the canonical signed object | T02 | REFUSED, `UNATTESTED` |
| N24 | Collector release fingerprint not in the out-of-band table | T09 | REFUSED, `ROOTS` |
| N25 | Signature by a key whose custody is local, not KMS or HSM | T01 | REFUSED, `INELIGIBLE_COLLECTOR` |
| N26 | Gem package digest differs from the release manifest | T23 | REFUSED, `EXEC_PACKAGE_DIGEST` |
| N27 | Target checkout commit differs from the pinned base SHA (E8) | T04 | REFUSED, `EXEC_INSTALL_MISMATCH` |
| N28 | Interrupted at the `open` entry, no seal | T19 | REFUSED, `INTERRUPTED` |
| N29 | Interrupted mid-capture, no seal | T19 | REFUSED, `INTERRUPTED` |
| N30 | Seal written but truncated | T19 | REFUSED, `INCOMPLETE` |
| N31 | Seal with `completeness: incomplete` | T05 | REFUSED, `INCOMPLETE` |
| N32 | Counts in the seal not equal to the captures | T05 | REFUSED, `MISSING` |
| N33 | A call's name or arguments differing from the plan | T04 | REFUSED, `PLAN` |
| N34 | A reply line that does not parse, present as a frame | T27 | Recorded. REFUSED with `PARSE` if the frame is a planned reply. Never dropped. |
| N35 | A `received_wall` outside the window from `claimed_at` to the token's time | T14 | REFUSED, `TIME` |
| N36 | A caller-supplied flag `verified: true` in the envelope or the call | T18 | Ignored. The verdict is unchanged. |
| N37 | A stored digest that does not match the bytes | T02 | REFUSED, `MODIFIED` |
| N38 | A repository file that declares a trusted root | T11 | Ignored. No effect on the verdict. |
| N39 | The verifier called with a directory that has no envelope | T17 | REFUSED, `SHAPE` |
| N40 | A run directory that is a symbolic link | T13 | REFUSED |
| N41 | A `relpath` containing `..` or an absolute path | T13 | REFUSED |
| N42 | The verifier's own fingerprint not equal to the out-of-band value | T18 | REFUSED, `ROOTS` |
| N43 | Two verifications of the same bytes give the same verdict | T18 | Asserted as an invariant |
| N44 | A process start outside the collector's spawn path | T15 | Inventory test fails |
| N45 | A repository copy of `preflight()` that spawns a server | T15 | Inventory test fails |
| N46 | Scoring a directory directly, without the verified bundle | T18 | The interface does not exist. Asserted by an inventory test. |
| N47 | An attestation whose `signed_at` is before the claim | T14 | REFUSED, `TIME` |
| N48 | Two runs sharing one directory name | T13 | REFUSED, `RUN_MISMATCH` |

### 8.3.2 Capture protocol (P-series)

| # | Test | Threat | Expected verdict and code |
|---|---|---|---|
| P01 | Byte-exact round trip: a reply with invalid UTF-8, CRLF inside a string value, duplicate keys, and a long number is stored byte-identical to the bytes written to the pipe, and its digest matches | T02, T26 | Frame verified. `parse_status: invalid_utf8` recorded. |
| P02 | Terminators `LF`, `CRLF`, and `NONE` are each recorded in the header, and the payload excludes the terminator | T05 | Frames verified |
| P03 | A header line with no LF at end of file (crash) | T19 | REFUSED, `FRAME`, `INCOMPLETE` |
| P04 | `payload_len` greater than the remaining bytes | T19 | REFUSED, `FRAME` |
| P05 | A `stream_seq` gap of one (a dropped frame) | T05 | REFUSED, `ORDER`, `INCOMPLETE` |
| P06 | A duplicated frame with the same `frame_sha256` and `correlates_to` | T05 | REFUSED, `DUPLICATE`. The second copy is kept and flagged. |
| P07 | `received_mono` decreases between frames (reordering) | T02 | REFUSED, `ORDER` |
| P08 | A planned reply that does not parse | T27 | Frame kept with `parse_error`. REFUSED, `PARSE`. |
| P09 | An unparseable notification | T27 | Frame kept. Recorded. Not blocking. |
| P10 | Stdout and stderr frames in separate files, never interleaved. A non-empty stderr frame is reported in the verdict and is not blocking by default. | T05 | Verified. Stderr reported. |
| P11 | SIGKILL between a frame's header write and its payload write | T19 | REFUSED, `FRAME` on re-read. No seal. |
| P12 | An injected `fsync` failure | T19 | The collector stops. No further frame is written. `INTERRUPTED`. |
| P13 | A request logged with no correlated reply by its deadline | T05 | Timeout error frame. No reply invented. REFUSED, `INCOMPLETE`. |
| P14 | A `parsed_view` entry whose `frame_sha256` disagrees with its frame | T26 | REFUSED, `PARSE` |
| P15 | A consistent forgery of `parsed_view`, with its digest recomputed | T26 | REFUSED, `PARSE`, because the verifier compares with its own parse (V11) |
| P16 | Extra bytes after the last frame | T19 | REFUSED, `FRAME` |
| P17 | A temporary file left in the run directory | T19 | REFUSED, `EXTRA` |
| P18 | A header's terminator changed (`CRLF` to `LF`) with the chain not updated | T02 | REFUSED, `CHAIN` |

### 8.3.3 Executable identity (X-series)

| # | Test | Threat | Expected verdict and code |
|---|---|---|---|
| X01 | E1: `.gem` digest differs from the release manifest | T23 | `EXEC_PACKAGE_DIGEST` |
| X02 | E2: one extra file in the installed tree | T16 | `EXEC_INSTALL_MISMATCH` |
| X03 | E3: the resolved interpreter path differs from the manifest | T04 | `EXEC_PATH_MISMATCH` |
| X04 | E2 or E3: a `.rb` file in the gem's `lib` changed between `pre_spawn` and `pre_seal`, then restored before the next measurement | T16 | `EXEC_TREE_CHANGED` |
| X05 | E4: the interpreter's binary digest differs while its version string matches | T16 | `EXEC_INSTALL_MISMATCH` |
| X06 | E6: a gem listed in the lock has a different installed-tree digest | T04 | `EXEC_INSTALL_MISMATCH` |
| X07 | A measurement absent from the envelope | T16 | `UNMEASURED` |
| X08 | E7: `RUBYOPT` present, or a resolved executable path differs | T04 | `EXEC_PATH_MISMATCH` |
| X09 | Inventory: every spawn is preceded by the E1 to E8 checks in the collector's spawn path | T23 | Inventory test fails if a spawn is not preceded by all checks |
| X10 | E8: the target checkout's commit differs from the pinned base SHA, or its tree is dirty | T04 | `EXEC_INSTALL_MISMATCH` |

### 8.3.4 Attestation scope and eligibility (A-series)

| # | Test | Threat | Expected verdict and code |
|---|---|---|---|
| A01 | A `submission`-scope signature from a signing service over operator-supplied JSON | T21 | REFUSED, `SCOPE` |
| A02 | A `receipt`-scope attestation from a passive relay | T22 | REFUSED, `SCOPE` |
| A03 | A valid signature by a key that is not in the out-of-band table | T12 | REFUSED, `UNATTESTED` |
| A04 | A valid signature by a table key whose KMS policy names another principal | T24 | REFUSED, `UNATTESTED` |
| A05 | `configuration_label: C4` on an envelope whose derived configuration is C3 | T01 | Mismatch recorded. REFUSED, `INELIGIBLE_COLLECTOR`. |

### 8.3.5 Availability (U-series)

| # | Test | Threat | Expected verdict and code |
|---|---|---|---|
| U01 | The collector unavailable before consumption | T30 | No claim consumed. The ledger is unchanged. S0. |
| U02 | The collector fails mid-capture | T30 | `INTERRUPTED`. No seal. |
| U03 | The KMS refuses the signature | T30 | `UNAVAILABLE`. The body is kept unsigned. The test asserts that no second signing request is made. |
| U04 | The log unavailable at anchoring | T30 | `UNANCHORED` (pending). A retry with the same `manifest_digest` yields the same leaf. At the deadline, `UNANCHORED` (final). |
| U05 | The timestamp authority unavailable | T30 | As U04 |
| U06 | The witness threshold not met | T25 | The tree head is not accepted. `INCLUSION` at the deadline. |
| U07 | A bundle labelled `C2` or `C3` presented to `scoreTrusted` | T30 | REFUSED, `INELIGIBLE_COLLECTOR`. No operator-run fallback exists. |

### 8.3.6 Ledger and claim (L-series)

| # | Test | Threat | Expected verdict and code |
|---|---|---|---|
| L01 | A claim consumed locally and not published | T07 | No spawn. No frame is written. `ROLLBACK` after the start window. |
| L02 | Every consumed claim has a terminal state in the published ledger (§6.9). A claim without one fails the accounting check. | T13, W21 | Accounting check fails on a missing terminal state |
| L03 | A scoring ledger rewritten before its first publication | T06, R12 | **Recorded as a residual, not as a pass.** The test is marked `expected-residual` until D13 is decided. |

### 8.3.7 Trusted interface (S-series)

| # | Test | Threat | Expected verdict and code |
|---|---|---|---|
| S01 | The export list of the trusted module is exactly `[scoreTrusted]` (§14.6) | T29 | Test passes only for that list |
| S02 | No production module other than the trusted entry point imports the raw-directory functions | T29 | Inventory test |
| S03 | `scoreExploratory` is not imported by any trusted module | T28 | Inventory test |
| S04 | An input with schema `real-exploratory-v1` is refused, and so is one with `trusted` altered to `true` | T28 | REFUSED |
| S05 | For each of the twelve checks of §14.4, a test in which only that control is missing | T18, T03, T13 | REFUSED, with the code for that check (§5.6) |
| S06 | An identical repeat returns the stored output. A repeat with a different verifier fingerprint returns `REPLAY`. | T03 | As stated |
| S07 | A directory path passed to `scoreTrusted` is rejected by its type check before any read | T29, W29 | Rejected. No read occurs. |
| S08 | A repository-declared approval key or root is ignored, and a root with a mismatched fingerprint is refused | T11, W26 | `ROOTS`. The repository declaration has no effect. |
| S09 | A verifier or scorer fingerprint that differs from the out-of-band value | T10, W25 | REFUSED, `ROOTS` |
| S10 | The output names the `manifest_digest`, the claim's `entry_hash`, and the verifier, scorer, and roots fingerprints (§14.3) | T18 | Present in every output |
| S11 | The current environment, with no roots, no publication, and no attestor | T01 | REFUSED for every fixture (§14.7) |

### 8.3.8 Decision D10 regression (D10-series)

| # | Test | Threat | Expected verdict |
|---|---|---|---|
| D10-1 | The supported execution interface exports no function that starts a server, other than the collector's spawn path. The HEAD `preflight({ evidenceDir })` is absent from the working tree. | T15, W27 | Passes after the reviewed change |
| D10-2 | `spawn` appears only in the collector's spawn function | T15, W28 | Inventory test |
| D10-3 | `preflightLocal` and `preflightRecord` remain exported and behave as before (history preserved) | W27 | Passes |
| D10-4 | `tier-probe-raw.json` is not written by any function in the supported interface | T15 | Inventory test |
| D10-5 | The protocol §13 row for `preflight-real-base.mjs` matches both the working tree and HEAD | W37 | Documentation test (D20) |
| D10-6 | No evidence writer outside the sealed writer. The HEAD `run-real.mjs` live writer is absent after the change. | W28 | Inventory test |

### 8.3.9 Signing gateway and key authorization (K-series, F.7.2)

| # | Test | Threat | Expected verdict and code |
|---|---|---|---|
| K01 | A signature request for a body with no published commitment | T24 | Refused by the gateway. No signature is made. |
| K02 | A second body for a claim that already has a signature | T34 | Refused. An alarm is raised. The first signature is unchanged. |
| K03 | An identical retry of a signature request | T34 | The stored signature is returned. No second signature is made. |
| K04 | A signature by the submission key, with the table scope of acquisition | T21 | REFUSED, `SCOPE` |
| K05 | The header's `attestation_scope` changed, with the signature unchanged | T21 | REFUSED, `UNATTESTED`, because the header is inside `S_in` |
| K06 | A key-service audit record with no matching published signature event | T34 | Reconciliation fails. The run is quarantined. |
| K07 | A request from a principal other than the gateway's workload | T24 | Denied by the key policy fixture, and the denial is recorded |
| K08 | A signature by an old key version, for a body whose commitment is later than the revocation time | T12 | REFUSED, `UNATTESTED` |

### 8.3.10 Lifecycle, extended (L-series, F.7.2)

| # | Test | Threat | Expected verdict and code |
|---|---|---|---|
| L04 | A claim published, then a crash before the run start | T35 | ABANDONED at `start_deadline`. No spawn. |
| L05 | A run start published, and the spawn fails | T32 | INTERRUPTED. The test asserts that the spawn is not retried. |
| L06 | A crash during capture, with durable frames | T33 | A recovery seal recorded as incomplete. REFUSED, `INCOMPLETE`, and INTERRUPTED. |
| L07 | The host lost after capture | T33 | INTERRUPTED, computed from the log alone |
| L08 | stdout absent from the capture | T05 | REFUSED, `INCOMPLETE`, reason `stdout_absent` |
| L09 | stderr absent from the capture | T05 | REFUSED, `INCOMPLETE`, reason `stderr_absent` |
| L10 | The server exits before its last reply | T05 | REFUSED, `INCOMPLETE`, reason `process_exit` |
| L11 | A planned reply that does not parse, with its frame kept | T27 | REFUSED, `PARSE` |
| L12 | A signing failure, then a retry with the identical body digest | T30 | VERIFIED after the retry (positive test) |
| L13 | A signing failure that passes `seal_deadline` | T30 | INTERRUPTED. The body stays unsigned. |
| L14 | The timestamp service unavailable until the deadline | T30 | REFUSED, `UNANCHORED` |
| L15 | Two run starts for one claim, with a log that does not enforce keyed uniqueness | T31 | Both REFUSED, `DUPLICATE` |
| L16 | A run attempt after the claim's `not_after` | T35 | Refused at the start. The claim stays ABANDONED. |

### 8.3.11 Protocol vectors (V-series, F.7.2)

| # | Test | Threat | Expected verdict |
|---|---|---|---|
| V01 | CJ1 key ordering, including keys with characters outside the Basic Multilingual Plane | T37 | Bytes equal the reference vector |
| V02 | CJ1 refusals: a fraction, an exponent, negative zero, a lone surrogate, a duplicate key, and an integer above 2^53 − 1 | T37 | Each refused |
| V03 | Header digest and stream chain: reference vectors, including a stdout frame moved into the stderr chain | T02 | `CHAIN` |
| V04 | The signing input separator: a string containing LF is escaped in CJ1, so the separator cannot be forged inside the body | T37 | The verifier's `S_in` equals the reference vector |
| V05 | A body containing each forbidden back-edge: `body_digest`, `attestation`, `manifest_digest`, `anchors`, a timestamp token, and a tree head larger than `STH_s` | T18 | REFUSED, `SHAPE`, once for each |
| V06 | RFC 9162 leaf and node hashing vectors | T38 | Equal to the RFC vectors |
| V07 | Inclusion and consistency proof vectors, including a rollback proof and a fork proof | T39 | Rollback: `CONSISTENCY` or `ROLLBACK`. Fork: `ROLLBACK`. |
| V08 | A second implementation reproduces V01 to V07 | T37 | Identical results |

### 8.3.12 Side effects and exports (I-series, F.7.2)

| # | Test | Threat | Expected verdict |
|---|---|---|---|
| I01 | The supported export list is exactly `scoreTrusted`, `verifyAttestation`, and the collector entry | T36 | Passes only for that list |
| I02 | No function with side effects in §16.2 to §16.6 is exported from a module on the supported surface | T36 | Export-list test |
| I03 | Importing `make-freeze-real.mjs`, `oracle-real.mjs`, `predict-real.mjs`, `make-call-matrix-real.mjs`, or `rg-parity-real.mjs` writes nothing and starts nothing | T36 | Each is imported in a temporary working directory, with spies on the file system and on `child_process`. No call is asserted. |
| I04 | No production module imports a test seam, a fixture, or a fake server | T36 | Static test |
| I05 | `authorizeLiveRun` starts no process and writes nothing | T36 | Spies, on an authorised fixture |
| I06 | `localChecks` does not evaluate the checkout's Gemfile | T42 | Spies on `bundle` and on Ruby. Neither is invoked (after OI-10). |
| I07 | No function outside the owner's CLI accepts a private key parameter | T36 | Static test of every exported signature |
| I08 | No network primitive is reachable from the collector or the verifier | T36 | Static reachability test from the supported surface |

### 8.3.13 Trust classes and reporting (C-series, F.7.2)

| # | Test | Threat | Expected verdict |
|---|---|---|---|
| C01 | A synthetic input carrying a test marker | T40 | Class SYNTHETIC. `scoreTrusted` refuses it. |
| C02 | Exploratory scoring of a directory | T40 | Class UNATTESTED. `trusted: false`. |
| C03 | A submission signature | T40 | Class RECEIPT_ATTESTED. Not reportable as a verdict. |
| C04 | An acquisition attestation with no published claim | T40 | ACQUISITION_ATTESTED. Not reportable. |
| C05 | Static test: only `scoreTrusted` produces TRUSTED | T40 | Passes |
| C06 | A TRUSTED object whose class is changed to ACQUISITION_ATTESTED | T40 | Digest mismatch. The reporting contract refuses it. |
| C07 | An object with no class | T40 | Refused (R5) |
| C08 | An object with an unknown class | T40 | Refused (R5) |
| C09 | A synthetic number rendered without its class | T40 | Refused by the renderer test (R4) |

## 8.4 Positive tests

- A complete synthetic bundle, with test roots injected through the seam, returns VERIFIED. This shows that the verifier can pass, so the negatives are not passing for the wrong reason.
- The same bundle with each mandatory member removed in turn returns REFUSED with the code for that member.
- The verdict is the same for identical bytes, regardless of the order in which the files were listed.
- A complete synthetic capture, in which a planned reply is an invalid UTF-8 byte sequence, returns VERIFIED with the frame recorded as `invalid_utf8` and not dropped.

## 8.5 Mutation testing

The verifier's code is mutated at each of its decision points: each comparison, each refusal, each loop bound, and the derivation of eligibility in V3. The suite must kill every mutant that changes a verdict. A surviving mutant is a missing test.

## 8.6 What the tests cannot prove

- That the collector's measurements are correct on its host. The tests inject measurements.
- That the server's outputs are correct. The tests use synthetic replies.
- That the timestamp authority's clock is correct. The tests inject tokens.
- That the out-of-band roots were authentic. The tests use test roots.
- That the server sent no bytes that the pipe did not carry. A frame capture is complete for what the collector's pipes received.
- That a real run is complete. Only a real run can show that, and none is authorised here.

These limits are stated, so that no test result is read as evidence of a property it does not test.

## 8.7 Acceptance criteria for any implementation

An implementation may be proposed for review only when all of the following are true.

1. Every test in §8.3 exists and passes, and returns the stated code. L03 is recorded as a residual and not as a pass.
2. The positive tests of §8.4 return VERIFIED, and no test returns VERIFIED with a test root under the production roots.
3. The mutation score in §8.5 is complete for the verifier's decision points, including V3 and V10.
4. The inventory tests (X09, N44, N45, D10-2, D10-4, D10-6) show that only the collector's spawn path starts a server, and that only the sealed writer writes a run directory.
5. The verifier reads only the run directory, the envelope, the ledger, the log and TSA records, and the out-of-band bundle. It writes nothing except a verdict artefact outside the run directory.
6. Caller-supplied flags have no effect on any verdict (N36, N38).
7. The verifier, the envelope schema, the registry, the release manifest format, the collector, and `scoreTrusted` are in the covered set, and their fingerprints are recorded out of band.
8. The residuals of §7.2 are stated in the review request, and each has an owner decision.
9. Every decision in §09 that the implementation depends on has an answer: at least D4, D5, D6, D8, D11, D13, D14, D19, and the open items OI-1 to OI-7 that apply.
10. Review is by a person other than the author (D11).
11. The E4 to E8 code mapping of §06.3 has been reviewed against §13.3 (OI-7).
12. The K, L (extended), V, I, and C series exist and pass. L03 remains a residual, as before.
13. The CJ1 vectors V01 to V07 are reproduced by a second implementation (V08, AC-5).
14. No decision in §09 that the implementation depends on is OPEN without a recorded owner decision.

None of these criteria is met by this design. Criteria 7, 9, and 10 depend on decisions that are not yet taken, and on a second person, which the single-operator environment does not provide.

## 8.8 Acceptance for a freeze

A freeze that relies on evidence produced under this design requires, in addition, that at least one run was VERIFIED under production roots by an independent verifier, and that the residuals of §7.2 are accepted in writing by the owner (D18). Neither condition can be met in the current environment.
