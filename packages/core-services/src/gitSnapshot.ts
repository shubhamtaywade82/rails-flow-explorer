import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gitDigest } from "./gitDigest.js";
import { safeGitArgs, safeGitEnv } from "./safeGit.js";
import { untrackedSourcesDigest } from "./untrackedSources.js";

const execFileAsync = promisify(execFile);

interface GitSnapshot {
  branch: string;
  revision: string;
  /** Why git did not read the checkout. The revision then matches no other. */
  unread?: string;
}

/** Room for the names of every changed file; Node's own limit of 1 MB turns a longer list into none. */
const MAX_GIT_OUTPUT = 64 * 1024 * 1024;

/** What git prints, or +fallback+ when it prints nothing or fails. */
export async function runGit(repoPath: string, args: string[], fallback: string): Promise<string> {
  try {
    const env = await safeGitEnv(repoPath, args[0]!);
    const { stdout } = await execFileAsync("git", ["-C", repoPath, ...safeGitArgs(args)], { timeout: 5000, maxBuffer: MAX_GIT_OUTPUT, env });
    return stdout.trim() || fallback;
  } catch {
    return fallback;
  }
}

/** What is said of a folder without a commit to name. */
export const NO_COMMIT: GitSnapshot = { branch: "local", revision: "working-tree" };
/** Git's name for a tree without files, which is what a repository has before its first commit. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/** The branch and the revision of the working tree as it stands; every change to it gives another revision. */
export async function readGitSnapshot(repoPath: string): Promise<GitSnapshot> {
  const branch = await runGit(repoPath, ["rev-parse", "--abbrev-ref", "HEAD"], NO_COMMIT.branch);
  const head = await runGit(repoPath, ["rev-parse", "--short", "HEAD"], NO_COMMIT.revision);
  const status = await gitDigest(repoPath, ["status", "--porcelain"]);
  if (!status.printed) return { branch, revision: head };
  const parts = [status];
  // A git that refused once would refuse again.
  if (!status.unread) {
    parts.push(await gitDigest(repoPath, ["diff", head === NO_COMMIT.revision ? EMPTY_TREE : "HEAD"]));
    parts.push(await untrackedSourcesDigest(repoPath));
  }
  const dirtyHash = createHash("sha256").update(parts.map((part) => part.digest).join("\n")).digest("hex").slice(0, 8);
  const reason = parts.find((part) => part.unread)?.unread;
  return { branch, revision: `${head}+dirty.${dirtyHash}`, ...(reason ? { unread: reason } : {}) };
}
