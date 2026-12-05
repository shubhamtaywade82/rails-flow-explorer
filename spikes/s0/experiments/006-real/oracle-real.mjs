#!/usr/bin/env node
// E-REAL oracle at the frozen base commit. Facts about the files at BASE, derived with git grep. Never the tool under test.
// Usage: node oracle-real.mjs <repo> <base-sha> <real-ground-truth.json> <call-matrix-real.json> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { inScope, distinctTokens } from '../004-lexical/lib-lexical.mjs';
import { rowsAt, callWindow, toolExcluded, CAP } from './real-lib.mjs';

const [repo, base, gtPath, matrixPath, outPath] = process.argv.slice(2);
const gt = JSON.parse(readFileSync(gtPath, 'utf8'));
const matrix = JSON.parse(readFileSync(matrixPath, 'utf8'));

const expectedFiles = [...new Set(gt.queries.flatMap((q) => q.expected_implementations))];
const existence = expectedFiles.map((f) => {
  let present = true;
  try { execFileSync('git', ['-C', repo, 'cat-file', '-e', `${base}:${f}`]); } catch { present = false; }
  return { file: f, present_at_base: present, in_scope: inScope(f), tool_visible: !toolExcluded(f) };
});

const tokens = [...new Set(matrix.calls.map((c) => c.token))];
const tokenScope = {};
for (const token of tokens) {
  for (const scope of matrix.scopes) {
    const w = callWindow(rowsAt(repo, base, token, scope));
    tokenScope[`${token}|${scope}`] = {
      total_visible_lines: w.total_visible,
      returned_lines: w.rows.length,
      truncated: w.truncated,
    };
  }
}

const pairs = [];
for (const q of gt.queries) {
  const own = distinctTokens(q.terms);
  for (const file of q.expected_implementations) {
    const scope = file.split('/')[0];
    const matching = own.filter((t) => rowsAt(repo, base, t, scope).some((r) => r.path === file));
    const truncatingMatches = matching.filter((t) => tokenScope[`${t}|${scope}`].truncated);
    pairs.push({ query: q.id, file, query_tokens: own, matching_tokens: matching, truncating_matching_tokens: truncatingMatches });
  }
}

const universe = new Set(['app', 'lib'].flatMap((s) => rowsAt(repo, base, '', s).map((r) => r.path)));
const truncatingApp = tokens.filter((t) => tokenScope[`${t}|app`].truncated);
const truncatingLib = tokens.filter((t) => tokenScope[`${t}|lib`].truncated);
const out = {
  schema: 'real-oracle-base-v2',
  base_sha: base,
  note: 'read-only git reads at the base commit; the repository is not modified',
  cap: CAP,
  existence,
  in_scope_universe_files: universe.size,
  token_scope: tokenScope,
  pairs,
  summary: {
    expected_pairs: pairs.length,
    pairs_without_any_matching_token: pairs.filter((p) => p.matching_tokens.length === 0).map((p) => `${p.query}:${p.file}`),
    pairs_where_every_matching_token_truncates: pairs.filter((p) => p.matching_tokens.length > 0 && p.truncating_matching_tokens.length === p.matching_tokens.length).map((p) => `${p.query}:${p.file}`),
    pairs_with_some_truncating_matching_token: pairs.filter((p) => p.truncating_matching_tokens.length > 0).length,
    tokens_truncating_in_app: truncatingApp,
    tokens_truncating_in_lib: truncatingLib,
  },
};
writeFileSync(outPath, `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify(out.summary, null, 2));
console.log(`in-scope universe: ${out.in_scope_universe_files}; expected present at base: ${existence.every((e) => e.present_at_base)}`);
