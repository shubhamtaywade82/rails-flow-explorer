import type { FastifyInstance, FastifyReply } from "fastify";
import { ExplorerModeSchema } from "@rails-flow-explorer/graph-core";
import { z } from "zod/v3";
import type { RepoService } from "../services/repoService.js";
import { RepoValidationError } from "../services/repoService.js";
import { ScanDirectoryError, discoverRailsProjects } from "../services/repoScanner.js";
import { SourceAccessError, readRepositorySource } from "../services/sourceReader.js";

const RegisterBodySchema = z.object({
  path: z.string().min(1),
  name: z.string().optional(),
});

const GraphQuerySchema = z.object({
  q: z.string().min(1),
  mode: ExplorerModeSchema.default("feature_flow"),
  focus: z.string().optional(),
  refresh: z.string().optional(),
});

const QualityQuerySchema = z.object({
  q: z.string().min(1).default("routes"),
  refresh: z.string().optional(),
  includeUndocumented: z.string().optional(),
});

const SourceQuerySchema = z.object({
  file: z.string().min(1),
  startLine: z.coerce.number().int().positive().optional(),
  endLine: z.coerce.number().int().positive().optional(),
});

const PathQuerySchema = z.object({
  q: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
});

function registerRepoRoutes(app: FastifyInstance, repos: RepoService): void {
  app.get("/api/health", async () => ({ status: "ok" }));
  app.get("/api/repos", async () => ({ repos: repos.listRepos() }));

  app.get("/api/repos/discover", async (request, reply) => {
    const query = request.query as { root?: string };
    const scanRoot = query.root?.trim() || process.env.RFE_SCAN_ROOTS || "~/projects";
    try {
      const registered = new Set(repos.listRepos().map((r) => r.path));
      const discovered = await discoverRailsProjects(scanRoot, registered);
      return { root: scanRoot, discovered };
    } catch (error) {
      if (error instanceof ScanDirectoryError) {
        return reply.status(error.statusCode).send({ error: error.message });
      }
      throw error;
    }
  });

  app.post("/api/repos", async (request, reply) => {
    const parsed = RegisterBodySchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.message });
    try {
      const record = await repos.registerRepo(parsed.data.path, parsed.data.name);
      return reply.status(201).send(record);
    } catch (error) {
      if (error instanceof RepoValidationError) return reply.status(400).send({ error: error.message });
      throw error;
    }
  });

  app.post<{ Params: { repoId: string } }>("/api/repos/:repoId/reindex", async (request, reply) => {
    const repo = repos.getRepo(request.params.repoId);
    if (!repo) return reply.status(404).send({ error: "Repository not found" });
    const updated = await repos.reindexRepo(repo.id);
    return { status: "invalidated", repoId: updated.id, branch: updated.branch, revision: updated.revision };
  });
}

function repoValidationFailure(reply: FastifyReply, error: unknown): FastifyReply {
  if (error instanceof RepoValidationError) return reply.status(404).send({ error: error.message });
  throw error;
}

function registerGraphRoutes(app: FastifyInstance, repos: RepoService): void {
  app.get<{ Params: { repoId: string } }>("/api/repos/:repoId/graph", async (request, reply) => {
    const parsed = GraphQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.message });
    try {
      return await repos.exploreGraph({
        repoId: request.params.repoId,
        query: parsed.data.q,
        mode: parsed.data.mode,
        ...(parsed.data.focus ? { focusNodeId: parsed.data.focus } : {}),
        refresh: parsed.data.refresh === "1",
      });
    } catch (error) {
      return repoValidationFailure(reply, error);
    }
  });

  app.get<{ Params: { repoId: string } }>("/api/repos/:repoId/path", async (request, reply) => {
    const parsed = PathQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.message });
    try {
      return await repos.findPath(request.params.repoId, parsed.data.q, parsed.data.source, parsed.data.target);
    } catch (error) {
      return repoValidationFailure(reply, error);
    }
  });

  app.get<{ Params: { repoId: string } }>("/api/repos/:repoId/cycles", async (request, reply) => {
    const parsed = GraphQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.message });
    try {
      return await repos.analyzeCycles(request.params.repoId, parsed.data.q, parsed.data.refresh === "1");
    } catch (error) {
      return repoValidationFailure(reply, error);
    }
  });
}

function registerQualityRoutes(app: FastifyInstance, repos: RepoService): void {
  app.get<{ Params: { repoId: string } }>("/api/repos/:repoId/quality", async (request, reply) => {
    const parsed = QualityQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.message });
    try {
      return await repos.analyzeQualityOverview(request.params.repoId, {
        query: parsed.data.q,
        refresh: parsed.data.refresh === "1",
        includeUndocumented: parsed.data.includeUndocumented === "1",
      });
    } catch (error) {
      return repoValidationFailure(reply, error);
    }
  });
}

function registerSourceRoutes(app: FastifyInstance, repos: RepoService): void {
  app.get<{ Params: { repoId: string } }>("/api/repos/:repoId/source", async (request, reply) => {
    const repo = repos.getRepo(request.params.repoId);
    if (!repo) return reply.status(404).send({ error: "Repository not found" });
    const parsed = SourceQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.message });
    try {
      return await readRepositorySource(repo.path, parsed.data.file, parsed.data.startLine, parsed.data.endLine);
    } catch (error) {
      if (error instanceof SourceAccessError) return reply.status(error.statusCode).send({ error: error.message });
      throw error;
    }
  });
}

/** Register REST API routes for repository management, graph exploration, and source inspection. */
export function registerApiRoutes(app: FastifyInstance, repos: RepoService): void {
  registerRepoRoutes(app, repos);
  registerGraphRoutes(app, repos);
  registerQualityRoutes(app, repos);
  registerSourceRoutes(app, repos);
}
