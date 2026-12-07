# Acceptance report: RFE, Agentic SDLC Kit, Agentic Mods

Status as of 2026-12-07. Each item is PASS, FAIL, BLOCKED or NOT RUN. A PASS names the evidence. Nothing here is a claim that a feature works in an interactive Claude Code session unless that is stated.

## Versions and changes

| Component | Artifact or branch | State |
| --- | --- | --- |
| `@agentic-sdlc-kit/*` (six packages) | 1.14.0, published from the release commit `84eb8bc` (Kit PR #175) | PASS: all six show 1.14.0 as `latest` on the registry |
| Kit `kit code` | Kit PR #174, merged as `db7c62f` | PASS |
| Kit setup and doctor fixes | Kit PR #176, head `22c54bc` | Checks green. Merge BLOCKED: merge attempt denied by the permission system. Not in 1.14.0 |
| Mods RFE Explorer live search | Mods PR #20, merged as `fa7d4e9` | PASS (merged) |
| Mods kit version check | Mods PR #21, head `32d879b` | Checks green. Merge BLOCKED: not attempted after the earlier denials; awaiting approval |
| `rfe-mcp` package | RFE PR #10, head `2d2f3ce` | Checks green. Merge BLOCKED: merge attempt denied by the permission system |
| RFE spike | RFE PR #4, head `fbde1e7` | Open. Not merged, by design: it is an S0 spike |

## Kit 1.14.0

| Check | Result |
| --- | --- |
| Release preflight for v1.14.0 | PASS: all six packages versioned 1.14.0 and absent from npm before publish |
| `pnpm run verify` on the release commit | PASS: contracts 370, claude-code-adapter 23, testing 34, core 903 passed and 1 skipped, mod-sdk 22, model-router 40, run-observer 20, sdlc-guard 96, secret-guard 161, cli 631 passed and 3 skipped |
| Tarball contents and bin entry | PASS: `dist` and `src` only; `bin.kit` is `./dist/index.js` |
| Install of the published CLI in a clean prefix | PASS: `@agentic-sdlc-kit/cli@1.14.0` installs; `kit --version` prints `1.14.0`; `kit code` is in the help |
| `kit rails setup` after `kit init` in a clean Rails project | FAIL on 1.14.0: setup refuses the `codeIntelligence` section that `kit init` writes (`failOpen: true`). The fix is in PR #176 and is not released |

## End to end: published Kit and packed `rfe-mcp`

Run in a fresh copy of the external Rails fixture, with the Kit CLI from npm and `rfe-mcp` from its local tarball. `rfe-mcp` is not on npm yet.

| Check | Result |
| --- | --- |
| `kit rails doctor`: rails, project, registry, executable, rfe_health | PASS: all five checks ok, with `rails-ai-context v5.39.1` |
| `kit code health` | PASS |
| `kit code search --args '{"query":"ApplicationController"}'` | PASS: provenance-stamped result with revision, dirty flag and stale flag |
| Analysis mode | Static only. The fixture's gems are not installed, so rails-ai-context could not boot the app. The result says so |

## Correctness

| Check | Result |
| --- | --- |
| Class-name lookup against grep ground truth, ExpensePro at `7529de0` | PASS for 70 of 70 unambiguous class definitions (models and controllers). Two names defined in two files each were skipped as ambiguous. One negative control returned no matches. Static analysis only |
| Direct callers (`kit code impact`) against a grep of Ruby references, ten ExpensePro models | MEASURED, not PASS. Across Budget, Category, Trade, Investment, Income, Loan, Notification, User, SettlementCase and TaxDocument: 43 true positives, 23 false positives, 11 missed. That is about 65% precision and 80% recall. The ground truth is lexical, so some of the false positives are real semantic links, such as a route pointing at a controller. Callers need review before anyone relies on them |
| Paths, and impact after a source change | NOT RUN |
| Runtime-capable analysis | NOT RUN: ExpensePro's 136 gems are not installed, so the app never boots |
| Storyline S0–S10 | NOT RUN: not started |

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
| Install of the tarball into a clean prefix; `rfe-mcp --check` | PASS: node, rails-ai-context 5.39.1, repository, cache all ok |
| Smoke test against the installed bundle | PASS |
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

## Security review (code reading, not a penetration test)

- The pane starts two processes, `kit --version` and `kit code search`, from the project directory. Arguments are arrays, not shell strings. The query is one JSON value.
- The pane sends no secrets. The registry entry for `rails-flow-explorer` allows only Ruby, gem, mise, asdf and RFE database and timeout variables. The kit's own broker allowlist was not reviewed in this run.
- The pane displays only fields it has parsed strictly. Any output in an unknown shape is refused as a failure.
- The pane does not read repository files, so there is no source-path surface yet. Source navigation is not implemented.
- The pane resolves `kit` through `PATH`. A hostile `kit` earlier on `PATH` would run with the user's permissions. That is the same trust as any command the user runs.
- rfe-mcp's read containment was tested against the packed bundle, using a fixture with in-repo and escaping links. The first run found a defect: a link inside the root that pointed at `config/master.key` or `.env` returned the file contents. The blocked-pattern check saw only the requested path. The fix, which checks the resolved path as well, is on branch `fix/source-symlink-containment` (commit `9115592`), pushed and open as PR #12 against `main`. It is not merged. A follow-up commit (`e8c1b16`) also blocks `config/database.yml`. On the previous bundle the four link cases returned secret content; on the fixed bundle every blocked, escaping and traversal request is refused, and the ordinary controls still return content. The unit tests in `packages/core-services/test/source-reader.test.ts` fail on the previous code for those four cases.

## Not done

- Storyline S0–S10.
- Correctness benchmarks beyond class names, and runtime-capable analysis.
- The interactive Claude Code session check, and the strict Mods typecheck.
- Publication of `rfe-mcp` (needs a credential) and the merges listed above.
- Documentation deliverables beyond `packages/mcp-server/README.md`: installation, testing, CI, troubleshooting, implementation status and architecture have not been written for this release.
- A patch release of Kit that includes PR #176.
