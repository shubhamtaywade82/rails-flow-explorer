import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { untrackedSourcesDigest } from "../src/untrackedSources.js";

let onStat: ((file: string) => void) | undefined;

vi.mock("node:fs/promises", async (original) => {
  const actual = await original<typeof import("node:fs/promises")>();
  return {
    ...actual,
    stat: async (...args: Parameters<typeof actual.stat>) => {
      const info = await actual.stat(...args);
      onStat?.(String(args[0]));
      return info;
    },
  };
});

let tmp: string | undefined;

afterEach(async () => {
  onStat = undefined;
  if (tmp) await rm(tmp, { recursive: true, force: true });
});

it("does not wait on an untracked file that becomes a pipe after it was looked at", async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-swap-"));
  execFileSync("git", ["init", "-q", tmp]);
  const file = path.join(tmp, "refund.rb");
  await writeFile(file, "class Refund; end\n");
  const before = await untrackedSourcesDigest(tmp);
  onStat = (seen) => {
    if (seen !== file) return;
    execFileSync("rm", [file]);
    execFileSync("mkfifo", [file]);
  };
  expect(await untrackedSourcesDigest(tmp)).not.toEqual(before);
}, 5000);
