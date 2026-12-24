# 16. Side-effect inventory (F.7.2)

## 16.1 Method and limits

Every exported function in the working tree of `spikes/s0/experiments/006-real/*.mjs` was listed with `grep -n "^export"`. Every call site of a process, network, write, lock, ledger, or signing primitive was listed with `grep`. HEAD was read with `git grep` against `HEAD`, without checkout. Callers were traced by grep, and the entry points were read directly (`real-live.mjs:103–160`, `real-local-checks.mjs`, `real-gate.mjs:192–230`, `real-ledger.mjs:150–300`, `run-score-real.mjs`, `real-test-seam.mjs`, `make-freeze-real.mjs`).

No function in this inventory was invoked. No preflight, network check, signing, oracle regeneration, or live path was executed. The inventory is static, so it states what the code can do when imported, and what it does on its normal path.

**Reachability classes.**
- **N, normal path.** Reached from `executeLive` (the live entry, through `run-real.mjs`) or from a CLI behind an entry guard (`isMain`).
- **D, direct API.** Exported, and importable by any module. Not on the normal path.
- **T, test seam.** Exists only for the suites. A static test asserts that no production module imports it.
- **U, unguarded script.** Module-level statements run when the module is imported. No entry guard exists.

**Capability classes** (the privileges a future design must make explicit):
- **CAP-PROC** starts a process.
- **CAP-NET** makes a network request.
- **CAP-READ** reads external state: a repository, a checkout, git objects, the ledger, a freeze, or an artefact.
- **CAP-WRITE** writes evidence, a candidate, an artefact, or a temporary file.
- **CAP-LEDGER** appends to, consumes from, or removes from the consumption ledger or its lock.
- **CAP-SIGN** produces a signature, and **CAP-KEY** receives private key material.

## 16.2 Inventory: process, network, and external reads

| Function (file:line) | Side effects | Class | Caller evidence | Design disposition |
|---|---|---|---|---|
| `run(cmd, args, cwd)` (`real-local-checks.mjs:9`) | Executes any command, with the allowlisted environment (`execFileSync`) | CAP-PROC, CAP-READ | Internal to `localChecks` and `networkChecks` | **Not exported.** A fixed, named command set is internal to the collector. |
| `localChecks()` (`real-local-checks.mjs:18`) | Runs `git` (including `git status --ignored`), `git grep`, `ruby -v`, `bundle -v`, `bundle check`, `gem list --local`, and `rg --version` | CAP-PROC, CAP-READ | N: `executeLive` line 129. D: re-exported by `preflight-real-base.mjs:16`. | Keep on the collector's normal path, behind the collector capability. `bundle check` evaluates the checkout's Gemfile, which is repository-controlled Ruby (OI-10). |
| `networkChecks({ fetchDir })` (`real-local-checks.mjs:42`) | `gem fetch` from the package index (network), then `sha256sum` | CAP-NET, CAP-PROC, CAP-WRITE | No production caller. Its own comment says only an authorised preflight may call it. Nothing enforces that. | **Remove from the supported module.** The fetch belongs to a separate, separately authorised network step (§13.7). |
| `startStdioServer({ command, args, cwd, env, stderrPath })` (`real-stdio.mjs:9`) | Spawns a process with three pipes, opens a stderr file sink | CAP-PROC, CAP-WRITE | N: `startLiveServer` (`real-live.mjs:105`). T: `real-test-seam.mjs:29`. D: any command can be given. | Internal to the collector. It accepts no caller-chosen command in production. |
| `startLiveServer(token, { rawDir })` (`real-live.mjs:103`) | Spawns the pinned gem server | CAP-PROC, CAP-WRITE | N: `runClaimed` (`real-live.mjs:148`). D: importable. The gate is `isPinnedClaim(token)`, in-process state. | Retained inside the collector. The token gate stays, and the gate must also check a capability the importer cannot forge. |
| `preflightLocal({ evidenceDir })` (`preflight-real-base.mjs:36`) | Runs `localChecks`, creates the directory, writes `preflight-local-summary.json` with flag `wx` | CAP-PROC, CAP-READ, CAP-WRITE | N: only the `isMain` CLI (`preflight-real-base.mjs:43`). D: exported. | Capability-gated, and outside the scoring surface. |
| `localChecks` (re-export, `preflight-real-base.mjs:16`) | As above | As above | D | Remove the re-export. |
| HEAD `preflight({ evidenceDir })` (HEAD `preflight-real-base.mjs:106`) | Spawns `gem serve` (line 78), creates a stderr sink (line 79), writes `tier-probe-raw.json` (line 149) and `preflight-summary.json` (lines 158, 173), creates the directory (line 107) | CAP-PROC, CAP-WRITE | D at HEAD. This is the function that produced the H1 boot record. | **D10: remove** through a reviewed change. Its history is kept (§15). |
| HEAD `runReal({...})` (HEAD `run-real.mjs:103`) | Writes evidence and status (lines 67, 92, 107, 127, 149). The process start is delegated to a transport module, which F.7.2 did not re-verify at HEAD. | CAP-WRITE, CAP-PROC (delegated) | D at HEAD | **Removed in the working tree** (`run-real.mjs` exports nothing). Confirm at D10 review. |
| `rowsAt(repo, rev, token, scope)` (`real-lib.mjs:21`) | `git grep` over a repository with a 256 MB buffer | CAP-PROC, CAP-READ | N for scripts: `oracle-real.mjs:24`, `predict-real.mjs:20`. T: `real-fixtures.mjs:32`. | Scripts only. Not on any scoring surface. |
| `oracleRegenerationProblems({ root, checkout, base })` (`real-gate.mjs:192`) | Creates a temporary workspace, runs `node oracle-real.mjs` as a child process (`execFileSync`), reads the regenerated file, removes the workspace | CAP-PROC, CAP-READ, CAP-WRITE (temporary) | N: `authorizeLiveRun` line 227, which is called by `executeLive` line 126 | **Must not run inside the authorization check** (OI-11). Regeneration becomes an operator action with its own record. |

## 16.3 Inventory: ledger, lock, and consumption

| Function (file:line) | Side effects | Class | Caller evidence | Design disposition |
|---|---|---|---|---|
| `consumeAuthorization({ ledgerDir, runId, authorization, approvals, publicKeyPem, io, now })` (`real-ledger.mjs:258`) | Acquires and releases the lock, appends the claim with `fsync`, creates the ledger directory (line 262), renames the genesis file (line 150) | CAP-LEDGER, CAP-WRITE | N: `executeLive` line 133. D: importable with any `publicKeyPem`. | Production consumption takes the pinned key from the module, never from the caller (see 16.5, finding F-4). |
| `acquireLock`, `releaseLock`, `inspectLock` (`real-ledger-lock.mjs:69, 91, 101`) | Create the lock with flag `wx` (line 75); remove it (lines 46, 93) | CAP-LEDGER | N: `consumeAuthorization` lines 199 and 207 | Internal to the ledger. |
| `clearStaleLock({ lockPath, nonce, io })` (`real-ledger-lock.mjs:123`) | Removes the lock file (line 129), when the nonce matches | CAP-LEDGER | No production caller. The module comment (line 3) calls it "an operator action". Nothing enforces that. | **Operator-only capability** (OI-1, W31). The race is fixed before any use. |
| `defaultIo` (`real-ledger-lock.mjs:12`, re-exported at `real-ledger.mjs:29`) | Exposes the raw primitives: `unlinkSync`, `renameSync`, `writeSync`, `openSync`, `mkdirSync` | CAP-LEDGER, CAP-WRITE | D | **Not exported.** Injection for tests goes through a test-only seam. |
| `readLedger(ledgerDir, io)` (`real-ledger.mjs:109`) | Reads the ledger | CAP-READ | N, through `consumeAuthorization` | Pure read. Keep. |

## 16.4 Inventory: signing and approval

| Function (file:line) | Side effects | Class | Caller evidence | Design disposition |
|---|---|---|---|---|
| `signApproval({ privateKeyPem, stage, covered_digest, approved_by, approval_reference, run_id })` (`real-approval.mjs:81`) | Signs with key material passed in by the caller | CAP-SIGN, CAP-KEY | Called by `approveFreeze` (line 101). T: `real-fixtures.mjs`. | **Owner-only module, outside the collector and the verifier.** A production module never receives a private key as a parameter. |
| `approveFreeze(record, { privateKeyPem, ... })` (`real-approval.mjs:94`) | As above | CAP-SIGN, CAP-KEY | N: `sign-approval-real.mjs:38`, behind `isMain` (line 41). T: `real-fixtures.mjs:84`. | As above. |
| `planSignedTransition({ freeze, stage, runId, privateKeyPem, ... })` (`sign-approval-real.mjs:25`) | Signs in memory. It writes nothing. The CLI writes at lines 66–67, behind `isMain`. | CAP-SIGN, CAP-KEY | N: CLI | As above. |
| HEAD `signTransition` (HEAD `sign-approval-real.mjs:12`) | As `planSignedTransition` | CAP-SIGN, CAP-KEY | D at HEAD | Removed in the working tree. Confirm at D10 review. |

## 16.5 Inventory: scoring, freeze, and candidate

| Function (file:line) | Side effects | Class | Caller evidence | Design disposition |
|---|---|---|---|---|
| `scoreRawDir({ rawDir, freezePath })` (`run-score-real.mjs:15`) | Reads the raw directory and the freeze. Writes nothing. The CLI writes at lines 43–44, behind `isMain` (line 25). | CAP-READ | N: CLI. D: accepts any raw directory. | **Remove from the supported surface** (§14.6, W09). |
| HEAD `scoreRawDir({ rawDir, matrix, groundTruth, oracle, manifestPath, inputPaths })` (HEAD `run-score-real.mjs:43`) | As above, and it accepted caller-supplied ground truth, matrix, oracle, and input paths | CAP-READ | D at HEAD | Removed in the working tree. Confirm at D10 review. |
| `evaluateRawDir({ rawDir, root, freezeLoad, publicKeyPem })` (`real-score-core.mjs:103`) | Reads the raw directory (`loadRawDir`, line 106) and the artefacts. Accepts a caller-supplied freeze and key. | CAP-READ | D. T: `scoreWithTestAuthority`. | **Private to the verifier.** The caller supplies neither the freeze nor the key. |
| `loadRawDir(rawDir)` (`real-score-core.mjs:25`) | Reads any directory | CAP-READ | D | Private. |
| `loadScoringArtifacts(root)` (`real-score-core.mjs:44`) | Reads the covered artefacts | CAP-READ | D | Private. |
| `scoreRealRun`, `verdictOf`, `pairOutcome`, `candidateInvariants` (`score-real.mjs`) | None. They are pure functions of their arguments. | none | D | Internal to the verifier. A caller-supplied record set is not provenance. |
| `authorizeLiveRun({ freezePath, root, runId })` (`real-gate.mjs:215`) | Reads the freeze and the artefacts, then calls `oracleRegenerationProblems` (a child process and a temporary workspace, 16.2) | CAP-READ, CAP-PROC, CAP-WRITE | N: `executeLive` line 126 | **Pure read against recorded digests** (OI-11). |
| `freezeProblems`, `checkFreezeGate`, `coverageProblems`, `artifactPinProblems` (`real-gate.mjs:121, 151, 159`) | Reads the freeze and the artefacts. No process, no write. | CAP-READ | N, through `authorizeLiveRun` | Keep as reads. |
| `make-freeze-real.mjs` (module level, `make-freeze-real.mjs:23`) | **Overwrites `freeze-candidate-real.json` on import.** It has no entry guard. | CAP-WRITE, U | U | **Entry guard and a capability.** Importing it must write nothing (F-9). |
| `oracle-real.mjs` (module level) | Runs `git cat-file` (line 16) and `git ls-tree` (line 36), calls `rowsAt` (which runs `git grep`, line 63), and writes its output path (line 88), on import. It is also run as a child process by `oracleRegenerationProblems`. | CAP-PROC, CAP-READ, CAP-WRITE, U | U | Entry guard. The child-process use gets its own explicit mode. |
| `predict-real.mjs` (module level, line 76) | Writes on import | CAP-WRITE, U | U | Entry guard. |
| `make-call-matrix-real.mjs` (module level, line 69) | Writes on import | CAP-WRITE, U | U | Entry guard. |
| `rg-parity-real.mjs` (module level) | Runs `rg` (lines 53, 125, 146, 156), and writes its output path (line 187), on import | CAP-PROC, CAP-WRITE, U | U | Entry guard. |
| `extract-real-ground-truth.mjs` | Guarded by `isMain` (line 85). `deriveGroundTruth` is pure. | CAP-WRITE behind the guard | N: CLI | Keep, with the guard. |

## 16.6 Inventory: evidence writers and live entry

| Function (file:line) | Side effects | Class | Caller evidence | Design disposition |
|---|---|---|---|---|
| `runPlanOverTransport({ server, groundTruth, rawDir, status, ... })` (`real-execution.mjs:72`) | Writes one record per call (line 58), and `preflight-runtime-info.json` (line 84), into a caller-chosen directory. It takes a server object, and the caller owns the process. | CAP-WRITE | N: `runClaimed` line 149. T: `real-test-seam.mjs:31` | **Collector-only.** Records go only to a directory the collector created from a published claim. |
| `waitForBoot`, `runtimeStop`, `newRunStatus`, `stopWith` (`real-execution.mjs`) | Timers and status objects. No I/O. | none | N | Keep. |
| `executeLive(argv)` (`real-live.mjs:116`) | The whole live path: argument parsing, artefact verification, gate, local checks, claim consumption, directory creation, process start, evidence writing, and run status | CAP-PROC, CAP-LEDGER, CAP-WRITE, CAP-READ | N: `run-real.mjs:15`, behind `isMain` (line 13). **D: any importer can call it with `argv`.** | **Entry only through the CLI, with the collector capability.** It is not importable by the scoring surface (F-5). |
| `parseLiveArgs`, `validateLivePaths`, `loadVerifiedArtifacts` (`real-live.mjs:48, 70, 85`) | Pure argument parsing, a path existence check, and artefact reads | CAP-READ | N | Keep as reads. |
| `run-real.mjs` (working tree) | Exports nothing. Its guard calls `executeLive`. | CAP-PROC, CAP-LEDGER, CAP-WRITE behind the guard | N: CLI | Keep, with the capability. |
| `real-test-seam.mjs`: `runPlanWithTestTransport`, `scoreWithTestAuthority` | Spawns a supplied command (not the real server), writes `run-status.json` (line 34). Scores with a caller key. | CAP-PROC, CAP-WRITE, CAP-KEY | T | Test-only. A static test must prove that no production module imports it (I-series, §8). |
| `real-fixtures.mjs` | Test fixtures, including key generation in memory and `approveFreeze` (line 84) | CAP-SIGN, CAP-KEY (test keys) | T | Test-only. Test keys are never written (§8.2). |

## 16.7 Findings

**F-1. `run` is a general command executor, exported.** `real-local-checks.mjs:9` runs any command with the live environment. A direct importer can execute anything. Highest priority.

**F-2. `networkChecks` is network-capable and exported.** No production caller exists, and nothing prevents a direct call. "Not called by the live path" is therefore a statement about the normal path only, and it is not a control. The network step must be a separate capability.

**F-3. `clearStaleLock` removes a lock for any importer.** The "operator action" in the comment is a convention. The lock race (W31) is in the same function family.

**F-4. `consumeAuthorization` accepts a caller key.** A chain that verifies under any caller-supplied key is appended to the ledger, by `appendClaim` (line 203 under `claimInputProblems`). The token records `pinned: isPinnedKey(publicKeyPem)` (line 267), and only `startLiveServer` checks that flag. So the live gate holds, because an unpinned token cannot start the server. But the ledger accepts unpinned claims, and the claim record, as specified in the ledger header, carries no pinned field. Whether an unpinned claim can consume a `run_id` that an authorised run later needs is OI-9, and it must be checked against `appendClaim` before any claim of safety is made.

**F-5. `executeLive` is a library entry.** The CLI guard is in `run-real.mjs`. The function itself has none, so the whole live path is callable from any module. The authorization still has to verify, so the exposure is bounded by the authorization. It is still not a capability.

**F-6. The authorization check has side effects.** `authorizeLiveRun` spawns `node oracle-real.mjs` and creates and removes a temporary workspace (`real-gate.mjs:192–213`). A check that spawns a process is not a read-only check (OI-11).

**F-7. `localChecks` executes repository-controlled code.** `bundle check` evaluates the checkout's Gemfile as Ruby. The analysed repository is operator-controlled, so this runs code the operator can change during the preflight (OI-10).

**F-8. Signing functions accept private keys as parameters.** `signApproval` and `approveFreeze` take `privateKeyPem`. Any importer that holds a key can sign. The production path is the owner's CLI, and the design keeps signing out of the collector and the verifier.

**F-9. Five script modules run on import.** `make-freeze-real.mjs`, `oracle-real.mjs`, `predict-real.mjs`, `make-call-matrix-real.mjs`, and `rg-parity-real.mjs` have no entry guard. Importing `make-freeze-real.mjs` overwrites the candidate. This is the hazard the review named, and it is present in the working tree.

**F-10. Scoring entry points accept arbitrary directories.** `scoreRawDir` (working tree) takes any directory. `evaluateRawDir` takes a caller-supplied freeze and key. HEAD's `scoreRawDir` also took caller-supplied ground truth, matrix, oracle, and input paths.

**F-11. Evidence writers accept caller-chosen directories.** `runPlanOverTransport` writes records into any directory, given a server object. HEAD's `runReal` wrote evidence directly.

**F-12. HEAD exports an ungated server start.** HEAD `preflight` (`preflight-real-base.mjs:106`) spawns `gem serve`. It is exported at HEAD. It is removed in the working tree (D10), and the removal has not been committed.

**F-13. Test seams are separated by convention.** `real-test-seam.mjs` exports a spawn and a scoring path. The separation from production rests on a static test and on a header comment. F.7.2 requires that separation to be an export-list test (§8, I-series).

**F-14. `defaultIo` exposes raw write primitives.** Any importer can obtain `unlinkSync`, `renameSync`, and `writeSync` through it.

## 16.8 Required disposition

Three tiers replace the current flat export list.

1. **Supported surface.** `scoreTrusted`, `verifyAttestation` (verifier-side, no key material), and the collector entry, which is reachable only through the collector's CLI and its capability. Each of these is documented in §14.
2. **Internal.** Every function with CAP-PROC, CAP-NET, CAP-WRITE, CAP-LEDGER, CAP-SIGN, or CAP-KEY is not exported. The owning module is the only caller.
3. **Test-only.** Seams, fixtures, fake servers, and key generation. They are excluded from every production build, and a static test proves it.

The disposition is recorded as decision D30 in §09, and it is tested by the I-series in §08.

## 16.9 Normal-path reachability versus direct reachability

The distinction matters, because the review's concern is the second column. Four functions have no normal-path caller, yet they are directly callable and have side effects: `run`, `networkChecks`, `clearStaleLock`, and `defaultIo`. Their absence from the normal path is therefore not evidence of safety. A design that relies on "the live path does not call it" has not closed the issue. The control is removal from the export list, enforced by a test.
