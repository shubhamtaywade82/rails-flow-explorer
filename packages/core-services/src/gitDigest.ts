import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { access } from "node:fs/promises";
import path from "node:path";
import { safeGit, UnsafeCheckout } from "./safeGit.js";

const TIMEOUT_MS = 15_000;
const MAX_REASON = 200;
/** What git says when it found no repository here or above. One it found but cannot follow is named instead. */
const NO_REPOSITORY = /not a git repository \(or any/;
const OTHER_OWNER = /dubious ownership/;

export interface GitDigest {
  /** False when git printed nothing: no changes, or a folder that is no git repository. */
  printed: boolean;
  digest: string;
  /** Why git's answer is missing or cut short. The digest then equals no other. */
  unread?: string;
}

/**
 * What stands in for content that could not be read to its end. Its digest equals no other. The cost is a rebuilt
 * graph. The alternative, a digest of what did arrive, would let a graph of older code be served as the current one.
 */
export function unread(reason: string): GitDigest & { unread: string } {
  return { printed: true, digest: `unread ${randomUUID()}`, unread: reason };
}

/** Git's own first line, without control characters and bounded, because it can quote names from the repository. */
function firstLine(stderr: string): string {
  const line = stderr.split("\n").find((text) => text.trim() !== "") ?? "";
  // eslint-disable-next-line no-control-regex
  return line.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").trim().slice(0, MAX_REASON);
}

/** Says what is wrong and who can change it. Git's settings are the user's; nothing here writes them. */
export function refusal(code: number | null, stderr: string): string {
  if (code === null) return "Git was stopped before it finished reading this checkout.";
  if (OTHER_OWNER.test(stderr)) {
    return "Git refuses to read this checkout, because another account owns the folder (git calls it dubious ownership). Its owner can change that, or the user can trust the folder in git's safe.directory setting.";
  }
  return `Git could not read this checkout: ${firstLine(stderr) || `exit code ${code}`}.`;
}

/** A folder without a repository has no revisions to miss. One with a .git that git can't use has. */
async function withoutRepository(repoPath: string, reason: string): Promise<GitDigest> {
  const hasGit = await access(path.join(repoPath, ".git")).then(() => true, () => false);
  return hasGit ? unread(reason) : { printed: false, digest: "" };
}

/** Digests what git prints without holding it, so the size of the output is no limit. */
export async function gitDigest(repoPath: string, args: string[]): Promise<GitDigest> {
  // The reason is recognised by git's English words.
  const base = { ...process.env, LC_ALL: "C", LANGUAGE: "C" };
  const git = await safeGit(repoPath, args, base).catch((err: unknown) => (err instanceof UnsafeCheckout ? err : null));
  if (git instanceof UnsafeCheckout) return unread(git.message);
  if (!git) return unread(refusal(null, ""));
  return new Promise((resolve) => {
    const child = spawn("git", git.args, { stdio: ["ignore", "pipe", "pipe"], timeout: TIMEOUT_MS, env: git.env });
    const hash = createHash("sha256");
    let printed = false;
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      printed = true;
      hash.update(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < 4096) stderr += chunk.toString("utf8");
    });
    child.on("error", () => resolve(withoutRepository(repoPath, "Git could not be started, so this checkout could not be read.")));
    child.on("close", (code) => {
      if (code === 0) return resolve({ printed, digest: printed ? hash.digest("hex") : "" });
      const reason = refusal(code, stderr);
      resolve(code !== null && NO_REPOSITORY.test(stderr) ? withoutRepository(repoPath, reason) : unread(reason));
    });
  });
}
