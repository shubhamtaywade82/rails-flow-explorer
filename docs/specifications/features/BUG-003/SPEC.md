# BUG-003: Fix Release Please tag forwarding and npm publish readiness for rfe-mcp

## Overview
`release-please.yml` fails to forward the release tag to `publish.yml` because `release-please-config.json` targets `packages/mcp-server` rather than `.`, causing `gh release upload` to fail with `release not found` and `release-preflight.mjs` to receive an empty `RELEASE_TAG`. In addition, `publish.yml` lacks the `npm@^11.21.0` OIDC CLI pin, `packages/mcp-server/package.json` omits `publishConfig`, and `packages/mcp-server/README.md` still reports `UNLICENSED`.

## Problem
1. `.github/workflows/release-please.yml:38-54` reads `steps.release.outputs.tag_name`, which `release-please-action` leaves empty when `packages` maps `"packages/mcp-server"` instead of `"."`. In run `47990111623` (`v0.2.0`), `TAG` was empty, so `release-assets` failed (`release not found`) and `release-preflight.mjs` bypassed `tagErrors`.
2. `.github/workflows/publish.yml:47-108` does not fail closed on an empty `inputs.tag` and does not pin `npm@^11.21.0` before running `npm publish --access public --provenance --ignore-scripts`.
3. `scripts/release-preflight.mjs:59-64` coerces an empty `RELEASE_TAG=""` to `undefined`, skipping tag verification, and does not assert `publishConfig.access === "public"` or `repository.url`.
4. `packages/mcp-server/package.json:1-42` omits `publishConfig`, and `packages/mcp-server/README.md:73-75` states `UNLICENSED` despite `MIT` licensing in `package.json` and `LICENSE`.

## Expected Behavior
- `.github/workflows/release-please.yml` reads `steps.release.outputs['packages/mcp-server--tag_name']` and `steps.release.outputs['packages/mcp-server--release_created']` and passes a non-empty `tag` to `publish.yml`.
- `.github/workflows/publish.yml` fails closed if `inputs.tag` is empty, runs `pnpm --filter rfe-mcp smoke` during `verify`, and pins `npm@^11.21.0` in `publish`.
- `scripts/release-preflight.mjs` rejects empty-string `tag` values, missing `repository.url`, and missing `publishConfig.access === "public"`.
- `packages/mcp-server/package.json` declares `"publishConfig": { "access": "public", "provenance": true }` and `packages/mcp-server/README.md` documents the `MIT` license.

## Actual Behavior
- `release-please.yml` outputs an empty `tag_name`, causing `release-assets` to fail with `release not found` and `release-preflight` to skip tag validation.
- `packages/mcp-server/package.json` lacks `publishConfig` and `packages/mcp-server/README.md` reports `UNLICENSED`.

## Reproduction
1. Inspect GitHub Actions run `47990111623` (`chore: release 0.2.0 (#17)`): `release-assets` receives `TAG: ` (empty) and exits 1 with `release not found`.
2. Inspect `packages/mcp-server/package.json` (no `publishConfig`) and `packages/mcp-server/README.md:75` (`UNLICENSED`).

## Reuse Decisions
| Capability | Decision | Evidence |
|---|---|---|
| Release Please workflow | extend | `.github/workflows/release-please.yml:37-55` |
| Reusable OIDC publish workflow | extend | `.github/workflows/publish.yml:47-108` |
| Release preflight validator | extend | `scripts/release-preflight.mjs:7-80` |
| Release preflight unit tests | extend | `packages/mcp-server/test/release-preflight.test.ts:1-58` |
| MCP package manifest & README | extend | `packages/mcp-server/package.json:1-39`, `packages/mcp-server/README.md:73-75` |

## Scope

### In Scope
- Fix `release-please.yml` outputs and `publish.yml` tag guard, smoke check, and `npm@^11.21.0` pin.
- Extend `scripts/release-preflight.mjs` to reject empty-string tags, missing `repository.url`, and non-public `publishConfig.access`.
- Add `publishConfig` to `packages/mcp-server/package.json` and update `packages/mcp-server/README.md` license section to `MIT`.
- Add regression tests in `packages/mcp-server/test/release-preflight.test.ts` covering preflight and workflow/manifest release invariants.

### Out of Scope
- Modifying `npm-release-kit` or external npmjs.com Trusted Publisher UI settings.
- Changes to `apps/web`, `apps/server`, or graph parsing logic.

## Acceptance Criteria
- ACC-001: `planReleasePreflight` rejects empty-string `tag` (`""`), missing `repository.url`, and missing/non-public `publishConfig.access`, and passes on valid `rfe-mcp` manifests.
- ACC-002: `.github/workflows/release-please.yml` forwards `packages/mcp-server--tag_name` and `packages/mcp-server--release_created`, and `.github/workflows/publish.yml` fails closed on empty `inputs.tag`, runs `pnpm --filter rfe-mcp smoke`, and pins `npm@^11.21.0` in `publish`.
- ACC-003: `packages/mcp-server/package.json` includes `publishConfig: { access: "public", provenance: true }` and `packages/mcp-server/README.md` states `MIT` license.
- ACC-004: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm --filter rfe-mcp smoke`, and `kit verify` pass with zero errors.
