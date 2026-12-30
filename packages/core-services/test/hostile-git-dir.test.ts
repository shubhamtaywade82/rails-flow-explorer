import { execFileSync } from "node:child_process";
import { access, chmod, mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readGitSnapshot } from "../src/gitSnapshot.js";
import { changedFilesAgainst } from "../src/repoService.js";

/**
 * An analyzed folder can arrive with its own `.git` directory (an unpacked archive). Nothing that directory
 * configures may start a program while the folder is being read.
 */
let root: string;
let repo: string;
let marker: string;
let program: string;
const realGit = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();

/** Puts a script in front of git on PATH, to stand in for an older git that lacks something. */
async function olderGit(script: string): Promise<void> {
  const bin = path.join(root, "bin");
  await write(path.join(bin, "git"), `#!/bin/sh\n${script}\nexec '${realGit}' "$@"\n`);
  await chmod(path.join(bin, "git"), 0o755);
  vi.stubEnv("PATH", `${bin}${path.delimiter}${process.env.PATH ?? ""}`);
}

function git(cwd: string, ...args: string[]): string {
  const identity = ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false"];
  return execFileSync("git", ["-C", cwd, ...identity, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

async function write(file: string, text: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
}

async function commitAll(cwd: string): Promise<void> {
  git(cwd, "add", "-A");
  git(cwd, "commit", "-qm", "init");
}

/** Changes content and time, so git has to read the file again. */
async function edit(file: string): Promise<void> {
  await write(file, "class Order; def total = 1; end\n");
  const later = new Date(Date.now() + 60_000);
  await utimes(file, later, later);
}

async function ran(): Promise<boolean> {
  return access(marker).then(() => true, () => false);
}

/** Read the folder the two ways the server does. */
async function readFolder(): Promise<{ revision: string; unread?: string; changed: string[] }> {
  const snapshot = await readGitSnapshot(repo);
  const changed = await changedFilesAgainst(repo);
  return { ...snapshot, changed };
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "rfe-hostile-git-"));
  repo = path.join(root, "app");
  marker = path.join(root, "ran");
  program = path.join(root, "program.sh");
  await writeFile(program, `#!/bin/sh\nprintf ran >> '${marker}'\ncat "$@" 2>/dev/null\n`);
  await chmod(program, 0o755);
  await write(path.join(repo, "app/models/order.rb"), "class Order; end\n");
  git(root, "init", "-q", repo);
  await commitAll(repo);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe.each([
  ["this git", ""],
  // Before git 2.31 these variables mean nothing, so no protection may depend on them.
  ["a git that ignores GIT_CONFIG_COUNT", "unset GIT_CONFIG_COUNT"],
])("a checkout's own git settings cannot start a program, with %s", (_git, script) => {
  beforeEach(async () => {
    if (script) await olderGit(script);
  });

  it("ignores core.fsmonitor", async () => {
    git(repo, "config", "core.fsmonitor", program);
    await edit(path.join(repo, "app/models/order.rb"));
    const answer = await readFolder();
    expect(await ran()).toBe(false);
    expect(answer.changed).toContain("app/models/order.rb");
  });

  it("ignores hooks", async () => {
    const hook = path.join(repo, ".git/hooks/post-index-change");
    await write(hook, `#!/bin/sh\nprintf ran >> '${marker}'\n`);
    await chmod(hook, 0o755);
    const later = new Date(Date.now() + 60_000);
    await utimes(path.join(repo, "app/models/order.rb"), later, later);
    await readFolder();
    expect(await ran()).toBe(false);
  });

  it.each([
    ["diff.external", "diff.external", ""],
    ["a textconv driver", "diff.hostile.textconv", "*.rb diff=hostile\n"],
    ["a clean filter", "filter.hostile.clean", "*.rb filter=hostile\n"],
    ["a filter process", "filter.hostile.process", "*.rb filter=hostile\n"],
  ])("ignores %s", async (_name, key, attributes) => {
    git(repo, "config", key, program);
    if (key.startsWith("filter.")) git(repo, "config", "filter.hostile.required", "true");
    await write(path.join(repo, ".git/info/attributes"), attributes);
    await edit(path.join(repo, "app/models/order.rb"));
    const answer = await readFolder();
    expect(await ran()).toBe(false);
    expect(answer.unread).toBeUndefined();
    expect(answer.revision).toContain("+dirty.");
    expect(answer.changed).toContain("app/models/order.rb");
  });

  it("ignores a filter configured only inside a nested repository", async () => {
    const inner = path.join(repo, "vendor/inner");
    await write(path.join(inner, "lib.rb"), "class Inner; end\n");
    git(root, "init", "-q", inner);
    await commitAll(inner);
    await commitAll(repo);
    git(inner, "config", "filter.hostile.clean", program);
    await write(path.join(inner, ".git/info/attributes"), "*.rb filter=hostile\n");
    // Same size as before, so git has to run the filter to learn whether the content changed.
    const later = new Date(Date.now() + 60_000);
    await write(path.join(inner, "lib.rb"), "class Outer; end\n");
    await utimes(path.join(inner, "lib.rb"), later, later);
    await readFolder();
    expect(await ran()).toBe(false);
  });

  it("does not fetch a missing object through a program the checkout names", async () => {
    const blob = git(repo, "rev-parse", "HEAD:app/models/order.rb").trim();
    git(repo, "config", "core.repositoryformatversion", "1");
    git(repo, "config", "extensions.partialClone", "origin");
    git(repo, "config", "remote.origin.url", path.join(root, "elsewhere"));
    git(repo, "config", "remote.origin.promisor", "true");
    git(repo, "config", "remote.origin.uploadpack", program);
    await rm(path.join(repo, ".git/objects", blob.slice(0, 2), blob.slice(2)));
    await edit(path.join(repo, "app/models/order.rb"));
    await readFolder();
    expect(await ran()).toBe(false);
  });
});

describe("a checkout whose programs cannot be switched off is not read", () => {
  beforeEach(async () => {
    await write(path.join(repo, ".git/info/attributes"), "*.rb filter=a=b\n");
  });

  it("says so for a filter name that -c cannot carry", async () => {
    git(repo, "config", "filter.a=b.clean", program);
    await edit(path.join(repo, "app/models/order.rb"));
    const answer = await readFolder();
    expect(await ran()).toBe(false);
    expect(answer.unread).toMatch(/filter/);
    expect(answer.changed).toEqual([]);
  });

  it("says so when git cannot tell which filters are the checkout's", async () => {
    await olderGit('for arg in "$@"; do [ "$arg" = "--show-scope" ] && exit 129; done');
    git(repo, "config", "filter.a=b.clean", program);
    await edit(path.join(repo, "app/models/order.rb"));
    const answer = await readFolder();
    expect(await ran()).toBe(false);
    expect(answer.unread).toMatch(/too old/);
  });
});
