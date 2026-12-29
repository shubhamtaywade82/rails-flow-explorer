import { describe, expect, it } from "vitest";
import { parseVerifyPatchOptions } from "../src/verifyPatchCli.js";
import type { RuntimeConfig } from "../src/config.js";

const RUNTIME: RuntimeConfig = {
  dbPath: "/tmp/rfe.db",
  repo: undefined,
  repoSource: "none",
  uiBaseUrl: "http://127.0.0.1:5173",
  mcpTimeoutMs: 60000,
};

describe("verify patch CLI", () => {
  it("defaults to a changed scope", () => {
    const options = parseVerifyPatchOptions(["--verify-patch"], RUNTIME, "/workspace");
    expect(options.changed).toBeUndefined();
  });

  it("parses ratchet and allow-failures flags", () => {
    const options = parseVerifyPatchOptions(
      ["--verify-patch", "--changed", "--baseline", ".rfe-baseline.json", "--ratchet", "--ratchet-strict", "--allow-failures", "--base", "origin/main"],
      RUNTIME,
      "/workspace",
    );
    expect(options.ratchet).toBe(true);
    expect(options.ratchetStrict).toBe(true);
    expect(options.allowFailures).toBe(true);
    expect(options.base).toBe("origin/main");
  });
});
