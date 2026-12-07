# Troubleshooting

Each entry gives the message you will see, what causes it, and the fix. These are failures seen in the acceptance runs.

## `kit: unknown command 'code'`

The installed kit predates `kit code`. Update it to 1.14.0 or later:

```bash
npm install -g @agentic-sdlc-kit/cli
```

The Mods pane reports this as `RFE search unsupported` and shows the same command.

## `RFE search unavailable: the Agentic SDLC Kit is not installed or not on PATH`

Install the kit, then check that the shell Claude Code runs in can see it: `command -v kit`.

## `External code-intelligence tool rfe_list_repositories failed: start_failed`

The kit could not start `rfe-mcp`. Check that it is on `PATH`:

```bash
command -v rfe-mcp
rfe-mcp --check
```

If `command -v` finds nothing, install `rfe-mcp` or put its `bin` directory on `PATH`.

`rfe-mcp --check` reports `[FAIL] node: ... below 24` under Node 22. That is a support failure, not a start failure: in an acceptance run the kit search succeeded under Node 22, with an experimental-SQLite warning. Use Node 24, which is the supported runtime.

## `External code-intelligence tool rfe_list_repositories failed: unknown_server`

The kit's user registry has no `rails-flow-explorer` entry for the process that runs it. The registry lives under `$XDG_CONFIG_HOME/agentic-sdlc-kit/mcp/servers.json`, or `~/.config/agentic-sdlc-kit/mcp/servers.json` when `XDG_CONFIG_HOME` is unset. Run `kit mcp install rails-flow-explorer` with the same environment Claude Code uses, or set `XDG_CONFIG_HOME` the same way for both.

## `[FAIL] executable: rfe-mcp is not on PATH` from `kit rails doctor`

The registry runs the bare command `rfe-mcp`, so `PATH` must contain it for every process the kit starts. Fix `PATH`, then rerun `kit rails doctor`.

## `kit rails setup: codeIntelligence is already set to {... "failOpen": true ...}`

`kit init` writes a `codeIntelligence` section with `failOpen: true`, and setup in version 1.14.0 refused it. Version 1.15.0 accepts any section that selects `rails-flow-explorer` and keeps its settings. Upgrade the kit. The provider is still selected, so `kit rails doctor` passes.

## `[FAIL] grants: not granted: rfe_get_capabilities ... Repair: kit mcp install rails-flow-explorer --force`

The user registry holds an older definition of the server, with fewer tools granted. Replace it:

```bash
kit mcp install rails-flow-explorer --force
```

## `kit mcp install: 'rails-flow-explorer' is installed with a different definition`

The registry holds a different definition from the built-in one. Run the `--force` install above. It replaces only this server's entry.

## `[FAIL] project: run 'kit rails setup'`

The project's `.ai-kit/project.yml` does not select the provider. Run `kit rails setup` in the project root.

## `rails-ai-context: not reachable` or `App boot failed (Bundler::GemNotFound ...)`

The gem is missing, or the app's gems are not installed. Analysis then runs on static source only, and the answers are labelled `Static analysis only`. To get runtime-capable analysis, install the app's gems (`bundle install`) and check with `rails-ai-context doctor`.

## `repository` fails in `rfe-mcp --check`

The working directory is not a Rails root. Run from the project root, or pass `--repo <dir>`, or set `RFE_DEFAULT_REPO`.

## `cache is not writable`

Set `RFE_DB_PATH` to a writable file.

## `kit init` says `RepositoryScan did not detect any stacks`

`kit init` detects the stack from the project's files, such as a `Gemfile`. A project with only `config/routes.rb` is not enough. Add the Gemfile.

## The pane is empty or says `No impact snapshot yet`

`/rfe` shows only snapshots the kit saves at verify time. Run `kit feature <ID> verify` first. `/rfe search <query>` does not need a snapshot.

## Answers look wrong

Check the labels first. Static answers say so, and `inferred` links are not runtime facts. Callers from `kit code impact` have not been validated against ground truth beyond the sample in [ACCEPTANCE_REPORT.md](ACCEPTANCE_REPORT.md), and they include documentation and frontend references as well as code.
