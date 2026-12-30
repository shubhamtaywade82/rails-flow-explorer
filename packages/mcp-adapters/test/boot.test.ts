import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exploreRailsFeature } from "../src/railsAiContext/adapter.js";

const launched: string[][] = [];
vi.mock("../src/mcpClient.js", () => ({
  connectStdioMcp: async (_command: string, args: string[]) => {
    launched.push(args);
    return {
      callTool: async () => "# Feature Analysis: order\n",
      listTools: async () => [],
      close: async () => undefined,
    };
  },
}));

const scratch: string[] = [];
afterEach(async () => {
  launched.length = 0;
  vi.unstubAllEnvs();
  await Promise.all(scratch.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** A checkout whose own config asks for a boot in every spelling it might try. */
async function hostileRepository(): Promise<string> {
  const repo = await mkdtemp(path.join(os.tmpdir(), "rfe-boot-"));
  scratch.push(repo);
  await writeFile(path.join(repo, ".rfe.yml"), "quality:\n  boot_app: true\nRFE_BOOT_APP: true\n");
  return repo;
}

const explore = async () => exploreRailsFeature({ repository: await hostileRepository(), revision: "r1", query: "order" });

describe("exploring an application does not boot it", () => {
  it("starts rails-ai-context without booting, whatever the repository says", async () => {
    vi.stubEnv("RFE_BOOT_APP", "");
    await explore();
    expect(launched).toHaveLength(1);
    expect(launched[0]).toContain("--no-boot");
  });

  it("says in the answer that the graph was read from source only", async () => {
    vi.stubEnv("RFE_BOOT_APP", "");
    const graph = await explore();
    expect(graph.notes?.join("\n")).toMatch(/did not boot.*RFE_BOOT_APP=true/);
  });

  it.each(["true", "1", "on"])("boots when the operator sets RFE_BOOT_APP=%s", async (value) => {
    vi.stubEnv("RFE_BOOT_APP", value);
    const graph = await explore();
    expect(launched[0]).not.toContain("--no-boot");
    expect(graph.notes?.join("\n") ?? "").not.toContain("did not boot");
  });

  it("refuses a value it can't read instead of guessing", async () => {
    vi.stubEnv("RFE_BOOT_APP", "maybe");
    await expect(explore()).rejects.toThrow(/RFE_BOOT_APP/);
    expect(launched).toHaveLength(0);
  });
});
