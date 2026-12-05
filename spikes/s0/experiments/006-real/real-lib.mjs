// E-REAL shared reader. Local git only, at a fixed commit. No upstream call and no repository change.
// It reproduces the tool's visibility for a call with exclude_tests true: hidden paths, excluded_paths names and test
// directories are removed (search_code.rb, configuration.rb); scope and the E-LEX in-scope rule are then applied.
import { execFileSync } from 'node:child_process';
import { inScope } from '../004-lexical/lib-lexical.mjs';

export const CAP = 200;                                                   // max_search_results
const EXCLUDED = ['node_modules', 'tmp', 'log', 'vendor', 'doc', 'docs']; // configuration.rb excluded_paths
const TEST_DIRS = ['test', 'spec', 'features'];                           // search_code.rb TEST_DIRS

export function toolExcluded(path) {
  const segs = path.split('/');
  if (segs.some((s) => s.startsWith('.') || EXCLUDED.includes(s))) return true;
  return segs.slice(0, -1).some((s) => TEST_DIRS.includes(s));
}

const byPathLine = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line);

// All visible rows for one token in one scope, in the tool's order (path, then line), with inScope applied.
export function rowsAt(repo, rev, token, scope) {
  let out;
  try {
    out = execFileSync('git', ['-C', repo, 'grep', '-n', '-i', '-F', '-e', token, rev, '--', scope], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  } catch (err) {
    if (err.status === 1) return [];
    throw err;
  }
  return out.split('\n').filter(Boolean).map((l) => {
    const rest = l.slice(rev.length + 1);
    const i = rest.indexOf(':');
    const j = rest.indexOf(':', i + 1);
    return { path: rest.slice(0, i), line: Number(rest.slice(i + 1, j)) };
  }).filter((r) => inScope(r.path) && !toolExcluded(r.path)).sort(byPathLine);
}

// What one capped call returns: the first CAP rows in tool order, and whether more existed.
export function callWindow(rows) {
  return { rows: rows.slice(0, CAP), total_visible: rows.length, truncated: rows.length > CAP };
}
