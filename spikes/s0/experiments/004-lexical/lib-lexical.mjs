// E-LEX shared logic, protocol v1.2 (protocol.md). Pure functions, plus fixtureState, which reads git metadata and
// file stats only. Nothing here calls the upstream tool or reads the contents of tmp/local_secret.txt.

import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const PROTOCOL_VERSION = 'v1.2';
export const REVISION = '7529de07d3b89858c2378e1b77df860dcab4760c';
export const MANIFEST_SHA256 = '5c1ae70bf3c99d815bdda6c76c2b9f09e9c1b3e0635dfdb92b3b1484275490c3';
export const TOP_N = 30;
export const TARGET_COUNT = 10;
export const GATE_MIN_FOUND = 9;
export const LINE_LIMIT = 2000;

// expected-results.yml lexical_queries, GT-LX-01..10. Matched by repo-relative file.
export const TARGETS = [
  { id: 'GT-LX-01', query: 'Q-INVOICE', file: 'app/services/billing/invoice_service.rb' },
  { id: 'GT-LX-02', query: 'Q-INVOICE', file: 'app/services/invoice_generator.rb' },
  { id: 'GT-LX-03', query: 'Q-NOTIFICATION', file: 'app/services/notifications/delivery_service.rb' },
  { id: 'GT-LX-04', query: 'Q-NOTIFICATION', file: 'app/services/notifications/notification_dispatcher.rb' },
  { id: 'GT-LX-05', query: 'Q-EXPORT', file: 'app/services/reports/csv_exporter.rb' },
  { id: 'GT-LX-06', query: 'Q-EXPORT', file: 'app/jobs/exports/report_download_job.rb' },
  { id: 'GT-LX-07', query: 'Q-REFUND', file: 'app/services/payments/refund_processor.rb' },
  { id: 'GT-LX-08', query: 'Q-REFUND', file: 'app/services/refunds/create.rb' },
  { id: 'GT-LX-09', query: 'Q-ACCESS', file: 'app/policies/users/access_policy.rb' },
  { id: 'GT-LX-10', query: 'Q-ACCESS', file: 'app/services/authorization/permission_checker.rb' },
];

const EXCLUDED_PREFIXES = ['.claude/', '.agents/', '.opencode/', 'docs/', 'frontend/', 'itr_service/'];
const IN_SCOPE = /^(app|lib)\/.*\.rb$/;
const TEST_PATH = /(^|\/)(test|spec)\/|_(test|spec)\.rb$/;
// Section 2.4: ignored paths observed in the fixture at freeze. Directory prefixes end with '/'.
export const ALLOWED_IGNORED = ['log/', 'tmp/cache/', 'tmp/local_secret.txt'];
const REMOTE = /shubhamtaywade82\/expense_pro(\.git)?$/i;
const COUNT_LINE = /^\*\*(\d+) match(?:es)?\*\*, showing (\d+)$/;
const ENTRY_LINE = /^(\S+?\.rb):(\d+): /;
const PATH_ONLY = /^((?:app|lib)\/\S+?\.rb)$/;
// Section 6.2 (v1.2): the observed zero-result line. The quoted pattern must equal the requested pattern exactly.
const EMPTY_RESULT = /^No results found for '([^']*)' in app\.$/;
const STATIC_BANNER = /App boot failed|\[STATIC\]/;
// Section 6.1: the only footers observed in 47 recorded responses (experiments 002 and 003).
const STRUCTURAL_FOOTER = /^_(Something wrong, missing or failing in rails-ai-context itself|\[STATIC\] App boot failed)/;

// Section 3.1 normalization.
export const normalizeTerm = (term) => term.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const distinctTokens = (terms) => [...new Set(terms.flatMap((t) => normalizeTerm(t).split(' ')).filter(Boolean))];
// Section 3.3: each ASCII letter becomes a two-character class; other characters are literal.
export const caselessPattern = (token) => [...token].map((c) => (/[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : c)).join('');

// Section 4.2 identity and scope.
export const normalizePath = (path) => path.replace(/^\.\//, '');
export const inScope = (path) => IN_SCOPE.test(path)
  && !EXCLUDED_PREFIXES.some((p) => path.startsWith(p))
  && !TEST_PATH.test(path);
export const isTruncated = (count) => Boolean(count && count.total > count.shown);

const isStructural = (line) => line === ''
  || line.startsWith('# Search:')
  || line.startsWith('```')
  || /^-{3,}$/.test(line)
  || STRUCTURAL_FOOTER.test(line);

// Section 6.2 (v1.2): an empty result is one empty-result line (or the explicit 0-count header) and nothing else.
export function shapeErrorOf({ counts, hits, empties }) {
  if (empties > 1) return 'multiple_empty_lines';
  if (empties === 1) return counts.length === 0 && hits.length === 0 ? null : 'empty_with_entries';
  if (counts.length === 0) return 'no_count_line';
  if (counts.length > 1) return 'multiple_count_lines';
  const [{ total, shown }] = counts;
  return hits.length === shown && shown <= total ? null : 'count_mismatch';
}

// Section 6: parse one response in order. Nothing is repaired; unrecognised lines are counted and stop the run.
// `expectedPattern` is the pattern argument of the call; an empty-result line naming any other pattern is unrecognised.
export function parseResponse(text, expectedPattern) {
  const out = { counts: [], hits: [], unparsed: 0, empties: 0, staticBanner: STATIC_BANNER.test(text) };
  for (const line of text.split('\n').map((l) => l.trimEnd())) {
    if (isStructural(line)) continue;
    const count = COUNT_LINE.exec(line);
    const empty = EMPTY_RESULT.exec(line);
    const entry = ENTRY_LINE.exec(line);
    const pathOnly = PATH_ONLY.exec(line);
    if (count) out.counts.push({ total: Number(count[1]), shown: Number(count[2]) });
    else if (empty && empty[1] === expectedPattern) out.empties += 1;
    else if (entry) out.hits.push({ path: normalizePath(entry[1]), line: Number(entry[2]), kind: 'content' });
    else if (pathOnly) out.hits.push({ path: normalizePath(pathOnly[1]), line: null, kind: 'path_only' });
    else out.unparsed += 1;
  }
  return { ...out, count: out.counts[0] ?? null, shapeError: shapeErrorOf(out) };
}

// Section 4.3: unique in-scope candidates in first-occurrence order. Out-of-scope paths are counted, not listed.
export function candidateList(hits) {
  const byPath = new Map();
  for (const hit of hits) {
    const prior = byPath.get(hit.path);
    if (!prior || (prior.kind === 'path_only' && hit.kind === 'content')) byPath.set(hit.path, hit);
  }
  const all = [...byPath.values()];
  const list = all.filter((h) => inScope(h.path));
  return { list, excluded: all.length - list.length };
}

// Section 4.4: round-robin in token order. A path already selected is skipped, never substituted.
export function roundRobin(lists, k = TOP_N) {
  const selected = [];
  const taken = new Set();
  const depth = Math.max(0, ...lists.map(({ list }) => list.length));
  for (let rank = 0; rank < depth && selected.length < k; rank += 1) {
    for (const { token, list } of lists) {
      const hit = list[rank];
      if (!hit || taken.has(hit.path) || selected.length >= k) continue;
      taken.add(hit.path);
      selected.push({
        position: selected.length + 1,
        path: hit.path,
        selected_by: token,
        token_rank: rank,
        line: hit.line,
        kind: hit.kind,
      });
    }
  }
  return selected;
}

// Section 5.7: every retrieval of every path across the complete per-token lists, not only the top 30.
export function provenance(lists) {
  const map = new Map();
  for (const { token, list } of lists) {
    list.forEach((hit, rank) => {
      const rows = map.get(hit.path) ?? [];
      rows.push({ token, token_rank: rank, line: hit.line, kind: hit.kind });
      map.set(hit.path, rows);
    });
  }
  return map;
}

// Section 5.2 (v1.2 labels). The denominator is always the fixed count of targets.
export function gate({ found, evaluable }) {
  if (evaluable < TARGET_COUNT) return 'INCONCLUSIVE';
  return found >= GATE_MIN_FOUND ? 'GO' : 'NO_GO';
}

const isAllowed = (p) => ALLOWED_IGNORED.some((a) => p === a || p.startsWith(a));

// Section 2.4. Records counts, ignored paths and the size, mtime and inode of the Rails secret file. Never its contents.
export function fixtureState(worktree) {
  const git = (args) => execFileSync('git', ['-C', worktree, ...args], { encoding: 'utf8' });
  const rows = git(['status', '--porcelain', '--ignored', '--untracked-files=all']).split('\n').filter(Boolean);
  const ignored = rows.filter((r) => r.startsWith('!! ')).map((r) => r.slice(3));
  const secret = join(worktree, 'tmp', 'local_secret.txt');
  const st = existsSync(secret) ? statSync(secret) : null;
  return {
    head: git(['rev-parse', 'HEAD']).trim(),
    origin: git(['config', '--get', 'remote.origin.url']).trim(),
    tracked_changes: rows.filter((r) => !r.startsWith('?? ') && !r.startsWith('!! ')).length,
    untracked: rows.filter((r) => r.startsWith('?? ')).length,
    ignored_allowlisted: ignored.filter(isAllowed).length,
    ignored_unexpected: ignored.filter((p) => !isAllowed(p)),
    local_secret: st ? { bytes: st.size, mtime: st.mtime.toISOString(), inode: st.ino } : null,
  };
}

export function fixturePasses(state) {
  return state.head === REVISION
    && REMOTE.test(state.origin)
    && state.tracked_changes === 0
    && state.untracked === 0
    && state.ignored_unexpected.length === 0;
}
