import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CacheStore, RepoService } from "@rails-flow-explorer/core-services";
import { createRfeMcpServer } from "../src/index.js";

type Args = Record<string, unknown>;
type Schema = { properties?: Record<string, unknown>; required?: string[] };

const VALUES: ReadonlyArray<readonly [string, unknown]> = [
  ["null", null], ["empty text", ""], ["text", "x"], ["number text", "1"], ["zero", 0], ["negative", -1], ["one", 1],
  ["fraction", 1.5], ["251", 251], ["2^53", 2 ** 53], ["1e300", 1e300], ["true", true], ["empty list", []],
  ["text list", ["x"]], ["S list", ["S"]], ["number list", [1]], ["mixed list", ["S", 1, null]], ["object", {}],
];

/**
 * What an MCP client sees of rfe-mcp's inputs: the published tool list, which arguments are accepted, and
 * the answer to the ones that are refused. The recorded files were written with zod 3.25.76, so a
 * validation library upgrade that changes any of it shows up here as a difference.
 */
describe("the contract with MCP clients", () => {
  let tmp: string;
  let cache: CacheStore;
  let client: Client;
  let tools: Array<{ name: string; inputSchema: Schema }>;

  beforeAll(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "rfe-mcp-contract-"));
    cache = new CacheStore(path.join(tmp, "cache.db"));
    const repoService = new RepoService(cache, async () => { throw new Error("no graph in this test"); });
    const server = createRfeMcpServer({ repoService, uiBaseUrl: "http://127.0.0.1:5173", probeRailsAiContext: async () => "test" });
    const [near, far] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "contract-test", version: "0.1.0" });
    await Promise.all([server.connect(far), client.connect(near)]);
    tools = (await client.listTools()).tools as typeof tools;
  });

  afterAll(async () => {
    await client.close();
    cache.close();
    await rm(tmp, { recursive: true, force: true });
  });

  /** "accepted" once the arguments reach the tool, whatever the tool then answers about the unknown repository. */
  const outcome = async (name: string, args: Args): Promise<string> => {
    const answer = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }> };
    const text = answer.content[0]?.text ?? "";
    if (!text.includes("Input validation error")) return "accepted";
    const prefix = `MCP error -32602: Input validation error: Invalid arguments for tool ${name}: `;
    expect(text.startsWith(prefix), text).toBe(true);
    expect(answer).toEqual({ isError: true, content: [{ type: "text", text }] });
    return JSON.stringify(text.slice(prefix.length));
  };

  const valid = (tool: { inputSchema: Schema }): Args =>
    Object.fromEntries((tool.inputSchema.required ?? []).map((key) => [key, "missing"]));

  it("publishes the same tools and input schemas", async () => {
    await expect(`${JSON.stringify(tools, null, 2)}\n`).toMatchFileSnapshot("./contract/tools.json");
  });

  it("accepts and refuses the same arguments, with the same answers", async () => {
    const lines: string[] = [];
    let calls = 0;
    const record = async (tool: string, key: string, inputs: ReadonlyArray<readonly [string, Args]>): Promise<void> => {
      const byAnswer = new Map<string, string[]>();
      for (const [label, args] of inputs) {
        const answer = await outcome(tool, args);
        byAnswer.set(answer, [...(byAnswer.get(answer) ?? []), label]);
        calls += 1;
      }
      for (const [answer, labels] of byAnswer) lines.push(`${tool} ${key} [${labels.join(", ")}] ${answer}`);
    };
    for (const tool of tools) {
      const base = valid(tool);
      await record(tool.name, "*", [["required only", base], ["nothing", {}], ["an unknown argument", { ...base, unexpected: 1 }]]);
      for (const key of Object.keys(tool.inputSchema.properties ?? {})) {
        await record(tool.name, key, VALUES.map(([label, value]) => [label, { ...base, [key]: value }] as const));
      }
    }
    expect(calls).toBeGreaterThan(1500);
    await expect(`${lines.join("\n")}\n`).toMatchFileSnapshot("./contract/arguments.txt");
  });
});
