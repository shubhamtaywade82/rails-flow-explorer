import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scanYardDocs } from "../src/yardDocs/scan.js";

// These tests put a fake `yard` on PATH that records how it was invoked. They run without the yard gem,
// so the invocation contract (the isolation flags, the database location, the working directory and the
// environment) is enforced in CI, where the real-YARD suite skips.

const scratch: string[] = [];

async function scratchDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

/** Create a repository with an app directory and a fake `yard` on PATH that writes its argv, cwd and RUBYOPT to files. */
async function fakeYardRepo(): Promise<{ repo: string; stateRoot: string; record: string }> {
  const root = await scratchDir("rfe-yard-invoke-");
  const bin = path.join(root, "bin");
  const repo = path.join(root, "repo");
  const record = path.join(root, "record");
  await mkdir(bin);
  await mkdir(path.join(repo, "app"), { recursive: true });
  const script = [
    "#!/bin/sh",
    `mkdir -p "${record}"`,
    `printf '%s\\n' "$@" > "${record}/argv"`,
    `pwd > "${record}/cwd"`,
    `printf '%s' "\${RUBYOPT-unset}" > "${record}/rubyopt"`,
    "exit 0",
    "",
  ].join("\n");
  await writeFile(path.join(bin, "yard"), script, { mode: 0o755 });
  vi.stubEnv("PATH", `${bin}${path.delimiter}${process.env.PATH ?? ""}`);
  return { repo, stateRoot: path.join(root, "state"), record };
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("scanYardDocs invocation contract (fake yard, no yard gem required)", () => {
  it("passes --no-yardopts and a per-scan --db outside the repository, and documents only app", async () => {
    const { repo, stateRoot, record } = await fakeYardRepo();
    await scanYardDocs(repo, stateRoot);
    const argv = (await readFile(path.join(record, "argv"), "utf8")).trim().split("\n");
    expect(argv.slice(0, 2)).toEqual(["doc", "--no-yardopts"]);
    expect(argv.at(-1)).toBe("app");
    const db = argv[argv.indexOf("--db") + 1] ?? "";
    expect(db.startsWith(stateRoot + path.sep)).toBe(true);
    expect(db.startsWith(repo)).toBe(false);
  });

  it("runs yard inside the repository, so relative file paths in the registry are repo-relative", async () => {
    const { repo, stateRoot, record } = await fakeYardRepo();
    await scanYardDocs(repo, stateRoot);
    const cwd = (await readFile(path.join(record, "cwd"), "utf8")).trim();
    expect(cwd).toBe(await realpath(repo));
  });

  it("does not pass RUBYOPT from the parent environment to the child", async () => {
    const { repo, stateRoot, record } = await fakeYardRepo();
    vi.stubEnv("RUBYOPT", "-rnot-allowed");
    await scanYardDocs(repo, stateRoot);
    expect(await readFile(path.join(record, "rubyopt"), "utf8")).toBe("unset");
  });

  it("leaves no run directory behind after the scan", async () => {
    const { repo, stateRoot } = await fakeYardRepo();
    await scanYardDocs(repo, stateRoot);
    expect(await readdir(stateRoot)).toEqual([]);
  });
});
