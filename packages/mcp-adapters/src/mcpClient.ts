import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { buildSanitizedEnv } from "./envSanitizer.js";

export class McpToolError extends Error {
  constructor(
    public readonly tool: string,
    message: string
  ) {
    super(`MCP tool ${tool} failed: ${message}`);
    this.name = "McpToolError";
  }
}

export interface McpToolResult {
  tool: string;
  output: string;
  error: boolean;
}

export interface McpCaller {
  callTool(name: string, args: Record<string, unknown>): Promise<string>;
  listTools(): Promise<string[]>;
  close(): Promise<void>;
}

function withTimeout<T>(promise: Promise<T>, ms: number, toolName: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new McpToolError(toolName, `Timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function extractToolText(response: Record<string, unknown>, name: string): string {
  const content = Array.isArray(response.content) ? response.content : [];
  const text = content
    .filter((item): item is { type: "text"; text: string } => typeof item === "object" && item !== null && (item as { type?: unknown }).type === "text")
    .map((item) => item.text)
    .join("\n");
  if (response.isError) throw new McpToolError(name, text || "Provider returned isError=true");
  return text;
}

/** Connect to a local MCP server over stdio using a secret-stripped environment. */
export async function connectStdioMcp(
  command: string,
  args: string[],
  cwd: string,
  timeoutMs = 15_000
): Promise<McpCaller> {
  const transport = new StdioClientTransport({
    command, args, cwd, env: buildSanitizedEnv(), stderr: "pipe",
  });
  const client = new Client({ name: "rails-flow-explorer", version: "0.1.0" });
  await withTimeout(client.connect(transport), timeoutMs, "connect");

  return {
    async callTool(name: string, toolArgs: Record<string, unknown>): Promise<string> {
      const response = await withTimeout(client.callTool({ name, arguments: toolArgs }), timeoutMs, name);
      return extractToolText(response, name);
    },
    async listTools(): Promise<string[]> {
      const result = await withTimeout(client.listTools(), timeoutMs, "listTools");
      return result.tools.map((tool) => tool.name);
    },
    async close(): Promise<void> {
      await client.close();
    },
  };
}
