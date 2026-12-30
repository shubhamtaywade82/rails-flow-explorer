import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { refusal, unread, type GitDigest } from "./gitDigest.js";
import { safeGitEnv } from "./safeGit.js";

const execFileAsync = promisify(execFile);

/**
 * What the analysis reads. Anything else is left out, because a file a tool writes on every call, such as a log in an
 * unignored state folder, would otherwise change the revision with every question and no graph would ever be reused.
 */
const SOURCES = ["*.rb", "*.rake", "*.ru", "*.gemspec", "*.erb", "*.haml", "*.slim", "*.jbuilder", "*.yml", "*.yaml", "Gemfile", "*/Gemfile"];
/** How much is read for one digest, over all files. What a file takes on disk is at least one block. */
const READ_BUDGET = 32 * 1024 * 1024;
const BLOCK = 4096;

/** The files git does not track, or why git did not name them all. */
async function untrackedSources(repoPath: string): Promise<string[] | GitDigest> {
  const args = ["-C", repoPath, "ls-files", "--others", "--exclude-standard", "-z", "--", ...SOURCES];
  try {
    const env = await safeGitEnv(repoPath, "ls-files");
    const { stdout } = await execFileAsync("git", args, { timeout: 5000, maxBuffer: 16 * 1024 * 1024, env });
    return stdout.split("\0").filter(Boolean).sort();
  } catch (err) {
    const { code, stderr } = err as { code?: unknown; stderr?: unknown };
    return unread(refusal(typeof code === "number" ? code : null, typeof stderr === "string" ? stderr : ""));
  }
}

interface Fingerprint {
  digest: string;
  spent: number;
}

const NOT_A_FILE: Fingerprint = { digest: "not a file", spent: 0 };

/**
 * The content of +file+ while the budget lasts, and after that its size and times, which every write changes. A link
 * to a device or a pipe is never read, because that may not end. The first look keeps a device from being opened at
 * all; the second is on the open handle, so a file swapped for a pipe in between can't be read either, and opening
 * without blocking doesn't wait for a pipe's writer.
 */
async function fingerprint(file: string, budget: number): Promise<Fingerprint> {
  const seen = await stat(file).catch(() => null);
  if (!seen?.isFile()) return NOT_A_FILE;
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK).catch(() => null);
  if (!handle) return { digest: "unreadable", spent: 0 };
  try {
    const info = await handle.stat({ bigint: true });
    if (!info.isFile()) return NOT_A_FILE;
    const cost = Math.max(Number(info.size), BLOCK);
    if (cost > budget) return { digest: `${info.ino} ${info.size} ${info.mtimeNs} ${info.ctimeNs}`, spent: 0 };
    return { digest: createHash("sha256").update(await handle.readFile()).digest("hex"), spent: cost };
  } finally {
    await handle.close();
  }
}

/**
 * A digest of the source files git does not track, "" when there are none. Neither `git diff HEAD` nor
 * `git status` shows their content, so without it a second edit to a new file keeps the revision of the first.
 */
export async function untrackedSourcesDigest(repoPath: string): Promise<GitDigest> {
  const files = await untrackedSources(repoPath);
  if (!Array.isArray(files)) return files;
  if (files.length === 0) return { printed: false, digest: "" };
  const hash = createHash("sha256");
  let budget = READ_BUDGET;
  for (const file of files) {
    const { digest, spent } = await fingerprint(path.join(repoPath, file), budget);
    budget -= spent;
    hash.update(`${file}\0${digest}\0`);
  }
  return { printed: true, digest: hash.digest("hex") };
}
