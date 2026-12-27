import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { FeatureGraph } from "@rails-flow-explorer/graph-core";

/** Version of the normalized FeatureGraph output and of the graphs table layout. */
export const GRAPH_CACHE_VERSION = 10;

export interface RepoRecord {
  id: string;
  kind?: string;
  name: string;
  path: string;
  branch: string;
  revision: string;
  updatedAt: string;
  /** Why git did not read the checkout, for the answers of this moment. Not stored. */
  unread?: string;
}

const REPOSITORIES_SQL = `
  CREATE TABLE IF NOT EXISTS repositories (
    id TEXT PRIMARY KEY,
    kind TEXT,
    name TEXT NOT NULL,
    path TEXT NOT NULL UNIQUE,
    branch TEXT NOT NULL,
    revision TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

/**
 * `variant` names the enrichment configuration a graph was built under (for example `yard=auto`). It is part
 * of the key, so a graph built with one configuration is never served for another.
 */
const GRAPHS_SQL = `
  CREATE TABLE IF NOT EXISTS graphs (
    repo_id TEXT NOT NULL,
    query TEXT NOT NULL,
    revision TEXT NOT NULL,
    variant TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (repo_id, query, revision, variant)
  );
`;

/** Persistent SQLite cache for registered Rails repositories and FeatureGraph snapshots. */
export class CacheStore {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA busy_timeout = 5000");
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec(REPOSITORIES_SQL);
    this.migrateGraphVersion();
    this.db.exec(GRAPHS_SQL);
  }

  /**
   * Graphs are derived from the parser, so a cache written by an older parser or table layout is discarded.
   * The repository registry is kept. Bump GRAPH_CACHE_VERSION whenever the normalized graph output or the
   * graphs table changes.
   */
  private migrateGraphVersion(): void {
    const row = this.db.prepare("PRAGMA user_version").get() as { user_version: number };
    if (row.user_version === GRAPH_CACHE_VERSION) return;
    this.db.exec("DROP TABLE IF EXISTS graphs");
    // Add kind column to repositories if missing (migration from v9)
    try {
      this.db.exec("ALTER TABLE repositories ADD COLUMN kind TEXT");
    } catch {
      // Column already exists
    }
    this.db.exec(`PRAGMA user_version = ${GRAPH_CACHE_VERSION}`);
  }

  listRepos(): RepoRecord[] {
    const rows = this.db
      .prepare("SELECT id, kind, name, path, branch, revision, updated_at FROM repositories ORDER BY updated_at DESC")
      .all() as Array<Record<string, string>>;
    return rows.map((row) => ({
      id: row.id!,
      ...(row.kind ? { kind: row.kind } : {}),
      name: row.name!,
      path: row.path!,
      branch: row.branch!,
      revision: row.revision!,
      updatedAt: row.updated_at!,
    }));
  }

  getRepo(id: string): RepoRecord | undefined {
    const row = this.db
      .prepare("SELECT id, kind, name, path, branch, revision, updated_at FROM repositories WHERE id = ?")
      .get(id) as Record<string, string> | undefined;
    if (!row) return undefined;
    return {
      id: row.id!,
      ...(row.kind ? { kind: row.kind } : {}),
      name: row.name!,
      path: row.path!,
      branch: row.branch!,
      revision: row.revision!,
      updatedAt: row.updated_at!,
    };
  }

  upsertRepo(repo: RepoRecord): void {
    this.db
      .prepare(
        `INSERT INTO repositories (id, kind, name, path, branch, revision, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET
           kind = excluded.kind,
           name = excluded.name,
           branch = excluded.branch,
           revision = excluded.revision,
           updated_at = excluded.updated_at`
      )
      .run(repo.id, repo.kind ?? null, repo.name, repo.path, repo.branch, repo.revision, repo.updatedAt);
  }

  getGraph(repoId: string, query: string, revision: string, variant: string): FeatureGraph | undefined {
    const row = this.db
      .prepare("SELECT payload_json FROM graphs WHERE repo_id = ? AND query = ? AND revision = ? AND variant = ?")
      .get(repoId, query, revision, variant) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as FeatureGraph) : undefined;
  }

  saveGraph(repoId: string, graph: FeatureGraph, variant: string): void {
    this.db
      .prepare(
        `INSERT INTO graphs (repo_id, query, revision, variant, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(repo_id, query, revision, variant) DO UPDATE SET
           payload_json = excluded.payload_json,
           created_at = excluded.created_at`
      )
      .run(repoId, graph.query, graph.revision, variant, JSON.stringify(graph), new Date().toISOString());
  }

  invalidateRepo(repoId: string): void {
    this.db.prepare("DELETE FROM graphs WHERE repo_id = ?").run(repoId);
  }

  pragma(name: "journal_mode" | "busy_timeout"): Record<string, unknown> {
    return (this.db.prepare(`PRAGMA ${name}`).get() as Record<string, unknown> | undefined) ?? {};
  }

  close(): void {
    this.db.close();
  }
}
