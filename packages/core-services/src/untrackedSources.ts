import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * What the analysis reads. Anything else is left out, because a file a tool writes on every call, such as a log in an
 * unignored state folder, would otherwise change the revision with every question and no graph would ever be reused.
 */
const SOURCES = ["*.rb", "*.rake", "*.ru", "*.gemspec", "*.erb", "*.haml", "*.slim", "*.jbuilder", "*.yml", "*.yaml", "Gemfile", "*/Gemfile"];

async function untrackedSources(repoPath: string): Promise<string[]> {
  const args = ["-C", repoPath, "ls-files", "--others", "--exclude-standard", "-z", "--", ...SOURCES];
  try {
    const { stdout } = await execFileAsync("git", args, { timeout: 5000, maxBuffer: 16 * 1024 * 1024 });
    return stdout.split("\0").filter(Boolean).sort();
  } catch {
    return [];
  }
}

/**
 * A digest of the source files git does not track, or "" when there are none. Neither `git diff HEAD` nor
 * `git status` shows their content, so without it a second edit to a new file keeps the revision of the first.
 */
export async function untrackedSourcesDigest(repoPath: string): Promise<string> {
  const files = await untrackedSources(repoPath);
  if (files.length === 0) return "";
  const hash = createHash("sha256");
  for (const file of files) {
    const content = await readFile(path.join(repoPath, file)).catch(() => "");
    hash.update(`${file}\0`).update(createHash("sha256").update(content).digest());
  }
  return hash.digest("hex");
}
