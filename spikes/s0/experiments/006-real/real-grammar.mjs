// E-REAL response grammar with request identity (scoring design, Stage 2). Pure: no I/O, no upstream call.
// Every non-empty line must match a registered form, and the identity of the response must match the request:
//   - exactly one `# Search: \`<pattern>\`` line, whose pattern equals the request pattern;
//   - a count header or empty result whose root label equals the request path;
//   - `Path not found` is a text reply (isError false); `Path not allowed` is an error reply (isError true);
//   - a hint line is not expected with limit 200; its appearance is unexpected.
// Anything else is unexpected and fails closed (INCONCLUSIVE). A line is never repaired.

const SEARCH_LINE = /^# Search: `(.*)`$/;
const COUNT_LINE = /^\*\*(\d+)(\+?) match(?:es)?(?: - first (\d+) lines scanned)?\*\*(?: in (.+?))?, showing (\d+)$/;
const EMPTY_LINE = /^No results found for '([^']*)' in (.+)\.$/;
const ENTRY_LINE = /^(\S+?\.rb):(\d+): /;
const NOT_FOUND_LINE = /^Path not found: (.+?)\. Top-level directories: (.+)$/;
const NOT_ALLOWED_LINE = /^Path not allowed: (.+)$/;
const HINT_LINE = /^_Showing /;
const STATIC_BANNER = /\[STATIC\]|App boot failed|\[UNAVAILABLE: static tier\]/;
const STRUCTURAL = /^_Something wrong, missing or failing in rails-ai-context itself/;
export const CAP = 200;

// What one line contributes to the whole-reply counts.
const NONE = Object.freeze({ search: 0, summary: 0 });
const SEARCH = Object.freeze({ search: 1, summary: 0 });
const SUMMARY = Object.freeze({ search: 0, summary: 1 });

// Returns { status, truncated, total, shown, entries, identity: [], unexpected: [], static: false, refusal } for one search reply.
// `call` supplies the request identity: arguments.pattern and arguments.path. `isError` is the reply's error flag.
export function parseRealReply(text, call, isError) {
  const out = { status: 'ok', truncated: false, total: null, shown: null, entries: [], identity: [], unexpected: [], static: false, refusal: null };
  const ctx = { pattern: call.arguments.pattern, root: call.arguments.path, isError, out };
  let searchLines = 0;
  let summaries = 0;
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (line === '' || STRUCTURAL.test(line)) continue;
    if (STATIC_BANNER.test(line)) { out.static = true; continue; }
    const seen = classifyLine(line, ctx);
    searchLines += seen.search;
    summaries += seen.summary;
  }
  return finishReply(out, { isError, searchLines, summaries });
}

// Records one registered line in out, and reports whether it is the search header or a summary line.
function classifyLine(line, ctx) {
  let m;
  if ((m = SEARCH_LINE.exec(line))) return searchHeader(m, ctx);
  if ((m = COUNT_LINE.exec(line))) return countSummary(m, ctx);
  if ((m = EMPTY_LINE.exec(line))) return emptySummary(m, ctx);
  if ((m = NOT_FOUND_LINE.exec(line))) return notFound(m, ctx);
  if ((m = NOT_ALLOWED_LINE.exec(line))) return notAllowed(m, ctx);
  if ((m = ENTRY_LINE.exec(line))) {
    ctx.out.entries.push({ path: m[1], line: Number(m[2]) });
    return NONE;
  }
  if (HINT_LINE.test(line)) ctx.out.unexpected.push('pagination hint with limit 200');
  else ctx.out.unexpected.push(`unregistered line: ${line.slice(0, 60)}`);
  return NONE;
}

function searchHeader(m, { pattern, out }) {
  if (m[1] !== pattern) out.identity.push(`header pattern ${m[1]} differs from the request`);
  return SEARCH;
}

function countSummary(m, { root, out }) {
  out.total = Number(m[1]);
  out.truncated = m[2] === '+';
  out.shown = Number(m[5]);
  if (m[4] === undefined) out.identity.push('count header has no root label');
  else if (m[4] !== root) out.identity.push(`header label ${m[4]} differs from the request root ${root}`);
  // A `+` floor marks a capped reply: exactly CAP rows, with the scan note. Otherwise the total cannot exceed CAP.
  const capped = out.truncated && out.total === CAP && m[3] === String(CAP);
  const uncapped = !out.truncated && out.total <= CAP;
  if (!capped && !uncapped) out.unexpected.push('truncation marker inconsistent with the total');
  return SUMMARY;
}

function emptySummary(m, { pattern, root, out }) {
  out.total = 0;
  out.shown = 0;
  if (m[1] !== pattern) out.identity.push('empty result pattern differs from the request');
  if (m[2] !== root) out.identity.push(`empty result label ${m[2]} differs from the request root ${root}`);
  return SUMMARY;
}

function notFound(m, { root, isError, out }) {
  out.refusal = 'not_found';
  if (m[1] !== root) out.identity.push(`refused path ${m[1]} differs from the request`);
  if (isError) out.identity.push('Path not found must be a text reply (isError false), but isError is true');
  return SUMMARY;
}

function notAllowed(m, { root, isError, out }) {
  out.refusal = 'not_allowed';
  if (m[1] !== root) out.identity.push(`refused path ${m[1]} differs from the request`);
  if (!isError) out.identity.push('Path not allowed must be an error reply (isError true), but isError is false');
  return SUMMARY;
}

// Whole-reply checks, after every line has been classified: the error flag, the search and summary counts, and the rules a static,
// refused or ordinary reply must satisfy. Sets out.status and returns out.
function finishReply(out, { isError, searchLines, summaries }) {
  // Error flag: an ordinary search reply must have isError !== true. Refusals are checked above.
  if (!out.refusal && isError) out.identity.push('isError set on an ordinary search reply');
  // A refusal is the whole reply: no search ran, so there is no search header. Any other reply needs exactly one.
  const expectedSearch = out.refusal ? 0 : 1;
  if (searchLines !== expectedSearch) out.unexpected.push(`expected ${expectedSearch} # Search line, found ${searchLines}`);
  if (summaries !== 1) out.unexpected.push(`expected one summary, found ${summaries}`);
  if (out.static) { out.status = 'static'; return out; }
  if (out.refusal) {
    if (out.entries.length) out.unexpected.push('refusal with entries');
    out.status = out.identity.length || out.unexpected.length ? 'invalid' : 'refused';
    return out;
  }
  if (out.total === 0 && out.entries.length) out.unexpected.push('empty result with entries');
  if (out.total !== null && out.total > 0) {
    if (out.entries.length !== out.shown) out.unexpected.push(`header shows ${out.shown} but ${out.entries.length} entries`);
    if (out.shown !== Math.min(out.total, CAP)) out.unexpected.push(`header shows ${out.shown}; expected ${Math.min(out.total, CAP)}`);
  }
  if (out.identity.length || out.unexpected.length) out.status = 'invalid';
  return out;
}
