import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT_README = resolve(process.cwd(), "../../README.md");
const MCP_README = resolve(process.cwd(), "./README.md");
const RULES = resolve(process.cwd(), "../../docs/agents/rfe-rails-quality-rules.md");
const ACTION = resolve(process.cwd(), "../../action.yml");

describe("patch verification docs", () => {
  it("documents --verify-patch in the root README", () => {
    const readme = readFileSync(ROOT_README, "utf8");
    expect(readme).toContain("rfe-mcp --verify-patch");
  });

  it("documents --verify-patch in the MCP README", () => {
    const readme = readFileSync(MCP_README, "utf8");
    expect(readme).toContain("rfe-mcp --verify-patch");
  });

  it("documents the closed loop in agent rules", () => {
    const rules = readFileSync(RULES, "utf8");
    expect(rules).toContain("rfe-mcp --verify-patch");
  });

  it("exposes verify-patch in action.yml", () => {
    const action = readFileSync(ACTION, "utf8");
    expect(action).toContain("verify-patch:");
  });
});
