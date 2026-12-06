// Workspace guard for the E-SCOPE v2.2.1 end-to-end check. The check empties its workspace before it runs, so the
// deletion must never reach a path the check did not create. This module has no side effects on import.
import { lstatSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

export const WORKSPACE_PREFIX = 'rfe-e-scope-v221-';

// Comparisons use real paths, so a symlink cannot move a target out of the temporary root.
const realRoot = (root) => realpathSync(root);

// Creates a fresh workspace directly under the temporary root. mkdtemp never reuses a name.
export function createWorkspace(root = tmpdir()) {
  return mkdtempSync(join(realRoot(root), WORKSPACE_PREFIX));
}

// Refuses any positional argument. The check creates its own workspace, so no target path comes from the command line.
export function refuseTargetArgument(argv) {
  const extra = argv.slice(2);
  if (extra.length > 0) {
    throw new Error(`refused: this check takes no target path; it creates its own workspace (got ${JSON.stringify(extra[0])})`);
  }
}

// True only for a real directory, not a symlink, that sits directly under the temporary root and carries the prefix.
export function isOwnedWorkspace(dir, root = tmpdir()) {
  let stat;
  try {
    stat = lstatSync(dir);
  } catch {
    return false;
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) return false;
  const real = realpathSync(dir);
  return dirname(real) === realRoot(root) && basename(real).startsWith(WORKSPACE_PREFIX);
}

// Removes a workspace only after isOwnedWorkspace confirms it. Anything else is refused before any deletion.
export function removeWorkspace(dir, root = tmpdir()) {
  if (!isOwnedWorkspace(dir, root)) {
    throw new Error(`refused: ${JSON.stringify(dir)} is not a workspace created by this check`);
  }
  rmSync(dir, { recursive: true, force: true });
}
