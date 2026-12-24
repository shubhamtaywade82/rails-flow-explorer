# E-REAL approval register (revision 4, Rounds F and F.1; non-authoritative)

**Status: open for final review. No live execution, no freeze and no authorisation is granted. Upstream calls to date: one historical `tools/call` tier probe, made in the authorised base preflight (A-7); zero E-REAL search calls; zero 78-call runs. No live run has been started.**

This register is a non-authoritative audit index. It is excluded from `REQUIRED_COVERED` in `real-gate.mjs`, so editing it changes no freeze and no approval. It records decisions. It authorises nothing, and no freeze record or gate result may be derived from it. Each entry gives the review's decision, where the protocol implements it, and its status.

## A. Approval items

| ID | Item | Review decision | Where implemented | Status |
|---|---|---|---|---|
| A-1 | Ground truth: REAL-01..05, 31 pairs, 29 unique files, duplicate-pair rule | Approve preservation of the existing ground truth; approve 31 pairs / 29 unique files with a pair-level denominator | protocol §3; `ground-truth-real-spec.md`; `real-ground-truth.json` (strict extraction, source hash) | **Approved** |
| A-2 | Recall rank | Approve recall@30 with an explicit amendment, written into the protocol before freezing | protocol §8.2 (formula and rules) | **Approved with amendment. Implemented in revision 2** |
| A-3 | Threshold 0.80 and the one-pair headroom | Retain 0.80. Accept the narrow margin with transparent reporting. No post-hoc tolerance; no change to the denominator; no change after results are seen | protocol §8.3 and §8.4; `thresholds-real-proposed.md` §1–2 | **Approved with conditions**: the report must show numerator, denominator, per-query recall, misses with causes, and the difference to the threshold. Arithmetic recorded: minimum passing count 25 of 31 (0.80 × 31 = 24.8); the prediction is exactly 25, so losing one pair fails |
| A-4 | 78-call matrix and token mapping | Conditional approval after inspecting the exact generated matrix; the review then approved the 78-call plan with the oracle parity condition | `call-matrix-real.md`; `call-matrix-real.json`; `rg-parity-real.mjs` | **Approved.** Parity: all 78 calls equal on visible set, window and truncation, before and after the base boot |
| A-5 | Independent `app/` and `lib/` scopes | Approve | protocol §4.3 | **Approved** |
| A-6 | Completeness states and the oracle guard | Approve the fail-closed truncation treatment, subject to the outcome clarification | protocol §7.2–7.4 (outcome precedence now defined) | **Approved** |
| A-7 | Base runtime requirement | Required before execution. The review authorised a base-only boot preflight | protocol §2; `preflight-real-base.mjs`; `base-preflight-summary.json` | **Accepted** (review of f96d6c9). Checks met: SHA, separate checkout, Gemfile and lockfile identical to base, Ruby 3.4.9, Bundler 2.6.9, `bundle check`. Served tier in 3.4 s, one tier probe, no search call |
| A-8 | v2.2.1 CLI end-to-end check | Complete before relying on the wrapper; the review's live check is on the base | `e2e-cli-check-v221.mjs` (local, fake server); dedicated base preflight runner | **Wrapper checked locally: pass. Base preflight accepted** (review of f96d6c9). The E-SCOPE check has a destructive cleanup defect (section F); it must not be run until a new revision fixes it |
| A-9 | Proposed additions | Validity safeguards mandatory; new numerical or quality gates need separate approval; completeness bound approved with the query-coverage amendment | protocol §7, §8.6; `thresholds-real-proposed.md` §3–4 | **Approved.** No new quality gate approved. Precedence assumption (invariant failure before a non-rescuable criterion) is recorded for confirmation |

### A-9 detail: the validity safeguards, as approved

1. Incomplete searches cannot silently count as complete.
2. Truncated responses are explicitly classified.
3. A missing or failed scope cannot be treated as zero matches.
4. Every candidate retains query and token provenance.
5. An incomplete pair cannot automatically become a confirmed retrieval miss.
6. The scorer fails closed on unexpected response formats.

### A-9 detail: not approved, needs separate approval

- Any gate on recall at 10 (P-1).
- Any gate on role coverage (P-3).
- Any new ranking threshold or quality metric that could change GO or NO_GO.

## B. Other protocol decisions from the review

| ID | Decision | Status |
|---|---|---|
| B-1 | Preserve REAL-01 through REAL-05 ground truth | **Approved** |
| B-2 | 31 query-file pairs and 29 unique files, with the pair-level denominator | **Approved** |
| B-3 | Base SHA `6b5d0f7` | **Approved** |
| B-4 | Separate base checkout is mandatory | **Approved. Done** (`/home/user/checkouts/expense_pro-6b5d0f7`, clean) |
| B-5 | `app/` and `lib/` as independent scopes | **Approved** |
| B-6 | 78-call matrix | See A-4 (conditional) |
| B-7 | E-LEX D1 keyword OR mapping | **Retained** |
| B-8 | E-LEX round-robin ranking | **Retained** |
| B-9 | Fail-closed completeness rules for truncation | **Approved** (see A-6) |
| B-10 | Generated oracle and prediction | **Accepted as planning evidence, not upstream evidence** |
| B-11 | E-REAL execution | **Not authorised** |

## C. Review concerns and their status

| ID | Concern | Status |
|---|---|---|
| C-1 | The call matrix must preserve query association for shared tokens | **Implemented and tested.** `used_by` per call; shared calls read per query; denominators never merged; test M17 passes |
| C-2 | The prediction must never become an oracle expectation | **Implemented and tested.** The scorer rejects a prediction as an input kind (M18 passes); the positive control compares the prediction in the test file only |
| C-3 | Validate the base checkout independently | **Met for the authorised scope.** Checkout, lockfile identity, bundle check, and the served-tier boot evidence; awaiting review |
| C-4 | S-1: the matrix must not define its own completeness | **Implemented and tested.** The plan is derived from the ground truth (`real-plan.mjs`); the matrix is compared call for call (M21–M28) |
| C-5 | S-2 to S-4: invalid replies, base identity, and pair states | **Implemented and tested.** Error-flag, transport and empty replies (M29–M30); base identity pins (M31–M35); pair states, with the complete-window rule corrected (M36–M39) |
| C-6 | Effective-ignore parity | **Met on the base checkout.** 78 of 78 windows equal; `rg --files` equals the tracked visible set (145 and 145, no difference either way); no tracked visible file under an ignore rule; no `.rb` under scope reported ignored by `rg --debug`. Evidence: `rg-parity-base-effective-ignore.json` |
| C-7 | Execution gate, identity before any claim or server start, and the candidate freeze (round D, revised in round F) | **Implemented and tested locally.** The gate needs an approved, bound and unchanged freeze, plus byte-level regeneration of the ground truth and the oracle (`real-gate.mjs`). `executeLive` (`real-live.mjs`) checks arguments, paths, identity and authorisation before its local checks, its single-use claim, and the server (§I). Tests: `test-real-live.mjs`, `test-real-gate.mjs`, `test-real-review-d.mjs`. Not granted: live execution, freeze |
| C-8 | Approval provenance, the duplicate invariant and the out-of-scope guard (round E, revised in round F) | **Implemented and tested locally.** Four states; each state change is an Ed25519 signature by a pinned key; the pinned key is null, so nothing is authorised. Duplicate invariant: uniqueness after collapse, with counts reported. Out-of-scope kept as defence in depth and tested directly. Decisions in D.8 to D.10 |
| C-9 | Round E audit verdict FAIL on 3c014b7 (H1–H2, M1–M7, L1–L11) | **Remediated locally in round F; status per finding in section J.** Not a sign-off: the owner key, the trust-root fingerprint check and the final review remain open |
| C-10 | Round F.1 concerns: the scorer-core trust boundary, gate-result validation, interrupted claims and the lock, the environment inventory, and three functions over the 30-line limit | **Addressed locally; status in section M.** The trust rule is enforced at runtime, and its architectural limit is stated there. Not a sign-off |

## D. Open items that block execution

1. Base boot and served-tier confirmation (A-7): accepted in the review of f96d6c9.
2. Live base preflight (A-8): the base preflight is accepted. The live run is part of the execution, which is not authorised.
3. Precedence assumption (invariant-first verdict): confirmed in the review of f96d6c9 (`verdictOf`, unchanged).
4. Final line-by-line review of `protocol.md` against this revision. Open. The freeze candidate (`freeze-candidate-real.json`) must be regenerated after this review and after every covered file is final.
5. Scorer and tooling: `score-real.mjs` with the S-1 to S-4 checks and the round-D gates. The suites pass locally with the counts in section K. The live runner `run-real.mjs` is a thin CLI over `executeLive`; it refuses without `--run`, `--run-id`, `--raw` and `--ledger`. The scorer `run-score-real.mjs` always requires FROZEN against the pinned key, and otherwise returns INCONCLUSIVE.
6. Freeze: no freeze exists. The candidate (`freeze-candidate-real.json`, status `CANDIDATE_NOT_APPROVED`) is not an approval. Freezing is a signed transition, and it is not granted.
7. Live execution authorisation: not granted. Freeze authorisation: not granted. Each is a signed transition by the owner of the pinned key (`APPROVED_FOR_FREEZE`, `FROZEN`, `AUTHORIZED_FOR_EXECUTION`), and no pinned key exists yet (§G).
8. Decision recorded (duplicates): enforce uniqueness after collapse; report duplicate-row counts separately. Each candidate path appears at most once in the scored list. Duplicate rows are collapsed deterministically. The collapsed count is diagnostic only: 2,910 on the conforming run, which are repeated matching lines, not 2,910 duplicate candidates. A duplicate path that survives collapse makes the result INCONCLUSIVE. Implemented; tested at the candidate-stage boundary.
9. Decision recorded (out-of-scope): keep the invariant as defence in depth. It is tested directly with constructed candidate data. It is not claimed to be reachable through an ordinary upstream response. The root check does not exclude such rows: a `.rb` path under a root prefix passes it. `inScope` cannot reject a root-prefixed `.rb` path either. Test paths are excluded earlier by the scorer's own `TEST_PATH` rule.
10. Decision recorded (approval provenance): a separate authorisation requirement, not a reason to weaken the gate. The states are `CANDIDATE_NOT_APPROVED`, `APPROVED_FOR_FREEZE`, `FROZEN` and `AUTHORIZED_FOR_EXECUTION` (§H). Each transition is a signed approval (Ed25519) that verifies against a pinned key the environment does not hold. The pinned key is null, so nothing verifies. A local JSON field or this register is not proof of human authorisation.

## E. Limitation of this register

The review states that it had the reported findings and the document structure, but not the full text of all nine approval items. The decisions above apply to the design as described. They are not a sign-off on every line of `protocol.md`. The final review must check `protocol.md` line by line before the freeze.

## F. Incident record (working tree)

2026-12-05. Running the committed E-SCOPE check `005-scope-v2/e2e-cli-check-v221.mjs` from the experiments directory ran `rmSync(work, { recursive: true, force: true })` on a path that resolved to `spikes/s0/experiments`. That removed the working tree of every experiment folder and the uncommitted E-REAL files (the new files were not in git).
Recovery: the tracked tree was restored from HEAD (`git checkout HEAD -- spikes/s0/experiments`). The uncommitted E-REAL work was rebuilt from the recorded content. Four code files were verified byte for byte against their pre-loss hashes (`score-real.mjs`, `real-plan.mjs`, `real-grammar.mjs`, `real-pins.mjs`); the matrix regenerates to its pre-loss hash. All suites pass with unchanged counts.
The E-SCOPE check is frozen and was not edited. Its cleanup path must be fixed in a new revision before it is run again. No E-SCOPE check was run in round F.

## G. Trust root

- The verifying key is `AUTHORIZATION_PUBLIC_KEY_PEM` in `real-pins.mjs`. It is `null` in this revision. While it is null, no signature verifies, and no freeze, live run or scoring can be authorised.
- The owner generates the signing key outside this environment and outside the repository. Only the public key is ever pinned. No private key, and no PEM of a test key, is committed to the repository or stored under `captures/`.
- Pinning procedure, for a future revision and not performed here: the owner states the public key's SHA-256 fingerprint through a channel other than this repository; the fingerprint is compared with the PEM as received; only then is the PEM pinned, in a reviewed commit, and the fingerprint is recorded in this section.
- A signature proves possession of the pinned private key. It does not prove the identity of the person who holds it. `approved_by` is a string inside the signed payload; it is the owner's declaration, not a verified identity. The gate binds hashes; it cannot show that anyone read the artefacts.
- Known limitation (M7): the pin is a file in the repository, so anyone who can commit can change it. A change before freezing is not detected by the freeze, because the covered digest is computed after the change. Mitigations: review of every diff to `real-pins.mjs`; the fingerprint recorded here; `real-pins.mjs` is covered, so a change after freezing invalidates the freeze.
- Module boundaries (code-review control, not a language guarantee): JavaScript cannot stop a caller from importing `real-approval.mjs`, `real-score-core.mjs` or `real-ledger.mjs` and supplying a key. Production modules do not, and `test-real-live.mjs` checks that no production module imports a test-only module. Reviewers must check the import graph of every change.
- Runtime trust rule (round F.1). `isPinnedKey` (`real-gate.mjs`) is the only test for trust, and it compares the verifying key with the pin. `evaluateRawDir` (`real-score-core.mjs`) adds an authorization problem for any other key, so a result verified with a test key is never trusted, whatever the caller passes. `consumeAuthorization` records on its token whether the claim was verified against the pin, and `startLiveServer` starts a server only for a pinned token. A token from a test-key claim is consumed but refused by the server start, and `test-real-ledger-recovery.mjs` checks that refusal before any process exists.
- Limit (architectural). JavaScript cannot stop a caller importing `evaluateRawDir` or `consumeAuthorization` and passing a key. The runtime rule bounds the effect of that: the result is untrusted, or the token cannot start a server. `test-real-boundary.mjs` checks the export lists and the production import graph. Both are code-review controls on top of the runtime rule.
- Fingerprint: none recorded. No verified owner key exists. No real approval is verifiable. No authorisation is granted.

## H. Approval state model

- States, in order: `CANDIDATE_NOT_APPROVED` → `APPROVED_FOR_FREEZE` → `FROZEN` → `AUTHORIZED_FOR_EXECUTION`. Each transition is exactly the next state. The approvals must be exactly the signed stages reached, in that order, each once. `chainProblems` refuses a skipped, repeated, reordered, missing or extra stage, and `approveFreeze` refuses a skipped or repeated stage. A refused chain returns no authorization (F.5, §O).
- Each signed approval covers `stage`, `covered_digest`, `approved_by`, `approval_reference` and `run_id` (null except for execution). Changing any field fails verification.
- The record's `status` is a declaration. It must equal the state the verified chain reaches; it cannot advance the chain by itself.
- State names are compared by exact membership. An unknown name is refused, and `rank` throws on it rather than returning a number.
- Coverage: `covered_digest` is the SHA-256 of the canonical covered map (sorted paths and file hashes). Every covered file is re-hashed from disk at each check. `approval-register.md` is not covered (§C, C-9).
- Scoring requires `FROZEN`. Live execution requires `AUTHORIZED_FOR_EXECUTION` bound to one run identifier, and that authorisation is consumed by the ledger (§I). A `FROZEN` record does not authorise execution.
- The signer `sign-approval-real.mjs` verifies the full chain before it appends a transition (M1). It refuses when the pinned key is null, before it reads any key file.

## I. Single-use guarantee and filesystem assumptions

- Each live run claims its authorisation in a consumption ledger outside the repository (`--ledger`, an absolute path that must not lie inside the repository). The claim is appended and fsynced before the server starts. A run identifier or an authorisation digest that is already recorded is refused. A claim is never undone.
- The ledger is hash-linked: a genesis record, then one entry per claim, each carrying the hash of its predecessor. A missing, malformed, reordered, truncated or edited entry refuses the whole ledger. Nothing is appended to a ledger that fails verification.
- Concurrency: an exclusive lock file (`O_EXCL`) serialises claims. A second claimant is refused while the lock exists. A lock that cannot be released refuses the claim, and later claims are refused until the lock is cleared.
- Assumptions: a local POSIX filesystem with working `fsync` and atomic exclusive create and rename. Network filesystems are not assumed to meet these.
- Not guaranteed, and fail-closed where stated: (a) an operator who deletes or restores the whole ledger directory, including the genesis record, can roll the ledger back, and this module cannot detect it; (b) a crash while the lock is held leaves a lock file, which refuses every later claim until an operator inspects the ledger and removes the lock; (c) a rollback-proof guarantee needs an external monotonic store, which is outside this revision.
- Test evidence: `test-real-ledger.mjs` (23 tests) covers a single claim, reuse, a different run identifier, the chain checks, missing, malformed and truncated ledgers, tampered and reordered entries, a busy lock, a failed lock release, injected write, fsync and short-write failures, and eight concurrent claimants in separate processes, of which exactly one succeeds.
- Lock (round F.1, `real-ledger-lock.mjs`). The lock is created exclusively, and its owner record (pid, host, nonce, creation time) is written and fsynced. If the owner record cannot be written, the lock that this acquisition created is removed. Nothing else removes a lock during a claim. A busy lock refuses the claim and is left in place.
- Stale locks (round F.1). `clearStaleLock` is an operator action, and it is never called by the claim path. It removes a lock only when the owner record exists, the owner ran on this host, the nonce supplied by the operator matches, and the owner process no longer exists. A reused pid looks alive, so it is never cleared. `inspectLock` reports the owner for the operator. `test-real-ledger-recovery.mjs` checks each refusal.
- Token issuance (round F.1). A token is issued only after the entry is durable and the lock is released. A failed release refuses the claim and issues no token, although the entry is already durable, so the authorization is consumed and the refusal says why. `test-real-ledger-recovery.mjs` checks this.
- Interrupted claims (round F.1, tested with child processes killed by SIGKILL at the named point). After an interrupted claim, the result is as follows. After the entry is written, before fsync: the entry is present, the authorization is consumed, a second use is refused, and recovery of the lock happens only with the owner's nonce. Before the entry is written: no entry is present, the authorization is claimable again, because no durable record exists. In the middle of the entry: a partial line is present, every later claim is refused, and the bytes are unchanged until an operator repairs the ledger. A consumed authorization is not reused after an ordinary process failure, because the entry is written before any server exists and every later claim reads it.
- Not a rollback guarantee. An administrator who can restore the complete ledger directory, including the genesis record and the entries, can restore a state in which an authorization is unconsumed. This module does not detect that. Rollback protection needs an external monotonic store.

## J. Round F audit findings: status

Round E audit verdict: FAIL, on `3c014b7` against `684a1f3`. Round F is an implementation remediation. Its status is local only. Nothing is frozen, signed, pinned or executed.

| ID | Finding | Round F status and evidence |
|---|---|---|
| H1 | An authorisation could be replayed for any number of runs | **Addressed.** Execution approvals bind a run identifier; the ledger refuses a second claim (§I). Tests: `test-real-ledger.mjs`, `test-real-approval.mjs` |
| H2 | An injected gate let a caller start the server | **Addressed.** `executeLive(argv)` takes arguments only; `startLiveServer` refuses any token the ledger did not issue; the test seam refuses the real command and is not imported by production. Tests: `test-real-live.mjs` (static checks) |
| M1 | The signer appended to an unverified chain | **Addressed.** `sign-approval-real.mjs` verifies the full chain before it signs. Tests: `test-real-approval.mjs` |
| M2 | The library scorer produced GO without a freeze | **Addressed.** `scoreRawDir` is the production scoring entry point. It loads the artefacts itself, pins the key, and requires FROZEN. A direct import of `real-score-core.mjs` with a key is a code-review control (§G). Tests: `test-real-e2e.mjs` (scorer-authority group) |
| M3 | An unknown `requiredState` failed open | **Addressed.** Exact membership; `rank` throws on unknown values. Tests: `test-real-approval.mjs`, `test-real-approval-order.mjs`, `test-real-gate.mjs` |
| M4 | Circular coverage: recording an approval invalidated it | **Addressed.** `approval-register.md` is excluded from coverage and documented as non-authoritative (§C, C-9). Test: `test-real-gate.mjs` |
| M5 | The freeze generator header described the unsafe workflow | **Addressed.** The header describes the signed-transition workflow (`sign-approval-real.mjs`). |
| M6 | The server inherited the full process environment | **Addressed.** Allowlisted environment (`real-environment.mjs`): `HOME`, `LANG`, `LC_ALL`, `TMPDIR` inherited; `PATH`, `BUNDLE_PATH`, `BUNDLE_FROZEN`, `RAILS_AI_CONTEXT_BOOT_TIMEOUT` set explicitly. Tests: `test-real-live.mjs` |
| M7 | The trust root is a file in the repository | **Documented, not removed.** Section G. Design limitation remains; out-of-band fingerprint verification is an owner action not yet performed |
| L1 | The serialiser was ambiguous for non-JSON values | **Addressed.** Strict canonical domain. Tests: `test-real-canon.mjs` (15) |
| L2 | The oracle had no file-byte pin | **Addressed.** `ORACLE_FILE_SHA256` pins the bytes; regeneration is checked byte for byte. Tests: `test-real-live.mjs`, `test-real-gate.mjs` |
| L3 | A non-Ed25519 pinned key threw | **Addressed.** A key-type or key-format problem is returned, never thrown. Test: `test-real-approval.mjs` |
| L4 | The out-of-scope justification in `scoring-design.md` §10 was inaccurate | **Addressed.** Corrected in `scoring-design.md` §10 and §D.9 above |
| L5 | "No upstream call" overstated the record | **Addressed.** Header line corrected to the accurate record |
| L6 | The run directory and status were written before the gate | **Addressed.** `executeLive` makes no directory or file before the claim; the run directory is created after the claim. Test: `test-real-live.mjs` (ordering) |
| L7 | A missing `--raw` resolved to a binary path | **Addressed.** Arguments are validated; a missing or relative path is refused. Tests: `test-real-live.mjs` |
| L8 | Local checks used network access | **Addressed.** `localChecks` is network-free; `gem fetch` is only in `networkChecks`, which no production module calls. Tests: `test-real-live.mjs` (static checks) |
| L9 | A test key was generated when the fixture module loaded | **Addressed.** `getTestAuthority` creates the key on first use. Dedicated test, run in a child process: `test-real-integrity.mjs` |
| L10 | A test invoked the live CLI when a precondition held | **Addressed.** No test invokes `executeLive` or runs `run-real.mjs`; the static test enforces this. Test: `test-real-live.mjs` |
| L11 | A non-array gate result propagated an exception | **Addressed in round F.1 (§M).** Every boundary result is validated before the next step runs. A malformed or throwing result refuses at that step, before any claim or server start |

Gaps from the round F review that round F.1 closed (§M): a byte-only oracle change with unchanged canonical identity, malformed signature byte strings, and the lazy test key now have dedicated tests in `test-real-integrity.mjs`.

## K. Test totals (round F, local)

Node test runner, network-free. Every suite that can touch the ledger, the server or the gate writes only to a temporary directory that the suite creates and removes. No live entry point is invoked.

| Suite | Tests | Notes |
|---|---|---|
| `test-real-canon.mjs` | 15 | canonical domain and pins |
| `test-real-approval.mjs` | 34 | signatures, states, chain, signer, signer CLI refusal |
| `test-real-approval-order.mjs` | 8 | the canonical stage order, reorderings, missing, duplicated and extra stages, and the sites that verify them (moved from `test-real-approval.mjs` in F.6) |
| `test-real-ledger.mjs` | 23 | single use, lock, durable writes, concurrency |
| `test-real-ledger-recovery.mjs` | 16 | interrupted claims in child processes, lock ownership, stale locks, token issuance and pinning |
| `test-real-ledger-hardening.mjs` | 32 | rounds F.4 and F.5: hostile and malformed direct input to `consumeAuthorization`, reordered chains, and the clock of `acquireLock`; no `todo` |
| `test-real-boundary.mjs` | 38 | validators for every boundary, the step runner, the runtime trust boundary, import discipline, the environment inventory |
| `test-real-integrity.mjs` | 15 | oracle raw bytes, malformed signatures, the lazy test key, the signer's chain checks |
| `test-real-preflight.mjs` | 4 | the local preflight record, and preflightLocal writing one record |
| `test-real-live.mjs` | 34 | arguments, paths, identity, gate, allowlist, static order |
| `test-real-gate.mjs` | 36 | freeze states, coverage (including the byte binding of the evidence artefacts and the candidate's own digest), production wrappers, regeneration (F.6) |
| `test-real-review-d.mjs` | 17 | precedence, candidate boundary, identity |
| `test-real-e2e.mjs` | 18 | fake server through the test seam; scorer authority |
| `test-real.mjs` | 28 | scorer, mutations |
| `test-real-review-c.mjs` | 26 | review round C |
| `004-lexical/test-lexical.mjs` | 34 | lexical stage (unchanged) |
| `005-scope-v2/test-scope.mjs` | 31 | scope stage (unchanged) |
| `005-scope-v2/test-scope-v22.mjs` | 14 | v2.2 wrapper (unchanged) |
| `005-scope-v2/test-scope-v221.mjs` | 33 | v2.2.1 wrapper (unchanged) |

`005-scope-v2/e2e-cli-check-v221.mjs` (the E-SCOPE check) was not run. See section F.

## L. Environment requirements (round F.1)

Checked with local, read-only commands under the allowlisted environment. No server was started and no network request was made. The checkout's `config/` and `Gemfile`, and the installed gem's source, were read, and only variable names were printed.

| Variable | Status | Evidence |
|---|---|---|
| `PATH` | required | `rails-ai-context` is resolved through `PATH`; the pinned Ruby bin directory comes first |
| `BUNDLE_PATH` | required | `bundle check` in the checkout reports `dry-inflector` missing without it, and passes with it |
| `BUNDLE_FROZEN` | safety setting, not functional | `bundle config` reports it; `bundle check` passes with or without it. It stops Bundler rewriting the lock during boot |
| `RAILS_AI_CONTEXT_BOOT_TIMEOUT` | optional, set explicitly to 120 | read by the installed gem with a default: `Integer(ENV.fetch("RAILS_AI_CONTEXT_BOOT_TIMEOUT", default))` (`boot_manager.rb:179`). The recorded base preflight used the same value |
| `LANG` | needed for UTF-8 file reads | with `LANG` unset, Ruby's default external encoding is US-ASCII; with `C.UTF-8` it is UTF-8 |
| `LC_ALL` | optional | overrides `LANG` when set |
| `HOME` | inherited when set; necessity not established | with `HOME` unset, RubyGems still found its user directory through the password database. Bundler's user-config lookup was checked only with `HOME` set |
| `TMPDIR` | optional | with `TMPDIR` unset, `Dir.tmpdir` is `/tmp` |

Never forwarded: `GEM_HOME` and `GEM_PATH` (the default gem path already contains the installed gem, and forwarding them would change the lookup); `RUBYOPT`, `RUBYLIB`, `RBENV_*`; `BUNDLE_GEMFILE` (`config/boot.rb` sets it from the checkout); and every credential or connection variable the app reads, including `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, `OLLAMA_API_KEY`, `DATABASE_URL`, `MY_APP_DATABASE_URL`, `EXPENSE_PRO_DATABASE_PASSWORD`, `REDIS_URL`, `SECRET_KEY_BASE`, `RAILS_MASTER_KEY`, `AR_ENCRYPTION_*`, `JWT_SECRET`, `CLIENT_ID` and `DHAN_CLIENT_ID`.

Not verifiable without an authorised live preflight:

1. Whether the development boot reaches a database. `config/database.yml` reads `EXPENSE_PRO_DATABASE_PASSWORD` and `MY_APP_DATABASE_URL` only in the production section. The development section reads no variable, and whether its database is reachable at boot is not established.
2. Which `RAILS_ENV` applies. It is not forwarded, so Rails uses its default. The recorded base preflight lists only `RAILS_AI_CONTEXT_BOOT_TIMEOUT` and `BUNDLE_FROZEN` under `runtime_identity.env`, so it recorded no `RAILS_ENV`. Whether one was set in its environment is not recorded.
3. Whether a served boot needs `GEM_HOME` or `GEM_PATH`. The local commands do not need them. A served boot is not run here.
4. Whether the provider initialisers stay silent without keys. They read each key with `.present?` or a default, so they should not fail. This is read from source only.

Test: `test-real-boundary.mjs` checks that the allowlist names are exactly these and that none looks like a credential.

## M. Round F.1: status and verification

| Item | Status | Evidence |
|---|---|---|
| 1. Scorer-core authorization boundary | **Closed at runtime, with a documented architectural limit** | `isPinnedKey` (`real-gate.mjs`): a result is trusted only when its key is the pinned key. `evaluateRawDir` adds an authorization problem for any other key, so no test key and no fabricated freeze result yields `trusted: true`. The production scorer takes a path only, and `scoreRawDir` never accepts a key. Tests: `test-real-boundary.mjs` (trust boundary group, export audit, import discipline) |
| 2. Gate-result validation (L11) | **Closed** | `real-boundary.mjs` validates the parse, path, identity, gate, local-check and claim results. `runStep` turns a boundary exception, or a malformed result, into a refusal at that step, before the next step runs. Tests: `test-real-boundary.mjs`, one group per malformed category, including `null`, `undefined`, non-array problem lists, malformed entries, unexpected fields, unexpected return types and throwing validators |
| 3. Regression tests | **Closed** | Raw-byte change with canonical identity unchanged: `test-real-integrity.mjs`. Malformed signature strings: `test-real-integrity.mjs`. Lazy test key, in a child process: `test-real-integrity.mjs`. Exact chain before signing: `test-real-integrity.mjs`. `preflightLocal` and `preflightRecord`, success and failure without network: `test-real-preflight.mjs`. `localChecks` failure refusing before the claim, and the `preflight_failed` refusal: `test-real-boundary.mjs`, with the ordering test in `test-real-live.mjs`. Ledger recovery after an interrupted claim: `test-real-ledger-recovery.mjs` |
| 4. Environment allowlist | **Verified. No variable added or removed** | §L |
| 5. Ledger failure handling | **Verified. One defect fixed** | A token was added to the issued set before the lock was released, so a failed release left a token in the set. Tokens are now issued only after the release (`real-ledger.mjs`). Owner records, operator-only stale-lock clearing and no automatic removal: `real-ledger-lock.mjs`. Tests: `test-real-ledger-recovery.mjs` |
| 6. Final regression and artefact review | see §K and the list below | |

The round F.1 scorer refactor. Three functions exceeded the 30-line limit, and none had changed since 3c014b7: `scoreRealRun` (`score-real.mjs`), `parseRealReply` (`real-grammar.mjs`) and `deriveGroundTruth` (`extract-real-ground-truth.mjs`). Each was split into named stages, and each was compared with its committed version over 7,645 checks, of which 7,644 gave identical output: 7,364 reply parses (each reply with one line removed, one line changed, or its error flag flipped); 13 scorer inputs (the conforming run and twelve altered inputs); and 268 derivations (the committed manifest, and the manifest with each line removed in turn). One check differed. It was an in-memory oracle with an `undefined` field. The committed serialiser accepted that value, and the strict serialiser of round F refuses it, so `scoreRealRun` now throws rather than returning INCONCLUSIVE. The JSON artefacts cannot produce that value, so the production path is unaffected.

Interrupted claims, as tested. See §I. The three cases are: after the entry is written, the authorization stays consumed; before the entry is written, the authorization is claimable again; in the middle of the entry, the ledger refuses every claim until an operator repairs it.

Known limits after round F.1:

- JavaScript module boundaries cannot stop a caller importing `evaluateRawDir`, `consumeAuthorization` or `planSignedTransition` and passing a key. The runtime rule bounds the effect. An evaluation with a non-pinned key is untrusted. A token from a non-pinned claim cannot start a server. A signature from a non-pinned key never verifies against the pin, and the signer refuses to sign without a key.
- Rollback by an administrator who can restore the complete ledger directory is not detected (§I).
- A stale lock is cleared only by an operator. A reused pid on the same host keeps a stale lock in place, which fails closed.
- The owner's out-of-band fingerprint check (§G) has not been performed. That is an owner action, and it is not done here.
- The server environment, the database reachability at boot, and the served-boot behaviour (§L) are not verified without an authorised live preflight.

Still open after round F.1: the owner key, the trust-root fingerprint, the authorised preflight, and the final line-by-line review of `protocol.md`. None of these is granted here.

## N. Round F.4: defensive correctness of `consumeAuthorization` (status)

Scope: the direct API of `consumeAuthorization` and its clock input. The gate's semantics, the candidate, approvals, freezes, signing, keys, and live or upstream operations are not touched. Nothing is committed or pushed.

**Investigation.** `consumeAuthorization` passed the caller's `authorization` and `approvals` to `chainProblems` (`real-gate.mjs`) and to `stableStringify` without copying them. Before the fix, three kinds of input escaped as exceptions. (1) Accessors on an approval or on the authorization: `approval.stage` and `authorization.stage` threw. (2) A cyclic authorization, or one with an `undefined` field, which still verifies: `stableStringify` threw when the authorization was compared with the verified approval. (3) An injected clock: one that threw left `ledger.lock` on disk, so later claims were refused until an operator cleared it, and one that returned a non-string issued a token and wrote an entry that made the ledger unreadable (`ledger line 1 has no claim time`).

**Changes.**
- `real-ledger.mjs`: `consumeAuthorization` copies the authorization and the approval chain to plain JSON before any validation (`copyIfObject`, `copyIfArray`). An input outside the JSON domain refuses with `input is outside the JSON domain: …`.
- The claim time is read once, before any file is touched. A throwing clock refuses with `clock raised: …`. A value that is not a non-blank string refuses with `clock returned a value that is not a timestamp string`.
- The digests are computed once, from the copies, and passed to the claim. `appendClaim` no longer reads the caller's objects or calls the clock.
- An exception during validation refuses with `unexpected validation error: …`. The validators are total on the plain copies, and no input I constructed reaches this branch. It is a guard, and no test exercises it.
- A refusal decided before `mkdirSync` creates no file. A refusal after it leaves at most an empty directory, and never a claim.
- Unchanged: the ledger format; the digests for valid input (tested: `authorization_digest` equals `authorizationDigest(authorization)`); the lock; token issuance after the durable append and the lock release; the pinned flag.
- `test-real-canon.mjs`: the three-alternative pattern at line 81 is replaced by an exact assertion, `canonical JSON: non-plain object at $`. The old pattern accepted `unsupported type function at $.f`, which the exact assertion rejects (checked by a mutation run outside the repository).
- `test-real-ledger-hardening.mjs` (new, 30 tests, not in `REQUIRED_COVERED`): before the fix, 8 of its tests failed (the accessor, undefined-field, cycle, clock and non-string cases). After the fix, 29 pass, and the reordered-chain case is a `todo`. Each refusal test checks the exact reason, the absence of a token and of any file, and that a later valid claim of the same authorization succeeds once.

**Open issues found in F.4 (not fixed in F.4).**
- **F4-OI-1 (resolved in F.5, §O).** Before F.5, `chainProblems` did not enforce stage order. A reordered approval array verifies, and `consumeAuthorization` issues a token for it. Each stage's signature is still required and bound to the covered digest, so this does not make an unapproved state reachable. The fix was made in `real-gate.mjs` in F.5.
- (Resolved in F.5, §O.) `acquireLock` (`real-ledger-lock.mjs`) used to call its `now` after it created the lock file. A throwing clock there would leave the lock. `consumeAuthorization` now supplies a validated clock, so the public path cannot reach this. A direct caller of `acquireLock` can.
- A short write can leave a partial ledger line, and then every later claim is refused until an operator repairs the ledger (§I). This is unchanged, and it is the ledger-recovery item.
- Raw-evidence provenance is still a hard blocker for trusted scoring and for any freeze.
- `test-real-ledger-hardening.mjs` was outside `REQUIRED_COVERED` in F.4. F.5 added it (§O).

**Candidate: stale.** `freeze-candidate-real.json` was not regenerated. Its covered digest still recomputes to `22c8be17f8cdb3fd7cccc011bdb19a062dae370da5786b9b6f948d9b063cd265` over 58 entries. Two covered artefacts have changed since it was made: `real-ledger.mjs` and `test-real-canon.mjs`. Coverage reports two problems. The status is `CANDIDATE_NOT_APPROVED`, there are zero approvals, and `freeze-real.json` is absent. Any freeze needs a new candidate, generated and reviewed separately.

**Verification (Node v24.22.3; pinned pnpm 12.21.0).**
- The 18 Round F offline suites (the 17 in §K plus the new file): 436 tests, 435 pass, 0 fail, 1 `todo`. Before the change, the 17 suites gave 406 of 406 passing.
- `pnpm lint` in a clean copy built from the CI file set (249 files): exit 0, 0 errors, 38 warnings. The warning set matches the F.3 baseline per file and per rule.
- `pnpm typecheck`, `pnpm test` and `pnpm build` run in place: exit 0.
- Two environment findings. First, the in-place pnpm runs relinked seven root `node_modules` entries from `/tmp/rfe-ci-tree/…` into the repository's own `.pnpm` store and rewrote `node_modules/.modules.yaml`. The `.pnpm` entry names are identical to `/tmp/rfe-ci-tree`, and the manifests and lockfile are unchanged. Second, typecheck of `apps/server` fails in the clean copy (`src/app.ts(63,14)`, TS7006). The unmodified HEAD copy fails the same way, so the failure comes from the copy, not from F.4. The installed tree passes.

## O. Round F.5: stage order, the direct clock of `acquireLock`, and coverage (status)

Scope: approval-chain ordering, `acquireLock`'s clock, and the coverage list. Nothing is frozen, signed, approved, generated, executed or published, and nothing is committed or pushed.

**Canonical order.** There is one sequence: `APPROVED_FOR_FREEZE`, `FROZEN`, `AUTHORIZED_FOR_EXECUTION` (`STATES` in `real-approval.mjs`, §H, protocol §2). It is enforced in one place, `chainProblems` (`real-gate.mjs`). The approvals must be exactly the first `rank(effective)` signed stages, in order, each once. Every site that verifies or consumes a chain goes through `chainProblems`: `freezeProblems` (the scorer's FROZEN requirement and the live gate), `authorizeLiveRun`, `planSignedTransition` (the signer), and `claimInputProblems` (the ledger's consumption). `approveFreeze` creates a transition and does not verify the chain. The signer verifies the chain before it calls `approveFreeze`.

Behaviour changes:
- A reordered, duplicated, missing or extra approval refuses the chain.
- A refused chain returns `authorization: null`. Before F.5, a chain with a declared-status mismatch or an extra entry returned its execution approval alongside its problems. Each caller checked the problems first, but the function's result did not prevent the misuse.
- The protocol (§2) and this register (§H) now state the rule.

**Regression evidence (test first).** Before the implementation change, `test-real-approval.mjs` had 6 failing tests and `test-real-ledger-hardening.mjs` had 3. The failures were: `order 0,2,1 verifies` (reordered chains passed `chainProblems`); the signer accepted a reordered chain and did not throw; the gate passed a reordered chain for scoring and for execution; a status mismatch and an extra entry each returned an authorization; `consumeAuthorization` claimed a reordered chain (`order 0,2,1 was claimed`); and `acquireLock` let a throwing clock escape, and a non-string clock value reached the lock file. After the change, every test passes. The reordering tests cover all five non-canonical orders of the full chain and a reordering one stage short. The canonical order is accepted at every reachable state. The `todo` from F.4 is now a normal test.

**`acquireLock` clock (`real-ledger-lock.mjs`).** The owner record is built before the lock file is opened (`ownerRecord`). The clock is read once and validated. A throwing clock refuses with `ledger lock clock raised: …`. A value that is not a non-blank string refuses with `ledger lock clock returned a value that is not a timestamp string`. In both cases no lock file is opened, and a later valid acquisition succeeds. Before F.5, a throwing clock escaped after the lock file had been created, which left the lock in place and blocked later claims. A non-string clock value was written into the owner record. Ownership (pid, host and nonce), the exclusive create, the owner-record write and its cleanup, the stale-lock rules, and `clearStaleLock` are unchanged.

**Coverage (`real-gate.mjs`, `REQUIRED_COVERED`).**
- Added: `experiments/006-real/test-real-ledger-hardening.mjs`. The list grows from 58 to 59 entries.
- Changed covered artefacts since the candidate was made: `protocol.md`, `scoring-design.md`, `real-gate.mjs`, `real-ledger-lock.mjs`, `real-ledger.mjs` (F.4), `test-real-approval.mjs` and `test-real-canon.mjs` (F.4). That is seven changed and one added. None is removed.
- Not covered, by design or pending review: `approval-register.md` (excluded by design as a non-authoritative index), `freeze-candidate-real.json` (the candidate), and three artefacts that no `.mjs` file reads: `call-matrix-real.md`, `planning-prediction-real.md` and `rg-parity-base-post-boot.json`. Whether any of the three belongs in the boundary is a decision for review.
- Every `test-real-*.mjs` file and every security-critical module is in the list.
- **The candidate is stale.** `freeze-candidate-real.json` was not written in F.5, and its modification time predates this round. Its recorded digest still recomputes to `22c8be17f8cdb3fd7cccc011bdb19a062dae370da5786b9b6f948d9b063cd265` over 58 entries, and coverage reports 8 problems. If it were regenerated from the tree as it stands at the end of F.5, the covered digest would be `4053bca6c95ec07217bf47bb9860c5731d55467346ac0ef4e011b432579307eb` over 59 entries. Any further edit to a covered file changes that value.

**Verification (Node v24.22.3; pinned pnpm 12.21.0).**
- The 18 offline suites: 446 tests, 446 pass, 0 fail, 0 skipped, 0 `todo`. At the end of F.4 the count was 436, with 435 passing and 1 `todo`.
- `pnpm lint` in a clean copy built from the CI file set (249 files): exit 0, 0 errors, 38 warnings, the same per-file and per-rule set as the F.3 baseline.
- `pnpm typecheck`, `pnpm test` and `pnpm build` in place: exit 0. The tests were 32 passed and 1 skipped, the skip being the `apps/server` sentinel-vault test, which needs a local vault.
- `git diff --check` is clean. The residue fingerprint matches all 560 entries.
- The clean copy's typecheck failure in F.4 has a likely cause. The repository's hoisted store, `node_modules/.pnpm/node_modules`, holds 283 relative links into `/tmp/rfe-ci-tree`. A copy at a different path depth leaves those links dangling. The F.4 copy had them dangling. The copy used for F.5 sits at the same path depth, so every link resolves, with zero dangling links. The F.4 typecheck failure was not re-run in a copy, so this cause is probable, not verified.

**Open risks after F.5.**
- **Raw-evidence provenance** remains a hard blocker for trusted scoring and for any future freeze.
- **Ledger initialisation recovery** (not resolved). A crash between the genesis rename and the ledger file creation leaves a genesis with no ledger. Every claim is then refused, and no recovery step is documented. This is out of scope for F.5.
- **Partial-write recovery** (not resolved). A short write or a crash mid-line leaves a partial entry, and every later claim is refused until an operator repairs the ledger. This is out of scope for F.5.
- **`clearStaleLock`** reads the owner record and then unlinks the file. Two concurrent operator clears could remove a lock that was created between them. This is operator-only and has not been changed.
- **The unexpected-validation branch** of `consumeAuthorization` is unreachable with the current validators, and no test exercises it.
- The owner key, the trust-root fingerprint, the authorised preflight and the line-by-line review of `protocol.md` are still open, as §M records.

**Recommendation.** GO for review of the F.5 code, tests and documents. NO-GO for any freeze, approval, candidate regeneration, live execution, or publication. Freeze-related work also needs the raw-evidence provenance blocker resolved first, and it needs a regenerated and reviewed candidate.

## P. Round F.6: test-count reconciliation, evidence boundary, and the approval-order split (status)

Scope: reconcile the counts from F.4 to F.6, bind three evidence artefacts and the order suite into the coverage boundary, and move the stage-order tests into their own suite. Nothing was regenerated, frozen, signed, approved, executed, or published, and nothing was committed or pushed. `freeze-candidate-real.json` was not written, and `freeze-real.json` does not exist.

**P.1 Test-count reconciliation.**

| Suite | F.4 | F.5 | F.6 |
|---|---|---|---|
| `test-real-approval.mjs` | 34 | 42 | 34 |
| `test-real-approval-order.mjs` | (none) | (in the approval suite) | 8 |
| `test-real-ledger-hardening.mjs` | 30 (29 pass, 1 `todo`) | 32 | 32 |
| `test-real-gate.mjs` | 26 | 26 | 36 |
| The other 14 suites, unchanged | 346 | 346 | 346 |
| **Total** | **436** (435 pass, 1 `todo`) | **446** (446 pass) | **456** (456 pass) |

Arithmetic. F.4 to F.5 is +10: approval +8 (34 to 42), and hardening +2 (30 to 32, both new lock tests). F.5 to F.6 is +10, all in the gate suite, and the split is neutral (42 = 34 + 8). F.4 to F.6 is +20 = 8 + 2 + 10. The 346 unchanged tests are the 14 suites other than the three above.

The `todo`. In F.4 the `todo` was one of the 436 tests, and it was not a pass. F.5 converted it into a normal test that passes. The total did not change, but the pass count rose by one and the `todo` count fell to zero. The hardening suite's +2 are the two lock tests, and the converted test is not new.

Why the first red run showed 9 failures while the net increase is 10. The first red run, before any implementation change, failed 9 tests: 6 in the approval suite (of 43) and 3 in the hardening suite (of 32). The 3 hardening failures were the two new lock tests and the converted `todo`. After the red run, the approval block was compacted: two reordering tests were merged into one, which brought the new approval tests from 9 to 8.
- New tests written: 9 approval and 2 lock, a total of 11.
- Three of the new tests passed on the first run, because they describe behaviour already correct: the canonical acceptance, a missing stage, and a duplicated stage.
- Merging the two reordering tests removed one failing test. Net: 11 written minus 1 merged = 10.
- Identity: 9 failures = (10 net minus 3 passing on the first run) + 1 merged-away failing test + 1 converted `todo` = 7 + 1 + 1.

Correction. The F.5 report said the net increase was "436 plus the 9 net new tests, less the one that was merged". That was wrong. The net increase was +10, and the total of 446 was correct.

**P.2 The three evidence artefacts, inspected.**

- **`call-matrix-real.json`** (covered since F.2). The producer is `make-call-matrix-real.mjs`. A fresh run gave a byte-identical file, so it is reproducible.
- **`call-matrix-real.md`** (96 lines, 78 table rows). Its header said it was generated by `make-call-matrix-real.mjs`, but that script writes only JSON. This claim was corrected in F.6.1 (§Q.2). The repository has no producer for the Markdown. Its name, token and scope columns agree with the JSON for all 78 calls. Register row A-4 records that the review approved the plan "after inspecting the exact generated matrix", so this file is the artefact the review read. That is why it is bound.
- **`planning-prediction-real.md`** (47 lines). It is marked `PREDICTION_NOT_EVIDENCE`, and no producer writes it; `predict-real.mjs` writes `real-prediction-base.json`, which is covered. Protocol §9.2 forbids the scorer from reading it. Coverage binds its bytes for integrity only. It does not make the prediction an expectation.
- **`rg-parity-base-post-boot.json`** (958 lines, 78 results, `all_equal: true`, base `6b5d0f7`). Its schema is `rg-parity-real-v1`. The current producer, `rg-parity-real.mjs`, emits `rg-parity-real-v2`, with a broader summary. The file came from commit `47ee985`, a WIP commit labelled untested. The current code does not reproduce it; a v1 producer is in commit `47ee985` (corrected in F.6.1, §Q.3). Row A-4 cites it as the "after" half of a before-and-after parity check; that reading is not supported by any artefact (§Q.3). The "before" record, `rg-parity-base-effective-ignore.json`, is schema v2 and is covered.

**P.3 Coverage mechanism, verified.** `buildFreezeRecord` hashes each file's raw bytes, and `coverageProblems` rehashes them. Changes are reported as `artifact changed since the freeze`, `covered artifact missing`, or `freeze does not cover`. The binding is to bytes, not to parsed content: a line-ending rewrite with identical text is refused.

New gate tests (`test-real-gate.mjs`, 10 new, all passing):
- Membership, and refusal of a candidate made without each artefact: 4 checks (the three evidence files and the order suite).
- A clean control: 1 check, with no problems.
- Per evidence artefact: an appended byte (3), a truncated byte (3), a CRLF rewrite with identical text (3), and a deletion (3). That is 12 mutated states.
- Whole boundary: an appended byte to each of the 63 covered artefacts, 63 states.
- Candidate tampering: an altered covered digest (1), and an altered recorded hash for each evidence artefact (3).
- The candidate is not on the coverage list (1).

Before the list change, the evidence tests failed: the membership check, plus four mutation tests that failed with `ENOENT` because the artefacts were not yet staged. After the change, all 36 gate tests pass.

**P.4 Exclusions, and why they hold.**
- **`approval-register.md`** is not covered. It is the mutable audit record. It changes in every round, with decisions, findings and verification, and it carries no evidence of its own. Covering it would invalidate the candidate on every edit with no change to any evidence. Its claims are checked against the artefacts they cite. The existing test "editing it changes no freeze" still passes.
- **`freeze-candidate-real.json`** is not covered. It is the candidate's evidence bundle: a generated record of the covered set, containing the `covered` map, the `covered_digest`, the status and the approvals. It cannot cover itself, because its own bytes would sit inside its own digest, and it is regenerated whenever a covered artefact changes. Its integrity is verified by content, not by file hash. `coverageProblems` recomputes the digest from the `covered` map and compares every recorded hash with the disk. The tests show that altering the digest, or any recorded hash, is refused. Its approvals are checked by signature through the chain, not by bytes.
- The distinction. The register is a human-maintained record: mutable, and not evidence. The candidate is a machine-generated bundle: derived, and verified by content. Neither is an input to the coverage of the artefacts it describes.

**P.5 The approval-order split.** The eight stage-order tests and their helpers were moved byte for byte to `test-real-approval-order.mjs`; a `diff` against the snapshot is identical. `test-real-approval.mjs` went from 300 lines to 239 and keeps its 34 tests. The order suite is 72 lines with 8 tests. Assertion calls are 71 before the split (60 + 11) and 71 after (60 + 11). The pre-existing `the approval chain` describe, which includes the missing-predecessor and duplicate tests from earlier rounds, stays in `test-real-approval.mjs`. It predates F.5 and is not an F.5 addition. The order suite is in `REQUIRED_COVERED`, and default `node --test` discovery in the directory runs it, as part of 15 files and 344 tests.

**P.6 Coverage boundary.**
- `REQUIRED_COVERED`: 58 at the F.2 candidate, then 59 after F.5 (adding the hardening suite), then 63 after F.6 (adding the three evidence artefacts and the order suite). It has no duplicates, and every entry exists.
- **Candidate: stale and not written.** Its modification time is 20:40:32, before this round. Its recorded digest is still `22c8be17f8cdb3fd7cccc011bdb19a062dae370da5786b9b6f948d9b063cd265` over 58 entries, and that value recomputes exactly.
- Changed since the candidate (7, cumulative): `protocol.md`, `scoring-design.md`, `real-gate.mjs`, `real-ledger-lock.mjs`, `real-ledger.mjs`, `test-real-canon.mjs` and `test-real-gate.mjs`. `test-real-approval.mjs` matches the candidate's recorded hash again, because F.6 moved its ordering block out.
- Added (5): `call-matrix-real.md`, `planning-prediction-real.md`, `rg-parity-base-post-boot.json`, `test-real-approval-order.mjs` and `test-real-ledger-hardening.mjs`.
- Removed: none.
- Current coverage problems: 12 (7 changed, 5 not covered).
- Would-be digest if regenerated from the current tree: `628f65349901086f2b8c7fa6767756214b5550fdda11c0be14b55da464070a61` over 63 entries. This was computed in memory and not written. It changes with any further edit to a covered file. Superseded in F.6.1 by §Q.5.

**P.7 Verification (Node v24.22.3; pinned pnpm 12.21.0).**
- The 19 offline suites (the 18 of §K plus the order suite): 456 tests, 456 pass, 0 fail, 0 skipped, 0 `todo`.
- Default `node --test` discovery in the directory: 15 files, 344 tests, 344 pass. That total is the sum of those files' counts, including the 8 order tests.
- `pnpm lint` on the clean CI-equivalent set (250 files, in a copy built at the repository's path depth): exit 0, 0 errors, 38 warnings. The set matches the F.3 baseline per file and per rule.
- `pnpm typecheck` (in place): exit 0, with 0 TypeScript errors.
- `pnpm test` (in place): exit 0. Tests: 8, 7, 8, 1, 1 and 7 passed, with 1 skipped (the sentinel-vault test in `apps/server`, which needs a local vault).
- `pnpm build` (in place): exit 0, with 0 TypeScript errors.
- `git diff --check`: clean. No trailing whitespace in the untracked changed files. The `node_modules` links and the manifests were unchanged by the in-place runs.
- Mutation results: 75 single-artefact mutations (12 evidence plus 63 whole-boundary), each detected for the named artefact, and 4 tampered candidates, each refused, as P.3 lists.

**P.8 Remaining risks and blockers.**
- **Raw-evidence provenance** remains a hard blocker for trusted scoring and for any future freeze.
- **`rg-parity-base-post-boot.json`** is a historical v1 execution-evidence record, kept unchanged. Its original provenance is incomplete, and it is not independently authenticated (§Q.3). It is not to be regenerated or replaced, and it must not be presented as authenticated evidence. This entry was corrected in F.6.1.
- **`call-matrix-real.md`** had a header that named a generator the repository does not contain. That header was corrected in F.6.1 (§Q.2). The 78 rows are unchanged.
- **`planning-prediction-real.md`** is planning evidence only. Coverage binds its bytes, not its authority.
- **Ledger initialisation and partial-write recovery** are unresolved and out of scope.
- **`clearStaleLock`** still reads the owner, then unlinks, with the race described in §O.
- **The unexpected-validation branch** of `consumeAuthorization` is still unreachable and untested.
- **The candidate** is stale. It must be regenerated and reviewed before any use. The would-be digest in P.6 will change with any further edit.
- **Still open:** the owner key, the trust-root fingerprint, the authorised preflight, and the line-by-line review of `protocol.md`.

**P.9 Boundaries held.** No commit, push, PR update or merge. No candidate regeneration or write, and `freeze-real.json` does not exist. No freeze, approval, signing, key generation, live preflight, live execution or upstream call. The E-SCOPE script was not run. No ledger initialisation or partial-write recovery was attempted. The residue fingerprint matches all 560 entries.

## Q. Round F.6.1: provenance corrections, the historical parity record, and test-level reconciliation (status)

Scope: correct the call-matrix Markdown's provenance, record the limits of the historical parity record, reconcile the F.4 to F.5 test counts test by test, and verify the F.6 state. Nothing was regenerated, frozen, signed, approved, executed, or published, and nothing was committed or pushed. `freeze-candidate-real.json` was not written, and `freeze-real.json` does not exist. Raw-evidence provenance remains a hard blocker for trusted scoring and for any future freeze.

**Q.1 Changed in F.6.1.** `call-matrix-real.md` (the header only; the 78 table rows are byte-identical to F.6), `protocol.md` (§13 rows for the matrix and the v1 record), and this register (the pointers in §P and this section). Unchanged: `call-matrix-real.json`, `rg-parity-base-post-boot.json`, the candidate, and all code.

**Q.2 Call-matrix Markdown: corrected provenance.**
- The header said `make-call-matrix-real.mjs` generated the file. That script writes only the JSON (`writeFileSync(outPath, JSON)`), and no repository file writes `call-matrix-real.md`. The claim was false, and it is withdrawn.
- The corrected header says that the JSON is the machine record, generated by `make-call-matrix-real.mjs` (regeneration gives a byte-identical file), and that the Markdown is a readable rendering of it with no generator in the repository. Its rows were checked against the JSON and against `real-oracle-base.json`.
- Verification against the current files: 78 of 78 rows match on all eight columns. # is `seq`; Name is `name`; Token is `token`; Pattern is `arguments.pattern`; Root is `scope`, which equals `arguments.path`; Used by is `used_by`, comma-separated; the oracle line count is `token_scope["<token>|<scope>"].total_visible_lines`; and the oracle truncation column is `yes` when `truncated` is true. Mismatches: 0. The table region, from the header row through row 078, is byte-identical to the F.6 version.
- `call-matrix-real.json` is unchanged (`git diff` is clean), and regenerating it to a scratch file gives a byte-identical result.
- The JSON's `status` field reads `DRAFT_NOT_APPROVED`, while row A-4 records the review's approval of the plan. The two disagree. The JSON is covered, and changing it is outside this round, so the disagreement is recorded here and not reconciled. The Markdown carries no status of its own.
- Row A-4 is historical and is not edited. Its phrase "the exact generated matrix" refers to the JSON and its rendering.

**Q.3 Historical parity record: `rg-parity-base-post-boot.json`.** It stays in coverage. It was not regenerated, replaced, or rewritten, and that was verified.

Facts checked against the repository. Nothing was executed.
- Identity: sha256 `8e2ab6acac3a809c5ba7e2724d8f4e05f8e21d9c47076de130b84099d10c7159`. The working-tree bytes are identical to the committed bytes at HEAD. The file's only commit is `47ee985` ("E-REAL review work: base preflight evidence, rg parity, grammar, scorer (WIP, untested)"), which is an ancestor of the PR base `3c014b7`.
- Schema: `rg-parity-real-v1`. The top-level keys are schema, checkout, base_sha, rg_version, pinned_args_template, ignore_configuration, calls, summary, and results. The summary keys are full_set_equal_calls, window_equal_calls, truncation_equal_calls, and all_equal. There are 78 results.
- Producer: commit `47ee985` contains `rg-parity-real.mjs`, which emits `rg-parity-real-v1` with the same top-level and summary keys. It is the only producer in the history for this schema. I read it statically and did not run it. The current producer, at HEAD, emits `rg-parity-real-v2` with a broader summary, and it cannot reproduce this file.
- "post-boot": neither the v1 nor the v2 producer refers to a boot. Neither contains the word "boot". The record has no boot timestamp and no boot step, so the name is not supported by the artefact.
- Checkout: the record names `/home/user/checkouts/expense_pro-6b5d0f7` at base `6b5d0f7`. That path is specific to one machine, and a checkout exists at it in this environment.
- Not in the record: an execution timestamp, a run identifier, an operator identity, the producer's hash, and the command line used.

What the coverage entry establishes. The bytes have not changed since the file entered the boundary. Any change is reported as `artifact changed since the freeze`.

What it does not establish. It does not establish that the file came from the v1 producer in `47ee985`. It does not establish that the execution happened as described, that the checkout was at the base commit when it ran, that a boot happened, or that the file is the output of any ledger-bound run.

Status. This is a historical v1 execution-evidence record. Its original provenance is unverified and incomplete. It is not independently authenticated, and it must not be presented as authenticated evidence, as evidence of a boot, or as evidence bound to a ledger claim. Row A-4's phrase "before and after the base boot" is not supported by any artefact in this repository. Raw-evidence provenance remains a hard blocker.

**Q.4 Test-level reconciliation, F.4 to F.5.**

Totals. F.4: 436 tests (435 pass, 1 `todo`). F.5: 446 tests (446 pass). Net +10.

Per suite:

| Suite | F.4 | F.5 | Change |
|---|---|---|---|
| approval | 34 | 42 | +8 |
| hardening | 30 (29 pass, 1 `todo`) | 32 | +2 |
| gate | 26 | 26 | 0 |
| canon | 15 | 15 | 0 |
| The other 14 suites | 331 | 331 | 0 |
| Total | 436 | 446 | +10 |

Evidence used, with its limits:

| Evidence | Establishes | Limit |
|---|---|---|
| `test-real-approval.mjs` is byte-identical to the candidate's recorded hash. That hash was taken at F.2, and F.4 did not change the file. | The 34 F.4 approval names, exactly. | None. |
| `test-real-gate.mjs`, as it stood before F.6 (the F.5 snapshot), is byte-identical to the candidate's recorded hash. | The 26 F.4 and F.5 gate names, exactly. | None. |
| `hardening-final.log`, the output of the F.4 final run, is preserved. | The 30 F.4 hardening names and statuses. | None. |
| `red-test-real-approval.mjs.log` and `red-test-real-ledger-hardening.mjs.log` are the F.5 first red run, preserved. | The names and statuses at red: 43 approval tests and 32 hardening tests. | The pre-compaction approval source file is not preserved, so for those tests only names and statuses are available, not bodies. |
| `approval-compact.log` and `green-test-real-ledger-hardening.mjs.log` are the F.5 final runs, preserved. The F.6.1 re-run of the current files agrees. | The F.5 final names and statuses: 42 approval tests and 32 hardening tests. | None. |
| `test-real-canon.mjs` was last modified at 21:02. F.4 ended at 21:06, and the first F.5 red run is at 21:17. | The 15 canon names are unchanged from F.4 to F.5. | The F.4 bytes and the F.4 canon names are not preserved. The conclusion rests on the modification times and the F.5 edit record. |
| The other 14 suites. Ten of their files match the candidate's recorded hashes. The four lexical and scope files were last modified at 19:14, before F.4. | Their counts are unchanged from F.4 to F.5. | The F.4 run output (`run-406.log`) was overwritten, so the F.4 per-suite counts come from the F.4 run output as recorded in the session, not from a preserved file. |

Approval suite, test by test. The F.5 first red run had 9 new approval tests. Its final form has 8, because two reordering tests were merged. "Red" below refers to the first red run.

| Test (F.5 final name unless stated) | In F.4 | Red run | F.5 final | Change |
|---|---|---|---|---|
| the canonical order is accepted at every reachable state, with no problems | no | pass | yes | added |
| every reordering of the full chain is refused, and yields no authorization (red name) | no | fail | merged | merged into the next row |
| a reordered chain one stage short is refused (red name) | no | fail | merged | merged into the next row |
| every reordering, and a reordering one stage short, is refused with no authorization | no | fail (inherited from the two merged tests) | yes | added (merged) |
| a missing stage is refused, whichever stage is missing (red name) | no | pass | a missing stage, whichever it is, is refused with no authorization | added; renamed and its body refactored to a helper |
| a duplicated stage is refused, and yields no authorization (red name) | no | pass | a duplicated stage is refused, with no authorization | added; renamed |
| an extra entry with a stage outside the sequence is refused (red name) | no | fail | an extra entry with a stage outside the sequence is refused, with no authorization | added; renamed |
| a declared status that disagrees with the verified chain yields no authorization | no | fail | yes | added |
| the signer refuses to sign the next stage on a reordered chain | no | fail | yes | added |
| the gate refuses a reordered chain for scoring and for execution alike | no | fail | yes | added |

The describe block `stage order is canonical and enforced wherever a chain is verified` was a single block in the red run. In the final form it is three blocks. Describe blocks are not tests, so they are not counted. The 34 F.4 approval names are unchanged in F.5: the F.5 suite contains all of them, and the test-level diff shows no F.4 name removed.

Hardening suite, test by test.

| Test | In F.4 | Red run | F.5 final | Change |
|---|---|---|---|---|
| approval chain reordered: refused (open issue F4-OI-1), a `todo` | yes, as `todo` | fail once converted | no | removed under this name |
| approval chain reordered: every other order is refused, and nothing is claimed | no | fail | yes, pass | converted from the F.4 `todo`, with a new name and a body covering five orders. Not a new test. |
| a clock that throws is refused with no lock file, and a later valid acquisition succeeds | no | fail | yes | added |
| a clock that returns a non-string or a blank value is refused before the lock file is opened | no | fail | yes | added |

The other 29 F.4 hardening names are unchanged. The describe block `acquireLock validates its clock before any lock state exists` is new. It is a container, not a test.

Red-run failures. The first red run failed nine tests: six in the approval suite and three in the hardening suite. Those three are the converted `todo` and the two lock tests. The six approval failures were the reordering tests, the extra-entry test, the status test, the signer test, and the gate test.

Reconciling nine failures with a net of ten. The eleven new tests that were written in the red state (nine approval and two lock) become ten after one merge. The final new tests split into seven that failed at red and three that passed at red. The nine failures are the seven final new tests that failed, plus the one failing test that was merged away, plus the converted `todo`. The net of ten is the seven that failed at red plus the three that passed at red.
- Failures: 7 + 1 + 1 = 9.
- Net: 7 + 3 = 10.
- The three that passed at red are: the canonical acceptance, the missing-stage test, and the duplicated-stage test.
- The seven that failed at red in the final suite are: the merged reordering test, the extra-entry test, the status test, the signer test, the gate test, and the two lock tests.

Limits. The F.5 approval source file before compaction is not preserved, so the bodies of its tests, and the exact diff of the compaction, are not available. The F.4 hardening source file is also not preserved. Its test names and statuses come from the preserved F.4 run output, and its bodies are not available.

**Q.5 Verification, F.6.1.**
- The 19 offline suites under Node v24.22.3: 456 tests, 456 pass, 0 fail, 0 skipped, 0 `todo`.
- Coverage mutation tests (`test-real-gate.mjs`): 36 of 36 pass. The ten F.6 tests pass. They cover membership and the refusal of a candidate made without each evidence artefact; a clean control; appending a byte, truncating a byte, a CRLF rewrite with identical text, and a deletion, for each of the three evidence artefacts (12 mutated states); a byte appended to each of the 63 covered artefacts (63 states); an altered covered digest; an altered hash for each evidence artefact; and the exclusion of the candidate from coverage.
- `git diff --check`: clean. No untracked changed file has trailing whitespace.
- The 78 call-matrix rows: 78 of 78 match on all eight columns. The table is byte-identical to F.6.
- The v1 parity record: sha256 `8e2ab6acac3a809c5ba7e2724d8f4e05f8e21d9c47076de130b84099d10c7159`, identical to its committed bytes.
- Candidate coverage, computed in memory only. The recorded digest `22c8be17f8cdb3fd7cccc011bdb19a062dae370da5786b9b6f948d9b063cd265` over 58 entries recomputes exactly. 51 of the 58 recorded hashes match the disk, and 7 differ: `protocol.md`, `scoring-design.md`, `real-gate.mjs`, `real-ledger-lock.mjs`, `real-ledger.mjs`, `test-real-canon.mjs`, and `test-real-gate.mjs`. The boundary now has 63 entries, and 5 of them are not in the candidate: `call-matrix-real.md`, `planning-prediction-real.md`, `rg-parity-base-post-boot.json`, `test-real-approval-order.mjs`, and `test-real-ledger-hardening.mjs`. Current coverage problems: 12, which are the 7 changed plus the 5 missing. The would-be digest if regenerated from the current tree is `6b95a70f78698ab3be2141c5cd114d977dde36ac5ba73f911bc2a7c23cc3e346` over 63 entries. The figure in §P.6 is superseded.
- Uncovered artefacts in the directory, among `.mjs`, `.json`, `.md`, and `.yml` files: `approval-register.md` and `freeze-candidate-real.json`, and nothing else.
- Project-level lint, typecheck, test, and build were not repeated, because no implementation code changed in F.6.1. The last results are from F.6: lint exit 0 with 0 errors and 38 warnings; typecheck exit 0 with 0 errors; test exit 0 with 32 passed and 1 skipped; build exit 0.
- `freeze-candidate-real.json` has a modification time of 20:40:32, which is unchanged. `freeze-real.json` does not exist. The 560 residue entries match the fingerprint.

**Q.6 Exclusions, unchanged from §P.4.** `approval-register.md` is the mutable audit record, and it is excluded. `freeze-candidate-real.json` is the candidate's evidence bundle, and it is verified by content, not by file hash. Its recorded digest and its recorded hashes are checked, and the tests show that altering either is refused.

**Q.7 Superseded statements.**
- §P.2, the call-matrix header claim: withdrawn (§Q.2).
- §P.2, "no code in the repository reproduces it" and the "after half" reading: corrected (§Q.3).
- §P.6, the would-be digest `628f6534…`: superseded by `6b95a70f…` (§Q.5).
- §P.8, the parity-record bullet that proposed regeneration with the v2 producer: withdrawn, because the record is not to be regenerated or replaced (§Q.3).
- §P.8, the matrix-header bullet: superseded (§Q.2).
- Row A-4: not edited. Its "before and after the base boot" wording is not supported (§Q.3).

**Q.8 Remaining risks and blockers.** These were not addressed in F.6.1 and remain open.
- Raw-evidence provenance (critical). It is the hard blocker for trusted scoring and any future freeze. The historical parity record shows the gap: integrity is established, but authenticity and binding to a ledger run are not.
- Ledger initialisation recovery (high).
- Partial-write recovery (high).
- The `clearStaleLock` race (high): two concurrent operator clears can remove a newly acquired lock.
- The unexpected-validation branch of `consumeAuthorization` (medium): unreachable and untested.
- Owner key model (high). Trust-root fingerprint (high).
- Authorised preflight (high). Line-by-line review of `protocol.md` (high).
- The candidate is stale. Regeneration needs explicit authorisation, and it needs an integrity review afterwards.
- A status inconsistency: the JSON's `DRAFT_NOT_APPROVED` against row A-4's approval.

**Q.9 Boundaries held.** No commit, push, PR update, or merge. No candidate regeneration or write, and `freeze-real.json` does not exist. No freeze, approval, signing, or key generation. No live preflight, live execution, or upstream call. The E-SCOPE script was not run. The 560 residue entries are unchanged. No ledger initialisation or partial-write recovery was attempted.

## R. Round F.7: raw-evidence provenance design (status)

Scope: a design only. The design is in `provenance-design/` (README and nine documents). It defines the threat model, the lifecycle, the evidence envelope v1, the trust model and architecture, the ledger binding and verification, failure and recovery, the residual risks and the migration plan, the test strategy and acceptance criteria, and the unresolved decisions. Nothing is implemented, authorised, or trusted. No key was generated, nothing was signed, no evidence or candidate was written or changed, and no live or upstream operation was performed. No covered file was changed in F.7.

**Result.** No implementation GO is recommended. The design defines what trust would require. The current single-operator, local-only environment cannot supply it: the producer, the signer, the anchors, and the verifier's roots would be controlled by the same operator. The raw-evidence provenance blocker stays open, and it is the hard blocker for trusted scoring and for any freeze.

**Corrections recorded in F.7, which supersede earlier statements.**
- §Q.3 said neither parity producer refers to a boot, and that the name "post-boot" is not supported by the artefact. Both statements were incomplete. A live base boot has happened in this environment. `base-preflight-summary.json` (covered) records a served boot, one tier probe, and zero search calls, and it is byte-identical to `captures/raw/006-real-base-preflight/preflight-summary.json`, written at 17:48:27. The committed `rg-parity-base-post-boot.json` is byte-identical to the residue copy written at 17:48:43, by an undocumented parity invocation. The boot is performed by the preflight script, not by the parity producer. The name is supported by co-location and timestamps, not by a run record.
- HEAD (`3c014b7`) `preflight-real-base.mjs` exports `preflight({ evidenceDir })` (line 106). It spawns `gem serve` (line 78) and writes `tier-probe-raw.json` and `preflight-summary.json` (lines 149, 158, 173). Nothing imports it. The working tree has removed it. Protocol §13 ("starts no server") is accurate for the working tree and wrong for HEAD. The committed form must be reviewed before any commit (design D10 and D11).
- HEAD's `run-real.mjs` contains an older live runner that writes evidence (lines 67, 92, 127, 149). The working tree replaced it with a thin wrapper. The same review requirement applies.
- Stored records are not the server's bytes. `real-stdio.mjs:17-19` discards the original line, and `real-execution.mjs:57-58` writes re-serialised parsed objects. Lines that fail to parse are dropped without a record (`real-stdio.mjs:19-20`).
- The live path does not verify the pinned gem hash (`real-base.mjs:12`). `real-local-checks.mjs:35` records only the installed version string, and the archive hash check (`real-local-checks.mjs:45`) is in a network check that the live path never calls.
- The scorer does not read the ledger (`run-score-real.mjs:15-21`). Its plan-conformance check is in `score-real.mjs:126-149`.
- The positive control in `test-real.mjs:2` builds conforming replies from the base oracle. A fabricated directory therefore scores as conforming, and structural checks are not provenance.
- The residue inventory: `captures/raw` holds 1,348 files, of which 606 are in `006-real-e2e` (fake-server output), 431 in `006-real-gate-tests`, 129 in `006-real-review-d`, 4 in `006-real-base-preflight`, and 178 in other directories. The 560-file fingerprint covers the gate and review directories.
- The base checkout's `rails-ai-context` server is local software run by the operator. Under this design, "upstream" means software the operator controls, so the evidence can show what the server said, not that it was right.

**Decisions for the owner.** Listed in `provenance-design/09-unresolved-decisions.md`. The first three block everything else: who operates the independent attestor (D1), where its key is held (D2), and which timestamp authority is used, with the network call authorised separately (D3).

**Verification of the design.** The design makes no code change, so the test suites are unaffected. The line references in the design were checked against the source in F.7 and corrected where they were wrong. The candidate's would-be digest (§Q.5) and its coverage problems are unchanged.

## S. Round F.7.1: provenance design challenge, trust boundaries, and traceability (status)

Scope: design only. The design directory `provenance-design/` holds a README and documents 01 to 15. It defines the attestation semantics and principals (11), the capture protocol (12), executable identity (13), the trusted scoring interface (14), and the decision records (15), and it rewrites the threat model (01), lifecycle (02), envelope (03), trust model and architecture (04), ledger binding and verification (05), failure and recovery (06), residuals and migration (07), test strategy (08), and the decision register (09). Document 10 is the traceability matrix. Nothing is implemented, authorised, or trusted.

**Architecture defaults.** D1 (independent operator for acquisition and attestation), D2 (non-exportable KMS or HSM key controlled by that operator), and D3 (independently controlled append-only log with externally verifiable timestamping) are ADOPTED as architecture. No party, provider, log, or timestamp authority is selected. D10 (remove the dormant server-start function from the supported interface) is DECIDED. It is not implemented, and its requirements and regression tests are in 15 and 08 §8.3.8.

**Result.** No implementation GO is recommended. Trusted scoring remains REFUSED in this environment. The raw-evidence provenance blocker is still open. The design answers the seven completion questions in the README. Each answer is conditional on the defaults, and it names the controls that are missing.

**Corrections to F.7, which supersede it.**
1. Signature scope. F.7 said the signature covers the anchors. That is impossible, because the anchors are created after the signature. The body is signed (K2), and the anchors cover `manifest_digest` (03 §3.2).
2. Passive relay. A passive relay attests receipt only, not acquisition (11 §11.2). The relay in F.7 is defined as an active relay that spawns the server and owns its pipes (configuration C4).
3. Signed submissions. A service that signs operator-supplied JSON produces `submission` scope, which trusted scoring never accepts (11 §11.3).
4. Publication gate (B1a, new). The claim must be published and its inclusion verified before the collector spawns the server. F.7 did not require this.
5. Signing failure. A failed signature is final for that body, and no second signature is requested (06 §6.2). F.7 allowed a sealed incomplete record in this case. Sealed incomplete records are now for capture defects only.
6. Target checkout (E8, new). The application under analysis, at its pinned commit with a clean tree, is measured. F.7's gem-only identity did not cover the subject of the evidence (03 §3.7, 13 E8).
7. Component names. K1 to K8 replace F.7's C1 to C7, which collided with the configurations C1 to C6 of 11 §11.2.
8. Decision numbering. The register was renumbered. F.7 used "§09 D10" for independent review, which is now D11, and D10 is now the dormant start. The mapping is in 09 §9.5.
9. Refusal codes. The 17 F.7 codes are expanded to 31 in 06 §6.3. The assignment of E4 to E8 to codes is a choice made in F.7.1, pending review (OI-7).
10. Historical evidence. The base preflight is no longer described as establishing that the server boots and serves. The H1 to H4 classes are in 07 §7.4, with the qualification that the post-boot record (H2) is associated with the boot (H1) by co-location and timestamps only: 17:48:27 for the summary and 17:48:43 for the copy, with no identifier, digest, or signature linking them.
11. Smaller corrections: T26 was misfiled under attestation semantics (01 §1.5). Two residual references in 01 were wrong (R4, R3 now R1, R11). The 13 §13.7 reference to §03.7 now resolves to the release manifest. The 13 §13.3 E1 reference to the root process is D19.

**Historical classes (07 §7.4).** H1: the base-only boot and tier probe (operator history, unattested, never a scoring input). H2: the post-boot parity record, covered and unchanged, with the co-location qualification above. H3: synthetic and test residue (1,348 files; non-evidence). H4: live evidence (none exists).

**Decisions the owner must take before any use of the design.** In order (09 §9.2): (1) D1, D2, D3 party and provider selections, each under separate review; (2) D13 through F.8, which blocks trusted scoring; (3) D19 and OI-3, the out-of-band roots and the approval key; (4) D4, D5, D6, the anchoring deadline, the clock tolerance, and the start window; (5) D8 and D14, accepted identities and witnesses; (6) D11, independent review; (7) D10 and D20, with OI-5 and OI-6, before any covered change to the affected files; (8) D18, the written acceptance of each residual in 07 §7.2, before any freeze. D18 and D19 are governance decisions that a design cannot take.

**Open items carried forward.** OI-1 clearStaleLock race (W31). OI-2 unexpected-validation branch of `consumeAuthorization` (W32). OI-3 approval key model (W26, W34). OI-4 trust-root fingerprint process (same as D19). OI-5 authorised preflight (W36). OI-6 line-by-line review of `protocol.md` (W37). OI-7 E4 to E8 code assignment review. OI-8 status inconsistency in `call-matrix-real.json` (W38). The ledger initialisation and partial-write recovery remain F.8 (D13).

**Verification (this round).**
- Covered set, read-only computation: the would-be digest is still `6b95a70f78698ab3be2141c5cd114d977dde36ac5ba73f911bc2a7c23cc3e346` over 63 entries, with 12 current coverage problems. No covered file changed.
- `freeze-candidate-real.json` has the modification time 20:40:32, which is unchanged. It was not regenerated. `freeze-real.json` is absent.
- Residue fingerprint: 560 of 560 entries OK, checked from inside `spikes/s0/captures/raw`.
- Cross-document audit: no stale component names; decision numbers in 01 to 15 and the README use the F.7.1 numbering; every cited section resolves to a heading; every ID family is defined (R1 to R13, T01 to T30, A1 to A10, TB1 to TB9, K1 to K8, B1 to B6 with B1a, V0 to V13, W01 to W38, OI-1 to OI-8, H1 to H4, and the test series of 08).
- Git: HEAD is `3c014b7`, with no commit or push in this round. `git diff --check` is clean. The design directory is untracked, and the other working-tree changes are those of F.1 to F.6.1.
- The offline suites were not re-run in F.7.1, because no code, test, or covered file changed in this round. The last run is the F.6.1 run: 456 tests across 19 suites.

**Boundaries held.** No key was generated, and nothing was signed or approved. No service was deployed, selected, or contacted. No network call was made. No provider was selected. No evidence, residue, or covered file was changed or regenerated. The candidate was not regenerated, and no freeze was created. No live preflight, live execution, or upstream operation was performed. The E-SCOPE script was not run. Nothing was committed, pushed, or proposed as a PR.

**Stop point.** The design is complete for review. Implementation, D10 removal, provider selection, and any authorised run wait for the owner's review and approval.

## T. Round F.7.2: adversarial trust-boundary and protocol consistency review (status)

Scope: design only, continuing F.7.1. The design directory now holds the README and documents 01 to 19. Four documents are new: 16 (side-effect inventory), 17 (cryptographic protocol), 18 (run state machine), and 19 (KMS and HSM signing authorization, the extension of D2). Document 14 is rewritten around five trust classes. Documents 01 to 11 and 15 are updated, and the README is rewritten. The F.7.2 review's eight completion questions are answered in the README.

**Method.** Static reading only. The exports and call sites were listed with `grep` on the working tree and with `git grep` against HEAD, which changes nothing. The entry points and the ledger, gate, and scorer paths were read as source. No function was executed. In particular, no preflight, network-check, signing, oracle-regeneration, or live path was run.

**Corrections to F.7.1, found by the review and by this round's inventory.**
1. Scope was a field that the same key signed. A key holder could therefore assign any scope, and the rule "a submission signature has submission scope" was not enforceable. Corrected: scope is bound to the key, and the verifier reads it from the out-of-band table (19 §19.6; 11 §11.3).
2. F.7.1 did not define the signing input, so the header's scope and key identifier were outside the proof of authenticity. Corrected: the signing input covers the body and the attestation header (17 §17.8).
3. F.7.1 had no run-start publication. A run could start with no witnessed record of its start. Corrected: B1b, and the state machine (05 §5.1; 18).
4. F.7.1 made a signing failure final, with no recovery path. F.7.2 proposes a retry with the identical body digest, within the seal deadline, and it keeps the fail-closed outcome. The decision is the owner's (D23).
5. The serialiser `real-canon.mjs` accepts fractions and negative zero, and its number text depends on ECMAScript formatting. It is not a signing-safe profile. Corrected: CJ1 (17 §17.2), subject to D33.
6. The side-effect surface is wider than F.7.1 recorded. The inventory found 14 findings (16 §16.7). They include `run` (a general command executor), `networkChecks` (network-capable, no production caller), `clearStaleLock`, `consumeAuthorization` with a caller key, `signApproval` and `approveFreeze` with private keys, `executeLive` as a library entry, `authorizeLiveRun` with its child process, `localChecks` with `bundle check`, and five script modules that run on import. `make-freeze-real.mjs` overwrites the candidate on import.
7. Trust classes did not exist. The separation of synthetic, exploratory, and trusted outputs was an equality test on a key. Corrected: five classes, computed by their producers and included in the output digest, with a reporting contract (14).
8. Equivocation and split views were undefined. Corrected: 17 §17.10.
9. The target's runtime state is not measured. E8 covers the code tree only. Residual R16, decision D32.

**Decisions and items introduced.** D23 to D35, and OI-9 to OI-13 (09 §9.6). D1 to D3 and D10 are retained: D1 through the placements of 11 §11.7, D2 with §19, D3 with §17.10 and §18, and D10 with the three-tier surface of 16 §16.8. B1a is retained, with its crash semantics in 18 §18.6.

**Residuals and assumptions introduced.** R14 to R20, and A11 to A14 (07). The infrastructure assumptions AI-K1 to AI-K5, and AI-4, are unmet in this environment, so no claim that depends on them is made.

**Verification (this round).**
- Covered set, read-only computation: the would-be digest is still `6b95a70f78698ab3be2141c5cd114d977dde36ac5ba73f911bc2a7c23cc3e346` over 63 entries, with 12 current coverage problems. No covered file changed.
- `freeze-candidate-real.json` has the modification time 20:40:32, which is unchanged. `freeze-real.json` is absent.
- Residue fingerprint: 560 of 560 entries OK.
- Document audit: no stray markers. Every cited ID is inside its defined range (T01 to T42, R1 to R20, A1 to A14, D1 to D35, W01 to W56, G01 to G13, OI-1 to OI-13). Every section reference resolves to a heading, after the zero-padded document references of the F.7 convention are allowed for. The table-shape check found one row with a missing cell, in 04's K9 row, which was corrected. The README's reference to a nonexistent §9.7 was corrected to §9.6.
- Git: HEAD is `3c014b7`, with no commit or push in this round. `git diff --check` is clean. The changes outside the design directory are the F.1 to F.6.1 changes, which were already present.
- The offline suites were not re-run, because no code, test, or covered file changed in this round.

**Boundaries held.** No code was written. No key was generated, and nothing was signed or approved. No service was deployed, selected, or contacted. No network call was made. No preflight, network-check, signing, oracle-regeneration, or live function was executed. No evidence, residue, or covered file was changed. The candidate was not regenerated, and no freeze was created. The E-SCOPE script was not run. Nothing was committed, pushed, or proposed as a PR.

**Stop point.** The F.7.2 design is complete for review. Its next step is the owner's decisions in 09 §9.2 and §9.6, beginning with the party and provider selections, which need separate review. Trusted scoring stays REFUSED, and no implementation GO is recommended.
