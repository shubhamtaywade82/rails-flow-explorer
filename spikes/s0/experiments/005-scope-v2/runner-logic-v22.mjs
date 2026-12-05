// E-SCOPE v2.2 runtime-mode rules (protocol v2.2 sections 3 and 4). Pure: no I/O and no upstream calls.
// The frozen v2.1 modules are imported, never edited.
import { parseScopeText } from './lib-scope.mjs';

// Source: boot_manager / entry_boot.rb. A failed boot prints these lines on stderr before any call is answered.
const STATIC_STDERR = /App boot failed|static tier active|Serving static analysis/;

// Source: tools/base_tool.rb (static banner, rendered as a line beginning with `_[STATIC]`).
export const tierOfText = (text) => (parseScopeText(text).staticBanner ? 'static' : 'served');

export const staticStderrLines = (lines) => lines.filter((line) => STATIC_STDERR.test(line));

// Execution-level stop: decided after every call. Stops the remaining calls, never the scoring.
export function runtimeStopAfterCall({ text, stderrSinceLastCall }) {
  if (tierOfText(text) === 'static') return 'static_response';
  if (staticStderrLines(stderrSinceLastCall).length > 0) return 'static_stderr';
  return null;
}

// Preflight verdict: every check must pass, or no upstream call is made.
export function preflightVerdict(checks) {
  const failed = Object.entries(checks).filter(([, ok]) => ok !== true).map(([name]) => name);
  return { passed: failed.length === 0, failed };
}

// Source: base_tool.rb static_tier_refusal. The tier probe (rails_runtime_info) refuses in the static tier with
// "[UNAVAILABLE: static tier]". A result with no such marker, and no banner, is served. No result is unknown, never served.
export const tierOfRuntimeInfo = (hasResult, text) => {
  if (!hasResult) return 'unknown';
  return /\[UNAVAILABLE: static tier\]|\[STATIC\]/.test(text) ? 'static' : 'served';
};
