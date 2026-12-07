#!/usr/bin/env bash
# Builds the workspace, deploys the read-only MCP server as a standalone directory, links `rfe-mcp`
# onto PATH, and runs the preflight. Usage: scripts/install-mcp.sh [install-dir] [bin-dir]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="${1:-$HOME/.local/share/rails-flow-explorer/mcp}"
BIN_DIR="${2:-$HOME/.local/bin}"

MARKER=".rfe-mcp-owned"

if [[ -z "$DEST" || "$DEST" == "/" ]]; then
  echo "install-mcp: refusing to replace '$DEST'" >&2
  exit 1
fi

# Replace only an earlier RFE install (it carries the marker this script writes). Anything else at DEST, including
# a symlink or a directory with user content, is refused and left untouched.
if [[ -L "$DEST" ]]; then
  echo "install-mcp: refusing to replace symlink '$DEST'" >&2
  exit 1
fi
is_rfe_install() {
  # Installs made before the marker existed are recognised by the deployed package name.
  [[ -f "$1/$MARKER" ]] || grep -q '"name": *"rfe-mcp"' "$1/package.json" 2>/dev/null
}
if [[ -e "$DEST" ]]; then
  refuse=""
  if [[ ! -d "$DEST" ]]; then
    refuse="not a directory"
  elif [[ -n "$(ls -A "$DEST")" ]] && ! is_rfe_install "$DEST"; then
    refuse="not an earlier RFE install"
  fi
  if [[ -n "$refuse" ]]; then
    echo "install-mcp: refusing to replace '$DEST' ($refuse). Pass an empty or new directory." >&2
    exit 1
  fi
  rm -rf "$DEST"
fi

cd "$ROOT"
pnpm install --frozen-lockfile
pnpm build

pnpm --filter rfe-mcp --prod deploy --legacy "$DEST"
chmod +x "$DEST/dist/rfe-mcp.mjs"
touch "$DEST/$MARKER"

mkdir -p "$BIN_DIR"
ln -sfn "$DEST/dist/rfe-mcp.mjs" "$BIN_DIR/rfe-mcp"
echo "installed: $BIN_DIR/rfe-mcp -> $DEST/dist/rfe-mcp.mjs"

if ! "$BIN_DIR/rfe-mcp" --check; then
  echo "install-mcp: preflight reported a failure (see [FAIL] lines above)" >&2
  exit 1
fi
