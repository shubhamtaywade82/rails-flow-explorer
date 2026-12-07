# Acceptance report: RFE, Agentic SDLC Kit, Agentic Mods

Status as of 2026-12-07. Each item is PASS, FAIL, BLOCKED or NOT RUN. A PASS names the evidence. Nothing here is a claim that a feature works in an interactive Claude Code session unless that is stated.

## Reproduction environment

- Operating system: Linux 6.18.44-fc-v1252 (sandbox).
- RFE: `main` at `e7597a5` (PR #12 merge). The installed bundle in the containment section was built from this commit.
- Node 24.22.3 for RFE and `rfe-mcp` (`/opt/node24/bin`). Node 22.23.5 for the Claude Code CLI.
- pnpm 12.21.0, the version CI pins. Run through `npx pnpm@12.21.0`.
- Agentic SDLC Kit 1.15.0 from npm (`@agentic-sdlc-kit/cli@1.15.0`), installed into a new prefix.
- Claude Code CLI 2.1.337.
- rails-ai-context 5.39.1.
- Fixtures: the containment fixture at `/home/user/rfe-acceptance/containment/repo`; the Rails fixture copy at `/home/user/rfe-acceptance/e2e/fix-check`; the ExpensePro copy at `7529de0` (`/home/user/rfe-acceptance/expense_pro`). The ExpensePro copy has an untracked `.ai-kit/` from sandbox setup, which is not part of the repository.

## Versions and changes

| Component | Artifact or branch | State |
| --- | --- | --- |
| `@agentic-sdlc-kit/*` (six packages) | 1.15.0, tag `v1.15.0` on `b8f9ddc` (Kit PR #178, release run `47749207143`) | PASS: all six show 1.15.0 as `latest` on the registry, each with a provenance attestation |
| `@agentic-sdlc-kit/*` 1.14.0 | Kit PR #175, release commit `84eb8bc` | Superseded by 1.15.0 |
| Kit `kit code` | Kit PR #174, merged as `db7c62f` | PASS |
| Kit setup and doctor fixes | Kit PR #176, merged as `ca0b87a` | PASS: released in 1.15.0 |
| Kit release PR (second) | Kit PR #179, also titled `chore: release 1.15.0`, merged as `164b034` | Merged |
| Mods RFE Explorer live search | Mods PR #20, merged as `fa7d4e9` | PASS |
| Mods kit version check | Mods PR #21, merged as `fecdf13` | PASS |
| `rfe-mcp` package | RFE PR #10, merged as `fa7848c` | PASS for packaging. npm publication BLOCKED (no credential; license `UNLICENSED`) |
| Documentation | RFE PR #11, merged as `46755d5` | PASS |
| Containment fix | RFE PR #12, merged as `e7597a5` | PASS: see the containment section |
| RFE spike | RFE PR #4, head `fbde1e7` | Open. Not merged, by design: it is an S0 spike |

## Kit 1.14.0

| Check | Result |
| --- | --- |
| Release preflight for v1.14.0 | PASS: all six packages versioned 1.14.0 and absent from npm before publish |
| `pnpm run verify` on the release commit | PASS: contracts 370, claude-code-adapter 23, testing 34, core 903 passed and 1 skipped, mod-sdk 22, model-router 40, run-observer 20, sdlc-guard 96, secret-guard 161, cli 631 passed and 3 skipped |
| Tarball contents and bin entry | PASS: `dist` and `src` only; `bin.kit` is `./dist/index.js` |
| Install of the published CLI in a clean prefix | PASS: `@agentic-sdlc-kit/cli@1.14.0` installs; `kit --version` prints `1.14.0`; `kit code` is in the help |
| `kit rails setup` after `kit init` in a clean Rails project | FAIL on 1.14.0: setup refuses the `codeIntelligence` section that `kit init` writes (`failOpen: true`). Fixed in PR #176 and released in 1.15.0 (verified below) |

## Kit 1.15.0 from npm

| Check | Result |
| --- | --- |
| Release run `47749207143` on `main` at `b8f9ddc` | PASS: `release-please`, `publish / verify`, `publish / release-assets` and `publish / publish` all succeeded |
| Registry: the six packages | PASS: `claude-code-adapter`, `cli`, `contracts`, `core`, `mod-sdk` and `testing` are at 1.15.0 as `latest`, each with a provenance attestation |
| Clean-prefix install: `npm install -g --prefer-online --prefix <new dir> @agentic-sdlc-kit/cli@1.15.0` | PASS: `kit --version` prints `1.15.0` |
| `kit rails setup` in the Rails fixture `e2e/fix-check` | PASS: exit 0. Keeps the existing `codeIntelligence` settings (`failOpen: true`, `requireFreshRevision: true`) |
| `kit rails doctor` in `e2e/fix-check`, with the pre-fix `rfe-mcp` | PASS: exit 0, all six checks `[ok]` (rails, project, registry, grants, executable, rfe_health) |
| `kit rails doctor` in `e2e/fix-check`, with the fixed `rfe-mcp` | PASS: exit 0, all six checks `[ok]`. Executable is `rfe-install-fixed/bin/rfe-mcp` |

## Installed fixed bundle (containment fix)

Built from `main` at `e7597a5` with `scripts/install-mcp.sh`, using pnpm 12.21.0, into `/home/user/rfe-acceptance/rfe-install-fixed`. Nothing was published.

| Check | Result |
| --- | --- |
| Build and install | PASS: the install script completes. Preflight `[ok]` for node v24.22.3, rails-ai-context 5.39.1 and the cache. The deployed bundle contains the resolved-path check and the `config/database.yml` pattern |
| Containment probe on the installed bundle | PASS: 12 of 12 blocked, escaping or traversal requests are refused. Those cases cover `.env`, `config/master.key`, `config/database.yml`, in-repo links to each, absolute and relative escapes, traversal and an absolute path. The 2 controls return content. No secret sentinel appears in any response. Probe output: `containment/probe-installed-fixed.txt` |
| `kit rails doctor` with the fixed binary | PASS: see the Kit 1.15.0 section |

The installed `rfe-mcp` from the earlier tarball predates the containment fix. It returns secret file contents through in-repo links, and it must not be used until a release is built from `main` at or after `e7597a5`.

## End to end: published Kit and packed `rfe-mcp`

Run in a fresh copy of the external Rails fixture, with the Kit CLI from npm and `rfe-mcp` from its local tarball. The tarball is the pre-fix build. `rfe-mcp` is not on npm yet.

| Check | Result |
| --- | --- |
| `kit rails doctor`: rails, project, registry, executable, rfe_health | PASS: all five checks ok, with `rails-ai-context v5.39.1` (superseded by the six-check run above) |
| `kit code health` | PASS |
| `kit code search --args '{"query":"ApplicationController"}'` | PASS: provenance-stamped result with revision, dirty flag and stale flag |
| Analysis mode | Static only. The fixture's gems are not installed, so rails-ai-context could not boot the app. The result says so |

## Correctness

| Check | Result |
| --- | --- |
| Class-name lookup against grep ground truth, ExpensePro at `7529de0` | PASS for 70 of 70 unambiguous class definitions (models and controllers). Two names defined in two files each were skipped as ambiguous. One negative control returned no matches. Static analysis only |
| Direct callers, provider output before verification, against adjudicated constant references, ten ExpensePro models (development set) | MEASURED: 15 true positives, 101 false positives, 30 missed. That is 12.9% precision and 33.3% recall. Reproduced exactly by the provider-only scoring of the harness. See "Caller precision" below |
| Direct callers, confirmed by source, development set (in-sample) | 45 of 45 adjudicated references confirmed, 0 false positives. The design was chosen while looking at this set, so this is not evidence of generalization |
| Direct callers, confirmed by source, six held-out models, adjudicated before the scan | 7 of 7 adjudicated references confirmed, 0 false positives. Provider-only output on the same models: 4 true positives, 27 false positives, 3 missed (12.9% precision, 57.1% recall) |
| The earlier 43 / 23 / 11 figure (about 65% precision and 80% recall) | Not reproducible as stated. Its 43 true positives and 11 misses are reproduced exactly when the expected set is restricted to Ruby files under `app/`. Its 23 false positives could not be re-derived from the saved data. It is superseded by the rows above |
| Paths, and impact after a source change, on a clean clone of ExpensePro at `7529de0` | PASS. Adding a caller raised the verified count from 38 to 39, and the new file was listed as newly confirmed. Removing it restored 38. Changing an existing reference dropped its file from the confirmed set (37). Restoring it returned 38. The revision changed to `+dirty` on each edit and back to clean. A direct path from `job:DhanSyncJob` to `model:User` was found. See "Change impact check" below |
| Agent change, test first, through the kit (Claude Code headless) | PASS, on the Rails fixture and on ExpensePro. On the fixture the agent reported the impact of `model:Widget` and implemented a validation test-first. On ExpensePro it reported the impact of `model:Expense`, added the scope `Expense.above` test-first, and the full suite passed: 122 runs, 0 failures. See "Agent acceptance" below |
| Runtime-capable analysis | NOT RUN: ExpensePro's 136 gems are not installed, so the app never boots |
| Storyline S0–S10 | NOT RUN: not started. The specification is not in the repository |

## Caller precision

**Truth.** A Ruby file is a caller of a model when it references the model's constant in code. The relation is one of `code` (application code), `test` (under `test/` or `spec/`), `migration` (under `db/migrate/`), or `association_class_name` (`class_name: "Model"` in an association macro). Strings, comments, same-named constants in another namespace (such as `Brokers::BaseAdapter::Trade` or `DhanHQ::Models::Trade`), and the model's own definition file do not count. Accessor-only dependencies, such as `budget.id` on an object obtained through an association, are outside this truth. They are reported as `unverified`, and their precision and recall are not measured.

**Method.** The development set is ten ExpensePro models: Budget, Category, Trade, Investment, Income, Loan, Notification, User, SettlementCase and TaxDocument. The held-out set is six models: Expense, DebtAccount, SettlementOffer, Employment, EmiPayment and TaxDeduction. Each truth entry was adjudicated by reading every lexical hit line. The held-out truth was written before any scanner run on those models. Scoring is per file.

**Results.**

| Set | Models | TP | FP | FN | Precision | Recall |
| --- | --- | --- | --- | --- | --- | --- |
| Provider output before verification (development) | 10 | 15 | 101 | 30 | 12.9% | 33.3% |
| Confirmed callers (development, in-sample) | 10 | 45 | 0 | 0 | 100% | 100% |
| Provider output before verification (held-out) | 6 | 4 | 27 | 3 | 12.9% | 57.1% |
| Confirmed callers (held-out) | 6 | 7 | 0 | 0 | 100% | 100% |

**Changed-file impact.** `rfe_get_changed_impact`, run with each model's definition file as the change, is verified the same way. It returns the same callers as impact mode on both sets: development 45 of 45 confirmed with no false positives (in-sample), held-out 7 of 7 with no false positives. Changed symbols and changed files are never listed as callers of the change. Callers reported for several changed symbols are merged, keeping the strongest verdict. A change with no Ruby constant among its symbols reports verification `skipped`, not an empty confirmed list. One Ruby scan serves all changed symbols.

By relation, confirmed callers: development `test` 30 of 30, `code` 13 of 13, `migration` 1 of 1, `association_class_name` 1 of 1. Held-out `code` 4 of 4, `test` 3 of 3.

**What changed.** Non-Ruby matches (documentation, frontend files, README) are no longer callers. They are listed as `textualReferences`: 71 on the development set and 24 on the held-out set. A provider caller that the source does not confirm is `unverified`, so it is labelled a possible caller. A Ruby file that the source confirms but the provider did not report is added as a `confirmed` caller. On the development set this recovered 30 test references that the provider never returned. Resolution uses lexical scope: a nested constant shadows the top-level one, a `::Name` reference is top-level, and a reference through an external namespace is not a match.

**Limitations.**
- Accessor-only dependencies are `unverified`, which labels them as possible callers. Their precision and recall are not measured.
- Dynamic dispatch (`send`, `constantize`, computed class names) is not resolved.
- Concerns, callbacks and mixin consumers are not evaluated by this benchmark. Their graph-level behaviour is unchanged.
- Transitive callers are not verified against source. They come from the provider graph.
- The kit does not yet distinguish `confirmed` from `unverified` callers. The new `verification` and `textualReferences` fields are additive.
- Verification runs `ruby` with Prism at analysis time. Without it, the status is `unavailable` and every provider caller is `unverified`.
- Scoring is per file. The held-out set is small (six models, seven truth entries).

**Reproduce.** Build with `pnpm --filter rfe-mcp build`. Then run `node packages/mcp-server/scripts/callers-benchmark.mjs --bundle <rfe-mcp.mjs> --repo <rails root> --cases <truth.json> --json <out.json>`. The ExpensePro truth files are in the acceptance workspace (`callers-bench/truth-expensepro-dev.json` and `truth-expensepro-heldout.json`). They are not committed, because they list the private application's files. The environment is Node 24.22.3, Ruby 3.3.6 with Prism 2.1.0, and the ExpensePro copy at `7529de0`, where 285 Ruby files are scanned. The scan takes 150–200 ms per impact call. A warm impact call takes about 170–190 ms. A cold call is dominated by graph construction, at about 2.8–3.1 s.

## Performance

Measured with the published Kit CLI and the packed `rfe-mcp`, against the external fixture. Warm calls are 20 per command, after one cold call.

| Command | Cold | Warm p50 | Warm p95 |
| --- | --- | --- | --- |
| `kit --version` (no provider call) | not measured | 316 ms | 416 ms |
| `kit code health` | 579 ms | 703 ms | 835 ms |
| `kit code search` | 1077 ms | 850 ms | 960 ms |

Process starts: one `rfe-mcp` process per MCP session. The kit starts a fresh session for each call, so one kit call is one process start for `rfe-mcp` plus the kit's own process. Memory, measured with the built bundle over five runs against the ExpensePro copy at `7529de0` (handshake, `rfe_list_repositories`, `rfe_health`, one `rfe_get_source`): RSS 83.7–84.9 MiB after the handshake, 83.9–85.0 MiB after the calls, peak (VmHWM) 83.9–85.0 MiB, ready in 197–365 ms. Memory does not grow across the calls measured.

The Mods pane runs `kit --version` and then `kit code search` for each `/rfe search`. That is roughly 1.2 s per search at these numbers, before any analysis cost.

## `rfe-mcp` package

| Check | Result |
| --- | --- |
| Frozen-lockfile install with pnpm 12.21.0 | PASS |
| `pnpm build`, `lint`, `typecheck`, `test` | PASS. mcp-server tests: 20 passed and 5 skipped |
| Smoke test on the built bundle | PASS: 12 tools, including `rfe_health` and `rfe_get_capabilities` |
| `pnpm pack` and tarball contents | PASS: `package.json`, `README.md`, `dist/rfe-mcp.mjs`, executable bit set; no secrets or local paths found |
| Install of the tarball into a clean prefix; `rfe-mcp --check` | PASS for the pre-fix build: node, rails-ai-context 5.39.1, repository, cache all ok |
| Smoke test against the installed bundle | PASS for the pre-fix build |
| npm publication | BLOCKED: no npm credential is available in the sandbox. The registry returns 404 for `rfe-mcp` |

The license is `UNLICENSED`. The owner must choose one before any public release.

## Mods pane

| Check | Result |
| --- | --- |
| Core tests | PASS: 132 passing |
| Pane command tests (`claude plugin test`) | PASS: 13 of 13, including an older kit that makes no search call, and a missing kit |
| `claude plugin validate` | PASS, with the existing author and icon warnings |
| `pnpm check:offline` | PASS |
| Strict TypeScript typecheck | BLOCKED: `pnpm types:sync` needs engine declarations (`claude-code.d.ts`) that only a live Claude Code session provides. None exist in this sandbox, so the typecheck exits with "engine declarations missing" |
| Headless `/rfe search ApplicationController` through the plugin (`claude -p --plugin-dir mods/rfe-explorer`, Claude Code 2.1.337, Kit 1.15.0, `rfe-mcp` on `PATH` under Node 24) | PASS for the command path: the plugin printed `RFE search "ApplicationController": 1 match at 6885a2c+dirty.c3b64ae0, uncommitted changes.` In this process Claude Code did not load the plugin's hooks module (a rollout flag), so the hooks bundle is not exercised by this run. One run |
| Interactive session check (pane rendering in the TUI) | NOT RUN |

## Change impact check

Run with the caller-precision bundle (`packages/mcp-server/dist/rfe-mcp.mjs`, built from `feat/caller-precision` at `26fdd69`) against a clean clone of the ExpensePro copy, which is on `7529de0`. The script edits only the clone. The step-by-step results are in the table above.

- Baseline: 38 confirmed callers and 1 unverified for `model:User`.
- Added `app/services/change_probe_service.rb` with `User.first`: 39 confirmed, and the new file is the only change.
- Removed that file: back to 38.
- Changed `app/jobs/dhan_sync_job.rb` from `User.find(` to `UserLookup.find(`: `dhan_sync_job.rb` leaves the confirmed set, which is 37.
- Restored it: back to 38.
- Path from `job:DhanSyncJob` to `model:User`: one edge.

Not covered: stale-cache detection beyond the revision and dirty-hash change, and a change to a file that the graph has not yet built.

## Agent acceptance

The agent was Claude Code, run headless (`claude -p`) through the kit's MCP server with `kit_code_impact` allowed. The kit build was `feat/rfe-confirmed-callers` at `7a2ab78` (Kit PR #184), and the RFE build is the one above. Target: a small Rails 8 API fixture, `fixtures/fixture-rails-api` from the kit, with rspec. Ruby 3.3.6. The fixture is not ExpensePro: the ExpensePro suite needs Ruby 3.4.9, which is not installed here.

- Step 1: the agent called `kit_code_impact` on `model:Widget`. It reported one confirmed caller (the spec), no unverified ones, and quoted the tool's limitations.
- Step 2: it added a failing example for a 41-character name. `bundle exec rspec` reported 1 failure. The check was repeated against the original model: 1 failure.
- Step 3: it changed the validation to `length: { maximum: 40 }`. `bundle exec rspec` reported 3 examples, 0 failures, and the check was repeated independently: 3 examples, 0 failures.
- Only `app/models/widget.rb` and `spec/models/widget_spec.rb` changed.

### ExpensePro, the target project

The same kit setup ran on a clean clone of ExpensePro at `7529de0`, with Ruby 3.4.9 (its pinned version, from rbenv) and PostgreSQL 16. The clone's gems are installed with Bundler. The baseline suite passed: 121 runs, 308 assertions, 0 failures.

- Task: add the scope `Expense.above(amount)`, test-first. The agent was limited to `app/models/expense.rb` and a new `test/models/expense_test.rb`.
- Step 1: `kit_code_impact` on `model:Expense` reported `SettlementPaymentService` (`app/services/settlement_payment_service.rb:89`) and its test (`test/services/settlement_payment_service_test.rb:65`) as confirmed, and `Ai::Tools::CoreHandler` as unverified. The adjudicated truth for `Expense` has the first two. The third is an accessor-only use, which the scan correctly does not confirm.
- Step 2: the new test failed on the original model with `NoMethodError`. The agent's test checks the boundary: 100 is excluded.
- Step 3: one line in `app/models/expense.rb`, `scope :above, ->(amount) { where("amount > ?", amount) }`. The test passed: 5 assertions.
- The full suite, checked independently: 122 runs, 313 assertions, 0 failures.

Sandbox setting: the suite runs with `PARALLEL_WORKERS=1`. Parallel workers need per-worker databases, and the sandbox's PostgreSQL template uses the `SQL_ASCII` encoding, which those databases cannot be created from. This is a sandbox setting, not a change to ExpensePro.

Not covered: the interactive Claude Code pane, and runtime-capable analysis of ExpensePro's application boot.

## Security review (code reading and probes, not a penetration test)

- The pane starts two processes, `kit --version` and `kit code search`, from the project directory. Arguments are arrays, not shell strings. The query is one JSON value.
- The pane sends no secrets. The registry entry for `rails-flow-explorer` allows only Ruby, gem, mise, asdf and RFE database and timeout variables. The kit's broker allowlist was reviewed by reading the code: a child process receives the SDK's default environment plus only the names the server allowlists, stderr is discarded, and a project cannot widen a server's allowlist. No defect was found. The review's residual trust model is recorded in PR #14's `docs/security.md`.
- Repository containment gaps found in this review, SSH keys, `.netrc` and `.pgpass`, are fixed in PR #14. Hard links and a directory swap during a read remain known limits, recorded in PR #14's `docs/security.md`.
- The pane displays only fields it has parsed strictly. Any output in an unknown shape is refused as a failure.
- The pane does not read repository files, so there is no source-path surface yet. Source navigation is not implemented.
- The pane resolves `kit` through `PATH`. A hostile `kit` earlier on `PATH` would run with the user's permissions. That is the same trust as any command the user runs.
- rfe-mcp's read containment was tested with a fixture that has in-repo and escaping links. The first run found a defect: a link inside the root that pointed at `config/master.key` or `.env` returned the file contents, because the blocked-pattern check saw only the requested path. The fix checks the resolved path as well, and it also blocks `config/database.yml`. It is merged as PR #12 (`e7597a5`). On the pre-fix bundle the four link cases returned secret content; on the fixed bundle, see the installed-bundle section. Unit tests are in `packages/core-services/test/source-reader.test.ts`.
- The pattern list is a denylist. It does not cover every secret-bearing file.

## Reproducing the Mods and Kit checks

- The Kit clean-prefix install: `npm install -g --prefer-online --prefix <new dir> @agentic-sdlc-kit/cli@1.15.0`, then `kit --version`.
- The Rails checks need the registry entry and `rfe-mcp` on `PATH`: `XDG_CONFIG_HOME=<dir with agentic-sdlc-kit/mcp/servers.json>` and `PATH` including the `rfe-mcp` bin directory and Node 24 first. Without them, `kit rails doctor` reports `executable` as failed, and `kit code search` reports `start_failed` or `unknown_server`.

## Not done

- Storyline S0–S10. Its specification is not in the repository, and it has not been started.
- Caller precision beyond constant references: accessor-only dependencies, dynamic dispatch, concerns and callbacks are not measured. The kit does not yet use the verification fields (see Caller precision).
- Runtime-capable analysis (see Correctness).
- The interactive Claude Code session check, and the strict Mods typecheck.
- Publication of `rfe-mcp` (needs a credential and a license decision).
- Deleting the remote branch `fix/source-symlink-containment`. Its merged PR is #12, and the sandbox git proxy returned HTTP 403 on the deletion.
- Documentation deliverables beyond the guides in `docs/` (installation, testing, CI, troubleshooting). Implementation status and architecture are not written for this release.
