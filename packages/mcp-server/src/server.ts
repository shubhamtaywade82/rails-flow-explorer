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

/**
 * Most array items and object keys one tool call may carry, counted by the MCP SDK before zod validates them.
 * zod/v3 keeps an error for every wrong list element, so a call without a limit can use up the memory
 * (GHSA-mrhx-c7xc-m3w5). Real calls are far smaller: the whole of Mastodon is about 10,000 files.
 */
const MAX_TOOL_INPUT_ELEMENTS = 100_000;

/** Create the read-only Rails Flow Explorer MCP server exposing the bounded rfe_* tools. */
export function createRfeMcpServer(options: RfeMcpOptions): McpServer {
  const server = new McpServer({ name: "rails-flow-explorer", version: RFE_MCP_VERSION }, { maxToolInputElements: MAX_TOOL_INPUT_ELEMENTS });
  registerRfeTools(server, options.repoService, options.uiBaseUrl ?? "http://127.0.0.1:5173", {
    probeRailsAiContext: options.probeRailsAiContext ?? (() => probeRailsAiContext(process.cwd())),
    probePrism: options.probePrism ?? (() => probePrism(process.cwd())),
  });
  return server;
}
