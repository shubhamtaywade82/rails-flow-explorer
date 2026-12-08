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

Version 1.14.0 or later is needed for `kit code`, the command the pane uses. Version 1.15.0 fixes `kit rails setup` after `kit init`. Version 1.16.0 or later adds caller verdicts (`confirmed` or `unverified` for each caller), and 1.18.0 adds mixed Rails+Node verification ordering and mandatory `Reuse Decisions` for Rails features.

## 2. Install Rails Flow Explorer

When `rfe-mcp` is published on npm:

```bash
npm install -g rfe-mcp
rfe-mcp --check
```

Or install from a GitHub release tarball (or build from source below):

```bash
bash scripts/install-mcp.sh "$HOME/.local/share/rails-flow-explorer/mcp" "$HOME/.local/bin"
rfe-mcp --check
```

The script builds the workspace, deploys a standalone copy, links `rfe-mcp` into the bin directory, and runs the preflight. It needs pnpm 12.21.0, which CI pins. Either way, `rfe-mcp` must be on `PATH` when the kit starts it.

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

## 6. Use it with Cursor, Claude Code MCP, or Antigravity (AGY)

Non-Claude-Code hosts get the kit's project instructions and tools over MCP. The Mods pane (`rfe-explorer`) is a Claude Code plugin, so it is only available in Claude Code.

### Cursor

In the project root:

```bash
kit host install cursor       # writes .cursor/rules/sdlc.mdc and .cursor/mcp.json
```

`kit host install cursor` resolves the absolute path of `kit` (`command -v kit`) and populates `env.PATH` with the directories of `rfe-mcp`, `node`, and `rails-ai-context` (plus `XDG_CONFIG_HOME` when set), so a GUI app can launch `kit mcp` even when it does not inherit your shell's `PATH`.

If you edit or write `.cursor/mcp.json` manually, use the directories of those three commands:

- `dirname "$(command -v rfe-mcp)"`
- `dirname "$(command -v node)"`
- `dirname "$(command -v rails-ai-context)"`

If you set `XDG_CONFIG_HOME` in your shell, repeat it in the same `env` block, because the kit reads its registry from there.

```json
{
  "mcpServers": {
    "kit": {
      "command": "/absolute/path/to/kit",
      "args": ["mcp"],
      "env": {
        "PATH": "/dir/of/rfe-mcp:/dir/of/node:/dir/of/rails-ai-context:/usr/local/bin:/usr/bin:/bin"
      }
    }
  }
}
```

Restart Cursor, then check that the kit's tools are listed. In the project, `kit rails doctor` reports the same result as in the shell. If `rfe_health` fails with `unknown_server`, the registry was not found, so check `XDG_CONFIG_HOME`. If it fails with `spawn rails-ai-context ENOENT`, the third directory is missing from `PATH`.

### Claude Code MCP tools

To write `.mcp.json` for `kit mcp` in the project root alongside commands and skills:

```bash
kit host install claude-code --scope project --dir .
```

### Antigravity (AGY)

Install the kit skill at user scope (`~/.gemini/skills/agentic-sdlc-kit/SKILL.md`):

```bash
kit host install agy
```

AGY does not receive an automatic MCP file from `kit host install`; configure `kit mcp` (or `rfe-mcp`) in your AGY MCP settings with the same `PATH` covering `rfe-mcp`, `node`, and `rails-ai-context`.

## Upgrade and rollback

Upgrade with `npm install -g <package>@<version>`. Roll back by installing the previous version the same way. Published versions are never unpublished. A bad release is deprecated and replaced.

## Where things are installed

- The kit's user registry lives under `$XDG_CONFIG_HOME/agentic-sdlc-kit/mcp/servers.json`, or `~/.config/agentic-sdlc-kit/mcp/servers.json`.
- The RFE cache lives under `$XDG_CACHE_HOME/rails-flow-explorer/explorer.db`, or `~/.cache/rails-flow-explorer/explorer.db`.

If something does not work, see [TROUBLESHOOTING.md](TROUBLESHOOTING.md).
