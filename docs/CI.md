# Continuous integration

What runs on each repository, and what each job proves. Job names are as GitHub shows them.

## Rails Flow Explorer

Workflow: `.github/workflows/ci.yml`, calling the shared `node-ci` workflow with Node 24 and pnpm 12.21.0.

- `Node CI / verify (node 24)` runs `pnpm lint && pnpm typecheck && pnpm test && pnpm build`.
- `GitGuardian Security Checks` scans for secrets.

The frozen-input verification (`pnpm verify:frozen`) is on the S0 spike branch, not on `main`.

## Agentic SDLC Kit

Workflow: `.github/workflows/ci.yml`, run on pushes to `main` and on pull requests into `main`.

- `verify` on Node 22 and 24, on Ubuntu and macOS: install with the frozen lockfile, architecture check, build, lint, typecheck, tests, and the CLI smoke commands (`--version`, `--help`, `doctor`).
- `shellcheck` for shell scripts.
- `mods (claude plugin validate)` for the Claude plugin manifests.
- `fixture smoke`, `fixture rails`, `fixture ruby` and `fixture react`: `kit verify` against the committed fixtures.
- `packed tarballs in a clean consumer`: packs the packages and installs them into an empty project.
- `live agent (real claude provider smoke test)`: manual. It is skipped on pull requests.

Release: `.github/workflows/release-please.yml` runs on each push to `main` and keeps one release PR open. Merging that PR tags the version and calls `publish.yml`. That workflow re-runs the release preflight and the full verification on the tag, packs the six packages, publishes them to npm with provenance, and attaches the same tarballs to the GitHub release. A human merges the release PR, and that merge is the release decision.

## Agentic Mods

Workflow: `.github/workflows/check.yml`.

- `Release gate (offline)` runs `pnpm check:offline`.
- `Claude Code 2.1.330` and `Claude Code latest` run `claude plugin validate` and `claude plugin test` on those two CLI versions.
- `Live smoke (manual)` runs every command in a real headless session. It runs on demand only.

Pull requests opened by the release process use a token that does not start workflows. Trigger their checks by pushing a commit, not an empty one.
