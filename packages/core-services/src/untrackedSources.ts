import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { unrepeatable } from "./gitDigest.js";

const execFileAsync = promisify(execFile);

/**
 * What the analysis reads. Anything else is left out, because a file a tool writes on every call, such as a log in an
 * unignored state folder, would otherwise change the revision with every question and no graph would ever be reused.
 */
const SOURCES = ["*.rb", "*.rake", "*.ru", "*.gemspec", "*.erb", "*.haml", "*.slim", "*.jbuilder", "*.yml", "*.yaml", "Gemfile", "*/Gemfile"];
/** How much is read for one digest, over all files. What a file takes on disk is at least one block. */
const READ_BUDGET = 32 * 1024 * 1024;
const BLOCK = 4096;

/** The files git does not track, or null when git was stopped before it had named them all. */
async function untrackedSources(repoPath: string): Promise<string[] | null> {
  const args = ["-C", repoPath, "ls-files", "--others", "--exclude-standard", "-z", "--", ...SOURCES];
  try {
    const { stdout } = await execFileAsync("git", args, { timeout: 5000, maxBuffer: 16 * 1024 * 1024 });
    return stdout.split("\0").filter(Boolean).sort();
  } catch (err) {
    // An exit code is git's own answer, as in a folder that is no repository. Anything else cut the list short.
    return typeof (err as { code?: unknown }).code === "number" ? [] : null;
  }
}

/**
 * The content of +file+ while the budget lasts, and after that its size and times, which every write changes. A link
 * to a device or a pipe is never opened, because reading one may not end.
 */
async function fingerprint(file: string, budget: number): Promise<{ digest: string; spent: number }> {
  const info = await stat(file, { bigint: true }).catch(() => null);
  if (!info?.isFile()) return { digest: "not a file", spent: 0 };
  const cost = Math.max(Number(info.size), BLOCK);
  if (cost > budget) return { digest: `${info.ino} ${info.size} ${info.mtimeNs} ${info.ctimeNs}`, spent: 0 };
  const content = await readFile(file).catch(() => "");
  return { digest: createHash("sha256").update(content).digest("hex"), spent: cost };
}

/**
 * A digest of the source files git does not track, or "" when there are none. Neither `git diff HEAD` nor
 * `git status` shows their content, so without it a second edit to a new file keeps the revision of the first.
 */
export async function untrackedSourcesDigest(repoPath: string): Promise<string> {
  const files = await untrackedSources(repoPath);
  if (files === null) return unrepeatable();
  if (files.length === 0) return "";
  const hash = createHash("sha256");
  let budget = READ_BUDGET;
  for (const file of files) {
    const { digest, spent } = await fingerprint(path.join(repoPath, file), budget);
    budget -= spent;
    hash.update(`${file}\0${digest}\0`);
  }
  return hash.digest("hex");
}
