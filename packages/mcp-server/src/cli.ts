#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CacheStore, RepoService } from "@rails-flow-explorer/core-services";
import { exploreRailsFeature } from "@rails-flow-explorer/mcp-adapters";
import { resolveRuntimeConfig, type RuntimeConfig } from "./config.js";
import { AGENT_RULES_MARKDOWN } from "./agentRules.js";
import { errorText, formatChecks, probeRailsAiContext, runDoctor } from "./doctor.js";
import { parseQualityGateOptions, runQualityGateCli } from "./qualityGateCli.js";
import { parseQualityWorkbenchOptions, runQualityWorkbenchCli } from "./qualityWorkbenchCli.js";
import { parseVerifyPatchOptions, runVerifyPatchCli } from "./verifyPatchCli.js";
import { createRfeMcpServer } from "./server.js";
import { parseStopHookOptions, runStopHook } from "./stopHook.js";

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
  if (args.includes("--print-agent-rules")) {
    process.stdout.write(AGENT_RULES_MARKDOWN);
    return;
  }
  if (args.includes("--check")) {
    process.exitCode = await runCheck(config);
    return;
  }
  if (args.includes("--verify-patch")) {
    const options = parseVerifyPatchOptions(args, config, process.cwd());
    process.exitCode = await runVerifyPatchCli(options);
    return;
  }
  if (args.includes("--stop-hook")) {
    const stdinChunks: string[] = [];
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) stdinChunks.push(String(chunk));
    const stdinText = stdinChunks.join("");
    const options = parseStopHookOptions(args, process.env, process.cwd());
    process.exitCode = await runStopHook(options, process.env, stdinText);
    return;
  }
  if (args.includes("--quality-gate")) {
    try {
      const options = parseQualityGateOptions(args, config, process.cwd());
      process.exitCode = await runQualityGateCli(options);
    } catch (err) {
      console.error(`rfe-mcp: ${errorText(err)}`);
      process.exitCode = 1;
    }
    return;
  }
  if (args.includes("--quality-workbench")) {
    try {
      const options = parseQualityWorkbenchOptions(args, config, process.cwd());
      process.exitCode = await runQualityWorkbenchCli(options);
    } catch (err) {
      console.error(`rfe-mcp: ${errorText(err)}`);
      process.exitCode = 1;
    }
    return;
  }
  if (config.repoSource === "cwd") {
    console.error(`rfe-mcp: registering the working directory as a Rails repository: ${config.repo}`);
  }
  const cache = new CacheStore(config.dbPath);
  const repoService = new RepoService(cache, ({ repository, revision, query, readSource }) =>
    exploreRailsFeature({ repository, revision, query, readSource, timeoutMs: config.mcpTimeoutMs })
  );
  if (config.repo) await repoService.registerRepo(config.repo);
  const server = createRfeMcpServer({ repoService, uiBaseUrl: config.uiBaseUrl });
  await server.connect(new StdioServerTransport());
}

main().catch((err) => {
  console.error(`rfe-mcp: ${errorText(err)}`);
  process.exit(1);
});
