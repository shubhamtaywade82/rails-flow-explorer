#!/usr/bin/env node
// Generates the E-REAL call matrix from the derived ground truth. Pure: no upstream call, no I/O beyond reading inputs.
// Token normalisation and the caseless pattern are imported unchanged from the frozen E-LEX module (004-lexical/lib-lexical.mjs).
// Usage: node make-call-matrix-real.mjs <real-ground-truth.json> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { normalizeTerm, distinctTokens, caselessPattern } from '../004-lexical/lib-lexical.mjs';
import { BASE_SHA } from './real-pins.mjs';

const SCOPES = ['app', 'lib'];   // implementation_search roots (ground-truth measurement_scope)
const LIMIT = 200;               // max_search_results (configuration.rb); one call returns the whole scanned window

const [gtPath, outPath] = process.argv.slice(2);
const gt = JSON.parse(readFileSync(gtPath, 'utf8'));

// Per query: distinct tokens in first-appearance order (D1 normalisation).
const queryTokens = gt.queries.map((q) => ({
  query: q.id,
  terms: q.terms,
  normalised_terms: q.terms.map(normalizeTerm),
  tokens: distinctTokens(q.terms),
}));

// One call per unique (token, scope). A token shared by two queries is called once, and every query that uses the token is
// recorded in used_by. Each query reads the shared rows through its own token list; its denominators stay per pair.
const seen = new Map();
for (const qt of queryTokens) {
  for (const token of qt.tokens) {
    for (const scope of SCOPES) {
      const key = `${token}|${scope}`;
      if (!seen.has(key)) seen.set(key, { token, scope, used_by: [] });
      seen.get(key).used_by.push(qt.query);
    }
  }
}
const calls = [...seen.values()].map((c, i) => ({
  seq: String(i + 1).padStart(3, '0'),
  name: `RA-${String(i + 1).padStart(3, '0')}-${c.token.replace(/[^a-z0-9]/g, '')}-${c.scope}`,
  token: c.token,
  scope: c.scope,
  used_by: c.used_by,
  tool: 'rails_search_code',
  arguments: {
    pattern: caselessPattern(c.token),
    path: c.scope,
    file_type: 'rb',
    match_type: 'any',
    exact_match: false,
    exclude_tests: true,
    group_by_file: false,
    context_lines: 0,
    limit: LIMIT,
  },
}));

const matrix = {
  schema: 'call-matrix-real-v1',
  base_sha: BASE_SHA,
  status: 'DRAFT_NOT_APPROVED',
  source: 'real-ground-truth.json',
  source_sha256_note: 'see real-ground-truth.json source_sha256',
  scopes: SCOPES,
  limit: LIMIT,
  query_tokens: queryTokens,
  unique_token_count: new Set(calls.map((c) => c.token)).size,
  call_count: calls.length,
  calls,
  calls_by_query: Object.fromEntries(queryTokens.map((qt) => [qt.query, calls.filter((c) => c.used_by.includes(qt.query)).map((c) => c.name)])),
};
writeFileSync(outPath, `${JSON.stringify(matrix, null, 2)}\n`);
console.log(JSON.stringify({ unique_tokens: matrix.unique_token_count, calls: matrix.call_count, per_query_tokens: queryTokens.map((q) => `${q.query}:${q.tokens.length}`) }, null, 2));
