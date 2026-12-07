import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RFE_MCP_VERSION } from "../src/toolHelpers.js";

// The server reports RFE_MCP_VERSION to hosts. If it drifts from the published package version, a host sees a version
// that npm does not know, so the two must match.
describe("RFE_MCP_VERSION", () => {
  it("matches the version in packages/mcp-server/package.json", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    expect(RFE_MCP_VERSION).toBe(pkg.version);
  });
});
