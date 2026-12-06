import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultDbPath } from "@rails-flow-explorer/core-services";
import { DEFAULT_UI_URL, resolveRuntimeConfig } from "../src/config.js";

describe("resolveRuntimeConfig", () => {
  let tmp: string;
  let railsDir: string;
  let plainDir: string;

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-config-"));
    railsDir = path.join(tmp, "rails-app");
    plainDir = path.join(tmp, "plain");
    await mkdir(path.join(railsDir, "config"), { recursive: true });
    await writeFile(path.join(railsDir, "config", "routes.rb"), "");
    await mkdir(plainDir);
  });

  afterEach(async () => {
    await rm(tmp, { recursive: true, force: true });
  });

  it("registers the working directory when it is a Rails application and nothing else is configured", () => {
    const config = resolveRuntimeConfig([], {}, railsDir);
    expect(config.repo).toBe(railsDir);
    expect(config.repoSource).toBe("cwd");
  });

  it("prefers --repo over RFE_DEFAULT_REPO over the working directory", () => {
    const flag = resolveRuntimeConfig(["--repo", "/abs/flag"], { RFE_DEFAULT_REPO: "/abs/env" }, railsDir);
    expect(flag).toMatchObject({ repo: "/abs/flag", repoSource: "flag" });
    const env = resolveRuntimeConfig([], { RFE_DEFAULT_REPO: "/abs/env" }, railsDir);
    expect(env).toMatchObject({ repo: "/abs/env", repoSource: "env" });
  });

  it("registers nothing when the working directory is not a Rails application", () => {
    expect(resolveRuntimeConfig([], {}, plainDir)).toMatchObject({ repo: undefined, repoSource: "none" });
  });

  it("uses the cache outside the working directory by default, and honours --db and RFE_DB_PATH", () => {
    expect(resolveRuntimeConfig([], {}, railsDir).dbPath).toBe(defaultDbPath({}));
    expect(resolveRuntimeConfig([], { RFE_DB_PATH: "/x/rfe.db" }, railsDir).dbPath).toBe("/x/rfe.db");
    expect(resolveRuntimeConfig(["--db", "/y/flag.db"], { RFE_DB_PATH: "/x/rfe.db" }, railsDir).dbPath).toBe("/y/flag.db");
    expect(resolveRuntimeConfig([], {}, railsDir).dbPath.startsWith(railsDir)).toBe(false);
  });

  it("applies the default UI URL and a validated MCP timeout", () => {
    const config = resolveRuntimeConfig([], {}, plainDir);
    expect(config.uiBaseUrl).toBe(DEFAULT_UI_URL);
    expect(config.mcpTimeoutMs).toBe(60_000);
    expect(resolveRuntimeConfig([], { RFE_MCP_TIMEOUT_MS: "90000" }, plainDir).mcpTimeoutMs).toBe(90_000);
    expect(() => resolveRuntimeConfig([], { RFE_MCP_TIMEOUT_MS: "0" }, plainDir)).toThrow(/RFE_MCP_TIMEOUT_MS/);
  });
});
