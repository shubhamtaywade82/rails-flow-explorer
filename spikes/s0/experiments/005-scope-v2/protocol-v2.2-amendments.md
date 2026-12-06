# E-SCOPE v2.2: corrective amendments to protocol v2.1

**Status: prepared, not frozen, no upstream call made under v2.2.** The run needs an explicit approval after `freeze-v2.2.json` is committed. `protocol.md` (v2.1) is frozen at `9d26e13` and is not edited. Sections not named here keep their v2.1 text: the call plan (`plan.json`, 19 calls), the oracle and ground truth, the response grammar, the discovery states, and the per-arm judgement in `score-scope.mjs`.

## 1. Why v2.2

Run 1 (`007-scope-v2`) ended INCONCLUSIVE. The application did not boot in that server process (`Bundler::GemNotFound` for 136 gems; the app pins Ruby 3.4.9 and ran under 3.3.6). The static tier answered every call. The v2.1 preflight checked only the gem version, so it did not catch the failure. The run also showed two defects in the frozen design: DT-01 passed on two static responses, and the runner did not stop after the first static response. Run 1 is kept as recorded (`captures/007-scope-v2.json`, `run-1-record.md`). Its 19 responses are not rescored and are not reinterpreted.

## 2. Runtime environment (replaces the environment rows of v2.1 section 2)

| Component | Required value | Verified by |
|---|---|---|
| Fixture | worktree at `7529de07d3b89858c2378e1b77df860dcab4760c`, tracked tree clean; origin `shubhamtaywade82/expense_pro` | preflight |
| Ruby | 3.4.9 (`.ruby-version`), `/opt/rbenv/versions/3.4.9/bin` first on PATH | `ruby -v` |
| Bundler | 2.6.9 (`Gemfile.lock` `BUNDLED WITH`) | `bundle -v` |
| Bundle | complete fixture bundle at `BUNDLE_PATH=/opt/bundles/expense_pro-7529de0`, outside the fixture; `BUNDLE_FROZEN=true`; `Gemfile` and `Gemfile.lock` unmodified | `bundle check` in the fixture |
| Gem | rails-ai-context 5.39.1 under Ruby 3.4.9; `.gem` sha256 `b758b670cb1736fab85b3b2c7b703a3c88aed8410c6293ec566953271dccf7f7` | `gem fetch`, `sha256sum` |
| Boot wait | `RAILS_AI_CONTEXT_BOOT_TIMEOUT=120`. The gem's stdio server waits 20 s by default (`boot_manager.rb` `STDIO_TIMEOUT`), then falls back to the static tier. The value is the same in preflight and in the run | environment in `serverEnv()` |
| Engine | ripgrep 14.1.0 on PATH, inherited by the server | `rg --version` |

Every environment value is recorded in `freeze-v2.2.json`. The preflight and the run use the same `serverEnv()` and the same bundle path.

## 3. Preflight (new). Any failure means zero search calls

3.1 **Local checks** (no server started): fixture HEAD equals the revision; tracked tree clean; no tracked `.rb` contains `[STATIC]` or `App boot failed` (so a source line cannot be mistaken for the tier); Ruby, Bundler, bundle check, gem version and gem sha256 as in section 2.

3.2 **Boot checks** (the server is started in the same environment): the line `MCP server started` appears within 150 s, and no stderr line before it matches `App boot failed`, `static tier active` or `Serving static analysis`.

3.3 **Tier probe.** One non-search call: `rails_runtime_info` with `detail: summary, section: connections`. The tier is **served** only if the response has a result and contains neither `[UNAVAILABLE: static tier]` nor `[STATIC]` (`base_tool.rb` `static_tier_refusal`, `static_tier_note`). A missing result is `unknown`, never served. This call is a preflight call and is not one of the 19 planned calls. It is recorded as `preflight-runtime-info.json`.

Failure rule. A failed local check or boot check makes zero upstream calls. The tier probe is made only after the boot checks pass. The runner writes `run-status-v22.json` with stop `preflight_failed` and the names of the failed checks.

## 4. Execution-level stop (replaces the stop rules of v2.1 section 10)

- One server process serves the preflight and all planned calls.
- After each planned call, the runner checks the response and the stderr lines received since the previous call:
  - a static banner in the response stops the run (`runtime_mode_failure`);
  - a static-tier stderr line stops the run (`runtime_mode_failure`);
  - a transport or JSON-RPC error stops the run (`transport_error`).
- The planned calls after the stop are not made. The calls already made are recorded and scored. The run result is INCONCLUSIVE with the stop reason, whatever the arm verdicts.
- Failure classes:
  - preflight failure: zero search calls;
  - runtime mode failure: remaining calls stop at once; static responses are never scored as evidence;
  - scoring failure: the affected arm is INCONCLUSIVE with its reason; the run result comes from the gate.

## 5. DT-01 is mode-aware (replaces the determinism row of v2.1 section 7)

DT-01 passes only if all of these hold:
1. the baseline (TR-01) and the repeat (DT-01) are both transport-ok;
2. both carry no static banner, so both are served-tier responses;
3. both use identical arguments;
4. the raw texts are byte-identical (sha256).

Otherwise:
- any static response, on either side, gives INCONCLUSIVE, with `baseline_static` and/or `repeat_static`;
- a missing record, a transport error or different arguments give INCONCLUSIVE;
- two served responses that differ give FAIL (`raw_response_differs`).

DT-01 never passes on static responses. Both responses come from the same server process, so they share the runtime environment by construction. No normalisation is applied; the bytes are compared as received.

Regression tests (`test-scope-v22.mjs`): static baseline + static repeat; served baseline + static repeat; static baseline + served repeat; two served identical responses (PASS); two served different responses (FAIL); differing arguments and a missing repeat (INCONCLUSIVE). The tier-probe rule has its own tests.

## 6. Gate

Unchanged from v2.1 (`score-scope.mjs gate`), with one precedence rule: a runner stop (`preflight_failed`, `runtime_mode_failure` or `transport_error`) makes the run INCONCLUSIVE with that stop reason, whatever the arm verdicts.

## 7. What v2.2 does not change

- `plan.json`, `probe-plan.json` (the same 19 calls and arguments), the oracle and `ground-truth-scope-v2.yml`, the grammar, the discovery states, and the arm judgement in `score-scope.mjs` (v2.1, frozen and unedited).
- The thresholds file. Its DT-01 rule is superseded by section 5 here.
- Scope: E-SCOPE only. Excluded: E-REAL, E-SEC, the fallback-engine comparison (AP-5), and CAP-001.

## 8. Execution boundary

1. Commit this amendment set, the new code, the tests and `freeze-v2.2.json` before any upstream call.
2. Run the local tests and the preflight without any search call.
3. Obtain explicit approval for the single fresh run, stating the freeze commit.
4. Execute once. No retries and no argument changes. Preserve all raw records.
5. Score with `run-score-scope-v22.mjs` and commit the structured evidence and the run record.

## 9. Known limits

- `rails_runtime_info` with `section: connections` reads the database connection pool. PostgreSQL was unavailable in the S0 environment. A database error does not change the tier classification, because the tier is read from the banner and the refusal marker only.
- A served tier shows that the app booted. It does not show that the upstream answers match the fixture's runtime; the oracle still decides that.
