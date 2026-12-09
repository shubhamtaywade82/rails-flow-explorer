import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { RepoService } from "@rails-flow-explorer/core-services";
import { probePrism, probeRailsAiContext } from "./doctor.js";
import { RFE_MCP_VERSION } from "./toolHelpers.js";
import { registerRfeTools } from "./tools.js";

export interface RfeMcpOptions {
  repoService: RepoService;
  uiBaseUrl?: string;
  /** Runs `rails-ai-context version` for rfe_health. Defaults to the real probe in the working directory. */
  probeRailsAiContext?: () => Promise<string>;
  /** Runs `ruby -rprism` for rfe_health caller_verification status. Defaults to the real probe in the working directory. */
  probePrism?: () => Promise<string>;
}

/** Create the read-only Rails Flow Explorer MCP server exposing the bounded rfe_* tools. */
export function createRfeMcpServer(options: RfeMcpOptions): McpServer {
  const server = new McpServer({ name: "rails-flow-explorer", version: RFE_MCP_VERSION });
  registerRfeTools(server, options.repoService, options.uiBaseUrl ?? "http://127.0.0.1:5173", {
    probeRailsAiContext: options.probeRailsAiContext ?? (() => probeRailsAiContext(process.cwd())),
    probePrism: options.probePrism ?? (() => probePrism(process.cwd())),
  });
  return server;
}
