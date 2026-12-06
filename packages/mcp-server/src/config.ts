import { existsSync } from "node:fs";
import path from "node:path";
import { defaultDbPath, parseTimeoutMs } from "@rails-flow-explorer/core-services";

export const DEFAULT_UI_URL = "http://127.0.0.1:5173";

export type RepoSource = "flag" | "env" | "cwd" | "none";

export interface RuntimeConfig {
  readonly dbPath: string;
  /** Absolute path of the repository to register at startup, when one is configured. */
  readonly repo: string | undefined;
  readonly repoSource: RepoSource;
  readonly uiBaseUrl: string;
  readonly mcpTimeoutMs: number;
}

/** The value after a flag, or undefined when the flag is absent. */
export function flagValue(argv: readonly string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  return idx >= 0 ? argv[idx + 1] : undefined;
}

function isRailsRoot(dir: string): boolean {
  return existsSync(path.join(dir, "config", "routes.rb"));
}

/**
 * Repository precedence: --repo, then RFE_DEFAULT_REPO, then the working directory when it is a
 * Rails application. Agent hosts start the server inside the project, so the last rule lets a
 * project's MCP entry need no absolute path.
 */
function chooseRepo(argv: readonly string[], env: NodeJS.ProcessEnv, cwd: string): { repo: string | undefined; source: RepoSource } {
  const flag = flagValue(argv, "--repo");
  if (flag) return { repo: path.resolve(cwd, flag), source: "flag" };
  const fromEnv = env.RFE_DEFAULT_REPO?.trim();
  if (fromEnv) return { repo: path.resolve(cwd, fromEnv), source: "env" };
  if (isRailsRoot(cwd)) return { repo: cwd, source: "cwd" };
  return { repo: undefined, source: "none" };
}

/** Resolve the runtime configuration from arguments, environment and working directory. */
export function resolveRuntimeConfig(argv: readonly string[], env: NodeJS.ProcessEnv, cwd: string): RuntimeConfig {
  const choice = chooseRepo(argv, env, cwd);
  return {
    dbPath: flagValue(argv, "--db") ?? env.RFE_DB_PATH ?? defaultDbPath(env),
    repo: choice.repo,
    repoSource: choice.source,
    uiBaseUrl: flagValue(argv, "--ui-url") ?? env.RFE_UI_URL ?? DEFAULT_UI_URL,
    mcpTimeoutMs: parseTimeoutMs(env.RFE_MCP_TIMEOUT_MS),
  };
}
