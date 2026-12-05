#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import path from "node:path";
import { CacheStore, RepoService } from "@rails-flow-explorer/core-services";
import { exploreRailsFeature } from "@rails-flow-explorer/mcp-adapters";
import { createRfeMcpServer } from "./server.js";

function parseArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dbPath = parseArg(args, "--db") ?? process.env.RFE_DB_PATH ?? path.join(process.cwd(), "storage/cache/explorer.db");
  const defaultRepo = parseArg(args, "--repo") ?? process.env.RFE_DEFAULT_REPO;
  const uiBaseUrl = parseArg(args, "--ui-url") ?? process.env.RFE_UI_URL ?? "http://127.0.0.1:5173";

  const cache = new CacheStore(dbPath);
  const repoService = new RepoService(cache, ({ repository, revision, query }) =>
    exploreRailsFeature({ repository, revision, query })
  );
  if (defaultRepo) await repoService.registerRepo(defaultRepo);

  const server = createRfeMcpServer({ repoService, uiBaseUrl });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
