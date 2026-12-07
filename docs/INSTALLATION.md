# Installation

This guide sets up the three components for one Rails project: Rails Flow Explorer (`rfe-mcp`), the Agentic SDLC Kit (`kit`), and the Agentic Mods RFE Explorer pane. Each command below has been run in a clean external Rails fixture.

## Requirements

- Node.js 24 or later.
- Ruby with the `rails-ai-context` gem (tested with 5.39.1). Without it, analysis is static only, and the answers say so.
- Ruby with the `prism` library on `PATH` (tested with Ruby 3.3.6). Caller verification runs a Prism scan of the repository's Ruby files. Without it, every provider caller is reported as `unverified` and the verification status is `unavailable`.
- Claude Code 2.1.330 or later, for the Mods pane.

## 1. Install the Agentic SDLC Kit

```bash
npm install -g @agentic-sdlc-kit/cli
kit --version
```

Version 1.14.0 or later is needed for `kit code`, the command the pane uses. Version 1.15.0 also fixes `kit rails setup` in a project that has just run `kit init`.

## 2. Install Rails Flow Explorer

When `rfe-mcp` is published:

```bash
npm install -g rfe-mcp
rfe-mcp --check
```

Until then, install from a tarball or build from source with `scripts/install-mcp.sh` in the repository. Either way, `rfe-mcp` must be on `PATH` when the kit starts it.

## 3. Connect your Rails project

Run these in the project root, a directory that contains `config/routes.rb`:

```bash
kit init                      # creates .ai-kit/project.yml when it is missing
kit mcp install rails-flow-explorer
kit rails setup               # selects the provider in .ai-kit/project.yml
kit rails doctor              # checks each link, ending in a real rfe_health call
```

`kit rails doctor` should print `[ok]` for `rails`, `project`, `registry`, `grants`, `executable` and `rfe_health`. If one fails, it names the problem and the repair command.

## 4. Install the Mods RFE Explorer pane

In Claude Code, inside the project:

```
/plugin marketplace add shubhamtaywade82/agentic-mods
/plugin install rfe-explorer --marketplace shubhamtaywade82/agentic-mods
```

Mods run with your permissions and are not sandboxed. Read what a mod calls with `claude plugin validate` before you load it.

## 5. Use it

- `/rfe` shows the saved impact snapshot for the current run.
- `/rfe search <query>` asks the kit for a live answer and opens the pane. The pane shows the matches, the revision the answer is for, and whether the checkout has uncommitted changes.

Live answers come through the kit, so the kit must be on `PATH` where Claude Code runs.

## Upgrade and rollback

Upgrade with `npm install -g <package>@<version>`. Roll back by installing the previous version the same way. Published versions are never unpublished. A bad release is deprecated and replaced.

## Where things are installed

- The kit's user registry lives under `$XDG_CONFIG_HOME/agentic-sdlc-kit/mcp/servers.json`, or `~/.config/agentic-sdlc-kit/mcp/servers.json`.
- The RFE cache lives under `$XDG_CACHE_HOME/rails-flow-explorer/explorer.db`, or `~/.cache/rails-flow-explorer/explorer.db`.

If something does not work, see [TROUBLESHOOTING.md](TROUBLESHOOTING.md).
