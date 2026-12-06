#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CacheStore, RepoService } from "@rails-flow-explorer/core-services";
import { exploreRailsFeature } from "@rails-flow-explorer/mcp-adapters";
import { resolveRuntimeConfig, type RuntimeConfig } from "./config.js";
import { errorText, formatChecks, probeRailsAiContext, runDoctor } from "./doctor.js";
import { createRfeMcpServer } from "./server.js";

// stdout carries the MCP protocol in server mode, so every diagnostic goes to stderr.
async function runCheck(config: RuntimeConfig): Promise<number> {
  const checks = await runDoctor({
    config,
    nodeVersion: process.versions.node,
    probe: () => probeRailsAiContext(process.cwd()),
  });
  process.stdout.write(formatChecks(checks));
  return checks.every((c) => c.ok) ? 0 : 1;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const config = resolveRuntimeConfig(args, process.env, process.cwd());
  if (args.includes("--check")) {
    process.exitCode = await runCheck(config);
    return;
  }
  if (config.repoSource === "cwd") {
    console.error(`rfe-mcp: registering the working directory as a Rails repository: ${config.repo}`);
  }
  const cache = new CacheStore(config.dbPath);
  const repoService = new RepoService(cache, ({ repository, revision, query }) =>
    exploreRailsFeature({ repository, revision, query, timeoutMs: config.mcpTimeoutMs })
  );
  if (config.repo) await repoService.registerRepo(config.repo);
  const server = createRfeMcpServer({ repoService, uiBaseUrl: config.uiBaseUrl, cacheDbPath: config.dbPath });
  await server.connect(new StdioServerTransport());
}

main().catch((err) => {
  console.error(`rfe-mcp: ${errorText(err)}`);
  process.exit(1);
});
