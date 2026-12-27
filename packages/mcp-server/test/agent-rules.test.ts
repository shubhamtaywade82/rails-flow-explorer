import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { AGENT_RULES_MARKDOWN } from "../src/agentRules.js";

describe("agent rules", () => {
  it("matches the documented rules file", async () => {
    const docUrl = new URL("../../../docs/agents/rfe-rails-quality-rules.md", import.meta.url);
    const doc = await readFile(docUrl, "utf8");
    expect(AGENT_RULES_MARKDOWN).toBe(doc);
  });

  it("covers grounding, scoped gate, and honest limits", () => {
    expect(AGENT_RULES_MARKDOWN).toContain("rfe_search_feature");
    expect(AGENT_RULES_MARKDOWN).toContain("rfe_impact_analysis");
    expect(AGENT_RULES_MARKDOWN).toContain("rfe_quality_gate");
    expect(AGENT_RULES_MARKDOWN).toContain("--changed");
    expect(AGENT_RULES_MARKDOWN).toContain("baselinePath");
    expect(AGENT_RULES_MARKDOWN).toContain("SRP");
    expect(AGENT_RULES_MARKDOWN).toContain("not proof of correctness");
  });
});
