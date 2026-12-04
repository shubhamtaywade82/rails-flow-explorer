import cors from "@fastify/cors";
import Fastify, { type FastifyInstance } from "fastify";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { exploreRailsFeature } from "@rails-flow-explorer/mcp-adapters";
import { registerApiRoutes } from "./routes/api.js";
import type { CacheStore } from "./services/cacheStore.js";
import { RepoService, type GraphFetcher } from "./services/repoService.js";

export interface AppOptions {
  cache: CacheStore;
  fetchGraph?: GraphFetcher;
}

const defaultFetcher: GraphFetcher = ({ repository, revision, query }): Promise<FeatureGraph> =>
  exploreRailsFeature({ repository, revision, query });

/** Build the Fastify application instance for unit tests and local serving. */
export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true });
  const repoService = new RepoService(options.cache, options.fetchGraph ?? defaultFetcher);
  registerApiRoutes(app, repoService);
  return app;
}
