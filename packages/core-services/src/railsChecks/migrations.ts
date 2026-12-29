import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { isExcludedPath as configIsExcludedPath } from "../configLoader.js";
import { railsFingerprint } from "./normalize.js";
import type { MigrationsCheckReport, RailsCheckFinding } from "./types.js";

export interface RunMigrationsOptions {
  repoRoot: string;
  analyzedRevision: string;
  enabled: boolean;
  generatedAt?: string;
  excludedPaths?: string[];
}

const MIGRATION_FILENAME = /^(\d{12,14})_[a-z0-9_]+\.rb$/;

function parseSchemaVersion(raw: string): string | null {
  const match = raw.match(/define\(\s*version:\s*([0-9_]+)\s*\)/);
  if (!match) return null;
  const normalized = (match[1] ?? "").replace(/_/g, "");
  return /^\d+$/.test(normalized) ? normalized : null;
}

export async function runMigrations(options: RunMigrationsOptions): Promise<MigrationsCheckReport> {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  if (!options.enabled) {
    return {
      check: "migrations",
      status: "disabled",
      reason: "Migrations are not enabled; set quality.migrations_enabled or RFE_MIGRATIONS_ENABLED to run them.",
      analyzedRevision: options.analyzedRevision,
      generatedAt,
      diagnostics: [],
      findings: [],
      summary: { total: 0, errors: 0, warnings: 0 },
    };
  }

  const migrateDir = path.join(options.repoRoot, "db", "migrate");
  const schemaPath = path.join(options.repoRoot, "db", "schema.rb");
  const findings: RailsCheckFinding[] = [];
  const versions = new Map<string, string[]>();

  if (existsSync(migrateDir)) {
    const files = readdirSync(migrateDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".rb"))
      .map((entry) => entry.name)
      .sort();
    for (const file of files) {
      const relative = `db/migrate/${file}`;
      if (configIsExcludedPath(relative, options.excludedPaths ?? [])) continue;
      const match = MIGRATION_FILENAME.exec(file);
      if (!match) {
        findings.push({
          check: "migrations",
          rule: "rails_invalid_migration_filename",
          file: relative,
          message: `Migration filename does not match the expected timestamp_name.rb pattern: ${file}`,
          severity: "error",
          fingerprint: railsFingerprint("rails_invalid_migration_filename", relative, file, 0),
        });
        continue;
      }
      const version = match[1] as string;
      const list = versions.get(version) ?? [];
      list.push(file);
      versions.set(version, list);
    }
  }

  for (const [version, files] of versions.entries()) {
    if (files.length <= 1) continue;
    for (const file of files) {
      findings.push({
        check: "migrations",
        rule: "rails_duplicate_migration_version",
        file: `db/migrate/${file}`,
        message: `Duplicate migration version ${version} found in ${files.join(", ")}`,
        severity: "error",
        fingerprint: railsFingerprint("rails_duplicate_migration_version", `db/migrate/${file}`, version, 0),
      });
    }
  }

  let schemaVersion: string | null = null;
  if (existsSync(schemaPath)) {
    try {
      const raw = await readFile(schemaPath, "utf8");
      schemaVersion = parseSchemaVersion(raw);
    } catch {
      schemaVersion = null;
    }
  }

  if (schemaVersion) {
    for (const [version, files] of versions.entries()) {
      if (schemaVersion !== null && version <= schemaVersion) continue;
      for (const file of files) {
        findings.push({
          check: "migrations",
          rule: "rails_pending_migration",
          file: `db/migrate/${file}`,
          line: 1,
          message: `Migration ${version} is newer than schema version ${schemaVersion}; run migrations and update db/schema.rb`,
          severity: "error",
          fingerprint: railsFingerprint("rails_pending_migration", `db/migrate/${file}`, version, 0),
        });
      }
    }
  }

  const ordered = findings.sort((a, b) => a.file.localeCompare(b.file) || a.message.localeCompare(b.message));
  const pendingCount = ordered.filter((finding) => finding.rule === "rails_pending_migration").length;
  return {
    check: "migrations",
    status: "ok",
    analyzedRevision: options.analyzedRevision,
    generatedAt,
    diagnostics: [],
    findings: ordered,
    summary: {
      total: ordered.length,
      errors: ordered.filter((f) => f.severity === "error").length,
      warnings: ordered.filter((f) => f.severity === "warning").length,
      details: {
        migrations: versions.size + findings.filter((f) => f.rule === "rails_invalid_migration_filename").length,
        schemaVersion,
        pending: pendingCount,
        invalidFilenames: findings.filter((f) => f.rule === "rails_invalid_migration_filename").length,
        duplicates: findings.filter((f) => f.rule === "rails_duplicate_migration_version").length,
      },
    },
  };
}

