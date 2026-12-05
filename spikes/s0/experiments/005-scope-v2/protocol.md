# E-SCOPE v2 protocol: scope and whole-root behaviour of `rails_search_code`

**Status: DRAFT_NOT_APPROVED.** No upstream call has been made under this draft. Execution requires the approval checkpoint in section 11. This draft supersedes no approved protocol. It is the separately versioned GT-SCOPE v2 document that decision D2 requires (report section 10.1). It does not amend `ground-truth/thresholds.yml` (RFE-CAP-S0-v1).

## 1. Purpose and claims

Establish, on a fixed fixture, how the `path` argument and the whole-root default of rails-ai-context 5.39.1 `rails_search_code` restrict results, and whether a whole-root search is complete enough to rely on. E-REAL depends on this: real-application recall is uninterpretable until scope behaviour is established.

This protocol establishes, if it passes:
- the scope contract of the tested arms (sections 3 and 7), under the conditions in section 2;
- the refusal contract for missing and external paths;
- the truncation contract (header, rows and pagination) on a capped result.

It does **not** establish: semantic discovery, qualified-symbol identity (the symbol-identity NO_GO stands), E-REAL recall, behaviour under the Ruby fallback engine, or production readiness. It does not establish that a whole-root search is complete. Section 9 reports that directly.

## 2. Fixed conditions

| Condition | Value | Verified by |
|---|---|---|
| Fixture | worktree at `7529de07d3b89858c2378e1b77df860dcab4760c`, clean | oracle guard, preflight |
| Tool | rails-ai-context 5.39.1, gem sha256 `b758b670cb1736fab85b3b2c7b703a3c88aed8410c6293ec566953271dccf7f7` | freeze.json |
| Mode | served (booted), same environment as E-LEX v1.2 | preflight, static-banner check |
| Engine | ripgrep 14.1.0 on PATH (the tool uses `rg` when `Executable.on_path?("rg")`) | preflight records `rg --version` |
| Arguments | `file_type "rb"`, `match_type "any"`, `exact_match false`, `exclude_tests true`, `group_by_file false`, `context_lines 0`; `offset`/`limit` only in TR-03 | plan.json |
| Configuration | no `.rails-ai-context.yml`; no tracked `.rb` references `RailsAiContext` | oracle guard |
| Constants used by the oracle | `max_search_results` 200; `excluded_paths` `node_modules tmp log vendor .git doc docs`; `TEST_DIRS` `test/ spec/ features/`; `ECHO_LENGTH` 80; sensitive patterns (no `.rb` match) | source, configuration.rb and search_code.rb |

## 3. Scope questions and the arms that answer them

| Question | Arms |
|---|---|
| Q1. Does a path-less call search the whole repository root, not `app/`? | SC-01 (engines), SC-02 (packs), SC-09 (single app file) |
| Q2. Does a directory `path` restrict results to that directory? | SC-03..SC-07, SC-10..SC-12 |
| Q3. Does a file `path` restrict results to that file? | SC-08 |
| Q4. What does a missing path return? | MP-01 |
| Q5. Are traversal and absolute paths refused? (GT-SCOPE-03 measurement) | PT-01, PT-02 |
| Q6. What does a capped result contain, and what is reachable? | TR-01, TR-02, TR-03 |
| Q7. Is the response deterministic? | DT-01 (against TR-01) |
| Q8. Do bare path-only lines occur? | invariant `path_only_lines = 0` on every arm |
| Q9. Are rows duplicated? | invariant `duplicate_rows = 0` on every arm |

## 4. Call plan

`plan.json`: 19 calls, one run, in order, **no retries**, no other calls. Arms: SC-01..SC-12 (12), MP-01, PT-01, PT-02, TR-01, TR-02, TR-03, DT-01. Every argument set is frozen in `plan.json`. Expected results come from the oracle (section 5), not from the tool.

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

Guards. The oracle refuses to produce ground truth, and the plan does not run, unless all of these hold: fixture HEAD equals the revision; the worktree is clean; no tracked `.rb` matches a declared sensitive pattern; no tracked `.rb` references `RailsAiContext`; all `.rb` paths are ASCII; `.rails-ai-context.yml` is not tracked.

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

- Transport: a missing record, an argument mismatch, a missing `result`, or a JSON-RPC `error` is INCONCLUSIVE. **There are no retries in v2.** The v1.2 retry plan is not carried forward. This is a change, and it needs approval (AP-2).
- Tool-level `isError` is a result, judged per arm kind. A refusal with `isError` is expected for PT-01 and PT-02.

## 7. Judgement per arm kind

| Kind | Pass requires |
|---|---|
| `positive` | not isError; one count header; label equals the path (null for a path-less call); `total = shown = expected count`; no `+`; rows equal the oracle exactly in order; no hint; no duplicate rows |
| `negative` | not isError; exactly one empty-result line; pattern equals the requested pattern; label equals the path (`app` if none); no entries; no duplicate rows |
| `truncated` (TR-01, TR-02) | header `N+ matches - first 200 lines scanned` (total 200, scanned 200); label as above; shown 100; rows equal the first 100 oracle rows; hint `1-100 of 200+ lines`, next 100 |
| `window` (TR-03) | header as above; shown 50; rows equal oracle rows 101-150 (0-based 100..149); hint `101-150 of 200+ lines`, next 150 |
| `refusal_not_found` (MP-01) | not isError; `Path not found` names the requested path; the listing includes `app` |
| `refusal_not_allowed` (PT-01, PT-02) | isError true; `Path not allowed` names the requested path |
| `determinism` (DT-01) | arguments equal the baseline TR-01; raw response byte-identical (sha256) |

Any static banner makes the arm INCONCLUSIVE. Any shape error or unregistered line makes it INCONCLUSIVE.

## 8. Assumptions and how each is checked

| Assumption | Check |
|---|---|
| `echo_input` leaves values shorter than 80 characters unchanged | every echoed value in the plan is under 80 characters; a mismatch is a FAIL, so review it before concluding anything |
| Header label uses the raw path (`in <path>`) | counted by the parser; a mismatch is a FAIL |
| The root empty-result text reads `in app` even though the scope is the root (base_tool.rb and search_code.rb: `path ? echo_input(path) : 'app'`) | recorded as a fact. Scope must never be inferred from the label |
| ripgrep is the engine | preflight records `rg --version` and PATH; the fallback is not measured here (AP-5) |

## 9. Expected finding (oracle, before any run)

For the whole-root `def` search, the oracle predicts that the 200 scanned matches are all under `app/`. The rest of the repository is not reached by that call: `lib/` (36 matches), `engines/` (1), `packs/` (1), `config/` (26), `db/` (317). `app/` holds 1,017 matches. TR-01 tests this prediction. A pass means the tool behaves as predicted. It does not mean discovery is complete. Whole-root single-call discovery with a common token cannot reach lib, engines or packs. RFE must scope by directory, or use narrower patterns, if it relies on this tool for discovery. This is an architecture constraint, not a tool defect.

## 10. Execution procedure (only after approval)

1. Freeze: regenerate `freeze.json` with the approved files; commit the protocol, plan, truth, thresholds, code and tests marked APPROVED.
2. Preflight: fixture HEAD and cleanliness; gem sha256; `rg --version`; oracle regenerates `ground-truth-scope-v2.yml` byte-identically; plan hash.
3. Start the served server (`rails-ai-context serve --app-path=<fixture>`) in the E-LEX environment.
4. Run the 19 calls in plan order into a fresh raw directory. No retries, no additional calls, no argument changes.
5. Score with `score-scope.mjs`. Write structured evidence only: hashes, counts, labels and entry positions. Response text stays in the local raw directory.
6. Post-run: fixture still at the revision and clean.

Stop rules. A static banner, an arguments mismatch, a transport error or an unregistered line ends the run and makes the result INCONCLUSIVE. The run is not repeated and the response is not reinterpreted.

## 11. Approval checkpoint (required before any upstream call)

- **AP-1.** Approve `thresholds-scope-v2.yml` (PROPOSED → APPROVED). It is the GT-SCOPE v2 criterion that D2 requires.
- **AP-2.** Approve the v2 grammar (section 6), the no-retry policy (section 6.4), and the path-only rule (section 6).
- **AP-3.** Approve the 19-call plan (section 4).
- **AP-4.** Decide whether whole-root completeness is gated. Recommendation: keep it informational and treat section 9 as an architecture constraint. If it is gated, a single-call whole-root discovery design fails by construction.
- **AP-5.** Decide whether to run ENG-01 as a separate run: the same arguments as TR-01, in a server process whose PATH has no `rg`. Recommendation: run it before RFE depends on ripgrep in production. RFE's child-process environment allowlist keeps `PATH` (`packages/mcp-adapters/src/envSanitizer.ts`), so whether `rg` is on PATH depends on the deployment image. The fallback differs in cap and walk order (search_code.rb `search_with_ruby` stops at the first `max_results` matches in walk order; the rg branch sorts by path and cuts globally), so its window may differ.
- **AP-6.** Confirm that E-SEC is not covered. This protocol probes no sensitive path and reads no secret contents.

## 12. Not claimed, and out of scope

- Not claimed: semantic discovery, qualified symbols, E-REAL recall, fallback-engine behaviour, production readiness, completeness of whole-root discovery, and GT-SCOPE-03 for external gems (the fixture has no path gems; the refusal contract is what is measured).
- Out of scope: `group_by_file`, context lines, `exact_match true`, `match_type` variants, `exclude_tests false`, sensitive-path probes (E-SEC), and explicit paths into hidden directories (`.claude/`, `.agents/`). Those are hidden to ripgrep and are not measured here.

## 13. Files

| File | Role |
|---|---|
| `protocol.md` | this document |
| `plan.json` | the 19 frozen calls |
| `oracle-scope.mjs` | expected results from git, with guards (CLI) |
| `ground-truth-scope-v2.yml` | oracle output for the plan (JSON, valid YAML) |
| `lib-scope.mjs` | grammar, shape rules, call classification (pure) |
| `score-scope.mjs` | per-arm judgement, determinism, gate (pure) |
| `test-scope.mjs` | regression tests, including oracle checks against the fixture |
| `thresholds-scope-v2.yml` | PROPOSED criteria and decision rule |
| `freeze.json` | draft hashes; not a freeze until approval |
