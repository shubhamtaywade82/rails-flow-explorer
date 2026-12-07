# Testing

Commands for each repository, using the versions CI pins. Run them from a clean checkout with a frozen-lockfile install.

## Rails Flow Explorer (`rails-flow-explorer`)

Pinned: pnpm 12.21.0, Node 24.

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm --filter rfe-mcp smoke    # starts the built bundle and checks the MCP handshake and tools
```

`pnpm --filter rfe-mcp smoke` needs `pnpm build` first, because it runs `dist/rfe-mcp.mjs`. Set `RFE_MCP_BUNDLE` to test an installed copy instead.

## Agentic SDLC Kit (`agentic-sdlc-kit`)

Pinned: pnpm 12.21.0.

```bash
pnpm install --frozen-lockfile
pnpm run verify                # architecture, build, lint, typecheck, test
pnpm --filter @agentic-sdlc-kit/cli exec vitest run src/commands/rails.test.ts   # one file
```

`pnpm run verify` runs what the release gate runs. The CLI smoke commands are `node packages/cli/dist/index.js --version` and `--help`, after a build.

## Agentic Mods (`agentic-mods`)

Requires the Claude Code CLI (2.1.330 or later) for the plugin checks.

```bash
pnpm install --frozen-lockfile
node packages/tooling/test-core.mjs              # the shared core's unit tests
claude plugin test mods/rfe-explorer             # the pane's command tests
claude plugin validate mods/rfe-explorer
pnpm check:offline                               # build, core tests, lint, validation, registry
```

`pnpm check:offline` rebuilds each mod's `hooks/register.js` bundle. Commit the regenerated bundle with the source change. The plugin tests run that bundle, so run `check:offline` before `claude plugin test`.

The strict TypeScript typecheck (`pnpm typecheck`) needs engine declarations that only a Claude Code session writes. It is not part of CI, and it cannot run outside such a session.

## What is not automated

- The live pane inside an interactive Claude Code session.
- Live RFE analysis of an application whose gems are installed. The acceptance runs used static analysis.
- Runtime-capable analysis, and callers, paths and impact beyond the sampled comparison in the acceptance report.
