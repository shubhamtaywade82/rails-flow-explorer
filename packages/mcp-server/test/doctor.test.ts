import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RuntimeConfig } from "../src/config.js";
import { checkCache, checkNode, checkPrism, checkRailsAiContext, checkRepository, formatChecks, runDoctor } from "../src/doctor.js";

const base = (overrides: Partial<RuntimeConfig>): RuntimeConfig => ({
  dbPath: "/unused",
  repo: undefined,
  repoSource: "none",
  uiBaseUrl: "http://127.0.0.1:5173",
  mcpTimeoutMs: 60_000,
  ...overrides,
});

describe("rfe-mcp --check preflight", () => {
  let tmp: string;

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-doctor-"));
  });

  afterEach(async () => {
    await rm(tmp, { recursive: true, force: true });
  });

  it("requires Node.js 24 or later", () => {
    expect(checkNode("24.22.3").ok).toBe(true);
    expect(checkNode("22.23.5").ok).toBe(false);
    expect(checkNode("22.23.5").detail).toMatch(/below 24/);
  });

  it("reports the rails-ai-context version, or the install command when it cannot run", async () => {
    const found = await checkRailsAiContext(async () => "rails-ai-context 5.39.1\n");
    expect(found).toMatchObject({ ok: true, detail: "rails-ai-context 5.39.1\n" });
    const missing = await checkRailsAiContext(async () => {
      throw new Error("spawn rails-ai-context ENOENT");
    });
    expect(missing.ok).toBe(false);
    expect(missing.detail).toMatch(/gem install rails-ai-context/);
  });

  it("reports prism as a failure with its consequence when Ruby cannot load it, and its version when it can", async () => {
    expect(await checkPrism(async () => "2.1.0")).toMatchObject({ name: "prism", ok: true, detail: "prism 2.1.0" });
    const missing = await checkPrism(async () => {
      throw new Error("cannot load such file -- prism");
    });
    expect(missing.ok).toBe(false);
    expect(missing.detail).toMatch(/caller verification/i);
    expect(missing.detail).toMatch(/unverified/);
  });

  it("fails a configured repository that is not a Rails application, and passes a valid one", async () => {
    const repo = path.join(tmp, "app");
    await mkdir(repo);
    expect(checkRepository(base({ repo, repoSource: "flag" })).ok).toBe(false);
    await mkdir(path.join(repo, "config"));
    await writeFile(path.join(repo, "config", "routes.rb"), "");
    expect(checkRepository(base({ repo, repoSource: "flag" }))).toMatchObject({ ok: true, detail: `${repo} (from flag)` });
    expect(checkRepository(base({})).ok).toBe(true);
  });

  it("reports an unwritable cache path as a failure", () => {
    expect(checkCache(path.join(tmp, "cache.db")).ok).toBe(true);
    expect(checkCache("/dev/null/cache.db").ok).toBe(false);
  });

  it("runs every check and reports each independently", async () => {
    const checks = await runDoctor({
      config: base({ dbPath: path.join(tmp, "c.db") }),
      nodeVersion: "22.0.0",
      probe: async () => {
        throw new Error("missing");
      },
      prismProbe: async () => {
        throw new Error("missing");
      },
    });
    expect(checks.map((c) => c.name)).toEqual(["node", "rails-ai-context", "prism", "repository", "cache"]);
    expect(checks.map((c) => c.ok)).toEqual([false, false, false, true, true]);
    expect(formatChecks(checks)).toMatch(/^\[FAIL\] node: .*\n\[FAIL\] rails-ai-context/);
  });
});
