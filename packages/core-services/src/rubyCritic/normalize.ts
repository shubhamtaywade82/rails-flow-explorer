import { createHash } from "node:crypto";
import path from "node:path";
import { isExcludedPath } from "../configLoader.js";
import { RUBYCRITIC_OUTPUT_MALFORMED } from "./constants.js";
import { sanitizeRubyCriticDiagnostics } from "./diagnostics.js";
import type {
  RubyCriticAnalysis,
  RubyCriticAnalyzer,
  RubyCriticFile,
  RubyCriticSmell,
  RubyCriticSourceLocation,
  RubyCriticSummary,
} from "./types.js";

export interface RubyCriticNormalizeOptions {
  repoRoot: string;
  analyzedRevision: string;
  excludedPaths?: string[];
  generatedAt?: string;
  diagnostics?: string[];
}

interface RawLocation {
  path: string;
  line: number;
}

interface RawSmell {
  type: string;
  context: string;
  message: string;
  cost: number;
  locations: RawLocation[];
  score: number | null | undefined;
  status: string | null | undefined;
}

interface RawModule {
  name: string;
  path: string;
  rating: string;
  complexity: number;
  duplication: number;
  churn: number;
  methodsCount: number;
  cost: number;
  committedAt: string | null;
  smells: RawSmell[];
}

interface RawReport {
  version: string;
  score: number;
  modules: RawModule[];
}

const FLOG_RULES = new Set(["HighComplexity", "VeryHighComplexity"]);
const FLAY_RULES = new Set(["DuplicateCode"]);

/** Infer which of RubyCritic's three bundled analysers emitted a smell type. */
export function inferRubyCriticAnalyzer(type: string): RubyCriticAnalyzer {
  if (FLAY_RULES.has(type)) return "flay";
  if (FLOG_RULES.has(type)) return "flog";
  return "reek";
}

function snakeCase(value: string): string {
  return value
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

/** RFE rule id carrying both provider and analyser so Reek/Flay/Flog stay distinct from Prism rules. */
export function rubyCriticRuleId(type: string): string {
  return `rubycritic_${inferRubyCriticAnalyzer(type)}_${snakeCase(type)}`;
}

/** Line-independent finding identity reused by baselines and SARIF partial fingerprints. */
export function rubyCriticFingerprint(rule: string, file: string, context: string, message: string): string {
  return createHash("sha256").update([rule, file, context, message].join("\0")).digest("hex").slice(0, 16);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegativeNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function parseRawLocation(value: unknown): RawLocation | null {
  const record = asRecord(value);
  const locationPath = nonEmptyString(record?.path);
  const line = record?.line;
  if (!locationPath || !isFiniteNumber(line) || !Number.isInteger(line) || line < 0) return null;
  return { path: locationPath, line };
}

function parseRawSmell(value: unknown): RawSmell | null {
  const record = asRecord(value);
  if (!record) return null;
  const type = nonEmptyString(record.type);
  const context = nonEmptyString(record.context);
  const message = nonEmptyString(record.message);
  if (!type || !context || !message || !isNonNegativeNumber(record.cost) || !Array.isArray(record.locations)) {
    return null;
  }
  const locations: RawLocation[] = [];
  for (const item of record.locations) {
    const parsed = parseRawLocation(item);
    if (!parsed) return null;
    locations.push(parsed);
  }
  if (locations.length === 0) return null;
  const score = record.score;
  if (score !== undefined && score !== null && !isFiniteNumber(score)) return null;
  const status = record.status;
  if (status !== undefined && status !== null && typeof status !== "string") return null;
  return {
    type,
    context,
    message,
    cost: record.cost,
    locations,
    score: score as number | null | undefined,
    status: status as string | null | undefined,
  };
}

function parseRawModule(value: unknown): RawModule | null {
  const record = asRecord(value);
  if (!record) return null;
  const name = nonEmptyString(record.name);
  const modulePath = nonEmptyString(record.path);
  const rating = nonEmptyString(record.rating);
  const methodsCount = record.methods_count;
  if (
    !name || !modulePath || !rating || !/^[A-F]$/.test(rating)
    || !isNonNegativeNumber(record.complexity) || !isNonNegativeNumber(record.duplication)
    || !isNonNegativeNumber(record.churn) || !isFiniteNumber(methodsCount)
    || !Number.isInteger(methodsCount) || methodsCount < 0
    || !isNonNegativeNumber(record.cost) || !Array.isArray(record.smells)
  ) {
    return null;
  }
  const committedAt = record.committed_at;
  if (committedAt !== undefined && committedAt !== null && typeof committedAt !== "string") return null;
  const smells: RawSmell[] = [];
  for (const item of record.smells) {
    const parsed = parseRawSmell(item);
    if (!parsed) return null;
    smells.push(parsed);
  }
  return {
    name,
    path: modulePath,
    rating,
    complexity: record.complexity,
    duplication: record.duplication,
    churn: record.churn,
    methodsCount,
    cost: record.cost,
    committedAt: typeof committedAt === "string" ? committedAt : null,
    smells,
  };
}

function parseRawReport(value: unknown): RawReport | null {
  const record = asRecord(value);
  const metadata = asRecord(record?.metadata);
  const rubycritic = asRecord(metadata?.rubycritic);
  const version = nonEmptyString(rubycritic?.version);
  const score = record?.score;
  if (!version || !isNonNegativeNumber(score) || score > 100 || !Array.isArray(record?.analysed_modules)) {
    return null;
  }
  const modules: RawModule[] = [];
  for (const item of record.analysed_modules) {
    const parsed = parseRawModule(item);
    if (!parsed) return null;
    modules.push(parsed);
  }
  return { version, score, modules };
}

function repoRelativePath(rawPath: string, repoRoot: string): string | null {
  const normalized = rawPath.trim().replace(/\\/g, "/");
  if (!normalized || normalized.includes("\0")) return null;
  const root = path.resolve(repoRoot);
  const absolute = path.isAbsolute(normalized) ? path.resolve(normalized) : path.resolve(root, normalized);
  const relative = path.relative(root, absolute).split(path.sep).join("/");
  if (!relative || relative === ".." || relative.startsWith("../") || path.isAbsolute(relative)) return null;
  return relative.replace(/^\.\//, "");
}

function compareLocations(a: RubyCriticSourceLocation, b: RubyCriticSourceLocation): number {
  return a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0);
}

function normalizeLocations(locations: RawLocation[], options: RubyCriticNormalizeOptions): RubyCriticSourceLocation[] {
  const excluded = options.excludedPaths ?? [];
  const seen = new Set<string>();
  const result: RubyCriticSourceLocation[] = [];
  for (const raw of locations) {
    const file = repoRelativePath(raw.path, options.repoRoot);
    if (!file || isExcludedPath(file, excluded)) continue;
    const key = `${file}\0${raw.line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(raw.line > 0 ? { file, line: raw.line } : { file });
  }
  return result.sort(compareLocations);
}

function normalizeSmell(raw: RawSmell, locations: RubyCriticSourceLocation[]): RubyCriticSmell {
  const analyzer = inferRubyCriticAnalyzer(raw.type);
  const rule = rubyCriticRuleId(raw.type);
  const primary = locations[0]!;
  const relatedFiles = [...new Set(locations.map((location) => location.file))]
    .filter((file) => file !== primary.file);
  return {
    type: raw.type,
    analyzer,
    rule,
    context: raw.context,
    message: raw.message,
    file: primary.file,
    ...(primary.line !== undefined ? { line: primary.line } : {}),
    locations,
    relatedFiles,
    cost: raw.cost,
    ...(typeof raw.score === "number" ? { score: raw.score } : {}),
    ...(typeof raw.status === "string" ? { status: raw.status } : {}),
    fingerprint: rubyCriticFingerprint(rule, primary.file, raw.context, raw.message),
  };
}

function smellDedupeKey(smell: RubyCriticSmell): string {
  const locations = smell.locations.map((location) => `${location.file}:${location.line ?? 0}`).join(",");
  return [smell.fingerprint, locations].join("\0");
}

function normalizeModule(
  raw: RawModule,
  options: RubyCriticNormalizeOptions,
  seenSmells: Set<string>,
  smells: RubyCriticSmell[],
): RubyCriticFile | null {
  const filePath = repoRelativePath(raw.path, options.repoRoot);
  if (!filePath || isExcludedPath(filePath, options.excludedPaths ?? [])) return null;
  for (const rawSmell of raw.smells) {
    const locations = normalizeLocations(rawSmell.locations, options);
    if (locations.length === 0) continue;
    const smell = normalizeSmell(rawSmell, locations);
    const key = smellDedupeKey(smell);
    if (seenSmells.has(key)) continue;
    seenSmells.add(key);
    smells.push(smell);
  }
  return {
    name: raw.name,
    path: filePath,
    rating: raw.rating,
    complexity: raw.complexity,
    duplication: raw.duplication,
    churn: raw.churn,
    methodsCount: raw.methodsCount,
    cost: raw.cost,
    ...(raw.committedAt ? { committedAt: raw.committedAt } : {}),
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function stats(values: number[]): { average: number; max: number } {
  if (values.length === 0) return { average: 0, max: 0 };
  const total = values.reduce((sum, value) => sum + value, 0);
  return { average: round2(total / values.length), max: Math.max(...values) };
}

function ratingFromScore(score: number): string {
  if (score >= 87.5) return "A";
  if (score >= 75) return "B";
  if (score >= 50) return "C";
  if (score > 0) return "D";
  return "F";
}

function buildSummary(files: RubyCriticFile[], smells: RubyCriticSmell[], score: number): RubyCriticSummary {
  const complexity = stats(files.map((file) => file.complexity));
  const duplication = stats(files.map((file) => file.duplication));
  const churn = stats(files.map((file) => file.churn));
  const smellsByAnalyzer: Record<RubyCriticAnalyzer, number> = { reek: 0, flay: 0, flog: 0 };
  const smellsByType: Record<string, number> = {};
  for (const smell of smells) {
    smellsByAnalyzer[smell.analyzer] += 1;
    smellsByType[smell.type] = (smellsByType[smell.type] ?? 0) + 1;
  }
  return {
    filesAnalyzed: files.length,
    totalSmells: smells.length,
    rating: ratingFromScore(score),
    averageComplexity: complexity.average,
    maxComplexity: complexity.max,
    averageDuplication: duplication.average,
    maxDuplication: duplication.max,
    averageChurn: churn.average,
    maxChurn: churn.max,
    smellsByAnalyzer,
    smellsByType,
  };
}

function problem(options: RubyCriticNormalizeOptions, extra: string[] = []): RubyCriticAnalysis {
  const diagnostics = sanitizeRubyCriticDiagnostics([...(options.diagnostics ?? []), ...extra].join("\n"));
  return {
    status: "failed",
    reason: RUBYCRITIC_OUTPUT_MALFORMED,
    analyzedRevision: options.analyzedRevision,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    diagnostics,
  };
}

/** Validate and normalize RubyCritic's JSON report into repository-relative typed evidence. */
export function normalizeRubyCriticReport(
  value: unknown,
  options: RubyCriticNormalizeOptions,
): RubyCriticAnalysis {
  const raw = parseRawReport(value);
  if (!raw) return problem(options, ["rubycritic report did not match the expected RubyCritic 5.x JSON shape"]);
  const seenSmells = new Set<string>();
  const smells: RubyCriticSmell[] = [];
  const files: RubyCriticFile[] = [];
  for (const rawModule of raw.modules) {
    const file = normalizeModule(rawModule, options, seenSmells, smells);
    if (file) files.push(file);
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  smells.sort((a, b) =>
    a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0)
    || a.rule.localeCompare(b.rule) || a.message.localeCompare(b.message));
  return {
    status: "ok",
    version: raw.version,
    analyzedRevision: options.analyzedRevision,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    score: raw.score,
    rating: ratingFromScore(raw.score),
    files,
    smells,
    summary: buildSummary(files, smells, raw.score),
    diagnostics: sanitizeRubyCriticDiagnostics((options.diagnostics ?? []).join("\n")),
  };
}

/** Parse RubyCritic JSON text; malformed JSON is a failed analysis, never an exception. */
export function parseRubyCriticJson(text: string, options: RubyCriticNormalizeOptions): RubyCriticAnalysis {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return problem(options, ["rubycritic wrote invalid JSON"]);
  }
  return normalizeRubyCriticReport(parsed, options);
}
