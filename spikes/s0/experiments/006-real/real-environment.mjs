// The live server's environment, as an explicit allowlist. Pure: no I/O apart from the caller-supplied source object.
// A variable is forwarded only if it is named here. Nothing else from the parent environment reaches the child process,
// including credentials, tokens, SSH agent sockets and cloud keys.
import { BASE } from './real-base.mjs';

// Inherited from the parent when present. HOME is needed by Bundler for its user configuration; LANG and LC_ALL set Ruby's
// encoding; TMPDIR is where Ruby writes temporary files.
export const INHERITED_NAMES = Object.freeze(['HOME', 'LANG', 'LC_ALL', 'TMPDIR']);
// Set explicitly, never inherited.
//   PATH                          the pinned Ruby bin directory first, then the parent PATH for executable discovery
//   BUNDLE_PATH, BUNDLE_FROZEN    the pinned bundle and the frozen lockfile
//   RAILS_AI_CONTEXT_BOOT_TIMEOUT the boot budget for the MCP server
export const EXPLICIT_NAMES = Object.freeze(['PATH', 'BUNDLE_PATH', 'BUNDLE_FROZEN', 'RAILS_AI_CONTEXT_BOOT_TIMEOUT']);
export const LIVE_ENV_NAMES = Object.freeze([...INHERITED_NAMES, ...EXPLICIT_NAMES]);

export function liveServerEnv(source = process.env) {
  const env = {};
  for (const name of INHERITED_NAMES) {
    if (typeof source[name] === 'string') env[name] = source[name];
  }
  const parentPath = typeof source.PATH === 'string' ? source.PATH : '/usr/bin:/bin';
  env.PATH = `${BASE.ruby_bin}:${parentPath}`;
  env.BUNDLE_PATH = BASE.bundle_path;
  env.BUNDLE_FROZEN = 'true';
  env.RAILS_AI_CONTEXT_BOOT_TIMEOUT = BASE.boot_timeout_seconds;
  return env;
}
