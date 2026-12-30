import { execFileSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { CacheStore, RepoService } from "../src/index.js";

/** Sets $sub to git's subcommand: the first argument that is not -C, -c or the value of one. */
const FIND_SUBCOMMAND = `skip=; sub=; for a in "$@"; do if [ -n "$skip" ]; then skip=; continue; fi; case "$a" in -C|-c) skip=1;; *) sub="$a"; break;; esac; done`;

/** A git that will not answer says nothing about the checkout, so nothing cached may pass for current. */
describe("a checkout git does not read", () => {
  let tmp: string;
  let repo: string;
  let cache: CacheStore;
  let service: RepoService;
  let built: string[];

  const git = (...args: string[]): string =>
    execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const write = async (file: string, text: string): Promise<void> => {
    await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
    await writeFile(path.join(repo, file), text);
  };
  const ask = async (id: string): Promise<FeatureGraph> =>
    (await service.exploreGraph({ repoId: id, query: "refund", mode: "feature_flow" })).graph;
  /** Git's own switch for its ownership check, so the refusal is the real one. */
  const refuseOwnership = (): void => {
    vi.stubEnv("GIT_TEST_ASSUME_DIFFERENT_OWNER", "1");
    vi.stubEnv("GIT_CONFIG_GLOBAL", path.join(tmp, "gitconfig"));
    vi.stubEnv("GIT_CONFIG_SYSTEM", path.join(tmp, "no-system-config"));
  };
  const standInGit = async (body: string): Promise<void> => {
    const bin = path.join(tmp, "bin");
    await mkdir(bin);
    await writeFile(path.join(bin, "git"), `#!/bin/sh\n${body}\n`);
    await chmod(path.join(bin, "git"), 0o755);
    vi.stubEnv("PATH", `${bin}${path.delimiter}${process.env.PATH}`);
  };

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-refusal-"));
    repo = path.join(tmp, "app");
    await write("config/routes.rb", "Rails.application.routes.draw {}\n");
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "init");
    built = [];
    cache = new CacheStore(path.join(tmp, "cache.db"));
    service = new RepoService(cache, async (params): Promise<FeatureGraph> => {
      built.push(params.revision);
      const { repository, revision, query } = params;
      return { repository, revision, query, generatedAt: "2026-12-27T00:00:00.000Z", providers: ["fake"], nodes: [], edges: [], notes: ["from the provider"] };
    });
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    cache.close();
    await rm(tmp, { recursive: true, force: true });
  });

  it("never serves a cached graph when git refuses the folder for its owner, and says why", async () => {
    refuseOwnership();
    const { id } = await service.registerRepo(repo);
    const first = await ask(id);
    await write("app/models/refund.rb", "class Refund; end\n");
    const second = await ask(id);
    expect(second.revision).not.toBe(first.revision);
    expect(second.revision).toContain("+dirty.");
    expect(built).toHaveLength(2);
    expect(second.notes?.[0]).toMatch(/another account owns .*safe\.directory/);
    expect(second.notes).toContain("from the provider");
  });

  it("goes back to the cache, without the warning, once git reads the folder again", async () => {
    const { id } = await service.registerRepo(repo);
    await ask(id);
    refuseOwnership();
    await ask(id);
    vi.unstubAllEnvs();
    const graph = await ask(id);
    expect(built).toHaveLength(2);
    expect(graph.notes).toEqual(["from the provider"]);
  });

  it("does not touch git's configuration", async () => {
    refuseOwnership();
    const { id } = await service.registerRepo(repo);
    await ask(id);
    expect(() => execFileSync("git", ["config", "--global", "--list"], { stdio: "ignore" })).toThrow();
  });

  it("carries the reason on a changed impact and in the freshness report", async () => {
    refuseOwnership();
    const { id } = await service.registerRepo(repo);
    const report = await service.analyzeChangedImpact(id, "refund", ["app/models/refund.rb"]);
    expect(report.unverifiedNotes).toContainEqual(expect.stringMatching(/safe\.directory/));
    expect((await service.inspectFreshness())[0]).toMatchObject({ stale: true, unread: expect.stringMatching(/safe\.directory/) });
  });

  it("quotes git for any other refusal, on one bounded line", async () => {
    await standInGit(`printf 'fatal: bad\\033[31m index file\\nsecond line\\n%s' "$(head -c 5000 /dev/zero | tr '\\0' x)" >&2\nexit 128`);
    const { id } = await service.registerRepo(repo);
    const note = (await ask(id)).notes?.[0] ?? "";
    expect(note).toContain("fatal: bad");
    expect(note).toContain("index file");
    expect(note).toMatch(/^[ -~]+$/);
    expect(note).not.toMatch(/second line|xxxx/);
  });

  it("says that git was stopped when it is killed partway", async () => {
    const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    const { id } = await service.registerRepo(repo);
    await write("config/routes.rb", "Rails.application.routes.draw { root 'a#b' }\n");
    await standInGit(`${FIND_SUBCOMMAND}\n[ "$sub" = "diff" ] && printf 'half a diff' && kill -9 $$\nexec "${real}" "$@"`);
    const first = await ask(id);
    const second = await ask(id);
    expect(second.revision).not.toBe(first.revision);
    expect(second.notes?.[0]).toMatch(/stopped before it finished/);
  });

  it("does not take a checkout for a plain folder when its .git points nowhere, as a Windows worktree does on WSL", async () => {
    await rm(path.join(repo, ".git"), { recursive: true });
    await writeFile(path.join(repo, ".git"), "gitdir: C:/work/app/.git/worktrees/app\n");
    const { id } = await service.registerRepo(repo);
    const first = await ask(id);
    expect((await ask(id)).revision).not.toBe(first.revision);
    // Git 2.43 and 2.56 word this differently; what matters is that git is quoted.
    expect(first.notes?.[0]).toMatch(/^Git could not read this checkout: fatal: \S/);
  });

  it("still keeps the graph of a folder that is no git repository", async () => {
    await rm(path.join(repo, ".git"), { recursive: true });
    const { id } = await service.registerRepo(repo);
    const graph = await ask(id);
    await ask(id);
    expect(graph.revision).toBe("working-tree");
    expect(graph.notes).toEqual(["from the provider"]);
    expect(built).toHaveLength(1);
  });

  it("follows staged files before the first commit, and keeps their graph while nothing changes", async () => {
    await rm(path.join(repo, ".git"), { recursive: true });
    git("init", "-q");
    git("add", "-A");
    const { id } = await service.registerRepo(repo);
    const first = await ask(id);
    expect((await ask(id)).revision).toBe(first.revision);
    expect(first.notes).toEqual(["from the provider"]);
    await write("config/routes.rb", "Rails.application.routes.draw { root 'a#b' }\n");
    const second = await ask(id);
    expect(second.revision).not.toBe(first.revision);
    await write("config/routes.rb", "Rails.application.routes.draw { root 'c#d' }\n");
    expect((await ask(id)).revision).not.toBe(second.revision);
  });

  it("gates quality on the graph of the edited code, not on the one from before the edit", async () => {
    const { id } = await service.registerRepo(repo);
    await service.runQualityGate(id, "refund");
    await write("config/routes.rb", "Rails.application.routes.draw { root 'a#b' }\n");
    await service.runQualityGate(id, "refund");
    expect(built).toHaveLength(2);
  });
});
