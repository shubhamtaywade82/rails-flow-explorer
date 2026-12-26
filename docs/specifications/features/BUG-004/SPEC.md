# BUG-004: Sanitize Ruby child environment and enforce realpath containment in constant reference scan

## Overview
`scanConstantReferences` spawns `ruby` with the full inherited host environment (exposing secrets such as `*KEY*`, `*TOKEN*`, `DATABASE_URL`, and `RUBYOPT`), and `CONSTANT_REFERENCE_SCRIPT`'s `ruby_files(root)` only checks `!File.symlink?(full)` on leaf files rather than resolving parent directory symlinks with `File.realpath`.

## Problem
1. `packages/core-services/src/constantReferences/scan.ts:85` calls `spawn("ruby", ["-", repoRoot, ...targets], { stdio: ["pipe", "pipe", "pipe"] })` without `env: buildSanitizedEnv()`, leaking host secrets and missing the RVM gem fallback already implemented in `packages/mcp-adapters/src/envSanitizer.ts:46`.
2. `packages/core-services/src/constantReferences/script.ts:144` checks `!File.symlink?(full)` on each globbed file without checking `File.realpath(full)` against `File.realpath(root)`, allowing a symlinked parent directory inside `repo_root` to read Ruby files outside the repository.

## Expected Behavior
- `scanConstantReferences` passes `env: buildSanitizedEnv()` when spawning `ruby`, matching `packages/core-services/src/yardDocs/scan.ts:87`.
- `ruby_files(root)` resolves `real_root = File.realpath(root)` and excludes any file whose `File.realpath(full)` fails to resolve or escapes `real_root`.
- Regression tests verify both sanitized environment spawning (via fake `ruby` on `PATH`) and symlinked parent directory exclusion (via real `ruby` with Prism).

## Actual Behavior
- Child `ruby` receives parent secrets (`API_KEY`, `DATABASE_URL`, `RUBYOPT`) from `process.env`.
- A regular `.rb` file reached through a symlinked directory pointing outside `repo_root` passes `!File.symlink?(full)` and is read and parsed.

## Reproduction
1. Set `API_KEY=leak` / `DATABASE_URL=postgres://secret` / `RUBYOPT=-rfoo` and invoke `scanConstantReferences` with a fake `ruby` on `PATH`: the variables are present in the child environment.
2. Create a symlink directory `app/models/linked -> /tmp/outside` containing `escaped.rb` defining `Budget` and invoke `scanConstantReferences`: `app/models/linked/escaped.rb` is scanned and included in `references`/`definitions`.

## Reuse Decisions
| Capability | Decision | Evidence |
|---|---|---|
| Child environment sanitization | reuse | `packages/mcp-adapters/src/envSanitizer.ts:46` (already used in `packages/core-services/src/yardDocs/scan.ts:5,87`) |
| Constant reference scanner | extend | `packages/core-services/src/constantReferences/scan.ts:83-104` |
| Constant reference Ruby script | extend | `packages/core-services/src/constantReferences/script.ts:140-146` |
| Constant reference unit tests | extend | `packages/core-services/test/constant-references.test.ts:1-116` |
| Fake-binary env assertion pattern | reuse | `packages/core-services/test/yard-invocation.test.ts:20-70` |

## Scope

### In Scope
- Pass `env: buildSanitizedEnv()` to `spawn("ruby", ...)` in `packages/core-services/src/constantReferences/scan.ts`.
- Enforce `File.realpath(full)` containment inside `File.realpath(root)` in `ruby_files(root)` in `packages/core-services/src/constantReferences/script.ts`.
- Add regression tests in `packages/core-services/test/constant-references.test.ts`.

### Out of Scope
- Modifying `buildSanitizedEnv()` itself or other scanners (`yardDocs`, `mcpClient`, `doctor`).
- Refactoring `scan.ts` or `script.ts`.

## Acceptance Criteria
- ACC-001: `scanConstantReferences` spawns `ruby` with `buildSanitizedEnv()`, so `SECRET_API_KEY`, `DATABASE_URL`, and `RUBYOPT` are absent from the child environment.
- ACC-002: `ruby_files(root)` excludes files reached via symlinked parent directories pointing outside `root`, while still scanning normal files inside `root`.
- ACC-003: `pnpm --filter @rails-flow-explorer/core-services test`, `kit journal BUG-004 --verify`, and `kit verify` pass with zero errors.
