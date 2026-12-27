import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FeatureGraph, GraphNode } from "@rails-flow-explorer/graph-core";
import { addSourceCallers } from "../src/changedSourceCallers.js";
import { CacheStore, RepoService, type GraphFetcher } from "../src/index.js";

const RUBY_WITH_PRISM = spawnSync("ruby", ["-rprism", "-e", "exit 0"]).status === 0;

const APP: Record<string, string> = {
  "config/routes.rb": "Rails.application.routes.draw {}\n",
  "lib/money/rounding.rb": "module Money\n  class Rounding\n  end\nend\n",
  "app/poros/invoice_total.rb": "class InvoiceTotal\n  def call = Money::Rounding.new\nend\n",
  "app/services/send_invoice.rb": "class SendInvoice\n  def call = InvoiceTotal.new\nend\n",
  "app/jobs/invoice_job.rb": "class InvoiceJob\n  def perform = SendInvoice.new\nend\n",
  "app/services/billing/issue_refund.rb": "module Billing\n  class IssueRefund\n    def call = true\n  end\nend\n",
  "app/services/billing/close_account.rb": "module Billing\n  class CloseAccount\n    def call = IssueRefund.new.call\n  end\nend\n",
  "app/controllers/accounts_controller.rb": "class AccountsController\n  def destroy = Billing::CloseAccount.new\nend\n",
  "spec/poros/invoice_total_spec.rb": "RSpec.describe InvoiceTotal do\nend\n",
  "spec/services/billing/close_account_spec.rb": "RSpec.describe Billing::CloseAccount do\nend\n",
  "lib/odd_name.rb": "class SomethingElse\nend\n",
  "app/services/activitypub/fetch_service.rb": "class ActivityPub::FetchService\nend\n",
  "app/workers/fetch_worker.rb": "class FetchWorker\n  def perform = ActivityPub::FetchService.new\nend\n",
};

/** rails-ai-context names a class from its path, so it can get the capitals of an acronym wrong. */
const FETCH: GraphNode = {
  id: "service:Activitypub::FetchService", kind: "service", label: "Activitypub::FetchService", file: "app/services/activitypub/fetch_service.rb", metadata: {},
  evidence: [{ provider: "rails-ai-context", kind: "static_analysis", description: "service Activitypub::FetchService" }],
};

/** The one class that the provider knows: a service, found when it is asked for by name. */
const REFUND: GraphNode = {
  id: "service:Billing::IssueRefund", kind: "service", label: "Billing::IssueRefund", file: "app/services/billing/issue_refund.rb", metadata: {},
  evidence: [{ provider: "rails-ai-context", kind: "static_analysis", description: "service Billing::IssueRefund" }],
};

const fetchGraph: GraphFetcher = async ({ repository, revision, query }): Promise<FeatureGraph> => ({
  repository, revision, query, generatedAt: "2026-12-27T00:00:00.000Z", providers: ["rails-ai-context"],
  nodes: query === "Billing::IssueRefund" || query === "refunds" ? [REFUND] : query === "fetch" ? [FETCH] : [],
  edges: [],
});

describe.skipIf(!RUBY_WITH_PRISM)("callers in the full changed impact (requires ruby with prism)", () => {
  let tmp: string;
  let cache: CacheStore;
  let service: RepoService;
  let id: string;
  const write = async (file: string, text: string) => {
    await mkdir(path.dirname(path.join(tmp, "shop", file)), { recursive: true });
    await writeFile(path.join(tmp, "shop", file), text);
  };

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-source-callers-"));
    const repo = path.join(tmp, "shop");
    for (const [file, text] of Object.entries(APP)) await write(file, text);
    execFileSync("git", ["-C", repo, "init", "-q"]);
    cache = new CacheStore(path.join(tmp, "cache.db"));
    service = new RepoService(cache, fetchGraph, { mode: "off", stateRoot: tmp });
    id = (await service.registerRepo(repo)).id;
  });

  afterEach(async () => {
    cache.close();
    await rm(tmp, { recursive: true, force: true });
  });

  const files = (nodes: GraphNode[]) => nodes.map((node) => node.file).sort();
  const ask = (file: string, query = "unrelated") => service.analyzeChangedImpact(id, query, [file]);

  it.each([
    { area: "lib/", file: "lib/money/rounding.rb", name: "Money::Rounding", direct: ["app/poros/invoice_total.rb"], indirect: ["app/services/send_invoice.rb"] },
    { area: "app/poros", file: "app/poros/invoice_total.rb", name: "InvoiceTotal", direct: ["app/services/send_invoice.rb", "spec/poros/invoice_total_spec.rb"], indirect: ["app/jobs/invoice_job.rb"] },
    { area: "app/services, nested namespace", file: "app/services/billing/issue_refund.rb", name: "Billing::IssueRefund", direct: ["app/services/billing/close_account.rb"], indirect: ["app/controllers/accounts_controller.rb"] },
  ])("names the class and finds direct and indirect callers for $area", async ({ file, name, direct, indirect }) => {
    const report = await ask(file);
    expect(report.matchedSymbols.map((symbol) => symbol.label)).toEqual([name]);
    expect(files(report.directCallers)).toEqual(direct);
    expect(files(report.transitiveCallers)).toEqual(indirect);
    expect(report.verification.status).toBe("ok");
  });

  it("marks a caller that the source check added under its class, so a consumer need not read its id", async () => {
    const report = await ask("app/poros/invoice_total.rb");
    expect(report.directCallers.map((c) => [c.id, c.addedFromSource])).toEqual([
      ["service:SendInvoice", true],
      ["source-reference:spec/poros/invoice_total_spec.rb", true],
    ]);
    expect(report.verification.addedFromSource).toBe(2);
  });

  it("does not mark a caller that the graph already held", async () => {
    const report = await ask("app/services/billing/issue_refund.rb");
    expect(report.directCallers.map((c) => [c.id, c.addedFromSource])).toEqual([["service:Billing::CloseAccount", undefined]]);
    expect(report.verification.addedFromSource).toBe(0);
  });

  it("lists the tests of the changed class and of its callers", async () => {
    expect(files((await ask("lib/money/rounding.rb")).relatedTests)).toEqual(["spec/poros/invoice_total_spec.rb"]);
    expect(files((await ask("app/services/billing/issue_refund.rb")).relatedTests)).toEqual(["spec/services/billing/close_account_spec.rb"]);
  });

  it("finds indirect callers when the query already covers the service", async () => {
    const report = await ask("app/services/billing/issue_refund.rb", "refunds");
    expect(files(report.transitiveCallers)).toEqual(["app/controllers/accounts_controller.rb"]);
    expect(report.matchedSymbols).toHaveLength(1);
  });

  it("uses the class name from the source when the graph has its capitals wrong", async () => {
    const report = await ask("app/services/activitypub/fetch_service.rb", "fetch");
    expect(report.matchedSymbols.map((symbol) => symbol.label)).toEqual(["ActivityPub::FetchService"]);
    expect(files(report.directCallers)).toEqual(["app/workers/fetch_worker.rb"]);
    expect(report.verification).toMatchObject({ confirmed: 1, unverified: 0 });
  });

  it.each([
    { users: 20, followed: 20, note: false },
    { users: 21, followed: 0, note: true },
  ])("follows a caller that $users files use: $followed indirect callers", async ({ users, followed, note }) => {
    await write("lib/money/format.rb", "module Money\n  class Format\n  end\nend\n");
    await write("app/services/formatter.rb", "class Formatter\n  def call = Money::Format.new\nend\n");
    for (let i = 0; i < users; i++) await write(`app/jobs/user_${i}_job.rb`, `class User${i}Job\n  def perform = Formatter.new\nend\n`);
    const report = await ask("lib/money/format.rb");
    expect(files(report.directCallers)).toEqual(["app/services/formatter.rb"]);
    expect(report.transitiveCallers).toHaveLength(followed);
    expect(report.unverifiedNotes.join(" ").includes("more than 20 files use each: Formatter")).toBe(note);
  });

  it("says that it looked for no callers of a file whose path names no class", async () => {
    const report = await ask("lib/odd_name.rb");
    expect(report.matchedSymbols).toEqual([]);
    expect(report.verification.status).toBe("skipped");
    expect(report.unverifiedNotes.join(" ")).toContain("No class named by the path in lib/odd_name.rb, so no callers were looked for.");
  });
});

describe("callers from source when the scan cannot run", () => {
  it("says that callers may be missing instead of reporting none", async () => {
    const graph: FeatureGraph = {
      repository: "/nowhere", revision: "r", query: "q", generatedAt: "t", providers: [], nodes: [], edges: [],
    };
    const result = await addSourceCallers("/nowhere-at-all", graph, ["lib/money/rounding.rb"]);
    expect(result.graph).toBe(graph);
    expect(result.scan).toBeUndefined();
    expect(result.notes.join(" ")).toMatch(/source scan did not finish.*lib\/money\/rounding\.rb may be missing/);
  });
});
