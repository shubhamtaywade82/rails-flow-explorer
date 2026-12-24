# E-SCOPE v2.2, run 2 (`007-scope-v2-run2`): GO under the stated contract

## Approval sequence (stated plainly)

- The v2.2 preparation was committed (`64d7161`). The freeze was committed (`50b89ef`) with `approved_for_upstream_run: false`.
- The preflight passed with zero search calls. I asked for explicit approval of the single run through the question dialog, naming freeze `50b89ef`. The answer was "Approve the single run".
- The run was executed once under that answer, at 2026-12-05 17:00:11Z to 17:00:22Z.
- A review message arrived during the same turn, after the run. It asked for the preflight and the checks below to be completed before authorising the run. The run had already been executed, so the review must treat it as executed. The run is not rescored or changed. If the review does not accept it, record it as executed and not valid for S0 closure.

## Run

- Runner: `run-scope-v22.mjs` at the frozen commit. One server process. Preflight, then the 19 planned calls in order, no retries, stop on the first static response, static stderr line or transport error.
- Result: all 19 calls made, no stop. Preflight passed. Stop: none.
- Boot: 1205 ms (run). The earlier preflight-only boot was 2208 ms, and the post-run preflight was 1207 ms. None of the boots hit the 20 s fallback, because `RAILS_AI_CONTEXT_BOOT_TIMEOUT=120`.
- Scoring: `run-score-scope-v22.mjs`, output `captures/007-scope-v2-run2.json`. Result **GO**. All 19 arms pass. Invariants: static banner 0, unparsed 0, path-only 0, duplicate rows 0, transport errors 0, discovery-state mismatch 0, determinism not served 0.
- Raw responses stay in `captures/raw/007-scope-v2-run2/` (git-ignored).

## Independent checks on the raw records (local, no upstream call)

- All 19 search records are free of the static banner and of `[UNAVAILABLE: static tier]`.
- SC-01 entries equal the oracle. TR-01 rows equal the oracle's first 100 path-sorted matches. TR-03 rows equal oracle rows 101–150.
- DT-01 raw text is byte-identical to TR-01.
- The TR-01 window contains only `app/` rows, which matches the prediction in protocol v2.1 section 9.
- The server stderr for the run contains no static-tier line.
- The freeze hashes for all 16 frozen inputs still match the files.

## Preflight checks requested in the review

1. **Bundle is usable.** `bundle check` passes. Boot succeeds with the isolated bundle. Gemfile and Gemfile.lock are byte-identical to HEAD. All 148 locked specs are installed. Four lock entries carry platform suffixes (`nokogiri`, `pg`, `thruster`, `bcrypt_pbkdf`). The installed versions equal the locked base versions, so there is no version mismatch. The database dependency did not cause a boot failure.
2. **Runtime probe, both conditions, no search calls.**
   - Served: `rails_runtime_info` returns `served`, with live runtime data. Boot 1202 ms, no static lines.
   - Static fallback (control, bundle path that does not exist): the probe returns `[UNAVAILABLE: static tier]`, classified `static`. The stderr shows 3 static lines, so the runner's boot check would stop before any search.
   - Missing tool: a JSON-RPC "Tool not found" error. It has no result, so it classifies `unknown`, which is not served.
   - Not tested: timeout (see defect 1 below).
3. **Runner failure semantics.** Preflight failure gives zero search calls: tested by the static control. Static tier stops immediately: the code path is tested by unit tests and the control. The probe unavailable stops before search: yes. Search response with a static banner stops the rest: unit-tested, not exercised upstream in this run, which had no static response. Transport error records and does not retry: unit-tested, not exercised. The evidence wrapper cannot turn a partial run into a normal result: a runner stop forces INCONCLUSIVE, and a missing record also gives INCONCLUSIVE.

## Defects found (not corrected in this run; fix in v2.2.1 with a new freeze and approval)

1. **A timeout on the tier probe is not caught.** `main()` awaits the probe with no try/catch. A rejected promise jumps to `finally`, which writes `stop: null` and exits 1. No search call is made on that path, so it fails closed in effect, but the status file misreports it. The fix is to catch the probe failure and record `preflight_failed` with the timeout as the reason.
2. **`tierOfRuntimeInfo` classifies an error text without a static marker as served.** A missing tool here returns a JSON-RPC error, which is safe. An error flagged `isError: true`, with text and no marker, would be called served. The fix is to require a result, `isError` not true, and the expected `# Runtime Info` heading before calling it served.
3. **The wrapper trusts `stop: null`.** A partial run that ends without a runner stop would still yield INCONCLUSIVE through missing records. The guard should be explicit: `calls_made` must equal `calls_planned` before a GO is allowed.

## Limits of the GO

- It establishes the scope, refusal and truncation contracts for these 19 calls, on fixture `7529de0`, under the declared runtime, as observed in served mode.
- It does not establish whole-root completeness. The TR-01 window contains only `app/` rows, which is the predicted limit.
- It does not establish semantic discovery, qualified symbols, the Ruby fallback engine, or production readiness.
- E-REAL remains blocked.

## Acceptance (recorded after the review)

Accepted as valid experimental evidence under the tested conditions. Defects found after the run do not invalidate it: the probe timeout path did not activate, the error-classification defect did not occur, and the call-count guard did not affect this complete 19-call run. Those defects are corrected in v2.2.1 (`freeze-v2.2.1.json`), which was validated locally with no upstream run. The claim is narrow: see `S0-validation-report.md` section 11A. This record and the evidence capture are not modified.
