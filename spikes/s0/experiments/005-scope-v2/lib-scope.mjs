// E-SCOPE v2 response grammar and call classification (protocol sections 6 and 7). Pure: no I/O, no upstream calls.
// Every non-empty line must match a registered form. Any other line is counted as unparsed and makes its arm INCONCLUSIVE.

// Source: tools/search_code.rb header (`**N matches**[ - first N lines scanned]` [` in <path>`], `, showing M`).
const COUNT_LINE = /^\*\*(\d+)(\+?) match(?:es)?(?: - first (\d+) lines scanned)?\*\*(?: in (.+?))?, showing (\d+)$/;
// Source: tools/base_tool.rb paginate.
const HINT_LINE = /^_Showing (\d+)-(\d+) of (\d+)(\+?) lines?\. Use offset:(\d+) for next page\._$/;
// Source: tools/search_code.rb empty response; the label is the path argument, or `app` when none was given.
const EMPTY_LINE = /^No results found for '([^']*)' in (.+)\.$/;
const ENTRY_LINE = /^(\S+?\.rb):(\d+): /;
// Source: tools/search_code.rb resolve_search_path (text response, not an error).
const NOT_FOUND_LINE = /^Path not found: (.+?)\. Top-level directories: (.+)$/;
// Source: tools/search_code.rb resolve_search_path (error response, isError true).
const NOT_ALLOWED_LINE = /^Path not allowed: (.+)$/;
const BARE_PATH_LINE = /^\S+\.rb$/;
const STRUCTURAL_LINE = /^(# Search: |```$|-{3,}$|_Something wrong, missing or failing in rails-ai-context itself)/;
const STATIC_BANNER = /App boot failed|\[STATIC\]/;

const toCount = (m) => ({
  total: Number(m[1]),
  plus: m[2] === '+',
  scanned: m[3] === undefined ? null : Number(m[3]),
  label: m[4] ?? null,
  shown: Number(m[5]),
});
const toHint = (m) => ({ from: Number(m[1]), to: Number(m[2]), total: Number(m[3]), plus: m[4] === '+', next: Number(m[5]) });

const FORMS = [
  [COUNT_LINE, (m, out) => out.counts.push(toCount(m))],
  [HINT_LINE, (m, out) => out.hints.push(toHint(m))],
  [EMPTY_LINE, (m, out) => out.empties.push({ pattern: m[1], label: m[2] })],
  [ENTRY_LINE, (m, out) => out.entries.push({ path: m[1], line: Number(m[2]) })],
  [NOT_FOUND_LINE, (m, out) => out.notFound.push({ path: m[1], listing: m[2].split(', ') })],
  [NOT_ALLOWED_LINE, (m, out) => out.notAllowed.push({ path: m[1] })],
];

const classifyLine = (line, out) => {
  const form = FORMS.find(([re]) => re.test(line));
  if (form) form[1](form[0].exec(line), out);
  else if (BARE_PATH_LINE.test(line)) out.pathOnly += 1;
  else out.unparsed += 1;
};

export function parseScopeText(text) {
  const out = {
    counts: [], hints: [], empties: [], entries: [], notFound: [], notAllowed: [],
    unparsed: 0, pathOnly: 0, staticBanner: STATIC_BANNER.test(text),
  };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (line !== '' && !STRUCTURAL_LINE.test(line)) classifyLine(line, out);
  }
  return out;
}

// First failing shape rule, or null. Entries must equal the header's shown count for pure-match output (context 0).
export function shapeErrorOf(p) {
  if (p.unparsed > 0) return 'unparsed_lines';
  if (p.pathOnly > 0) return 'path_only_lines';
  const summaries = p.counts.length + p.empties.length;
  const refusals = p.notFound.length + p.notAllowed.length;
  if (summaries + refusals === 0) return 'no_summary';
  if (summaries > 1 || refusals > 1) return 'multiple_summary_lines';
  if (summaries && refusals) return 'mixed_forms';
  if (refusals && p.entries.length > 0) return 'refusal_with_entries';
  if (p.empties.length && p.entries.length > 0) return 'empty_with_entries';
  if (p.counts.length && p.entries.length !== p.counts[0].shown) return 'count_mismatch';
  if (p.hints.length > 1) return 'multiple_hints';
  return null;
}

const canon = (v) => {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])]));
  return v;
};
export const sameArgs = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

const textOf = (response) => (response?.result?.content ?? []).map((c) => c.text ?? '').join('\n');

// Transport level only. A tool-level isError is a result the judge evaluates, never a retry trigger (protocol section 6.4).
export function callOf(record, plannedArgs) {
  if (!record) return { status: 'missing' };
  if (!sameArgs(record.arguments, plannedArgs)) return { status: 'arguments_mismatch' };
  const { response } = record;
  if (record.error || response?.error || !response?.result) return { status: 'transport_error' };
  return { status: 'ok', isError: response.result.isError === true, text: textOf(response) };
}
