// E-REAL scorer. Pure: no I/O, no upstream call, no prediction input (protocol section 9.2).
// Stages follow scoring-design.md: identity and consistency, parse, call states, oracle agreement, candidate lists,
// ranking with the frozen E-LEX round-robin, mutually exclusive pair outcomes, bounded verdict.
import { createHash } from 'node:crypto';
import { roundRobin, distinctTokens, inScope, TOP_N } from '../004-lexical/lib-lexical.mjs';
import { consistencyProblems } from '../005-scope-v2/runner-logic-v221.mjs';
import { parseRealReply, CAP } from './real-grammar.mjs';

export const PAIR_COUNT = 31;
export const QUERY_COUNT = 5;
const TEST_PATH = /(^|\/)(test|spec|features)\/|_(test|spec)\.rb$/;
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
export const windowSha256 = (rows) => sha256(rows.map((r) => `${r.path}:${r.line}`).join('\n'));

// Pair outcome: one of seven, decided by the first matching rule (scoring design Stage 6). Mutually exclusive by construction.
// M: matching tokens of the pair (oracle). R: retrievals of the file in any token list. pos: selected position or null.
// states: [{ token, state }] for the matching calls on the file's root. Returns { outcome, cause }.
export function pairOutcome({ M, R, pos, states }) {
  if (R.length > 0 && M.length === 0) return { outcome: 'oracle_disagreement', cause: 'oracle' };
  if (M.length === 0) return { outcome: 'no_matching_token', cause: 'retrieval_failure_lexical' };
  if (pos !== null && pos <= 10) return { outcome: 'found_top10', cause: null };
  if (pos !== null) return { outcome: 'found_top30', cause: null };
  if (R.length > 0) return { outcome: 'retrieved_outside_top30', cause: 'ranking' };
  const incomplete = states.filter((s) => s.state !== 'complete');
  if (incomplete.length > 0) {
    const truncated = incomplete.some((s) => s.state === 'truncated');
    return { outcome: 'unknown_incomplete', cause: truncated ? 'truncation' : 'scope' };
  }
  return { outcome: 'oracle_disagreement', cause: 'oracle' };
}

// Bounded verdict (approved completeness bound). F: found pairs in the top 30. I: distinct incomplete pairs.
// Qf: queries with a found pair. Qp: queries with a found or incomplete pair. Integers only, so no rounding decides a result.
export function verdictOf({ F, I, Qf, Qp, failedInvariants }) {
  if (failedInvariants.length > 0) return { verdict: 'INCONCLUSIVE', reason: 'validity_invariant_failed' };
  const recallPass = 5 * F >= 4 * PAIR_COUNT;     // F / 31 >= 4/5
  const recallBound = 5 * (F + I) >= 4 * PAIR_COUNT;
  const queryPass = 5 * Qf >= 4 * QUERY_COUNT;    // Qf / 5 >= 4/5
  const queryBound = 5 * Qp >= 4 * QUERY_COUNT;
  if (recallPass && queryPass) return { verdict: 'GO', reason: null };
  if ((!recallPass && !recallBound) || (!queryPass && !queryBound)) return { verdict: 'NO_GO', reason: 'criterion_cannot_pass_under_any_completion' };
  return { verdict: 'INCONCLUSIVE', reason: 'criterion_failure_could_be_rescued_by_incomplete_evidence' };
}

const replyText = (response) => (response?.result?.content ?? []).map((c) => c.text ?? '').join('\n');

// records: [{ seq, name, arguments, response }] in seq order. preflight: { served }. oracle: real-oracle-base-v2.
export function scoreRealRun({ matrix, groundTruth, oracle, records, runStatus, preflight }) {
  // Input kind first: a prediction or any other artifact offered as an expectation is rejected before anything is read from it.
  const kindsOk = matrix?.schema === 'call-matrix-real-v1' && groundTruth?.schema === 'real-ground-truth-derived-v1' && oracle?.schema === 'real-oracle-base-v2';
  if (!kindsOk) return { verdict: 'INCONCLUSIVE', reason: 'input_kind_rejected', failed_invariants: ['inputs_are_expectations_of_the_right_kind'], invariants: { inputs_are_expectations_of_the_right_kind: false } };
  const invariants = {};
  const check = (name, ok) => { invariants[name] = ok; };

  // Input identity: wrong schemas (for example a prediction offered as the oracle) fail an invariant.
  check('inputs_are_expectations_of_the_right_kind',
    matrix.schema === 'call-matrix-real-v1' && groundTruth.schema === 'real-ground-truth-derived-v1' && oracle.schema === 'real-oracle-base-v2');
  check('preflight_served', preflight?.served === true);
  check('oracle_visibility_guards', oracle.visibility_guards
    && oracle.visibility_guards.rb_files_over_max_file_size === 0 && oracle.visibility_guards.test_named_rb_files === 0
    && oracle.visibility_guards.tracked_rb_matched_by_ignore_rules === 0 && oracle.visibility_guards.ignore_files_tracked === 0);
  check('minimum_sample', groundTruth.queries.length === QUERY_COUNT && groundTruth.pair_count === PAIR_COUNT);

  // Stage 1: record identity and consistency with the plan (position, name, sequence and arguments).
  const problems = consistencyProblems({ plan: matrix.calls, runStatus, recordList: records.map((r) => ({ seq: r.seq, name: r.name, arguments: r.arguments })) });
  check('record_consistency', problems.length === 0);
  check('call_count_is_planned', matrix.call_count === matrix.calls.length && records.length === matrix.calls.length);
  check('run_completed_without_stop', runStatus.stop === null);

  // Stage 2 and 3: parse every reply with request identity, then its call state.
  const byName = new Map(records.map((r) => [r.name, r]));
  const calls = matrix.calls.map((call) => {
    const rec = byName.get(call.name);
    if (!rec || !rec.response || rec.response.error || !rec.response.result) return { call, status: 'transport', entries: [], truncated: false, oracleAgrees: true };
    const parsed = parseRealReply(replyText(rec.response), call, rec.response.result.isError === true);
    let oracleAgrees = true;
    const oracleCall = oracle.token_scope[`${call.token}|${call.arguments.path}`];
    if (parsed.status === 'ok' || parsed.status === 'refused') {
      // Stage 4a: a complete or truncated window must equal the oracle window, and its truncation flag must agree.
      if (parsed.status === 'ok') {
        oracleAgrees = oracleCall.window_sha256 === windowSha256(parsed.entries)
          && oracleCall.truncated === parsed.truncated
          && (parsed.truncated || oracleCall.total_visible_lines === parsed.total);
      }
    }
    const state = parsed.status === 'ok' ? (parsed.truncated ? 'truncated' : 'complete') : parsed.status === 'refused' ? 'refused' : parsed.status;
    return { call, status: state, entries: parsed.status === 'ok' ? parsed.entries : [], truncated: parsed.truncated, identity: parsed.identity, unexpected: parsed.unexpected, oracleAgrees, static: parsed.static };
  });
  const stateOf = (token, root) => calls.find((c) => c.call.token === token && c.call.arguments.path === root).status;
  check('no_static_tier_reply', calls.every((c) => c.status !== 'static'));
  check('no_transport_failure', calls.every((c) => c.status !== 'transport'));
  check('replies_in_registered_format', calls.every((c) => c.status !== 'invalid'));
  check('oracle_agreement_on_every_call', calls.every((c) => c.oracleAgrees));

  // Stage 4b: candidate lists per token. Paths must stay under the request root, be known at base, and not be test paths.
  const known = new Set(oracle.known_rb_paths);
  let scopeLeaks = 0; let testLeaks = 0; let phantoms = 0; let outOfScope = 0; let duplicatesCollapsed = 0;
  const tokenList = (token) => {
    const seen = new Set(); const list = [];
    for (const root of matrix.scopes) {
      const c = calls.find((x) => x.call.token === token && x.call.arguments.path === root);
      for (const e of c.entries) {
        if (!e.path.startsWith(`${root}/`)) { scopeLeaks += 1; continue; }
        if (TEST_PATH.test(e.path)) { testLeaks += 1; continue; }
        if (!known.has(e.path)) phantoms += 1;
        if (!inScope(e.path)) { outOfScope += 1; continue; }
        if (seen.has(e.path)) { duplicatesCollapsed += 1; continue; }
        seen.add(e.path);
        list.push({ path: e.path, line: e.line, kind: 'content', root });
      }
    }
    return list;
  };

  // Stage 4c: association of each call with the query token lists (no merging, shared calls read per query).
  const queryTokens = groundTruth.queries.map((q) => ({ id: q.id, tokens: distinctTokens(q.terms) }));
  const expectedUsedBy = new Map();
  for (const qt of queryTokens) for (const t of qt.tokens) {
    for (const root of matrix.scopes) {
      const key = `${t}|${root}`;
      expectedUsedBy.set(key, [...(expectedUsedBy.get(key) ?? []), qt.id]);
    }
  }
  const associationOk = matrix.calls.every((c) => JSON.stringify(c.used_by) === JSON.stringify(expectedUsedBy.get(`${c.token}|${c.arguments.path}`)))
    && queryTokens.every((qt) => JSON.stringify(matrix.query_tokens.find((x) => x.query === qt.id)?.tokens) === JSON.stringify(qt.tokens));
  check('query_token_association', associationOk);

  // Stage 5: per-query ranking with the frozen E-LEX round-robin; retrievals from every token list.
  const queries = queryTokens.map((qt) => {
    const lists = qt.tokens.map((token) => ({ token, list: tokenList(token) }));
    const top = roundRobin(lists, TOP_N);
    const retrievals = new Map();
    for (const { token, list } of lists) list.forEach((h, rank) => {
      retrievals.set(h.path, [...(retrievals.get(h.path) ?? []), { token, token_rank: rank, root: h.root, line: h.line }]);
    });
    return { id: qt.id, tokens: qt.tokens, top, retrievals };
  });
  check('no_scope_leak', scopeLeaks === 0);
  check('no_test_path_returned', testLeaks === 0);
  check('no_phantom_path', phantoms === 0);

  // Stage 6: one outcome per expected pair.
  const pairs = [];
  for (const q of queries) {
    const gtq = groundTruth.queries.find((x) => x.id === q.id);
    for (const file of gtq.expected_implementations) {
      const oraclePair = oracle.pairs.find((p) => p.query === q.id && p.file === file);
      const M = oraclePair.matching_tokens;
      const root = file.split('/')[0];
      const R = q.retrievals.get(file) ?? [];
      const sel = q.top.find((x) => x.path === file);
      const pos = sel ? sel.position : null;
      const states = M.map((token) => ({ token, state: stateOf(token, root) }));
      const { outcome, cause } = pairOutcome({ M, R, pos, states });
      pairs.push({ query: q.id, file, outcome, position: pos, cause, matching_tokens: M, provenance: R, states });
    }
  }
  const count = (f) => pairs.filter(f).length;
  const oracleDisagreementPairs = count((p) => p.outcome === 'oracle_disagreement');
  check('no_oracle_disagreement', oracleDisagreementPairs === 0 && calls.every((c) => c.oracleAgrees));
  check('provenance_for_every_found_pair', pairs.every((p) => !p.outcome.startsWith('found') || p.provenance.length > 0));

  const F = count((p) => p.outcome === 'found_top10' || p.outcome === 'found_top30');
  const I = count((p) => p.outcome === 'unknown_incomplete');
  const Qf = queries.filter((q) => pairs.some((p) => p.query === q.id && p.outcome.startsWith('found'))).length;
  const Qp = queries.filter((q) => pairs.some((p) => p.query === q.id && (p.outcome.startsWith('found') || p.outcome === 'unknown_incomplete'))).length;
  const failedInvariants = Object.entries(invariants).filter(([, ok]) => ok !== true).map(([k]) => k);
  const v = verdictOf({ F, I, Qf, Qp, failedInvariants });
  const recall10 = count((p) => p.outcome === 'found_top10');
  return {
    verdict: v.verdict,
    reason: v.reason,
    recall: { numerator: F, denominator: PAIR_COUNT, value: F / PAIR_COUNT, minimum_passing_numerator: 25 },
    recall_upper_bound: { numerator: F + I, denominator: PAIR_COUNT },
    query_coverage: { numerator: Qf, denominator: QUERY_COUNT },
    query_coverage_upper_bound: { numerator: Qp, denominator: QUERY_COUNT },
    recall_at_10_informational: { numerator: recall10, denominator: PAIR_COUNT },
    incomplete_pairs: I,
    invariants,
    failed_invariants: failedInvariants,
    counts: { scope_leaks: scopeLeaks, test_paths: testLeaks, phantoms, out_of_scope_excluded: outOfScope, duplicates_collapsed: duplicatesCollapsed },
    pairs,
    queries: queries.map((q) => ({ id: q.id, found: pairs.filter((p) => p.query === q.id && p.outcome.startsWith('found')).length })),
    calls: calls.map((c) => ({ name: c.call.name, status: c.status, truncated: c.truncated, entries: c.entries.length })),
    cap: CAP,
  };
}
