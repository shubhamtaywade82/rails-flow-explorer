const ALLOWED_ENV_KEYS = new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TERM",
  "TMPDIR",
  "XDG_CONFIG_HOME",
  "XDG_CACHE_HOME",
  "RUBY_ROOT",
  "RUBY_VERSION",
  "MY_RUBY_HOME",
  "GEM_HOME",
  "GEM_PATH",
  "GEM_ROOT",
  "RBENV_ROOT",
  "ASDF_DIR",
  "MISE_DATA_DIR",
]);

const SECRET_PATTERN = /(KEY|SECRET|TOKEN|PASSWORD|PASSWD|AUTH|CREDENTIAL|DATABASE_URL)/i;

/** Build a sanitized environment for spawning local MCP child processes. */
export function buildSanitizedEnv(
  sourceEnv: NodeJS.ProcessEnv = process.env
): Record<string, string> {
  const sanitized: Record<string, string> = {
    RAILS_ENV: "development",
  };
  for (const [key, value] of Object.entries(sourceEnv)) {
    if (typeof value !== "string" || !value || !ALLOWED_ENV_KEYS.has(key) || SECRET_PATTERN.test(key)) {
      continue;
    }
    sanitized[key] = value;
  }
  return sanitized;
}
