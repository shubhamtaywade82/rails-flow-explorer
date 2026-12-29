import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ACTION = resolve(process.cwd(), "../../action.yml");
const README = resolve(process.cwd(), "../../README.md");
const MCP_README = resolve(process.cwd(), "./README.md");

describe("CI enforcement docs", () => {
  it("exposes ratchet and changed-only inputs in action.yml", () => {
    const action = readFileSync(ACTION, "utf8");
    expect(action).toContain("ratchet:");
    expect(action).toContain("ratchet-strict:");
    expect(action).toContain("changed-only:");
    expect(action).toContain("base:");
    expect(action).toContain("--ratchet");
    expect(action).toContain("--changed");
  });

  it("documents the stop hook in the root README", () => {
    const readme = readFileSync(README, "utf8");
    expect(readme).toContain("rfe-mcp --stop-hook");
    expect(readme).toContain("claude-stop-quality-gate.sh");
  });

  it("documents the stop hook in the MCP README", () => {
    const readme = readFileSync(MCP_README, "utf8");
    expect(readme).toContain("rfe-mcp --stop-hook");
  });
});
