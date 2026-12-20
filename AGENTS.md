# AGENTS.md — Rails Flow Explorer

Guidance for coding agents (Claude Code, Codex, Cursor, Gemini CLI) working in this repository.

## Identity & Engineering Standards
- Local-first interactive Rails flow workbench (`React + TypeScript + Vite + @xyflow/react` frontend, `Fastify + Node.js 24` backend, `node:sqlite` cache, MCP adapter layer, read-only `rfe-mcp` server).
- Packages: `graph-core` (schema/traversal), `mcp-adapters` (outbound MCP client + parsers), `core-services` (cache/repo/source/impact domain services shared by REST and MCP), `mcp-server` (standalone `rfe-mcp` binary).
- Functions <= 30 lines, files <= 300 lines, nesting <= 3 levels, max 4 parameters (enforced as lint warnings at 35/300).
- Strict KISS/YAGNI: no speculative abstractions or unused wrappers.
- Security: child MCP processes receive a sanitized allowlisted environment (defense-in-depth, not a sandbox); `ruby-console-mcp` is excluded; file reads require `fs.realpath` containment inside the registered repository root and block secret files, binaries, and oversized files; the API is loopback-only with an origin allowlist and per-process session token.
- Epistemic integrity: edges carry `confidence: "explicit" | "inferred" | "observed"` and `GraphEvidence[]` citations; static call paths are never labeled as runtime traces; `FeatureGraphSchema` enforces unique IDs, existing edge endpoints, and valid line ranges before caching.

## Verification
- `pnpm test`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`

These are the same commands declared in `.ai-kit/project.yml` and `.agentic-mods/config.json`.

## Agentic SDLC Kit
This repository follows the agentic-sdlc-kit feature workflow. Durable state lives in `.ai-kit/`
(`project.yml` command contract, `constitution/` rules, `journal/feature-runs/` run logs,
`state/last-verify.json` verification record). Follow the kit's design → build → verify loop and
update the journal/state files when running features.

## agentic-mods
`.agentic-mods/config.json` configures the evidence-gate/verify mods for this repository's four
verification commands. `/evidence run` executes them directly.

## Universal Engineering Orchestration work

For UEO assignments, first read
`docs/integrations/universal-engineering-orchestration.md`.

Resolve and follow the canonical README identified there. Work only on the
assigned central work package. If the canonical documents or current acceptance
records are inaccessible, stop and report the access limitation rather than
inferring the architecture.

Preserve existing developer work and keep this repository within its audited
authority boundary.
