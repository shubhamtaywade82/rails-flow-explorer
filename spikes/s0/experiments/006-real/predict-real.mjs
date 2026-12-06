#!/usr/bin/env node
// E-REAL pre-run PREDICTION. Applies the protocol's candidate construction (E-LEX D1 round-robin, skip-not-substitute, 30 slots)
// to the base oracle. It is a feasibility check for the reviewer, not evidence and not a threshold.
// Usage: node predict-real.mjs <repo> <base-sha> <real-ground-truth.json> <call-matrix-real.json> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { distinctTokens, roundRobin, TOP_N } from '../004-lexical/lib-lexical.mjs';
import { rowsAt, callWindow } from './real-lib.mjs';

const [repo, base, gtPath, matrixPath, outPath] = process.argv.slice(2);
const gt = JSON.parse(readFileSync(gtPath, 'utf8'));
const matrix = JSON.parse(readFileSync(matrixPath, 'utf8'));
const scopes = matrix.scopes;

// Per token: its scope windows concatenated in scope order, unique paths in first-occurrence order.
const tokenList = (token) => {
  const seen = new Set();
  const list = [];
  const calls = {};
  for (const scope of scopes) {
    const w = callWindow(rowsAt(repo, base, token, scope));
    calls[scope] = { truncated: w.truncated, total_visible: w.total_visible };
    for (const r of w.rows) {
      if (!seen.has(r.path)) { seen.add(r.path); list.push({ path: r.path, line: r.line, kind: 'content' }); }
    }
  }
  return { list, calls };
};

const cache = new Map();
const perToken = (t) => { if (!cache.has(t)) cache.set(t, tokenList(t)); return cache.get(t); };

const queries = gt.queries.map((q) => {
  const tokens = distinctTokens(q.terms);
  const lists = tokens.map((t) => ({ token: t, list: perToken(t).list }));
  const top = roundRobin(lists, TOP_N);
  const retrievals = new Map();
  for (const { token, list } of lists) list.forEach((h, rank) => {
    const rows = retrievals.get(h.path) ?? [];
    rows.push({ token, token_rank: rank });
    retrievals.set(h.path, rows);
  });
  const selected = new Map(top.map((t) => [t.path, t.position]));
  const pairs = q.expected_implementations.map((file) => {
    const pos = selected.get(file) ?? null;
    const matchingCalls = tokens.filter((t) => perToken(t).list.some((h) => h.path === file));
    const scopeOf = file.split('/')[0];
    const outcome = pos !== null ? (pos <= 10 ? 'found_top10' : 'found_top30')
      : retrievals.has(file) ? 'retrieved_outside_top30'
        : matchingCalls.length === 0 ? 'no_matching_token'
          : matchingCalls.some((t) => perToken(t).calls[scopeOf]?.truncated) ? 'unknown_incomplete'
            : 'not_retrieved_complete';
    return { file, position: pos, outcome, provenance: retrievals.get(file) ?? [] };
  });
  const irrelevant10 = top.filter((t) => t.position <= 10 && !q.expected_implementations.includes(t.path)).length;
  const irrelevant30 = top.length - top.filter((t) => q.expected_implementations.includes(t.path)).length;
  return { query: q.id, tokens, short_list: top.length < TOP_N, top30_size: top.length, pairs, irrelevant_in_top10: irrelevant10, irrelevant_in_top30: irrelevant30 };
});

const allPairs = queries.flatMap((q) => q.pairs.map((p) => ({ query: q.query, ...p })));
const count = (f) => allPairs.filter(f).length;
const out = {
  schema: 'real-prediction-v1',
  status: 'PREDICTION_NOT_EVIDENCE',
  note: 'Derived from the base oracle with the protocol candidate construction. Use it to test feasibility of the approved thresholds before review. It must not be used to tune any threshold or ground-truth entry.',
  summary: {
    expected_pairs: allPairs.length,
    predicted_found_top10: count((p) => p.position !== null && p.position <= 10),
    predicted_found_top30: count((p) => p.position !== null),
    predicted_recall_at_10: count((p) => p.position !== null && p.position <= 10) / allPairs.length,
    predicted_recall_at_30: count((p) => p.position !== null) / allPairs.length,
    predicted_query_coverage_top30: queries.filter((q) => q.pairs.some((p) => p.position !== null)).length,
    outcome_counts: Object.fromEntries(['found_top10', 'found_top30', 'retrieved_outside_top30', 'unknown_incomplete', 'not_retrieved_complete', 'no_matching_token'].map((o) => [o, count((p) => p.outcome === o)])),
  },
  queries,
};
writeFileSync(outPath, `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify(out.summary, null, 2));
for (const q of queries) console.log(`${q.query} top30=${q.top30_size} pairs=${q.pairs.map((p) => `${p.file.split('/').pop()}:${p.position ?? '-'}`).join(' ')}`);
