// E-REAL scorer. Pure: no I/O, no upstream call, no prediction input (protocol section 9.2).
// Stages follow scoring-design.md: identity and plan, consistency, parse, call states, oracle agreement, candidate lists,
// ranking with the frozen E-LEX round-robin, mutually exclusive pair outcomes, bounded verdict.
// The plan is derived from the ground truth (real-plan.mjs). The matrix is compared with that plan; it never defines it.
import { createHash } from 'node:crypto';
import { roundRobin, inScope, TOP_N } from '../004-lexical/lib-lexical.mjs';
import { consistencyProblems } from '../005-scope-v2/runner-logic-v221.mjs';
import { parseRealReply, CAP } from './real-grammar.mjs';
import { expectedPlan, expectedQueryTokens, groundTruthProblems, baseProblems, planProblems, associationProblems } from './real-plan.mjs';
import { ROOTS } from './real-pins.mjs';

export const PAIR_COUNT = 31;
export const QUERY_COUNT = 5;
const TEST_PATH = /(^|\/)(test|spec|features)\/|_(test|spec)\.rb$/;
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
export const windowSha256 = (rows) => sha256(rows.map((r) => `${r.path}:${r.line}`).join('\n'));

// Pair outcome: one of seven, decided by the first matching rule (scoring design Stage 6). Mutually exclusive by construction.
// M: matching tokens of the pair (oracle). R: retrievals of the file in any token list. pos: selected position or null.
// states: [{ token, state }] for the matching calls on the file's root. Returns { outcome, cause }.
// A complete matching window contains every visible row, so a complete matching call that does not return the file means
// the tool and the oracle disagree: oracle_disagreement, never unknown_incomplete.
export function pairOutcome({ M, R, pos, states }) {
  const returnedBy = new Set(R.map((r) => r.token));
  if (R.length > 0 && M.length === 0) return { outcome: 'oracle_disagreement', cause: 'oracle' };
  if (M.length === 0) return { outcome: 'no_matching_token', cause: 'retrieval_failure_lexical' };
  // Precedence (review round D): the two disagreement checks below run before every found and ranking outcome, so no
  // retrieval from another token and no position can mask them. Under oracle agreement, a non-matching token cannot return the file.
  if (R.some((r) => !M.includes(r.token))) return { outcome: 'oracle_disagreement', cause: 'oracle' };
  // A complete matching window contains every visible row. If it does not return the file, the tool and the oracle disagree.
  if (states.some((s) => s.state === 'complete' && !returnedBy.has(s.token))) return { outcome: 'oracle_disagreement', cause: 'oracle' };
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

// One planned call's state, from its record: transport, static, invalid, refused, truncated or complete, with oracle agreement.
function callState(call, rec, oracle) {
  if (!rec || !rec.response || rec.response.error || !rec.response.result) return { call, status: 'transport', entries: [], truncated: false, oracleAgrees: true };
  const parsed = parseRealReply(replyText(rec.response), call, rec.response.result.isError === true);
  const oracleCall = oracle.token_scope?.[`${call.token}|${call.arguments.path}`];
  let oracleAgrees = true;
  if (parsed.status === 'ok') {
    // A complete or truncated window must equal the oracle window, and its truncation flag must agree.
    oracleAgrees = Boolean(oracleCall) && oracleCall.window_sha256 === windowSha256(parsed.entries)
      && oracleCall.truncated === parsed.truncated && (parsed.truncated || oracleCall.total_visible_lines === parsed.total);
  }
  const status = parsed.status === 'ok' ? (parsed.truncated ? 'truncated' : 'complete') : parsed.status;
  return { call, status, entries: parsed.status === 'ok' ? parsed.entries : [], truncated: parsed.truncated, identity: parsed.identity, unexpected: parsed.unexpected, oracleAgrees, static: parsed.static };
}

// Candidate list for one token: the app window, then the lib window. Each path enters once, at its first occurrence.
// Rows of one file (several matching lines) collapse here and are counted as duplicate rows: a diagnostic, not a failure.
// Counts scope leaks, test paths, phantoms and out-of-scope rows; a phantom occupies a slot. Exported for the boundary tests.
export function candidateList(token, calls, known, tally) {
  const seen = new Set();
  const list = [];
  for (const root of ROOTS) {
    const c = calls.find((x) => x.call.token === token && x.call.arguments.path === root);
    for (const e of c.entries) {
      if (!e.path.startsWith(`${root}/`)) { tally.scopeLeaks += 1; continue; }
      if (TEST_PATH.test(e.path)) { tally.testLeaks += 1; continue; }
      if (!known.has(e.path)) tally.phantoms += 1;
      if (!inScope(e.path)) { tally.outOfScope += 1; continue; }
      if (seen.has(e.path)) { tally.duplicateRows += 1; continue; }
      seen.add(e.path);
      list.push({ path: e.path, line: e.line, kind: 'content', root });
    }
  }
  return list;
}

// Paths that occur more than once in a list. After collapse this must be empty. Exported for the boundary tests.
export function duplicatePathsAfterCollapse(list) {
  const seen = new Set();
  const repeated = new Set();
  for (const h of list) {
    if (seen.has(h.path)) repeated.add(h.path);
    seen.add(h.path);
  }
  return [...repeated];
}

// The candidate-stage invariants, from the tallies and every list the ranking reads (token lists and selected top lists).
// Exported so the boundary tests can feed constructed candidates through the same rule the scorer applies.
export function candidateInvariants({ tally, queryLists }) {
  return {
    no_scope_leak: tally.scopeLeaks === 0,
    no_test_path_returned: tally.testLeaks === 0,
    no_phantom_path: tally.phantoms === 0,
    no_out_of_scope_candidates: tally.outOfScope === 0,
    no_duplicate_path_after_collapse: queryLists.every((list) => duplicatePathsAfterCollapse(list).length === 0),
  };
}

// records: [{ seq, name, arguments, response }] in seq order. preflight: { served }. oracle: real-oracle-base-v2.
// The stages run in the order of scoring-design.md, and the invariants are recorded in that order.
export function scoreRealRun({ matrix, groundTruth, oracle, records, runStatus, preflight }) {
  // Input kind first: a prediction or any other artifact offered as an expectation is rejected before anything is read from it.
  const kindsOk = matrix?.schema === 'call-matrix-real-v1' && groundTruth?.schema === 'real-ground-truth-derived-v1'
    && oracle?.schema === 'real-oracle-base-v2' && Array.isArray(groundTruth?.queries) && Array.isArray(oracle?.pairs);
  if (!kindsOk) return { verdict: 'INCONCLUSIVE', reason: 'input_kind_rejected', failed_invariants: ['inputs_are_expectations_of_the_right_kind'], invariants: { inputs_are_expectations_of_the_right_kind: false } };
  const invariants = { inputs_are_expectations_of_the_right_kind: true };
  Object.assign(invariants, identityInvariants({ matrix, groundTruth, oracle, preflight }));
  const plan = expectedPlan(groundTruth);
  Object.assign(invariants, recordInvariants({ plan, records, runStatus }));
  const byName = new Map(records.map((r) => [r.name, r]));
  const calls = plan.map((call) => callState(call, byName.get(call.name), oracle));
  Object.assign(invariants, replyInvariants(calls));
  const { queries, tally } = candidateStage({ calls, groundTruth, oracle });
  const queryLists = queries.flatMap((q) => [...q.lists.map((x) => x.list), q.top]);
  Object.assign(invariants, candidateInvariants({ tally, queryLists }));
  const pairs = pairStage({ queries, calls, groundTruth, oracle });
  Object.assign(invariants, pairInvariants(pairs, calls));
  return summary({ invariants, calls, queries, pairs, tally, queryLists });
}

// Identity (S-1, S-3): the ground truth, the base and the matrix are checked against the pins and the derivation. A pair the
// oracle lacks is an identity failure, never a crash or a miss.
function identityInvariants({ matrix, groundTruth, oracle, preflight }) {
  return {
    preflight_served: preflight?.served === true,
    oracle_visibility_guards: oracle.visibility_guards
      && oracle.visibility_guards.rb_files_over_max_file_size === 0 && oracle.visibility_guards.test_named_rb_files === 0
      && oracle.visibility_guards.tracked_rb_matched_by_ignore_rules === 0 && oracle.visibility_guards.ignore_files_tracked === 0,
    ground_truth_identity: groundTruthProblems(groundTruth).length === 0,
    base_identity: baseProblems({ matrix, oracle }).length === 0,
    plan_matches_matrix: planProblems({ matrix, groundTruth }).length === 0,
    query_token_association: associationProblems({ matrix, groundTruth }).length === 0,
    oracle_covers_ground_truth: groundTruth.queries.every((q) => q.expected_implementations.every((f) => oracle.pairs.some((p) => p.query === q.id && p.file === f))),
  };
}

// Stage 1: record identity and consistency with the derived plan (position, name, sequence and arguments).
function recordInvariants({ plan, records, runStatus }) {
  const problems = consistencyProblems({ plan, runStatus, recordList: records.map((r) => ({ seq: r.seq, name: r.name, arguments: r.arguments })) });
  return {
    record_consistency: problems.length === 0,
    call_count_is_planned: records.length === plan.length,
    run_completed_without_stop: runStatus.stop === null,
  };
}

// Stages 2 and 3: every reply has been parsed with request identity, and each call has a state.
function replyInvariants(calls) {
  return {
    no_static_tier_reply: calls.every((c) => c.status !== 'static'),
    no_transport_failure: calls.every((c) => c.status !== 'transport'),
    replies_in_registered_format: calls.every((c) => c.status !== 'invalid'),
    oracle_agreement_on_every_call: calls.every((c) => c.oracleAgrees),
  };
}

// Stage 5: per-query ranking with the frozen E-LEX round-robin. Stage 4 is the candidate lists, with their tallies.
function candidateStage({ calls, groundTruth, oracle }) {
  const known = new Set(oracle.known_rb_paths);
  const tally = { scopeLeaks: 0, testLeaks: 0, phantoms: 0, outOfScope: 0, duplicateRows: 0 };
  const queryTokens = expectedQueryTokens(groundTruth).map((qt) => ({ id: qt.query, tokens: qt.tokens }));
  const queries = queryTokens.map((qt) => rankQuery(qt, calls, known, tally));
  return { queries, tally };
}

// The lists of one query, its ranked top list, and where each file was retrieved from.
function rankQuery(qt, calls, known, tally) {
  const lists = qt.tokens.map((token) => ({ token, list: candidateList(token, calls, known, tally) }));
  const top = roundRobin(lists, TOP_N);
  const retrievals = new Map();
  for (const { token, list } of lists) list.forEach((h, rank) => {
    retrievals.set(h.path, [...(retrievals.get(h.path) ?? []), { token, token_rank: rank, root: h.root, line: h.line }]);
  });
  return { id: qt.id, tokens: qt.tokens, top, retrievals, lists };
}

// Stage 6: one outcome per expected pair.
function pairStage({ queries, calls, groundTruth, oracle }) {
  const stateOf = (token, root) => calls.find((c) => c.call.token === token && c.call.arguments.path === root).status;
  const pairs = [];
  for (const q of queries) {
    const gtq = groundTruth.queries.find((x) => x.id === q.id);
    for (const file of gtq.expected_implementations) pairs.push(pairFor({ q, file, oracle, stateOf }));
  }
  return pairs;
}

function pairFor({ q, file, oracle, stateOf }) {
  const oraclePair = oracle.pairs.find((p) => p.query === q.id && p.file === file);
  const M = oraclePair?.matching_tokens ?? [];
  const root = file.split('/')[0];
  const R = q.retrievals.get(file) ?? [];
  const sel = q.top.find((x) => x.path === file);
  const pos = sel ? sel.position : null;
  const states = M.map((token) => ({ token, state: stateOf(token, root) }));
  const { outcome, cause } = pairOutcome({ M, R, pos, states });
  return { query: q.id, file, outcome, position: pos, cause, matching_tokens: M, provenance: R, states };
}

function pairInvariants(pairs, calls) {
  return {
    no_oracle_disagreement: pairs.filter((p) => p.outcome === 'oracle_disagreement').length === 0 && calls.every((c) => c.oracleAgrees),
    provenance_for_every_found_pair: pairs.every((p) => !p.outcome.startsWith('found') || p.provenance.length > 0),
  };
}

// The bounded verdict and the evidence fields. Every count is an integer, and every list is in the order it was produced.
function summary({ invariants, calls, queries, pairs, tally, queryLists }) {
  const count = (f) => pairs.filter(f).length;
  const F = count((p) => p.outcome === 'found_top10' || p.outcome === 'found_top30');
  const I = count((p) => p.outcome === 'unknown_incomplete');
  const Qf = queries.filter((q) => pairs.some((p) => p.query === q.id && p.outcome.startsWith('found'))).length;
  const Qp = queries.filter((q) => pairs.some((p) => p.query === q.id && (p.outcome.startsWith('found') || p.outcome === 'unknown_incomplete'))).length;
  const failedInvariants = Object.entries(invariants).filter(([, ok]) => ok !== true).map(([k]) => k);
  const v = verdictOf({ F, I, Qf, Qp, failedInvariants });
  return {
    verdict: v.verdict,
    reason: v.reason,
    recall: { numerator: F, denominator: PAIR_COUNT, value: F / PAIR_COUNT, minimum_passing_numerator: 25 },
    recall_upper_bound: { numerator: F + I, denominator: PAIR_COUNT },
    query_coverage: { numerator: Qf, denominator: QUERY_COUNT },
    query_coverage_upper_bound: { numerator: Qp, denominator: QUERY_COUNT },
    recall_at_10_informational: { numerator: count((p) => p.outcome === 'found_top10'), denominator: PAIR_COUNT },
    incomplete_pairs: I,
    invariants,
    failed_invariants: failedInvariants,
    counts: countsOf({ tally, queryLists }),
    pairs,
    queries: queries.map((q) => ({ id: q.id, found: pairs.filter((p) => p.query === q.id && p.outcome.startsWith('found')).length })),
    calls: calls.map((c) => ({ name: c.call.name, status: c.status, truncated: c.truncated, entries: c.entries.length })),
    cap: CAP,
  };
}

function countsOf({ tally, queryLists }) {
  return {
    scope_leaks: tally.scopeLeaks, test_paths: tally.testLeaks, phantoms: tally.phantoms, out_of_scope_excluded: tally.outOfScope,
    duplicate_rows_collapsed: tally.duplicateRows,
    duplicate_paths_after_collapse: queryLists.reduce((n, list) => n + duplicatePathsAfterCollapse(list).length, 0),
  };
}
