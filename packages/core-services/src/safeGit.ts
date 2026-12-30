import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * An analyzed folder is untrusted, and its own `.git` directory can tell git to start programs while it only reads.
 * These settings are passed as `-c` arguments, which every git reads, outrank the folder's configuration and reach the
 * git processes it starts itself.
 */
const ALWAYS_OFF: ReadonlyArray<readonly [string, string]> = [
  // Empty, not "false": before git 2.36 any other value names a program to run.
  ["core.fsmonitor", ""],
  ["core.hooksPath", os.devNull],
  ["diff.submodule", "short"],
  ["status.submoduleSummary", "false"],
];
/** The commands that read file content, and so would run a filter driver. */
const READS_CONTENT = new Set(["status", "diff"]);
/** A driver set by the operator stays; one set by the folder itself does not. */
const FOLDER_SCOPES = new Set(["local", "worktree"]);
const LIMITS = { timeout: 5000, maxBuffer: 64 * 1024 * 1024 };

/** A checkout git can't be told to leave alone, so nothing is read from it. The message is for the user. */
export class UnsafeCheckout extends Error {}

const TOO_OLD = "This git is too old for RFE to switch off the checkout's filter programs, so the checkout was not read. Git 2.26 or newer can.";
const UNNAMEABLE = "This checkout defines a git filter whose name RFE cannot switch off, so the checkout was not read.";
/** Git's exit code for an option it does not know. */
const UNKNOWN_OPTION = 129;

function asArguments(settings: ReadonlyArray<readonly [string, string]>): string[] {
  return settings.flatMap(([key, value]) => ["-c", `${key}=${value}`]);
}

/** Errors of a git that never started; the command that follows meets the same one and reports it. */
const NOT_STARTED = new Set(["ENOENT", "EACCES", "ENOTDIR"]);

/**
 * What git prints, or "" when it ran and refused. A git that did not finish, or did not know what it was asked, throws,
 * so nothing is read unguarded.
 */
async function ask(args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  try {
    return (await execFileAsync("git", args, { ...LIMITS, env })).stdout;
  } catch (err) {
    const { code } = err as { code?: unknown };
    if ((typeof code === "number" && code !== UNKNOWN_OPTION) || NOT_STARTED.has(String(code))) return "";
    throw err;
  }
}

/** Names of the filter drivers the folder's own configuration defines. */
async function ownFilters(repoPath: string, env: NodeJS.ProcessEnv): Promise<string[]> {
  const query = ["-C", repoPath, "config", "--show-scope", "--name-only", "-z", "--get-regexp", "^filter\\."];
  const listed = await ask(query, env).catch((err: unknown) => {
    throw (err as { code?: unknown }).code === UNKNOWN_OPTION ? new UnsafeCheckout(TOO_OLD) : err;
  });
  const parts = listed.split("\0");
  const names: string[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const key = parts[i + 1]!;
    const end = key.lastIndexOf(".");
    // `filter.clean`, without a name, is no driver.
    if (FOLDER_SCOPES.has(parts[i]!) && end >= "filter.".length) names.push(key.slice("filter.".length, end));
  }
  return names;
}

/** Nested repositories the index records; `status` and `diff` run git inside them, under their configuration. */
async function nestedRepositories(repoPath: string, env: NodeJS.ProcessEnv): Promise<string[]> {
  const staged = await ask(["-C", repoPath, ...asArguments(ALWAYS_OFF), "--no-optional-locks", "ls-files", "--stage", "-z"], env);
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

export interface SafeGit {
  args: string[];
  env: NodeJS.ProcessEnv;
}

/** `diff` also takes programs from attributes and `diff.external`; these switches refuse both. */
const DIFF_SWITCHES = ["--no-ext-diff", "--no-textconv"];

async function filtersOff(repoPath: string, env: NodeJS.ProcessEnv): Promise<Array<[string, string]>> {
  const names = [...new Set(await filtersUnder(repoPath, env))];
  // `-c` splits at the first "=", so such a name can't be given.
  if (names.some((name) => name.includes("="))) throw new UnsafeCheckout(UNNAMEABLE);
  return names.flatMap((name): Array<[string, string]> => [
    [`filter.${name}.clean`, ""],
    [`filter.${name}.smudge`, ""],
    [`filter.${name}.process`, ""],
    [`filter.${name}.required`, "false"],
  ]);
}

/** Arguments and environment for one read-only git command on a folder that may be hostile. */
export async function safeGit(repoPath: string, [command, ...rest]: string[], base: NodeJS.ProcessEnv = process.env): Promise<SafeGit> {
  // No protocol is allowed, so a missing object can't start a fetch through a program the folder names.
  const env: NodeJS.ProcessEnv = { ...base, GIT_ALLOW_PROTOCOL: "" };
  const settings = READS_CONTENT.has(command!) ? [...ALWAYS_OFF, ...(await filtersOff(repoPath, env))] : ALWAYS_OFF;
  const switches = command === "diff" ? DIFF_SWITCHES : [];
  return { args: ["-C", repoPath, ...asArguments(settings), command!, ...switches, ...rest], env };
}
