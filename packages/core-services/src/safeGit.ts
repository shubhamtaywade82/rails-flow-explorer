import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * An analyzed folder is untrusted, and its own `.git` directory can tell git to start programs while it only reads.
 * These settings are passed through the environment, where they outrank the folder's configuration.
 */
const ALWAYS_OFF: ReadonlyArray<readonly [string, string]> = [
  ["core.fsmonitor", "false"],
  ["core.hooksPath", os.devNull],
  ["diff.submodule", "short"],
  ["status.submoduleSummary", "false"],
];
/** The commands that read file content, and so would run a filter driver. */
const READS_CONTENT = new Set(["status", "diff"]);
/** A driver set by the operator stays; one set by the folder itself does not. */
const FOLDER_SCOPES = new Set(["local", "worktree"]);
const LIMITS = { timeout: 5000, maxBuffer: 64 * 1024 * 1024 };

function withSettings(base: NodeJS.ProcessEnv, settings: ReadonlyArray<readonly [string, string]>): NodeJS.ProcessEnv {
  const first = Number(base.GIT_CONFIG_COUNT ?? 0) || 0;
  // No protocol is allowed, so a missing object can't start a fetch through a program the folder names.
  const env: NodeJS.ProcessEnv = { ...base, GIT_ALLOW_PROTOCOL: "" };
  settings.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${first + index}`] = key;
    env[`GIT_CONFIG_VALUE_${first + index}`] = value;
  });
  env.GIT_CONFIG_COUNT = String(first + settings.length);
  return env;
}

/** Errors of a git that never started; the command that follows meets the same one and reports it. */
const NOT_STARTED = new Set(["ENOENT", "EACCES", "ENOTDIR"]);

/** What git prints, or "" when it ran and refused. A git that did not finish throws, so nothing is read unguarded. */
async function ask(args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  try {
    return (await execFileAsync("git", args, { ...LIMITS, env })).stdout;
  } catch (err) {
    const { code } = err as { code?: unknown };
    if (typeof code === "number" || NOT_STARTED.has(String(code))) return "";
    throw err;
  }
}

/** Names of the filter drivers the folder's own configuration defines. */
async function ownFilters(repoPath: string, env: NodeJS.ProcessEnv): Promise<string[]> {
  const listed = await ask(["-C", repoPath, "config", "--show-scope", "--name-only", "-z", "--get-regexp", "^filter\\."], env);
  const parts = listed.split("\0");
  const names: string[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const key = parts[i + 1]!;
    if (FOLDER_SCOPES.has(parts[i]!)) names.push(key.slice("filter.".length, key.lastIndexOf(".")));
  }
  return names;
}

/** Nested repositories the index records; `status` and `diff` run git inside them, under their configuration. */
async function nestedRepositories(repoPath: string, env: NodeJS.ProcessEnv): Promise<string[]> {
  const staged = await ask(["-C", repoPath, "--no-optional-locks", "ls-files", "--stage", "-z"], env);
  const links = staged.split("\0").filter((entry) => entry.startsWith("160000 "));
  const folders = links.map((entry) => path.join(repoPath, entry.slice(entry.indexOf("\t") + 1)));
  const real = await Promise.all(folders.map((folder) => lstat(folder).then((info) => info.isDirectory(), () => false)));
  const present = await Promise.all(folders.map((folder) => lstat(path.join(folder, ".git")).then(() => true, () => false)));
  return folders.filter((_, i) => real[i] && present[i]);
}

async function filtersUnder(repoPath: string, env: NodeJS.ProcessEnv): Promise<string[]> {
  const names = await ownFilters(repoPath, env);
  for (const nested of await nestedRepositories(repoPath, env)) names.push(...(await filtersUnder(nested, env)));
  return names;
}

/** The environment for one read-only git command on a folder that may be hostile. */
export async function safeGitEnv(repoPath: string, command: string, base: NodeJS.ProcessEnv = process.env): Promise<NodeJS.ProcessEnv> {
  const env = withSettings(base, ALWAYS_OFF);
  if (!READS_CONTENT.has(command)) return env;
  const off = [...new Set(await filtersUnder(repoPath, env))].flatMap((name): Array<[string, string]> => [
    [`filter.${name}.clean`, ""],
    [`filter.${name}.smudge`, ""],
    [`filter.${name}.process`, ""],
    [`filter.${name}.required`, "false"],
  ]);
  return off.length > 0 ? withSettings(env, off) : env;
}

/** `diff` also takes programs from attributes and `diff.external`; these switches refuse both. */
export function safeGitArgs(args: string[]): string[] {
  const [command, ...rest] = args;
  return command === "diff" ? [command, "--no-ext-diff", "--no-textconv", ...rest] : args;
}
