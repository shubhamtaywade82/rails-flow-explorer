import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { RepoService } from "@rails-flow-explorer/core-services";
import { registerRfeTools } from "./tools.js";

export interface RfeMcpOptions {
  repoService: RepoService;
  uiBaseUrl?: string;
}

/** Create the read-only Rails Flow Explorer MCP server exposing the 10 rfe_* tools. */
export function createRfeMcpServer(options: RfeMcpOptions): McpServer {
  const server = new McpServer({ name: "rails-flow-explorer", version: "0.1.0" });
  registerRfeTools(server, options.repoService, options.uiBaseUrl ?? "http://127.0.0.1:5173");
  return server;
}
