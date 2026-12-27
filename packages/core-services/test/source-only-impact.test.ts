import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { CacheStore, RepoService, type GraphFetcher } from "../src/index.js";

const RUBY_WITH_PRISM = spawnSync("ruby", ["-rprism", "-e", "exit 0"]).status === 0;

const APP: Record<string, string> = {
  "config/routes.rb": "Rails.application.routes.draw {}\n",
  "app/models/refund.rb": "class Refund < ApplicationRecord\n  class Error < StandardError; end\nend\n",
  "app/services/billing/issue_refund.rb": "module Billing\n  class IssueRefund\n    def call = Refund.create!\n  end\nend\n",
  "app/services/billing/close_account.rb": "module Billing\n  class CloseAccount\n    def call = IssueRefund.new.call\n  end\nend\n",
  "app/jobs/refund_job.rb": "class RefundJob\n  def perform = Refund.new\nrescue Refund::Error\nend\n",
  "app/lib/activitypub/parser.rb": "class ActivityPub::Parser\nend\n",
  "app/services/fetch.rb": "class Fetch\n  def call = ActivityPub::Parser.new\nend\n",
  "lib/odd_name.rb": "class SomethingElse\nend\n",
  "spec/models/refund_spec.rb": "RSpec.describe Refund do\nend\n",
};

const PROVIDER_NODES: FeatureGraph["nodes"] = [
  { id: "model:Refund", kind: "model", label: "Refund", file: "app/models/refund.rb", metadata: {}, evidence: [] },
  { id: "job:RefundJob", kind: "job", label: "RefundJob", file: "app/jobs/refund_job.rb", metadata: {}, evidence: [] },
];

describe.skipIf(!RUBY_WITH_PRISM)("the source-only impact of a change (requires ruby with prism)", () => {
  let tmp: string;
  let repo: string;
  let cache: CacheStore;
  let service: RepoService;
  let id: string;
  const fetchGraph = vi.fn<GraphFetcher>(async ({ repository, revision, query }) => ({
    repository, revision, query, generatedAt: "2026-12-27T00:00:00.000Z", providers: ["rails-ai-context"], nodes: PROVIDER_NODES,
    edges: [{ id: "e1", source: "job:RefundJob", target: "model:Refund", kind: "calls", confidence: "inferred", evidence: [] }],
  }));

  const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.email=t@example.com", "-c", "user.name=t", ...args], { stdio: "pipe" });
  const write = async (file: string, text: string) => {
    await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
    await writeFile(path.join(repo, file), text);
  };

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-source-only-"));
    repo = path.join(tmp, "shop");
    for (const [file, text] of Object.entries(APP)) await write(file, text);
    git("init", "-q");
    git("add", "-A");
    git("commit", "-q", "-m", "init");
    cache = new CacheStore(path.join(tmp, "cache.db"));
    service = new RepoService(cache, fetchGraph, { mode: "off", stateRoot: tmp });
    id = (await service.registerRepo(repo)).id;
    fetchGraph.mockClear();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    cache.close();
    await rm(tmp, { recursive: true, force: true });
  });

  it("gives the changed class, its confirmed callers and its tests without asking the provider", async () => {
    await write("app/models/refund.rb", `${APP["app/models/refund.rb"]}# edited\n`);
    const report = await service.analyzeChangedSource(id, ["app/models/refund.rb"]);
    expect(report.scope).toBe("source");
    expect(report.changedFiles).toEqual(["app/models/refund.rb"]);
    expect(report.matchedSymbols).toMatchObject([{ id: "model:Refund", kind: "model", label: "Refund", file: "app/models/refund.rb", startLine: 1, endLine: 3 }]);
    expect(report.directCallers.map((c) => [c.file, c.verification, c.lines])).toEqual([
      ["app/jobs/refund_job.rb", "confirmed", [2]],
      ["app/services/billing/issue_refund.rb", "confirmed", [3]],
      ["spec/models/refund_spec.rb", "confirmed", [1]],
    ]);
    expect(report.relatedTests.map((t) => t.file)).toEqual(["spec/models/refund_spec.rb"]);
    expect(report.verification).toMatchObject({ status: "ok", confirmed: 3, unverified: 0 });
    expect(fetchGraph).not.toHaveBeenCalled();
  });

  it("names the lists it did not compute and leaves them out, so none reads as empty", async () => {
    const report = await service.analyzeChangedSource(id, ["app/models/refund.rb"]);
    expect(report.notComputed).toEqual(["transitiveCallers", "mixinConsumers", "dataDependents", "textualReferences"]);
    for (const key of report.notComputed) expect(report).not.toHaveProperty(key);
    expect(report.unverifiedNotes.join(" ")).toMatch(/source only.*tests that never name the class/i);
    expect(report.verification.limitations.join(" ")).not.toMatch(/provider graph/);
  });

  it("has the full answer's revision, and neither answer is served for the other", async () => {
    await write("app/models/refund.rb", `${APP["app/models/refund.rb"]}# edited\n`);
    const quick = await service.analyzeChangedSource(id, ["app/models/refund.rb"]);
    const full = await service.analyzeChangedImpact(id, "Refund", ["app/models/refund.rb"]);
    expect(fetchGraph).toHaveBeenCalledTimes(1);
    expect(quick.revision).toMatch(/\+dirty\./);
    expect(full.revision).toBe(quick.revision);
    const again = await service.analyzeChangedSource(id, ["app/models/refund.rb"]);
    expect(again.scope).toBe("source");
    expect(full).not.toHaveProperty("scope");
    expect(full.transitiveCallers.map((c) => c.file)).toEqual(["app/services/billing/close_account.rb"]);

    const confirmed = full.directCallers.filter((c) => "verification" in c && c.verification === "confirmed").map((c) => c.file);
    for (const caller of quick.directCallers) expect(confirmed).toContain(caller.file);
  });

  it("sees the edit that was just made", async () => {
    await write("app/services/fetch.rb", "class Fetch\n  def call = Refund.new\nend\n");
    const callers = (await service.analyzeChangedSource(id, ["app/models/refund.rb"])).directCallers.map((c) => c.file);
    expect(callers).toContain("app/services/fetch.rb");
  });

  it("finds the class whatever the capitals its name uses", async () => {
    const report = await service.analyzeChangedSource(id, ["app/lib/activitypub/parser.rb"]);
    expect(report.matchedSymbols.map((s) => s.label)).toEqual(["ActivityPub::Parser"]);
    expect(report.directCallers.map((c) => c.file)).toEqual(["app/services/fetch.rb"]);
  });

  it("covers several changed files at once, and a changed file is never a caller of the change", async () => {
    const report = await service.analyzeChangedSource(id, ["app/models/refund.rb", "app/services/billing/issue_refund.rb"]);
    expect(report.matchedSymbols.map((s) => s.label)).toEqual(["Refund", "Billing::IssueRefund"]);
    expect(report.directCallers.map((c) => c.file).sort()).toEqual([
      "app/jobs/refund_job.rb", "app/services/billing/close_account.rb", "spec/models/refund_spec.rb",
    ]);
  });

  it.each([
    ["a class that the path does not name", "lib/odd_name.rb"],
    ["a file without Ruby", "config/routes.rb"],
    ["a file that is gone", "app/models/gone.rb"],
  ])("says that it looked for no callers of %s", async (_case, file) => {
    const report = await service.analyzeChangedSource(id, [file]);
    expect(report.matchedSymbols).toEqual([]);
    expect(report.directCallers).toEqual([]);
    expect(report.verification.status).toBe("skipped");
    expect(report.unverifiedNotes.join(" ")).toContain(`No class named by the path in ${file}`);
  });

  it("says when a changed file does not parse, as in the middle of an edit", async () => {
    await write("app/models/refund.rb", "class Refund < ApplicationRecord\n  def total(\nend\n");
    const notes = (await service.analyzeChangedSource(id, ["app/models/refund.rb"])).unverifiedNotes.join(" ");
    expect(notes).toMatch(/app\/models\/refund\.rb .*syntax error/);
  });

  it("takes the changed files from git when none are given, against a base ref when one is", async () => {
    await write("app/jobs/refund_job.rb", `${APP["app/jobs/refund_job.rb"]}# edited\n`);
    expect((await service.analyzeChangedSource(id)).changedFiles).toEqual(["app/jobs/refund_job.rb"]);
    git("commit", "-q", "-am", "edit");
    expect((await service.analyzeChangedSource(id, undefined, "HEAD~1")).changedFiles).toEqual(["app/jobs/refund_job.rb"]);
    await expect(service.analyzeChangedSource(id, undefined, "--output=/tmp/x")).rejects.toThrow(/git ref/);
  });

  it("fails with the reason, rather than answer without callers, when Ruby can't run", async () => {
    const gitOnly = path.join(tmp, "bin");
    await mkdir(gitOnly);
    execFileSync("ln", ["-s", execFileSync("which", ["git"]).toString().trim(), path.join(gitOnly, "git")]);
    vi.stubEnv("PATH", gitOnly);
    await expect(service.analyzeChangedSource(id, ["app/models/refund.rb"])).rejects.toThrow(/source scan.*ruby is not runnable/i);
  });

  it("says first why git did not read the checkout", async () => {
    vi.stubEnv("GIT_TEST_ASSUME_DIFFERENT_OWNER", "1");
    vi.stubEnv("GIT_CONFIG_GLOBAL", path.join(tmp, "gitconfig"));
    vi.stubEnv("GIT_CONFIG_SYSTEM", path.join(tmp, "none"));
    expect((await service.analyzeChangedSource(id, ["app/models/refund.rb"])).unverifiedNotes[0]).toMatch(/another account owns/);
  });

  it("refuses an unknown repository", async () => {
    await expect(service.analyzeChangedSource("nope", [])).rejects.toThrow(/Unknown repository id/);
  });
});
