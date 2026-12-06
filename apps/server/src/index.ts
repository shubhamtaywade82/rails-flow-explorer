import { existsSync } from "node:fs";
import path from "node:path";
import { defaultDbPath } from "@rails-flow-explorer/core-services";
import { exploreRailsFeature } from "@rails-flow-explorer/mcp-adapters";
import { buildApp } from "./app.js";
import { CacheStore } from "./services/cacheStore.js";
import { RepoService } from "./services/repoService.js";

const dbPath = process.env.RFE_DB_PATH ?? defaultDbPath();
const port = Number(process.env.PORT ?? 4310);

async function start(): Promise<void> {
  const cache = new CacheStore(dbPath);
  const defaultRepo = process.env.RFE_DEFAULT_REPO?.trim();

  if (defaultRepo && existsSync(path.join(defaultRepo, "config/routes.rb"))) {
    const repoService = new RepoService(cache, exploreRailsFeature);
    await repoService.registerRepo(defaultRepo);
  }

  const app = await buildApp({ cache });
  await app.listen({ port, host: "127.0.0.1" });
  console.log(`rails-flow-explorer server listening on http://127.0.0.1:${port}`);
}

start().catch((error) => {
  console.error(error);
  process.exit(1);
});
