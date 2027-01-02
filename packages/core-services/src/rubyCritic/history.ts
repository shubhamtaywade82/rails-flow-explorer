import { constants } from "node:fs";
import { copyFile, mkdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * RubyCritic counts churn by running git inside the analyzed folder, and that folder's `.git/config` can name programs
 * git runs while reading history: `gpg.program` for a signed commit, `core.sshCommand` or `uploadpack` to fetch a file
 * a partial clone lacks. A folder that arrives with its own `.git` chooses them. So git gets a directory of RFE's own,
 * which borrows the history and none of the settings.
 */
const LINKED = ["objects", "refs", "reftable"];
const COPIED = ["HEAD", "packed-refs", "shallow"];
const MAX_COPIED_BYTES = 64 * 1024 * 1024;

/** The `.git` folder RubyCritic would find: the first one above the target. A `.git` file is not one to RubyCritic. */
async function findDotGit(from: string): Promise<string | undefined> {
  for (let current = from; ; current = path.dirname(current)) {
    const candidate = path.join(current, ".git");
    if ((await stat(candidate).catch(() => null))?.isDirectory()) return candidate;
    if (current === path.dirname(current)) return undefined;
  }
}

/** True for a plain file of a sane size. A pipe or a device must never be opened. */
async function isReadable(file: string): Promise<boolean> {
  const info = await stat(file).catch(() => null);
  return info !== null && info.isFile() && info.size <= MAX_COPIED_BYTES;
}

/** Our own config, keeping only what is needed to read the history at all: its hash and ref format. */
function historyConfig(theirs: string): string {
  const extensions: string[] = [];
  if (/^\s*objectformat\s*=\s*sha256\s*$/im.test(theirs)) extensions.push("\tobjectformat = sha256");
  if (/^\s*refstorage\s*=\s*reftable\s*$/im.test(theirs)) extensions.push("\trefstorage = reftable");
  const core = `[core]\n\trepositoryformatversion = ${extensions.length > 0 ? 1 : 0}\n\tbare = false\n`;
  return extensions.length > 0 ? `${core}[extensions]\n${extensions.join("\n")}\n` : core;
}

async function borrow(dotGit: string, own: string): Promise<void> {
  await mkdir(own);
  for (const name of COPIED) {
    const source = path.join(dotGit, name);
    if (await isReadable(source)) await copyFile(source, path.join(own, name), constants.COPYFILE_EXCL);
  }
  for (const name of LINKED) {
    const source = path.join(dotGit, name);
    // A junction needs no privilege on Windows; elsewhere the type is ignored.
    if ((await stat(source).catch(() => null))?.isDirectory()) await symlink(source, path.join(own, name), "junction");
  }
  const config = path.join(dotGit, "config");
  await writeFile(path.join(own, "config"), historyConfig((await isReadable(config)) ? await readFile(config, "utf8") : ""));
  // Held for the whole run, so no git command can change the work tree.
  await writeFile(path.join(own, "index.lock"), "");
}

/**
 * The environment that points every git command RubyCritic runs at a repository of RFE's own. Without history to
 * borrow, git is pointed at nothing and churn is not counted.
 */
export async function historyEnv(target: string, runDir: string): Promise<Record<string, string>> {
  // No protocol is allowed, so a missing object is never fetched.
  const base = { GIT_ALLOW_PROTOCOL: "" };
  const nothing = { ...base, GIT_DIR: path.join(runDir, "no-repository") };
  const dotGit = await findDotGit(target);
  if (!dotGit) return nothing;
  const own = path.join(runDir, "history.git");
  try {
    await borrow(dotGit, own);
  } catch {
    return nothing;
  }
  return { ...base, GIT_DIR: own, GIT_WORK_TREE: path.dirname(dotGit) };
}
