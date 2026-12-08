import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { readPackageVersion, RFE_MCP_VERSION } from "../src/toolHelpers.js";

// The server reports RFE_MCP_VERSION to hosts. If it drifts from the published package version, a host sees a version
// that npm does not know, so the two must match.
describe("RFE_MCP_VERSION", () => {
  it("matches the version in packages/mcp-server/package.json", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    expect(RFE_MCP_VERSION).toBe(pkg.version);
  });

  it("reads the version dynamically from a given package.json URL", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "rfe-version-"));
    try {
      const file = path.join(dir, "package.json");
      writeFileSync(file, JSON.stringify({ name: "rfe-mcp", version: "2.3.4" }), "utf8");
      expect(readPackageVersion(pathToFileURL(file))).toBe("2.3.4");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
