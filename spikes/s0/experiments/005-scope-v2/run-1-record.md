# E-SCOPE v2.1, run 1 (`007-scope-v2`): INCONCLUSIVE

**Outcome.** INCONCLUSIVE. The stop rule `static_banner` fired at SC-01. 18 of the 19 arms returned the static-tier banner. The result is not a pass or a fail for any scope criterion.

**Run.** One probe run (`scripts/upstream-probe.mjs`) of the 19 calls in `probe-plan.json`, 2026-12-05 16:42:53Z to 16:42:55Z. No retries. All 19 calls completed without transport error. The three refusal calls (PT-01, PT-02, and MP-01 as text) returned as registered. The raw responses are in `spikes/s0/captures/raw/007-scope-v2/` (git-ignored). The structured evidence is in `spikes/s0/captures/007-scope-v2.json`.

**Cause.** The protocol requires served (booted) mode in the same environment as E-LEX v1.2. This run was not in that mode. The server log says:

- `App boot failed: Bundler::GemNotFound: Could not find 136 gems (first few: rails-8.1.3.1, …) in locally installed gems`
- `This app pins Ruby 3.4.9 (.ruby-version); this process runs 3.3.6`

The S0 report records that the fixture bundle was installed into an isolated path in an earlier session. That path is absent from this container. `rails-8.1.3.1` is not installed under any rbenv version (3.1.6, 3.2.6, 3.3.6). The probe preflight checks the gem version, but not the application bundle, so it did not catch the missing bundle. The E-LEX v1.2 log has no boot failure. Its environment existed at the time.

**What the static tier returned (structural observation, not evidence).** For SC-01, SC-03 and TR-01 the rows match the oracle exactly: SC-01 returns `engines/…/engine_thing.rb:3`, SC-03 returns an empty result labelled `app`, and TR-01 returns a `200+` capped header with 100 rows and the expected hint. Those matches are not scored as passes. The protocol makes any static banner INCONCLUSIVE.

**Known gaps in the frozen scorer and harness, found during this run.** None of them changed the verdict:

1. **DT-01 reports `pass` although its baseline is static.** `scoreDeterminism` compares raw bytes and checks only that the baseline call succeeded. It does not check the served-mode condition. A valid determinism verdict needs a served baseline.
2. **The probe preflight does not check served mode.** It checks HEAD, origin, a clean tree and the gem version. It does not check the application bundle, or that the server log has no `App boot failed` line before the first call.

**Not repeated.** The protocol allows one run. A rerun is a new run and needs new approval. Required before any rerun:

- (a) Recreate the isolated bundle for fixture `7529de0` under Ruby 3.3.6, or choose another documented environment. Record every deviation. The earlier S0 deviations were Bundler 4.0.18 with `BUNDLE_VERSION=system`, and a frozen lockfile.
- (b) Add a served-mode preflight to the probe that fails before any call if the server log contains `App boot failed`. This changes the harness, so it needs approval.
- (c) Fix the determinism gap in the scorer. The fix belongs in a protocol v2.2 with a new freeze, because the scorer is frozen.
- (d) Issue a new freeze and a new run record. The protocol text itself is not edited.

**Decision for the user.** Approve a rerun under v2.2 once (a) to (c) are complete, or stop here and record run 1 as the outcome.
