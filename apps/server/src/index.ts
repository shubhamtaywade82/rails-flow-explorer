import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "./app.js";
import { CacheStore } from "./services/cacheStore.js";
import { RepoService } from "./services/repoService.js";
import { exploreRailsFeature } from "@rails-flow-explorer/mcp-adapters";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "../../..");
const dbPath = process.env.RFE_DB_PATH ?? path.join(rootDir, "storage/cache/explorer.db");
const port = Number(process.env.PORT ?? 4310);

async function start(): Promise<void> {
  const cache = new CacheStore(dbPath);
  const defaultRepo =
    process.env.RFE_DEFAULT_REPO ?? "/home/nemesis/projects/developer-tools/sentinel-vault";

  if (existsSync(path.join(defaultRepo, "config/routes.rb"))) {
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
