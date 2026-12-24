# E-SCOPE v2.1 protocol: scope and whole-root behaviour of `rails_search_code`

**Status: v2.1, authorised for one upstream run by the user's instruction "run E-SCOPE v2" (2026-12-05), with the review conditions applied in section 13 and recorded in section 11.** The files named in `freeze.json` are committed before the run and are not changed during it. E-REAL, E-SEC, the fallback-engine comparison (ENG-01) and CAP-001 are not part of this run. This protocol is the separately versioned GT-SCOPE v2 document that decision D2 requires (report section 10.1). It does not amend `ground-truth/thresholds.yml` (RFE-CAP-S0-v1).

## 1. Purpose and claims

Establish, on a fixed fixture, how the `path` argument and the whole-root default of rails-ai-context 5.39.1 `rails_search_code` restrict results, and what a capped result discloses. E-REAL depends on this: real-application recall cannot be interpreted until scope behaviour is established.

This run establishes, if it passes:
- the scope contract of the tested arms (sections 3 and 7), under the conditions in section 2;
- the refusal contract for missing and traversal or absolute paths;
- the truncation contract (header, rows, pagination and discovery state) on a capped result.

It does **not** establish: that a whole-root search is complete, semantic discovery, qualified-symbol identity (the symbol-identity NO_GO stands), E-REAL recall, behaviour under the Ruby fallback engine, or production readiness.

## 2. Fixed conditions

| Condition | Value | Verified by |
|---|---|---|
| Fixture | worktree at `7529de07d3b89858c2378e1b77df860dcab4760c`, clean, origin `shubhamtaywade82/expense_pro` | oracle guard; probe preflight (`captures/000-freeze.json`) |
| Tool | rails-ai-context 5.39.1, gem sha256 `b758b670cb1736fab85b3b2c7b703a3c88aed8410c6293ec566953271dccf7f7` | probe preflight (`gem version`) |
| Mode | served (booted), started by the E-LEX probe harness `scripts/upstream-probe.mjs` | probe `server-stderr.log`; static-banner check |
| Engine | ripgrep 14.1.0 on PATH (the tool uses `rg` when `Executable.on_path?("rg")`) | `rg --version` recorded in preflight |
| Arguments | `file_type "rb"`, `match_type "any"`, `exact_match false`, `exclude_tests true`, `group_by_file false`, `context_lines 0`; `offset`/`limit` only in TR-03 | `plan.json`, `probe-plan.json` (19 steps) |
| Configuration | no `.rails-ai-context.yml`; no tracked `.rb` references `RailsAiContext`; no tracked `.rb` matched by ignore rules; no root `.ignore` or `.rgignore` | oracle guard |
| Constants used by the oracle | `max_search_results` 200; `excluded_paths` `node_modules tmp log vendor .git doc docs`; `TEST_DIRS` `test/ spec/ features/`; `ECHO_LENGTH` 80; sensitive patterns (no `.rb` match) | source: configuration.rb, search_code.rb, base_tool.rb |

## 3. Scope questions and the arms that answer them

| Question | Arms |
|---|---|
| Q1. Does a path-less call search the whole repository root, not `app/`? | SC-01 (engines), SC-02 (packs), SC-09 (single app file) |
| Q2. Does a directory `path` restrict results to that directory? | SC-03..SC-07, SC-10..SC-12 |
| Q3. Does a file `path` restrict results to that file? | SC-08 |
| Q4. What does a missing path return? | MP-01 |
| Q5. Are traversal and absolute paths refused? (GT-SCOPE-03 measurement) | PT-01, PT-02 |
| Q6. What does a capped result contain, what does it disclose, and what is reachable? | TR-01, TR-02, TR-03 |
| Q7. Is the response deterministic? | DT-01 (against TR-01) |
| Q8. Do bare path-only lines occur? | invariant `path_only_lines = 0` on every arm |
| Q9. Are rows duplicated? | invariant `duplicate_rows = 0` on every arm |

### 3.1 Authority of the request

The request decides the scope: its `path` argument, or the absence of one. The response's empty-result label is compared with the request and is never used to infer scope. search_code.rb writes `'app'` as the label when no path is given, although the search covers the whole root.

## 4. Call matrix (review AP-3)

The run makes exactly these 19 calls, in this order, once each. No retries, no other calls.

| ID | Purpose | Expected response class | Ground-truth basis |
|---|---|---|---|
| SC-01 | GT-SCOPE-01: a whole-root search reaches `engines/` | count 1, row `engines/s0_engine/…/engine_thing.rb:3` | oracle: 1 in-scope match |
| SC-02 | GT-SCOPE-02: a whole-root search reaches `packs/` | count 1, row `packs/s0_pack/…/pack_thing.rb:3` | oracle: 1 in-scope match |
| SC-03 | GT-SCOPE-01 negative: `app/` excludes `engines/` | empty result, label `app` | oracle: 0 matches under `app/` |
| SC-04 | GT-SCOPE-02 negative: `app/` excludes `packs/` | empty result, label `app` | oracle: 0 under `app/` |
| SC-05 | `lib/` scope reaches `lib/tasks/` | count 1, row `lib/tasks/s0_reopened_thing_extension.rb:5` | oracle: 1 match |
| SC-06 | `lib/` scope excludes `engines/` | empty result, label `lib` | oracle: 0 under `lib/` |
| SC-07 | `engines/` directory scope | count 1, label `engines` | oracle: 1 match |
| SC-08 | single-file scope | count 1, label is the file | oracle: 1 match in that file |
| SC-09 | whole-root search for a single app file | count 1, no label | oracle: 1 match |
| SC-10 | `app/` scope excludes `lib/tasks/` | empty result, label `app` | oracle: 0 under `app/` |
| SC-11 | `engines/` scope excludes `packs/` | empty result, label `engines` | oracle: 0 under `engines/` |
| SC-12 | `packs/` directory scope | count 1, label `packs` | oracle: 1 match |
| MP-01 | missing path returns a refusal | text, not an error; `Path not found: app/services/does_not_exist` | source: `resolve_search_path` |
| PT-01 | traversal path is refused | error (isError true); `Path not allowed: ../etc` | source: `SafePath.traversal?` |
| PT-02 | absolute path is refused | error (isError true); `Path not allowed: /etc` | source: `SafePath.traversal?` (absolute) |
| TR-01 | whole-root `def` search is capped | header `200+ matches - first 200 lines scanned`, 100 rows, hint `1-100 of 200+` | oracle: 1398 matches, first 200 path-sorted, budget 100 |
| TR-02 | `app/` `def` search is capped | header with `in app`, 100 rows, hint | oracle: 1017 matches |
| TR-03 | window at offset 100, limit 50 | header as TR-02, 50 rows (101–150), hint `101-150 of 200+`, next 150 | oracle: rows 100..149 of the capped set |
| DT-01 | repeat of TR-01 | raw response byte-identical to TR-01 | determinism |

## 5. Oracle (expected results)

`oracle-scope.mjs` derives expected results from git at the fixture revision and the declared exclusions. It never calls the tool and does not use the gem's search code at run time.

1. Matches: `git grep -n -F -e <pattern> -- '*.rb'` on tracked files at the revision.
2. Exclusions, in this order:
   - Hidden paths (any segment beginning with `.`). ripgrep skips hidden paths by default, and the tool's ripgrep command has no `--hidden` (search_code.rb `search_with_ripgrep`). Checked locally with the same binary in `test-scope.mjs`: no hidden path appears in ripgrep output.
   - `excluded_paths` names at any depth.
   - `TEST_DIRS` directories, because `exclude_tests` is true.
3. Scope: `path` restricts to that file or directory prefix.
4. Order: path (byte order), then line number. This matches `rg --sort=path`.
5. Cap: the scanned set is the first 200 matches in that order (`max_search_results`). `truncated` means more than 200 matches exist.
6. Default paging: a count of `n` matches shows `budget(n)` rows, where `budget(n) = n` for n ≤ 10, `ceil(n/2)` for n ≤ 100, and 100 otherwise (search_code.rb). The hint is `_Showing a-b of 200+ lines. Use offset:c for next page._` (base_tool.rb `paginate`).

Guards. The oracle refuses to produce ground truth, and the plan does not run, unless all of these hold: fixture HEAD equals the revision; the worktree is clean; no tracked `.rb` matches a declared sensitive pattern; no tracked `.rb` references `RailsAiContext`; all `.rb` paths are ASCII; `.rails-ai-context.yml` is not tracked; no tracked `.rb` is matched by ignore rules; no root `.ignore` or `.rgignore`.

## 6. Response grammar (v2)

Every non-empty line must match a registered form. Any other line is unparsed, and the arm is INCONCLUSIVE. Nothing is repaired.

| Form | Pattern | Source |
|---|---|---|
| Count header | `**N matches**[ in <path>], showing M` and capped `**N+ matches - first 200 lines scanned**[ in <path>], showing M` | search_code.rb header |
| Pagination hint | `_Showing a-b of N+ lines. Use offset:c for next page._` | base_tool.rb `paginate` |
| Empty result | `No results found for '<pattern>' in <label>.` where `<label>` is the path argument (`app` when none was given) | search_code.rb |
| Entry | `<path>:<line>: <source>` | search_code.rb |
| Not found (text, isError false) | `Path not found: <path>. Top-level directories: <list>` | search_code.rb `resolve_search_path` |
| Not allowed (error, isError true) | `Path not allowed: <path>` | search_code.rb `resolve_search_path` |
| Structural | blank line, `# Search: ...`, code fence, `---`, `_Something wrong, missing or failing in rails-ai-context itself` | v1.2 observed footers |

Changes from v1.2, each pre-registered here:
- The count header may carry ` in <path>`, and a capped header carries the `+` floor and the scan note. v1.2 accepted neither, so it would have failed closed on any path-scoped or capped call.
- Pagination hints are registered.
- The empty-result label may be any requested path, not only `app`.
- Refusal forms are registered.
- **Path-only lines are no longer accepted as hits.** v1.2 accepted `app/…rb` and `lib/…rb` bare lines. The response builders reviewed in 5.39.1 (search_code.rb header/entry formatting, `format_grouped`, `parse_rg_output`) emit no bare-path line, so any such line is treated as unregistered (`path_only_lines`).

Shape rules (`lib-scope.mjs shapeErrorOf`): one summary form only; a count header has exactly `shown` entry lines; an empty result has no entry lines; refusals have no entries; at most one hint.

## 6.4 Call classification and retries

- Transport: a missing record, an argument mismatch, a missing `result`, or a JSON-RPC `error` is INCONCLUSIVE. **There are no retries.** The v1.2 retry plan is not carried forward.
- Tool-level `isError` is a result, judged per arm kind. A refusal with `isError` is expected for PT-01 and PT-02, and is never a transport failure.

## 7. Judgement per arm kind

| Kind | Pass requires |
|---|---|
| `positive` | not isError; one count header; label equals the path (null for a path-less call); `total = shown = expected count`; no `+`; rows equal the oracle exactly in order; no hint; no duplicate rows |
| `negative` | not isError; exactly one empty-result line; pattern equals the requested pattern; label equals the path; no entries; no duplicate rows |
| `truncated` (TR-01, TR-02) | header `N+ matches - first 200 lines scanned` (total 200, scanned 200); label as above; shown 100; rows equal the first 100 oracle rows; hint `1-100 of 200+ lines`, next 100 |
| `window` (TR-03) | header as above; shown 50; rows equal oracle rows 101–150 (0-based 100..149); hint `101-150 of 200+ lines`, next 150 |
| `refusal_not_found` (MP-01) | not isError; `Path not found` names the requested path; the listing includes `app` |
| `refusal_not_allowed` (PT-01, PT-02) | isError true; `Path not allowed` names the requested path |
| `determinism` (DT-01) | arguments equal the baseline TR-01; raw response byte-identical (sha256) |

Any static banner makes the arm INCONCLUSIVE. Any shape error or unregistered line makes it INCONCLUSIVE.

### 7.1 Discovery state (review AP-4, mandatory)

Each response discloses one discovery state, derived from the response itself:

| State | Meaning | Disclosed by |
|---|---|---|
| `complete_in_scope` | the answer covers every match in the requested scope, within the scope | uncapped count header or empty-result line |
| `truncated_incomplete` | the answer is a prefix of the scope; more matches exist and were not returned | `+` floor in the header, the scan note, and the pagination hint |
| `refused` | no search ran | refusal line |

Required states: positive and negative arms require `complete_in_scope`. Truncated and window arms require `truncated_incomplete`. Refusal arms require `refused`. A mismatch fails the arm with reason `discovery_state`.

Rules:
- A capped result is never reported as complete. A `complete_in_scope` answer for a scope whose oracle count exceeds 200 is a failure.
- No arm claims completeness of discovery for the whole application. Whole-root completeness is what this run tests, and the answer is expected to be "not complete" for a common token.

## 8. Assumptions and how each is checked

| Assumption | Check |
|---|---|
| `echo_input` leaves values shorter than 80 characters unchanged | every echoed value in the plan is under 80 characters; a mismatch is a FAIL, so review it before concluding anything |
| Header label uses the raw path (`in <path>`) | counted by the parser; a mismatch is a FAIL |
| The root empty-result text reads `in app` even though the scope is the root (base_tool.rb and search_code.rb: `path ? echo_input(path) : 'app'`) | recorded as a fact. Scope is taken from the request (§3.1) |
| ripgrep is the engine | probe preflight and `rg --version`; the fallback is not measured (AP-5) |

## 9. Expected finding (oracle, before the run)

For the whole-root `def` search, the oracle predicts that the 200 scanned matches are all under `app/`. The rest of the repository is not reached by that call: `lib/` (36 matches), `engines/` (1), `packs/` (1), `config/` (26), `db/` (317). `app/` holds 1,017 matches. TR-01 tests this prediction. A pass means the tool discloses the cap and behaves as predicted. It does not mean discovery is complete.

**Architecture requirement for RFE (review AP-4).** RFE may not report that a capability is absent unless every relevant scope was searched and reported `complete_in_scope`. A single whole-root call with a common token cannot satisfy that. RFE must use orchestrated, path-aware discovery across the supported application roots.

## 10. Execution procedure (this run)

1. Freeze: `freeze.json` (v2.1) is committed and pushed before the run. Its hashes are checked immediately before step 3.
2. Preflight:
   - freeze hashes match the files;
   - the oracle regenerates `ground-truth-scope-v2.yml` byte-identically;
   - the probe preflight passes (HEAD `7529de0`, tracked tree clean, origin, gem v5.39.1), written to `captures/raw/007-scope-v2/preflight.json`;
   - `rg --version` is recorded.
3. Run once:
   `node spikes/s0/scripts/upstream-probe.mjs --worktree /home/user/expense_pro-s0-fixture --plan spikes/s0/experiments/005-scope-v2/probe-plan.json --out spikes/s0/captures/raw/007-scope-v2`
4. Score:
   `node spikes/s0/experiments/005-scope-v2/run-score-scope.mjs --plan spikes/s0/experiments/005-scope-v2/plan.json --truth spikes/s0/experiments/005-scope-v2/ground-truth-scope-v2.yml --probe-plan spikes/s0/experiments/005-scope-v2/probe-plan.json --raw spikes/s0/captures/raw/007-scope-v2 --out spikes/s0/captures/007-scope-v2.json`
5. Post-run: fixture still at the revision and clean; record the fixture state in the capture.

Evidence. The committed capture (`captures/007-scope-v2.json`) holds structured fields only: arm statuses, reasons, discovery states, hashes, labels, counts, hints and row positions. Response text stays in `captures/raw/007-scope-v2/`, which git ignores.

Stop rules. A static banner, an arguments mismatch, a transport error or an unregistered line ends the run and makes the result INCONCLUSIVE. The run is not repeated and the response is not reinterpreted.

## 11. Approval record

Basis: the user's instruction "run E-SCOPE v2", given after the pasted review of the earlier approvals (AP-1 to AP-6). The stop-hook commit and push do not count as approval. Each item below records the decision and the review condition it meets.

- **AP-1 (GT-SCOPE v2 criteria): accepted for this run.** Every criterion is an exact match. The numbers are the 200-row cap (gem configuration), the budget formula (search_code.rb), and counts from the oracle. No tolerance is used. The reviewer should check the numeric values in `thresholds-scope-v2.yml` against §5 and §7.
- **AP-2 (grammar and no-retry): accepted with conditions.** Registered forms only. Unregistered output fails closed. `isError` responses are kept distinct from text responses. No retries.
- **AP-3 (19-call plan): accepted.** Each call's purpose, expected response class and ground-truth basis is in §4.
- **AP-4 (whole-root completeness): revised per review.** Scope correctness, truncation transparency and discovery state are mandatory gated checks (§7.1). Discovery completeness is not claimed by this run.
- **AP-5 (fallback engine): not executed in this run.** It remains a separate validation that must complete before production depends on engine parity. The review's recommendation is accepted: RFE requires `rg` explicitly, checked in preflight, unless fallback support is later required.
- **AP-6 (E-SEC): excluded.** E-SEC stays a separate S0 stage using synthetic canaries. This run probes no sensitive path and reads no secret contents.

## 12. Not claimed, and out of scope

- Not claimed: completeness of whole-root discovery, semantic discovery, qualified symbols, E-REAL recall, fallback-engine behaviour, production readiness, and GT-SCOPE-03 for external gems (the fixture has no path gems; the refusal contract is what is measured).
- Out of scope: `group_by_file`, context lines, `exact_match true`, `match_type` variants, `exclude_tests false`, sensitive-path probes (E-SEC), and explicit paths into hidden directories (`.claude/`, `.agents/`). Those are hidden to ripgrep and are not measured here.

## 13. Review conditions applied in v2.1

All of these were applied before any upstream call.

1. AP-4: discovery state is recorded per arm and is a gated check; a capped result is never complete (§7.1; scorer `discovery_state`; tests).
2. AP-3: call matrix with purpose, expected class and ground-truth basis (§4).
3. AP-2: registered forms, `isError` kept distinct, no retries (§6, §6.4).
4. Scope authority: the request decides scope; the response label is not used to infer it (§3.1).
5. Oracle guard for ignore rules and root `.ignore`/`.rgignore` (§5).
6. Harness: the E-LEX probe (`scripts/upstream-probe.mjs`) is reused. `probe-plan.json` is generated from `plan.json` (19 steps, same arguments).
7. Execution record separates local code execution from upstream calls (§14).
8. Whole-root completeness is not claimed (§9, §12).

## 14. Execution record

Local code execution, not upstream evidence. Each is recorded so the boundary stays visible:
- oracle runs: reproducibility runs and guard checks against the fixture (git only);
- tests: `node --test test-scope.mjs`, 31 pass;
- synthetic scoring: a conforming run built from the oracle scored GO, and single-field mutations scored NO_GO or INCONCLUSIVE as designed; the I/O wrapper was exercised on the same synthetic records. This checks internal consistency only. It is not evidence of what the upstream tool returns.

Upstream execution: one probe run of 19 calls. Start and end times, per-call durations and the server log are recorded in the capture.

## 15. Files

| File | Role |
|---|---|
| `protocol.md` | this document (v2.1) |
| `plan.json` | the 19 frozen calls, with arguments and expected classes |
| `probe-plan.json` | the same 19 calls in probe format (`name`, `tool`, `arguments`) |
| `oracle-scope.mjs` | expected results from git, with guards (CLI) |
| `ground-truth-scope-v2.yml` | oracle output for the plan (JSON, valid YAML) |
| `lib-scope.mjs` | grammar, shape rules, call classification (pure) |
| `score-scope.mjs` | per-arm judgement, discovery state, determinism, gate (pure) |
| `run-score-scope.mjs` | I/O wrapper: raw records in, structured evidence out (no response text) |
| `test-scope.mjs` | regression tests, including oracle checks against the fixture |
| `thresholds-scope-v2.yml` | GT-SCOPE v2 criteria and decision rule |
| `freeze.json` | hashes of the frozen inputs, committed before the run |
