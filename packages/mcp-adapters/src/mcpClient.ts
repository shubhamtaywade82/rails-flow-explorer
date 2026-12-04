import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { buildSanitizedEnv } from "./envSanitizer.js";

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

/** Connect to a local MCP server over stdio using a secret-stripped environment. */
export async function connectStdioMcp(
  command: string,
  args: string[],
  cwd: string
): Promise<McpCaller> {
  const transport = new StdioClientTransport({
    command,
    args,
    cwd,
    env: buildSanitizedEnv(),
    stderr: "pipe",
  });
  const client = new Client({ name: "rails-flow-explorer", version: "0.1.0" });
  await client.connect(transport);

  return {
    async callTool(name: string, toolArgs: Record<string, unknown>): Promise<string> {
      const response = await client.callTool({ name, arguments: toolArgs });
      const content = Array.isArray(response.content) ? response.content : [];
      return content
        .filter((item): item is { type: "text"; text: string } => item.type === "text")
        .map((item) => item.text)
        .join("\n");
    },
    async listTools(): Promise<string[]> {
      const result = await client.listTools();
      return result.tools.map((tool) => tool.name);
    },
    async close(): Promise<void> {
      await client.close();
    },
  };
}
