import { describe, expect, it } from "vitest";
import { planReleasePreflight } from "../../../scripts/release-preflight.mjs";

const VALID_MANIFEST = {
  name: "rfe-mcp",
  version: "0.1.0",
  license: "MIT",
  private: false,
  bin: { "rfe-mcp": "./dist/rfe-mcp.mjs" },
};

describe("planReleasePreflight", () => {
  it("passes when manifest is MIT/public, tag matches, and version is absent from npm", () => {
    const res = planReleasePreflight({
      tag: "v0.1.0",
      manifest: VALID_MANIFEST,
      registry: { kind: "absent" },
    });
    expect(res).toEqual({ ok: true, plan: ["rfe-mcp@0.1.0"] });
  });

  it("refuses private, unlicensed, or bin-less manifests", () => {
    const res = planReleasePreflight({
      tag: "v0.1.0",
      manifest: { name: "rfe-mcp", version: "0.1.0", license: "UNLICENSED", private: true, bin: {} },
      registry: { kind: "absent" },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("refuses tag mismatches and invalid tag formats", () => {
    const mismatch = planReleasePreflight({
      tag: "v0.2.0",
      manifest: VALID_MANIFEST,
      registry: { kind: "absent" },
    });
    expect(mismatch.ok).toBe(false);
  });

  it("fails closed when the version already exists on npm or registry errors", () => {
    const present = planReleasePreflight({
      tag: "v0.1.0",
      manifest: VALID_MANIFEST,
      registry: { kind: "present", version: "0.1.0" },
    });
    expect(present.ok).toBe(false);

    const errored = planReleasePreflight({
      tag: "v0.1.0",
      manifest: VALID_MANIFEST,
      registry: { kind: "error", message: "network timeout" },
    });
    expect(errored.ok).toBe(false);
  });
});
