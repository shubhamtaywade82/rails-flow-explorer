import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";

const MAX_SOURCE_BYTES = 512 * 1024;
const MAX_SLICE_LINES = 400;

export class SourceAccessError extends Error {
  constructor(
    message: string,
    public readonly statusCode: 403 | 404 | 413
  ) {
    super(message);
    this.name = "SourceAccessError";
  }
}

export interface SourceLine {
  number: number;
  content: string;
}

export interface SourceSlice {
  file: string;
  totalLines: number;
  startLine: number;
  endLine: number;
  lines: SourceLine[];
}

const BLOCKED_PATH_PATTERNS = [
  /(^|\/)\.env(\.|$|rc$)/i,
  /(^|\/)\.npmrc$/i,
  /(^|\/)\.bundle\/config$/i,
  /(^|\/)\.ssh(\/|$)/i,
  /(^|\/)\.git(\/|$)/i,
  /config\/(credentials|secrets\.ya?ml)/i,
  /config\/database\.ya?ml/i,
  /config\/master\.key$/i,
  /\.(key|pem|p12|pfx|sqlite3?|db)$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/i,
  /(^|\/)\.netrc$/i,
  /(^|\/)\.pgpass$/i,
];

function isSensitive(relativePath: string): boolean {
  return BLOCKED_PATH_PATTERNS.some((pattern) => pattern.test(relativePath));
}

function assertSafeRelativePath(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || path.isAbsolute(relativePath) || normalized.includes("..")) {
    throw new SourceAccessError(`Forbidden path: ${relativePath}`, 403);
  }
  if (isSensitive(normalized)) {
    throw new SourceAccessError(`Blocked sensitive file: ${relativePath}`, 403);
  }
  return normalized;
}

async function readValidatedText(fileReal: string, safeRelative: string): Promise<string> {
  const info = await stat(fileReal);
  if (!info.isFile()) {
    throw new SourceAccessError(`Path is not a regular file: ${safeRelative}`, 403);
  }
  if (info.size > MAX_SOURCE_BYTES) {
    throw new SourceAccessError(`File exceeds 512KB limit: ${safeRelative}`, 413);
  }
  const buffer = await readFile(fileReal);
  if (buffer.includes(0)) {
    throw new SourceAccessError(`Binary files are blocked: ${safeRelative}`, 403);
  }
  return buffer.toString("utf8");
}

interface ResolvedRepositoryFile {
  fileReal: string;
  safeRelative: string;
}

/** Resolve a Rails-relative path to a real file inside the repository, refusing escapes and blocked files. */
async function resolveRepositoryFile(repoRoot: string, relativePath: string): Promise<ResolvedRepositoryFile> {
  const safeRelative = assertSafeRelativePath(relativePath);
  const rootReal = await realpath(repoRoot);
  let fileReal: string;
  try {
    fileReal = await realpath(path.resolve(rootReal, safeRelative));
  } catch {
    throw new SourceAccessError(`File not found: ${safeRelative}`, 404);
  }
  if (fileReal !== rootReal && !fileReal.startsWith(rootReal + path.sep)) {
    throw new SourceAccessError(`Path escapes repository root: ${safeRelative}`, 403);
  }
  // A link inside the root can name a blocked file. The check above only sees the requested path, so the
  // resolved path is checked too. The error names the requested path, not the link target.
  const resolvedRelative = path.relative(rootReal, fileReal).split(path.sep).join("/");
  if (isSensitive(resolvedRelative)) {
    throw new SourceAccessError(`Blocked sensitive file: ${safeRelative}`, 403);
  }
  return { fileReal, safeRelative };
}

/** Read a whole repository-contained text file. Refuses secret files, binaries, and files over 512KB. */
export async function readRepositoryText(repoRoot: string, relativePath: string): Promise<string> {
  const { fileReal, safeRelative } = await resolveRepositoryFile(repoRoot, relativePath);
  return readValidatedText(fileReal, safeRelative);
}

/** As readRepositoryText, but null when the file is missing or refused. Any other error still propagates. */
export async function tryReadRepositoryText(repoRoot: string, relativePath: string): Promise<string | null> {
  try {
    return await readRepositoryText(repoRoot, relativePath);
  } catch (err) {
    if (err instanceof SourceAccessError) return null;
    throw err;
  }
}

/** Read a repository-contained source file slice while blocking secret files, binaries, and oversized files. */
export async function readRepositorySource(
  repoRoot: string,
  relativePath: string,
  startLine?: number,
  endLine?: number
): Promise<SourceSlice> {
  const { fileReal, safeRelative } = await resolveRepositoryFile(repoRoot, relativePath);
  const raw = await readValidatedText(fileReal, safeRelative);
  const allLines = raw.split(/\r?\n/);
  const from = Math.max(1, startLine ?? 1);
  const to = Math.min(allLines.length, endLine ?? allLines.length, from + MAX_SLICE_LINES - 1);
  const lines: SourceLine[] = [];
  for (let i = from; i <= to; i++) {
    lines.push({ number: i, content: allLines[i - 1] ?? "" });
  }
  return { file: safeRelative, totalLines: allLines.length, startLine: from, endLine: to, lines };
}
