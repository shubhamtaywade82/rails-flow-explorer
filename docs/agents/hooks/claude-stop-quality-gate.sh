#!/usr/bin/env bash
# Claude Code Stop hook example: blocks completion when the changed-files RFE quality gate fails.
# Copy into the analyzed repository (for example .claude/hooks/claude-stop-quality-gate.sh)
# and reference it from .claude/settings.json:
# { "hooks": { "Stop": [{ "hooks": [{ "type": "command",
#   "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/claude-stop-quality-gate.sh" }] }] } }
set -euo pipefail

REPO="${CLAUDE_PROJECT_DIR:-$(pwd)}"
cd "$REPO"

# Only enforce inside Rails repositories with the CLI available.
[ -f config/routes.rb ] || exit 0
command -v rfe-mcp >/dev/null 2>&1 || exit 0

ARGS=(--quality-gate --repo "$REPO" --format json --changed)
HINT="rfe-mcp --quality-gate --repo . --changed"
if [ -f "$REPO/.rfe-baseline.json" ]; then
  ARGS+=(--baseline "$REPO/.rfe-baseline.json")
  HINT="$HINT --baseline .rfe-baseline.json"
fi

if ! rfe-mcp "${ARGS[@]}" >/dev/null 2>&1; then
  echo "RFE quality gate reports new violations on changed files. Run: $HINT" >&2
  exit 2
fi
