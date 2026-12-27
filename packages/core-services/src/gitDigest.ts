import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";

const TIMEOUT_MS = 15_000;

export interface GitDigest {
  /** False when git printed nothing: no changes, or a folder where the command does not apply. */
  printed: boolean;
  digest: string;
}

/**
 * A digest that equals no other, for content that could not be read to its end. The cost is a rebuilt graph. The
 * alternative, a digest of what did arrive, would let a graph of older code be served as the current one.
 */
export function unrepeatable(): string {
  return `unread ${randomUUID()}`;
}

/** Digests what git prints without holding it, so the size of the output is no limit. */
export function gitDigest(repoPath: string, args: string[]): Promise<GitDigest> {
  return new Promise((resolve) => {
    const child = spawn("git", ["-C", repoPath, ...args], { stdio: ["ignore", "pipe", "ignore"], timeout: TIMEOUT_MS });
    const hash = createHash("sha256");
    let printed = false;
    child.stdout.on("data", (chunk: Buffer) => {
      printed = true;
      hash.update(chunk);
    });
    // No git at all is a folder without revisions, as before.
    child.on("error", () => resolve({ printed: false, digest: "" }));
    child.on("close", (code) => {
      const refused = code !== null && code !== 0 && !printed;
      if (code === 0 || refused) return resolve({ printed, digest: printed ? hash.digest("hex") : "" });
      resolve({ printed: true, digest: unrepeatable() });
    });
  });
}
