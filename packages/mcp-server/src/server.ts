import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { RepoService } from "@rails-flow-explorer/core-services";
import { probeRailsAiContext } from "./doctor.js";
import { registerRfeTools } from "./tools.js";

export interface RfeMcpOptions {
  repoService: RepoService;
  uiBaseUrl?: string;
  /** Runs `rails-ai-context version` for rfe_health. Defaults to the real probe in the working directory. */
  probeRailsAiContext?: () => Promise<string>;
  cacheDbPath?: string;
}

/** Create the Rails Flow Explorer MCP server exposing the 11 rfe_* tools. */
export function createRfeMcpServer(options: RfeMcpOptions): McpServer {
  const server = new McpServer({ name: "rails-flow-explorer", version: "0.1.0" });
  registerRfeTools(server, options.repoService, options.uiBaseUrl ?? "http://127.0.0.1:5173", {
    probeRailsAiContext: options.probeRailsAiContext ?? (() => probeRailsAiContext(process.cwd())),
    ...(options.cacheDbPath ? { cacheDbPath: options.cacheDbPath } : {}),
  });
  return server;
}
