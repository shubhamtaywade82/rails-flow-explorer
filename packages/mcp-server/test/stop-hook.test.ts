import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { parseStopHookOptions, runStopHook } from "../src/stopHook.js";

const execFileAsync = promisify(execFile);
const scratch: string[] = [];
afterEach(async () => {
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("stop hook", () => {
  it("parses hook options", () => {
    const options = parseStopHookOptions(
      ["--stop-hook", "--repo", ".", "--baseline", ".rfe-baseline.json", "--ratchet", "--base", "origin/main"],
      process.env,
      "/workspace",
    );
    expect(options.repoPath).toBe("/workspace");
    expect(options.baselinePath).toBe("/workspace/.rfe-baseline.json");
    expect(options.ratchet).toBe(true);
    expect(options.base).toBe("origin/main");
  });

  it("exits 0 silently for a non-Rails directory", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rfe-stop-"));
    scratch.push(root);
    const code = await runStopHook({ repoPath: root }, process.env, JSON.stringify({ cwd: root }));
    expect(code).toBe(0);
  });

  it("exits 0 when the changed-files gate passes", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rfe-stop-rails-"));
    scratch.push(root);
    const repo = path.join(root, "app");
    await mkdir(path.join(repo, "config"), { recursive: true });
    await writeFile(path.join(repo, "config/routes.rb"), "Rails.application.routes.draw {}\n");
    await execFileAsync("git", ["init"], { cwd: repo });
    await execFileAsync("git", ["config", "user.email", "test@example.com"], { cwd: repo });
    await execFileAsync("git", ["config", "user.name", "Test"], { cwd: repo });
    await execFileAsync("git", ["add", "-A"], { cwd: repo });
    await execFileAsync("git", ["commit", "-m", "init"], { cwd: repo });
    const code = await runStopHook({ repoPath: repo }, process.env, JSON.stringify({ cwd: repo }));
    expect(code).toBe(0);
  });
});
