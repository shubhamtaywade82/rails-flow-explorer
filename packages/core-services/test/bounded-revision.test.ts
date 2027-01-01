import { execFileSync } from "node:child_process";
import { appendFile, chmod, mkdir, mkdtemp, rm, symlink, truncate, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { CacheStore, RepoService } from "../src/index.js";

const MB = 1024 * 1024;

/** Sets $sub to git's subcommand: the first argument that is not -C, -c or the value of one. */
const FIND_SUBCOMMAND = `skip=; sub=; for a in "$@"; do if [ -n "$skip" ]; then skip=; continue; fi; case "$a" in -C|-c) skip=1;; *) sub="$a"; break;; esac; done`;

/** The revision keys the graph cache, so a change it misses serves an older graph as the current one. */
describe("the revision of a checkout with a great deal of uncommitted work", () => {
  let tmp: string;
  let repo: string;
  let cache: CacheStore;
  let service: RepoService;
  let built: string[];
  const searchPath = process.env.PATH;

  const git = (...args: string[]): void => {
    execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { stdio: "ignore" });
  };
  const write = async (file: string, text: string): Promise<void> => {
    await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
    await writeFile(path.join(repo, file), text);
  };
  const revision = async (id: string): Promise<string> =>
    (await service.exploreGraph({ repoId: id, query: "refund", mode: "feature_flow" })).graph.revision;
  /** Puts a git in front of the real one that dies on +subcommand+, as one killed for taking too long does. */
  const killGitOn = async (subcommand: string): Promise<void> => {
    const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    const bin = path.join(tmp, "bin");
    await mkdir(bin);
    await writeFile(path.join(bin, "git"), `#!/bin/sh\n${FIND_SUBCOMMAND}\n[ "$sub" = "${subcommand}" ] && kill -9 $$\nexec "${real}" "$@"\n`);
    await chmod(path.join(bin, "git"), 0o755);
    process.env.PATH = `${bin}${path.delimiter}${searchPath}`;
  };

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-bounded-"));
    repo = path.join(tmp, "app");
    await write("config/routes.rb", "Rails.application.routes.draw {}\n");
    await write("app/models/order.rb", "class Order; end\n");
    await write("db/seeds.txt", "seed\n");
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "init");
    built = [];
    cache = new CacheStore(path.join(tmp, "cache.db"));
    service = new RepoService(cache, async (params): Promise<FeatureGraph> => {
      built.push(params.revision);
      return { ...params, generatedAt: "2026-12-27T00:00:00.000Z", providers: ["fake"], nodes: [], edges: [] };
    });
  });

  afterEach(async () => {
    process.env.PATH = searchPath;
    cache.close();
    await rm(tmp, { recursive: true, force: true });
  });

  it("changes when a file is edited again beside a diff of several megabytes", async () => {
    const { id } = await service.registerRepo(repo);
    await write("db/seeds.txt", "a changed line\n".repeat(200_000));
    await write("app/models/order.rb", "class Order; def total = 1; end\n");
    const first = await revision(id);
    await write("app/models/order.rb", "class Order; def total = 2; end\n");
    expect(await revision(id)).not.toBe(first);
    expect(built).toHaveLength(2);
    await write("app/models/order.rb", "class Order; def total = 1; end\n");
    expect(await revision(id)).toBe(first);
    expect(built).toHaveLength(2);
  });

  it("is not that of a clean checkout when the list of changed files alone is over a megabyte", async () => {
    const { id, revision: clean } = await service.registerRepo(repo);
    const folder = path.join(repo, "docs");
    await mkdir(folder);
    const name = "n".repeat(230);
    await Promise.all(Array.from({ length: 5000 }, (_, i) => writeFile(path.join(folder, `${name}${i}`), "")));
    git("add", "-A");
    expect(await revision(id)).not.toBe(clean);
    expect((await service.analyzeChangedImpact(id, "refund")).changedFiles).toHaveLength(5000);
  }, 20_000);

  it.each(["status", "diff", "ls-files"])("never repeats when git is killed during %s, so no older graph is taken for current", async (subcommand) => {
    const { id } = await service.registerRepo(repo);
    await write("app/models/order.rb", "class Order; def total = 1; end\n");
    await killGitOn(subcommand);
    const first = await revision(id);
    expect(first).toContain("+dirty.");
    expect(await revision(id)).not.toBe(first);
    expect(built).toHaveLength(2);
  });

  it("does not read an untracked link to a device or a pipe", async () => {
    const { id } = await service.registerRepo(repo);
    execFileSync("mkfifo", [path.join(tmp, "pipe")]);
    await symlink(path.join(tmp, "pipe"), path.join(repo, "app/models/pipe.rb"));
    await symlink("/dev/null", path.join(repo, "app/models/device.rb"));
    await symlink(path.join(tmp, "nowhere"), path.join(repo, "app/models/gone.rb"));
    const first = await revision(id);
    expect(await revision(id)).toBe(first);
    expect(built).toHaveLength(1);
  });

  it("changes when the file an untracked link points at does", async () => {
    const { id } = await service.registerRepo(repo);
    await writeFile(path.join(tmp, "shared.rb"), "class Shared; end\n");
    await symlink(path.join(tmp, "shared.rb"), path.join(repo, "app/models/shared.rb"));
    const first = await revision(id);
    await writeFile(path.join(tmp, "shared.rb"), "class Shored; end\n");
    expect(await revision(id)).not.toBe(first);
  });

  it("changes with an untracked file too large to read, and still sees the small ones beside it", async () => {
    const { id } = await service.registerRepo(repo);
    const huge = path.join(repo, "config/huge.yml");
    await writeFile(huge, "a: 1\n");
    // Sparse, so it takes no disk. Node refuses to read a file of this size whole.
    await truncate(huge, 6 * 1024 * MB);
    await write("app/models/refund.rb", "class Refund; end\n");
    const first = await revision(id);
    expect(await revision(id)).toBe(first);
    await appendFile(huge, "b: 2\n");
    const second = await revision(id);
    expect(second).not.toBe(first);
    await write("app/models/refund.rb", "class Refind; end\n");
    expect(await revision(id)).not.toBe(second);
  });

  it("changes when a large untracked file is rewritten at the same size", async () => {
    const { id } = await service.registerRepo(repo);
    await write("config/large.yml", "a".repeat(40 * MB));
    const first = await revision(id);
    await write("config/large.yml", "b".repeat(40 * MB));
    expect(await revision(id)).not.toBe(first);
  });
});
