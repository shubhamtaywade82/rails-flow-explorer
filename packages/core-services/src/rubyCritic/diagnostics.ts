const MAX_DIAGNOSTIC_LINES = 20;
const MAX_DIAGNOSTIC_LENGTH = 4000;
// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const SENSITIVE_ASSIGNMENT =
  /\b([A-Za-z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD|PASSWD|AUTH|CREDENTIAL|DATABASE_URL)[A-Za-z0-9_]*)\s*[=:]\s*(\S+)/gi;

/**
 * Keep stderr useful without letting terminal escapes, unbounded output or credential-looking
 * assignments reach reports. Child processes also receive only the allowlisted environment.
 */
export function sanitizeRubyCriticDiagnostics(raw: string): string[] {
  const cleaned = raw
    .replace(ANSI_ESCAPE, "")
    .replace(CONTROL_CHARS, "")
    .replace(/\r\n?/g, "\n")
    .replace(SENSITIVE_ASSIGNMENT, "$1=[REDACTED]");
  const lines = cleaned
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0)
    .slice(0, MAX_DIAGNOSTIC_LINES);
  return clampLines(lines);
}

function clampLines(lines: string[]): string[] {
  const result: string[] = [];
  let total = 0;
  for (const line of lines) {
    if (total >= MAX_DIAGNOSTIC_LENGTH) break;
    const remaining = MAX_DIAGNOSTIC_LENGTH - total;
    if (line.length > remaining) {
      result.push(`${line.slice(0, Math.max(0, remaining - 3))}...`);
      break;
    }
    result.push(line);
    total += line.length + 1;
  }
  return result;
}
