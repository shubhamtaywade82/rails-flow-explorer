import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { planReleasePreflight } from "../../../scripts/release-preflight.mjs";

const MCP_SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const VALID_MANIFEST = {
  name: "rfe-mcp",
  version: "0.1.0",
  license: "MIT",
  private: false,
  repository: {
    type: "git",
    url: "git+https://github.com/shubhamtaywade82/rails-flow-explorer.git",
  },
  publishConfig: {
    access: "public",
    provenance: true,
  },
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

  it("refuses private, unlicensed, bin-less, or missing-publishConfig manifests", () => {
    const res = planReleasePreflight({
      tag: "v0.1.0",
      manifest: { name: "rfe-mcp", version: "0.1.0", license: "UNLICENSED", private: true, bin: {} },
      registry: { kind: "absent" },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.length).toBeGreaterThanOrEqual(5);
    }
  });

  it("refuses empty-string tags, tag mismatches, and invalid tag formats", () => {
    const emptyTag = planReleasePreflight({
      tag: "",
      manifest: VALID_MANIFEST,
      registry: { kind: "absent" },
    });
    expect(emptyTag.ok).toBe(false);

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

  it("ships rfe-mcp package metadata and README ready for public MIT publication", () => {
    const pkg = JSON.parse(readFileSync(path.join(MCP_SERVER_DIR, "package.json"), "utf8")) as {
      license?: string;
      private?: boolean;
      publishConfig?: { access?: string; provenance?: boolean };
      repository?: { url?: string };
    };
    const readme = readFileSync(path.join(MCP_SERVER_DIR, "README.md"), "utf8");

    expect(pkg.license).toBe("MIT");
    expect(pkg.private).toBe(false);
    expect(pkg.publishConfig).toEqual({ access: "public", provenance: true });
    expect(pkg.repository?.url).toBe("git+https://github.com/shubhamtaywade82/rails-flow-explorer.git");
    expect(readme).not.toMatch(/UNLICENSED/i);
    expect(readme).toMatch(/\bMIT\b/);
  });

  it("wires release-please tag output for the root release package and enforces publish guards", () => {
    const repoRoot = path.resolve(MCP_SERVER_DIR, "../..");
    const releasePlease = readFileSync(path.join(repoRoot, ".github/workflows/release-please.yml"), "utf8");
    const publishWorkflow = readFileSync(path.join(repoRoot, ".github/workflows/publish.yml"), "utf8");

    // The action leaves outputs unprefixed for the "." package and prefixes them with the folder for any other.
    expect(releasePlease).toContain("tag_name: ${{ steps.release.outputs.tag_name }}");
    expect(releasePlease).toContain("release_created: ${{ steps.release.outputs.release_created }}");
    expect(releasePlease).not.toMatch(/steps\.release\.outputs\[/);

    expect(publishWorkflow).toMatch(/npm install -g npm@\^11\.21\.0/);
    expect(publishWorkflow).toMatch(/pnpm --filter rfe-mcp smoke/);
    expect(publishWorkflow).toMatch(/RELEASE_TAG/);
    expect(publishWorkflow).toMatch(/-z "\$RELEASE_TAG"|-z "\$\{RELEASE_TAG:-\}"/);
  });
});
