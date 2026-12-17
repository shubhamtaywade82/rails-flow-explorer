# CLAUDE.md — Rails Flow Explorer

## Identity & Engineering Standards
- Local-first interactive Rails flow workbench (`React + TypeScript + Vite + @xyflow/react` frontend, `Fastify + Node.js 24` backend, `node:sqlite` cache, MCP adapter layer).
- Follow `~/.ai/CODE_QUALITY.md`: functions <= 30 lines, files <= 300 lines, nesting <= 3 levels, max 4 parameters.
- Strict KISS/YAGNI: no speculative abstractions or unused wrappers.
- Security: child MCP processes receive a sanitized allowlisted environment; `ruby-console-mcp` is excluded; file reads require `fs.realpath` containment inside the registered repository root and block `.env*`, credentials, and key files.
- Epistemic integrity: edges carry `confidence: "explicit" | "inferred" | "observed"` and `GraphEvidence[]` citations; static call paths are never labeled as runtime traces.

## Verification
- `pnpm test`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`

## Agent skills

### Issue tracker

Issues and specs are tracked locally as markdown files under `.scratch/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.
