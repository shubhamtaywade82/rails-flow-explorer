// E-REAL plan derivation and identity checks. Pure: no I/O, no upstream call.
// The plan (the 78 planned calls, their order and arguments) is derived from the ground truth and the frozen E-LEX module.
// The call matrix is checked against this derivation; it never defines its own completeness. The runner and the scorer
// both use this plan, so a matrix that drops, duplicates, reorders or re-argues a call is an identity failure.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { normalizeTerm, distinctTokens, caselessPattern } from '../004-lexical/lib-lexical.mjs';
import {
  BASE_SHA, MANIFEST_SHA256, PAIR_COUNT, UNIQUE_FILE_COUNT, QUERY_COUNT, TOKEN_COUNT, ROOTS, CALL_COUNT,
  IN_SCOPE_UNIVERSE, MAX_SEARCH_RESULTS, GROUND_TRUTH_CANONICAL_SHA256, ORACLE_CANONICAL_SHA256,
} from './real-pins.mjs';

const pad3 = (n) => String(n).padStart(3, '0');

// Content hash of a parsed artifact. Stable for a given file, because the file was written from this same object shape.
export const canonicalSha256 = (obj) => createHash('sha256').update(JSON.stringify(obj)).digest('hex');

// Per query, distinct tokens in first-appearance order (the D1 normalisation), as the matrix records them.
export function expectedQueryTokens(groundTruth) {
  return groundTruth.queries.map((q) => ({
    query: q.id,
    terms: q.terms,
    normalised_terms: q.terms.map(normalizeTerm),
    tokens: distinctTokens(q.terms),
  }));
}

// The fixed arguments of every planned call. Only the pattern and the root vary.
export const argumentsFor = (token, root) => ({
  pattern: caselessPattern(token),
  path: root,
  file_type: 'rb',
  match_type: 'any',
  exact_match: false,
  exclude_tests: true,
  group_by_file: false,
  context_lines: 0,
  limit: MAX_SEARCH_RESULTS,
});

// One call per unique (token, root), in first-appearance order over the queries, roots in ROOTS order.
// A token shared by several queries is called once, and used_by lists every query that uses it.
export function expectedPlan(groundTruth) {
  const seen = new Map();
  for (const qt of expectedQueryTokens(groundTruth)) {
    for (const token of qt.tokens) {
      for (const root of ROOTS) {
        const key = `${token}|${root}`;
        if (!seen.has(key)) seen.set(key, { token, root, used_by: [] });
        seen.get(key).used_by.push(qt.query);
      }
    }
  }
  return [...seen.values()].map((c, i) => ({
    seq: pad3(i + 1),
    name: `RA-${pad3(i + 1)}-${c.token.replace(/[^a-z0-9]/g, '')}-${c.root}`,
    token: c.token,
    scope: c.root,
    used_by: c.used_by,
    tool: 'rails_search_code',
    arguments: argumentsFor(c.token, c.root),
  }));
}

// Problems with the ground truth itself: the source pin, the content pin, query and pair counts, unique files, duplicate pairs.
export function groundTruthProblems(groundTruth) {
  const problems = [];
  if (groundTruth.source_sha256 !== MANIFEST_SHA256) problems.push('ground-truth source hash label differs from the manifest pin');
  if (canonicalSha256(groundTruth) !== GROUND_TRUTH_CANONICAL_SHA256) problems.push('ground-truth content differs from the pinned derivation');
  if (groundTruth.queries.length !== QUERY_COUNT) problems.push(`${groundTruth.queries.length} queries, pinned ${QUERY_COUNT}`);
  const pairs = groundTruth.queries.flatMap((q) => q.expected_implementations.map((f) => `${q.id}|${f}`));
  const files = new Set(groundTruth.queries.flatMap((q) => q.expected_implementations));
  if (pairs.length !== PAIR_COUNT) problems.push(`${pairs.length} pairs, pinned ${PAIR_COUNT}`);
  if (files.size !== UNIQUE_FILE_COUNT) problems.push(`${files.size} unique files, pinned ${UNIQUE_FILE_COUNT}`);
  if (new Set(pairs).size !== pairs.length) problems.push('duplicate query-file pair');
  if (groundTruth.pair_count !== PAIR_COUNT || groundTruth.unique_file_count !== UNIQUE_FILE_COUNT) problems.push('stored pair or file count disagrees with the derivation');
  return problems;
}

// Problems with the base identity: the matrix and the oracle must both name the pinned base, the oracle must match its content
// pin, and it must cover the pinned in-scope universe with the pinned window cap.
export function baseProblems({ matrix, oracle }) {
  const problems = [];
  if (matrix.base_sha !== BASE_SHA) problems.push('matrix base sha differs from the pin');
  if (oracle.base_sha !== BASE_SHA) problems.push('oracle base sha differs from the pin');
  if (canonicalSha256(oracle) !== ORACLE_CANONICAL_SHA256) problems.push('oracle content differs from the pinned derivation');
  if (oracle.in_scope_universe_files !== IN_SCOPE_UNIVERSE) problems.push(`oracle universe ${oracle.in_scope_universe_files}, pinned ${IN_SCOPE_UNIVERSE}`);
  if (oracle.known_rb_paths?.length !== IN_SCOPE_UNIVERSE) problems.push('oracle known path count differs from the pinned universe');
  if (oracle.cap !== MAX_SEARCH_RESULTS) problems.push(`oracle cap ${oracle.cap}, pinned ${MAX_SEARCH_RESULTS}`);
  return problems;
}

// Problems with the matrix, compared with the derived plan. Every call, in order, must be identical, and the counts must be pinned.
export function planProblems({ matrix, groundTruth }) {
  const plan = expectedPlan(groundTruth);
  const problems = [];
  const tokens = new Set(plan.map((c) => c.token));
  if (plan.length !== CALL_COUNT) problems.push(`derived plan has ${plan.length} calls, pinned ${CALL_COUNT}`);
  if (tokens.size !== TOKEN_COUNT) problems.push(`derived plan has ${tokens.size} tokens, pinned ${TOKEN_COUNT}`);
  if (matrix.call_count !== CALL_COUNT || matrix.unique_token_count !== TOKEN_COUNT) problems.push('matrix counts differ from the pins');
  if (!isDeepStrictEqual(matrix.scopes, ROOTS)) problems.push('matrix roots differ from the pinned roots');
  if (!isDeepStrictEqual(matrix.query_tokens, expectedQueryTokens(groundTruth))) problems.push('matrix query tokens differ from the ground truth');
  const calls = matrix.calls ?? [];
  if (calls.length !== plan.length) problems.push(`matrix has ${calls.length} calls, the derived plan has ${plan.length}`);
  const at = plan.findIndex((c, i) => !isDeepStrictEqual(calls[i], c));
  if (at !== -1) problems.push(`matrix call at position ${at + 1} differs from the derived plan`);
  const byQuery = Object.fromEntries(expectedQueryTokens(groundTruth).map((q) => [q.query, plan.filter((c) => c.used_by.includes(q.query)).map((c) => c.name)]));
  if (!isDeepStrictEqual(matrix.calls_by_query, byQuery)) problems.push('matrix calls_by_query differs from the derivation');
  return problems;
}

// Per-call used_by from the matrix, compared with the derived plan by name (query association; a shared token stays per query).
export function associationProblems({ matrix, groundTruth }) {
  const byName = new Map(expectedPlan(groundTruth).map((c) => [c.name, c.used_by]));
  return (matrix.calls ?? []).filter((c) => !isDeepStrictEqual(c.used_by, byName.get(c.name))).map((c) => c.name);
}

// Every identity check that can be made from the inputs alone. The runner calls this before any server or search call.
export function identityProblems({ matrix, groundTruth, oracle }) {
  return [...groundTruthProblems(groundTruth), ...baseProblems({ matrix, oracle }), ...planProblems({ matrix, groundTruth })];
}
