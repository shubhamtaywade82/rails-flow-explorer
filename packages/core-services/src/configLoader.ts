import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  DEFAULT_BRAKEMAN_EXECUTABLE,
  DEFAULT_BUNDLER_AUDIT_EXECUTABLE,
  DEFAULT_EXTERNAL_TIMEOUT_MS,
  DEFAULT_RUBOCOP_EXECUTABLE,
} from "./externalQuality/constants.js";
import {
  DEFAULT_RUBYCRITIC_EXECUTABLE,
  DEFAULT_RUBYCRITIC_TIMEOUT_MS,
} from "./rubyCritic/constants.js";

export interface RfeQualityConfig {
  maxMethodLines: number;
  maxClassLines: number;
  maxCyclomatic: number;
  maxParameters: number;
  maxNesting: number;
  maxCouplingAfferent: number;
  forbiddenPatterns: string[];
  excludedPaths: string[];
  failOnError: boolean;
  rubycriticEnabled: boolean;
  rubycriticRequired: boolean;
  rubycriticTimeoutMs: number;
  rubycriticPath: string;
  rubocopEnabled: boolean;
  rubocopRequired: boolean;
  rubocopTimeoutMs: number;
  rubocopPath: string;
  brakemanEnabled: boolean;
  brakemanRequired: boolean;
  brakemanTimeoutMs: number;
  brakemanPath: string;
  bundlerAuditEnabled: boolean;
  bundlerAuditRequired: boolean;
  bundlerAuditTimeoutMs: number;
  bundlerAuditPath: string;
}

export const DEFAULT_CONFIG: RfeQualityConfig = {
  maxMethodLines: 30,
  maxClassLines: 300,
  maxCyclomatic: 10,
  maxParameters: 4,
  maxNesting: 3,
  maxCouplingAfferent: 15,
  forbiddenPatterns: [],
  excludedPaths: ["vendor/", "node_modules/", "tmp/", "log/"],
  failOnError: true,
  rubycriticEnabled: false,
  rubycriticRequired: false,
  rubycriticTimeoutMs: DEFAULT_RUBYCRITIC_TIMEOUT_MS,
  rubycriticPath: DEFAULT_RUBYCRITIC_EXECUTABLE,
  rubocopEnabled: false,
  rubocopRequired: false,
  rubocopTimeoutMs: DEFAULT_EXTERNAL_TIMEOUT_MS,
  rubocopPath: DEFAULT_RUBOCOP_EXECUTABLE,
  brakemanEnabled: false,
  brakemanRequired: false,
  brakemanTimeoutMs: DEFAULT_EXTERNAL_TIMEOUT_MS,
  brakemanPath: DEFAULT_BRAKEMAN_EXECUTABLE,
  bundlerAuditEnabled: false,
  bundlerAuditRequired: false,
  bundlerAuditTimeoutMs: DEFAULT_EXTERNAL_TIMEOUT_MS,
  bundlerAuditPath: DEFAULT_BUNDLER_AUDIT_EXECUTABLE,
};

function normalizePath(value: string): string {
  return value.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
}

function globToRegExp(pattern: string): RegExp {
  const token = "@@DOUBLE_STAR@@";
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, token)
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .split(token).join(".*");
  return new RegExp(`^${escaped}$`);
}

function matchesExcludedPattern(file: string, rawPattern: string): boolean {
  const pattern = normalizePath(rawPattern);
  if (!pattern) return false;
  if (pattern.includes("*") || pattern.includes("?")) return globToRegExp(pattern).test(file);
  const dir = pattern.endsWith("/") ? pattern.slice(0, -1) : pattern;
  return file === dir || file.startsWith(`${dir}/`) || file.includes(`/${dir}/`);
}

/** Whether a repository-relative file path matches any configured `excluded_paths` pattern. */
export function isExcludedPath(file: string, patterns: string[]): boolean {
  const normalized = normalizePath(file);
  return patterns.some((pattern) => matchesExcludedPattern(normalized, pattern));
}

const CONFIG_FILENAMES = [".rfe.yml", ".rfe.yaml", ".rfe.json", "rfe.yml", "rfe.yaml", "rfe.json"];

function parseScalar(raw: string): string | number | boolean {
  const value = raw.trim();
  if (value === "true") return true;
  if (value === "false") return false;
  if (value !== "" && !Number.isNaN(Number(value))) return Number(value);
  return value.replace(/^["']|["']$/g, "");
}

function parseSimpleYaml(raw: string): Record<string, unknown> | null {
  const result: Record<string, unknown> = {};
  const sections: Record<string, Record<string, unknown>> = {};
  let section: string | null = null;
  let pendingListKey: string | null = null;

  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const indent = line.length - line.trimStart().length;
    if (trimmed.startsWith("- ") && pendingListKey) {
      const target = indent > 0 && section ? (sections[section] ??= {}) : result;
      const existing = target[pendingListKey];
      const list = Array.isArray(existing) ? existing : [];
      list.push(parseScalar(trimmed.slice(2)));
      target[pendingListKey] = list;
      continue;
    }
    pendingListKey = null;
    const match = trimmed.match(/^(\w[\w_]*):\s*(.*)$/);
    if (!match) continue;
    const key = match[1]!;
    const rest = match[2]!.trim();
    if (rest === "") {
      pendingListKey = key;
      if (indent === 0) {
        section = key;
        sections[key] = {};
      }
      continue;
    }
    if (indent > 0 && section) {
      sections[section]![key] = parseScalar(rest);
    } else {
      result[key] = parseScalar(rest);
    }
  }

  for (const [name, values] of Object.entries(sections)) {
    if (name === "quality") {
      Object.assign(result, values);
    } else if (Object.keys(values).length > 0) {
      result[name] = values;
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}

function readBoolean(source: Record<string, unknown>, keys: string[], fallback: boolean): boolean {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "boolean") return value;
    if (value === "true") return true;
    if (value === "false") return false;
  }
  return fallback;
}

function readPath(source: Record<string, unknown>, keys: string[], fallback: string): string {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return fallback;
}

function toConfig(parsed: Record<string, unknown>): RfeQualityConfig {
  const quality = (parsed.quality ?? parsed) as Record<string, unknown>;
  const num = (snake: string, camel: string, fallback: number): number =>
    (quality[snake] as number | undefined) ?? (quality[camel] as number | undefined) ?? fallback;
  const list = (snake: string, camel: string, fallback: string[]): string[] =>
    (quality[snake] as string[] | undefined) ?? (quality[camel] as string[] | undefined) ?? fallback;
  const rubycriticRequired = readBoolean(quality, ["rubycritic_required", "rubyCriticRequired"], DEFAULT_CONFIG.rubycriticRequired);
  const rubycriticEnabled = rubycriticRequired
    || readBoolean(quality, ["rubycritic_enabled", "rubyCriticEnabled"], DEFAULT_CONFIG.rubycriticEnabled);
  const rubocopRequired = readBoolean(quality, ["rubocop_required", "rubocopRequired", "ruboCopRequired"], DEFAULT_CONFIG.rubocopRequired);
  const rubocopEnabled = rubocopRequired
    || readBoolean(quality, ["rubocop_enabled", "rubocopEnabled", "ruboCopEnabled"], DEFAULT_CONFIG.rubocopEnabled);
  const brakemanRequired = readBoolean(quality, ["brakeman_required", "brakemanRequired"], DEFAULT_CONFIG.brakemanRequired);
  const brakemanEnabled = brakemanRequired
    || readBoolean(quality, ["brakeman_enabled", "brakemanEnabled"], DEFAULT_CONFIG.brakemanEnabled);
  const bundlerAuditRequired = readBoolean(quality, ["bundler_audit_required", "bundlerAuditRequired"], DEFAULT_CONFIG.bundlerAuditRequired);
  const bundlerAuditEnabled = bundlerAuditRequired
    || readBoolean(quality, ["bundler_audit_enabled", "bundlerAuditEnabled"], DEFAULT_CONFIG.bundlerAuditEnabled);
  return {
    maxMethodLines: num("max_method_lines", "maxMethodLines", DEFAULT_CONFIG.maxMethodLines),
    maxClassLines: num("max_class_lines", "maxClassLines", DEFAULT_CONFIG.maxClassLines),
    maxCyclomatic: num("max_cyclomatic", "maxCyclomatic", DEFAULT_CONFIG.maxCyclomatic),
    maxParameters: (quality.max_params as number | undefined) ?? num("max_parameters", "maxParameters", DEFAULT_CONFIG.maxParameters),
    maxNesting: num("max_nesting", "maxNesting", DEFAULT_CONFIG.maxNesting),
    maxCouplingAfferent: num("max_coupling_afferent", "maxCouplingAfferent", DEFAULT_CONFIG.maxCouplingAfferent),
    forbiddenPatterns: list("forbidden_patterns", "forbiddenPatterns", DEFAULT_CONFIG.forbiddenPatterns),
    excludedPaths: list("excluded_paths", "excludedPaths", DEFAULT_CONFIG.excludedPaths),
    failOnError: (quality.fail_on_error as boolean | undefined) ?? (quality.failOnError as boolean | undefined) ?? DEFAULT_CONFIG.failOnError,
    rubycriticEnabled,
    rubycriticRequired,
    rubycriticTimeoutMs: num("rubycritic_timeout_ms", "rubyCriticTimeoutMs", DEFAULT_CONFIG.rubycriticTimeoutMs),
    rubycriticPath: readPath(quality, ["rubycritic_path", "rubyCriticPath"], DEFAULT_CONFIG.rubycriticPath),
    rubocopEnabled,
    rubocopRequired,
    rubocopTimeoutMs: num("rubocop_timeout_ms", "rubocopTimeoutMs", DEFAULT_CONFIG.rubocopTimeoutMs),
    rubocopPath: readPath(quality, ["rubocop_path", "rubocopPath", "ruboCopPath"], DEFAULT_CONFIG.rubocopPath),
    brakemanEnabled,
    brakemanRequired,
    brakemanTimeoutMs: num("brakeman_timeout_ms", "brakemanTimeoutMs", DEFAULT_CONFIG.brakemanTimeoutMs),
    brakemanPath: readPath(quality, ["brakeman_path", "brakemanPath"], DEFAULT_CONFIG.brakemanPath),
    bundlerAuditEnabled,
    bundlerAuditRequired,
    bundlerAuditTimeoutMs: num(
      "bundler_audit_timeout_ms",
      "bundlerAuditTimeoutMs",
      DEFAULT_CONFIG.bundlerAuditTimeoutMs,
    ),
    bundlerAuditPath: readPath(
      quality,
      ["bundler_audit_path", "bundlerAuditPath"],
      DEFAULT_CONFIG.bundlerAuditPath,
    ),
  };
}

async function readConfigFile(filePath: string): Promise<RfeQualityConfig | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = filePath.endsWith(".json")
      ? (JSON.parse(raw) as Record<string, unknown>)
      : parseSimpleYaml(raw);
    return parsed && typeof parsed === "object" ? toConfig(parsed) : null;
  } catch {
    return null;
  }
}

function resolveConfigPath(repoRoot: string, configPath: string): string {
  const root = path.resolve(repoRoot);
  const resolved = path.resolve(root, configPath);
  const relative = path.relative(root, resolved);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Config path must stay inside the repository root: ${configPath}`);
  }
  return resolved;
}

/** Load quality thresholds from an explicit config path or the first recognized file in the repo root. */
export async function loadConfig(repoRoot: string, configPath?: string): Promise<RfeQualityConfig> {
  if (configPath) {
    const resolved = resolveConfigPath(repoRoot, configPath);
    const config = await readConfigFile(resolved);
    if (!config) throw new Error(`Unable to read RFE config file: ${configPath}`);
    return config;
  }
  for (const filename of CONFIG_FILENAMES) {
    const config = await readConfigFile(path.join(repoRoot, filename));
    if (config) return config;
  }
  return { ...DEFAULT_CONFIG };
}
