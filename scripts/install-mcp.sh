#!/usr/bin/env bash
# Builds the workspace, deploys the read-only MCP server as a standalone directory, links `rfe-mcp`
# onto PATH, and runs the preflight. Usage: scripts/install-mcp.sh [install-dir] [bin-dir]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="${1:-$HOME/.local/share/rails-flow-explorer/mcp}"
BIN_DIR="${2:-$HOME/.local/bin}"

if [[ -z "$DEST" || "$DEST" == "/" ]]; then
  echo "install-mcp: refusing to replace '$DEST'" >&2
  exit 1
fi

cd "$ROOT"
pnpm install --frozen-lockfile
pnpm build

rm -rf "$DEST"
pnpm --filter @rails-flow-explorer/mcp-server --prod deploy --legacy "$DEST"
chmod +x "$DEST/dist/cli.js"

mkdir -p "$BIN_DIR"
ln -sfn "$DEST/dist/cli.js" "$BIN_DIR/rfe-mcp"
echo "installed: $BIN_DIR/rfe-mcp -> $DEST/dist/cli.js"

if ! "$BIN_DIR/rfe-mcp" --check; then
  echo "install-mcp: preflight reported a failure (see [FAIL] lines above)" >&2
  exit 1
fi
