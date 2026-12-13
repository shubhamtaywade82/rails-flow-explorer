import { randomBytes } from "node:crypto";
import cors from "@fastify/cors";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";
import { parseTimeoutMs } from "@rails-flow-explorer/core-services";
import { exploreRailsFeature } from "@rails-flow-explorer/mcp-adapters";
import { registerApiRoutes } from "./routes/api.js";
import type { CacheStore } from "./services/cacheStore.js";
import { RepoService, type GraphFetcher } from "./services/repoService.js";

export interface AppOptions {
  cache: CacheStore;
  fetchGraph?: GraphFetcher;
  apiToken?: string;
  allowedOrigins?: string[];
}

const DEFAULT_ORIGINS = [
  "http://127.0.0.1:5173",
  "http://localhost:5173",
  "http://127.0.0.1:4310",
  "http://localhost:4310",
];

function buildAllowedOrigins(extra?: string[]): Set<string> {
  const fromEnv = (process.env.RFE_ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return new Set([...DEFAULT_ORIGINS, ...(extra ?? []), ...fromEnv]);
}

function isLoopbackHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return true;
  const host = hostHeader.replace(/:\d+$/, "").toLowerCase();
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

function registerSecurityGuard(app: FastifyInstance, allowed: Set<string>, token: string): void {
  app.addHook("onRequest", async (request: FastifyRequest, reply) => {
    const pathname = request.url.split("?")[0] ?? "";
    if (!pathname.startsWith("/api/") || pathname === "/api/health") return;
    if (!isLoopbackHost(request.headers.host)) {
      return reply.status(403).send({ error: "Untrusted host header" });
    }
    const origin = request.headers.origin;
    if (origin && !allowed.has(origin)) {
      return reply.status(403).send({ error: "Untrusted origin" });
    }
    if (pathname === "/api/session") return;
    if (request.headers["x-rfe-token"] !== token) {
      return reply.status(401).send({ error: "Missing or invalid session token" });
    }
  });
}

// Parsed once at import, so an invalid RFE_MCP_TIMEOUT_MS stops the server at startup.
const mcpTimeoutMs = parseTimeoutMs(process.env.RFE_MCP_TIMEOUT_MS);
const defaultFetcher: GraphFetcher = ({ repository, revision, query, readSource }): Promise<FeatureGraph> =>
  exploreRailsFeature({ repository, revision, query, readSource, timeoutMs: mcpTimeoutMs });

/** Build the Fastify application instance with strict local CORS and session token checks. */
export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  const allowed = buildAllowedOrigins(options.allowedOrigins);
  const token = options.apiToken ?? randomBytes(24).toString("hex");

  await app.register(cors, {
    origin: (origin, cb) => cb(null, !origin || allowed.has(origin)),
  });
  registerSecurityGuard(app, allowed, token);
  app.get("/api/session", async (_req, reply) => {
    reply.header("Cache-Control", "no-store");
    return { token };
  });

  const repoService = new RepoService(options.cache, options.fetchGraph ?? defaultFetcher);
  registerApiRoutes(app, repoService);
  return app;
}
