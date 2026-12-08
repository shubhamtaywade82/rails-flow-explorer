# FEAT-012: Release Automation, Version Sync, and Multi-Host Install Docs for rfe-mcp

## Overview
Automate releasing `rfe-mcp` to npm (via OIDC trusted publishing) and GitHub Releases (verified tarball + `SHA256SUMS`), eliminate version-constant drift between `toolHelpers.ts` and `packages/mcp-server/package.json`, and update `docs/INSTALLATION.md` to match Kit `1.18.0` and multi-assistant setups (Claude Code, Cursor, AGY).

## Problem
`rfe-mcp` has `license: "MIT"` and `private: false` on `main`, but cannot be released automatically: there is no `release-please` config or publish workflow, `RFE_MCP_VERSION` is hardcoded to `"0.1.0"` in `packages/mcp-server/src/toolHelpers.ts` (causing `version.test.ts` to fail when `release-please` bumps `package.json`), and `docs/INSTALLATION.md` still treats Kit `1.16.0+` as unreleased and `kit host install cursor` as not writing `.cursor/mcp.json`.

## Reuse Decisions
| Capability | Decision | Evidence |
|---|---|---|
| `RFE_MCP_VERSION` constant & MCP server version reporting | extend | `packages/mcp-server/src/toolHelpers.ts:4-5`, `packages/mcp-server/src/server.ts:16` |
| Version parity test & package manifest | extend | `packages/mcp-server/test/version.test.ts:7-11`, `packages/mcp-server/package.json:1-39` |
| Installation guide | extend | `docs/INSTALLATION.md:12-113` |
| Release preflight, Release Please config, and OIDC publish workflow | new | `release-please-config.json`, `.release-please-manifest.json`, `scripts/release-preflight.mjs`, `.github/workflows/release-please.yml`, `.github/workflows/publish.yml` |

## Scope

### In Scope
- Read `RFE_MCP_VERSION` dynamically from `../package.json` in `packages/mcp-server/src/toolHelpers.ts` so `release-please` version bumps stay synchronized in source, compiled output, and the bundled `dist/rfe-mcp.mjs`.
- Add pure, fail-closed `scripts/release-preflight.mjs` validating package license/private/bin fields, tag-to-version equality, and npm registry absence (`E404` only), plus unit tests in `packages/mcp-server/test/release-preflight.test.ts`.
- Add `release-please-config.json`, `.release-please-manifest.json`, `.github/workflows/release-please.yml`, and `.github/workflows/publish.yml` (Node 24, pnpm 12.21.0, OIDC npm publish + GitHub Release tarball assets).
- Update `docs/INSTALLATION.md` for Kit `1.18.0` caller verdicts, `kit host install cursor` automatic `.cursor/mcp.json` generation, Claude Code `--scope project` MCP setup, and AGY manual MCP setup.

### Out of Scope
- Publishing directly to npm from this environment (no npm credentials/OIDC web setup available locally).
- Modifying `apps/web`, `apps/server`, or graph parsing logic.

## Acceptance Criteria
- ACC-001: `readPackageVersion` in `packages/mcp-server/src/toolHelpers.ts` reads `version` from `package.json` cleanly, `RFE_MCP_VERSION` equals `packages/mcp-server/package.json` version, and `version.test.ts` verifies both `RFE_MCP_VERSION` and a custom temp `package.json` fixture.
- ACC-002: `planReleasePreflight` in `scripts/release-preflight.mjs` rejects missing `MIT`/non-private/bin metadata, mismatched `vX.Y.Z` tags, already-published versions (unless `resume: true`), and non-404 registry errors, and passes on unpublished valid `rfe-mcp` manifests.
- ACC-003: `.github/workflows/release-please.yml`, `.github/workflows/publish.yml`, `release-please-config.json`, and `.release-please-manifest.json` configure Node 24 + pnpm 12.21.0 + OIDC publish + GitHub release tarball/checksum attachment, and `docs/INSTALLATION.md` reflects Kit `1.18.0` and Cursor/Claude/AGY setup accurately.
- ACC-004: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `kit verify` pass with zero errors or warnings.
