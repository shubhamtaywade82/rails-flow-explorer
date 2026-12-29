#!/usr/bin/env bash
# Claude Code Stop hook example: blocks completion when the changed-files RFE quality gate fails.
# Copy into the analyzed repository (for example .claude/hooks/claude-stop-quality-gate.sh)
# and reference it from .claude/settings.json:
# { "hooks": { "Stop": [{ "hooks": [{ "type": "command",
#   "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/claude-stop-quality-gate.sh" }] }] } }
set -euo pipefail

REPO="${CLAUDE_PROJECT_DIR:-$(pwd)}"
cd "$REPO"

# Only enforce inside Rails/Ruby repositories with the CLI available.
[ -f config/routes.rb ] || [ -f Gemfile ] || [ -d lib ] || exit 0
command -v rfe-mcp >/dev/null 2>&1 || exit 0

# Delegate to the host-neutral stop hook, which runs the changed-files gate with
# the repository baseline (when present) in ratchet mode.
exec rfe-mcp --stop-hook --repo "$REPO" --ratchet
