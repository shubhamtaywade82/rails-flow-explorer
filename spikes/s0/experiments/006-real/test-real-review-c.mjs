// E-REAL review round C tests. Run: node --test test-real-review-c.mjs
// S-1: the matrix is checked against the plan derived from the ground truth.   S-2: normal replies with an error flag,
// transport failures and empty replies are invalid.   S-3: base identity is pinned.   S-4: pair states and their outcomes.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { scoreRealRun, pairOutcome } from './score-real.mjs';
import { expectedPlan, planProblems, groundTruthProblems, baseProblems } from './real-plan.mjs';
import { parseRealReply } from './real-grammar.mjs';
import {
  matrix, groundTruth, oracle, runStatus, served, clone, skip, rowsOfCall, replyFor, recordFor, fullRecords, score,
} from './real-fixtures.mjs';

const callFor = (token, root) => matrix.calls.find((c) => c.token === token && c.arguments.path === root);
const refusal = (c) => recordFor(c, `Path not allowed: ${c.arguments.path}`, true);
const FILE = 'app/services/brokers/registry.rb';   // REAL-01. broker: truncated, file not in window; adapter, exchange: complete, file present.
const pairOf = (out, file = FILE, query = 'REAL-01') => out.pairs.find((p) => p.file === file && p.query === query);
const run = (matrixOverride, gtOverride = groundTruth, oracleOverride = oracle, records = fullRecords()) =>
  scoreRealRun({ matrix: matrixOverride, groundTruth: gtOverride, oracle: oracleOverride, records, runStatus, preflight: served });

describe('S-1: the matrix is checked against the plan derived from the ground truth', { skip }, () => {
  test('the unmodified matrix equals the derived plan, call for call', () => {
    assert.deepEqual(planProblems({ matrix, groundTruth }), []);
    assert.equal(expectedPlan(groundTruth).length, 78);
  });
  test('a dropped call: INCONCLUSIVE (plan_matches_matrix)', () => {
    const m = clone(matrix); m.calls.splice(5, 1);
    assert.ok(run(m).failed_invariants.includes('plan_matches_matrix'));
    assert.equal(run(m).verdict, 'INCONCLUSIVE');
  });
  test('a duplicated call: INCONCLUSIVE (plan_matches_matrix)', () => {
    const m = clone(matrix); m.calls.push(clone(m.calls[3]));
    assert.ok(run(m).failed_invariants.includes('plan_matches_matrix'));
  });
  test('two calls in swapped order: INCONCLUSIVE (canonical order)', () => {
    const m = clone(matrix); [m.calls[3], m.calls[4]] = [m.calls[4], m.calls[3]];
    assert.ok(run(m).failed_invariants.includes('plan_matches_matrix'));
  });
  test('a changed argument (limit 100): INCONCLUSIVE', () => {
    const m = clone(matrix); m.calls[10].arguments.limit = 100;
    assert.ok(run(m).failed_invariants.includes('plan_matches_matrix'));
  });
  test('a changed root on one call: INCONCLUSIVE', () => {
    const m = clone(matrix); m.calls[10].arguments.path = 'lib';
    assert.ok(run(m).failed_invariants.includes('plan_matches_matrix'));
  });
  test('a changed used_by: INCONCLUSIVE (query association and plan)', () => {
    const m = clone(matrix); m.calls.find((c) => c.name === 'RA-001-broker-app').used_by = ['REAL-01'];
    const out = run(m);
    assert.ok(out.failed_invariants.includes('query_token_association'));
    assert.ok(out.failed_invariants.includes('plan_matches_matrix'));
  });
  test('a matrix count that disagrees with the pins: INCONCLUSIVE', () => {
    const m = clone(matrix); m.call_count = 77;
    assert.ok(run(m).failed_invariants.includes('plan_matches_matrix'));
  });
  test('a ground-truth term change makes the unchanged matrix stale: INCONCLUSIVE', () => {
    const gt = clone(groundTruth); gt.queries[0].terms = gt.queries[0].terms.slice(1);
    const out = run(matrix, gt);
    assert.ok(out.failed_invariants.includes('plan_matches_matrix'));
    assert.equal(out.verdict, 'INCONCLUSIVE');
  });
});

describe('S-2: an ordinary reply with an error flag, a transport failure or an empty reply is invalid', { skip }, () => {
  test('a syntactically valid ordinary reply with isError true parses as invalid', () => {
    const c = callFor('broker', 'app');
    assert.equal(parseRealReply(replyFor(c, rowsOfCall(c)), c, true).status, 'invalid');
    assert.equal(parseRealReply(replyFor(c, rowsOfCall(c)), c, false).status, 'ok');
  });
  test('the same reply with isError true: INCONCLUSIVE (replies_in_registered_format)', () => {
    const c = callFor('broker', 'app');
    const records = fullRecords({ [c.name]: (x) => recordFor(x, replyFor(x, rowsOfCall(x)), true) });
    assert.ok(score(records).failed_invariants.includes('replies_in_registered_format'));
  });
  test('a JSON-RPC error instead of a result: INCONCLUSIVE (no_transport_failure)', () => {
    const c = callFor('adapter', 'lib');
    const records = fullRecords({ [c.name]: (x) => ({ ...recordFor(x, ''), response: { error: { code: -32000, message: 'boom' } } }) });
    assert.ok(score(records).failed_invariants.includes('no_transport_failure'));
  });
  test('a response with no result object: INCONCLUSIVE (no_transport_failure)', () => {
    const c = callFor('adapter', 'lib');
    const records = fullRecords({ [c.name]: (x) => ({ ...recordFor(x, ''), response: {} }) });
    assert.ok(score(records).failed_invariants.includes('no_transport_failure'));
  });
  test('an empty text reply (no summary line): INCONCLUSIVE (replies_in_registered_format)', () => {
    const c = callFor('exchange', 'app');
    const records = fullRecords({ [c.name]: (x) => recordFor(x, '') });
    assert.ok(score(records).failed_invariants.includes('replies_in_registered_format'));
  });
});

describe('S-3: base identity is pinned, and an artifact from another commit fails', { skip }, () => {
  test('the pinned inputs satisfy the ground-truth and base pins', () => {
    assert.deepEqual(groundTruthProblems(groundTruth), []);
    assert.deepEqual(baseProblems({ matrix, oracle }), []);
  });
  test('an oracle from another commit: INCONCLUSIVE (base_identity)', () => {
    const o = clone(oracle); o.base_sha = '0'.repeat(40);
    assert.ok(run(matrix, groundTruth, o).failed_invariants.includes('base_identity'));
  });
  test('a matrix from another commit: INCONCLUSIVE (base_identity)', () => {
    const m = clone(matrix); m.base_sha = '0'.repeat(40);
    assert.ok(run(m).failed_invariants.includes('base_identity'));
  });
  test('an oracle with another in-scope universe: INCONCLUSIVE (base_identity)', () => {
    const o = clone(oracle); o.in_scope_universe_files = 144;
    assert.ok(run(matrix, groundTruth, o).failed_invariants.includes('base_identity'));
  });
  test('a ground truth from another manifest hash: INCONCLUSIVE (ground_truth_identity)', () => {
    const gt = clone(groundTruth); gt.source_sha256 = 'f'.repeat(64);
    assert.ok(run(matrix, gt).failed_invariants.includes('ground_truth_identity'));
  });
  test('a ground truth with one expected pair removed: INCONCLUSIVE (ground_truth_identity)', () => {
    const gt = clone(groundTruth); gt.queries[2].expected_implementations.pop();
    assert.ok(groundTruthProblems(gt).length > 0);
    assert.ok(run(matrix, gt).failed_invariants.includes('ground_truth_identity'));
  });
});

describe('S-4: pair states and outcomes', { skip }, () => {
  test('both matching windows incomplete and neither returns the file: unknown_incomplete, counted once in I', () => {
    const records = fullRecords({
      [callFor('adapter', 'app').name]: refusal,
      [callFor('exchange', 'app').name]: refusal,
      [callFor('broker', 'app').name]: refusal,
    });
    const out = score(records);
    const p = pairOf(out);
    assert.equal(p.outcome, 'unknown_incomplete');
    assert.equal(p.cause, 'scope');
    assert.equal(out.incomplete_pairs, out.pairs.filter((x) => x.outcome === 'unknown_incomplete').length);
    // Refused roots are unknown, never misses. Here F + I falls below 25, so the best case already fails: a bound verdict.
    assert.ok(out.recall_upper_bound.numerator < 25, `bound ${out.recall_upper_bound.numerator}`);
    assert.equal(out.verdict, 'NO_GO');
    assert.equal(out.reason, 'criterion_cannot_pass_under_any_completion');
    assert.deepEqual(out.failed_invariants, []);
  });
  test('one matching token returns the file while the other is refused: found (positive evidence wins)', () => {
    const out = score(fullRecords({ [callFor('broker', 'app').name]: refusal }));
    assert.ok(pairOf(out).outcome.startsWith('found'), pairOf(out).outcome);
  });
  test('a complete window that omits the file, with a truncated sibling: oracle_disagreement, not unknown', () => {
    const omit = (x) => recordFor(x, replyFor(x, rowsOfCall(x).filter((r) => r.path !== FILE)));
    const out = score(fullRecords({ [callFor('adapter', 'app').name]: omit, [callFor('exchange', 'app').name]: omit }));
    const p = pairOf(out);
    assert.equal(p.outcome, 'oracle_disagreement');
    assert.equal(p.cause, 'oracle');
    assert.equal(out.verdict, 'INCONCLUSIVE');
  });
  test('a truncated window without the file and refused siblings: unknown_incomplete, cause truncation', () => {
    const out = score(fullRecords({ [callFor('adapter', 'app').name]: refusal, [callFor('exchange', 'app').name]: refusal }));
    const p = pairOf(out);
    assert.equal(p.outcome, 'unknown_incomplete');
    assert.equal(p.cause, 'truncation');
    assert.equal(p.states.find((s) => s.token === 'broker').state, 'truncated');
  });
  test('pairOutcome: any complete window that omits the file is a disagreement, whatever its siblings', () => {
    assert.equal(pairOutcome({ M: ['a', 'b'], R: [], pos: null, states: [{ token: 'a', state: 'complete' }, { token: 'b', state: 'truncated' }] }).outcome, 'oracle_disagreement');
    assert.equal(pairOutcome({ M: ['a'], R: [], pos: null, states: [{ token: 'a', state: 'complete' }] }).outcome, 'oracle_disagreement');
    assert.deepEqual(pairOutcome({ M: ['a', 'b'], R: [], pos: null, states: [{ token: 'a', state: 'refused' }, { token: 'b', state: 'truncated' }] }),
      { outcome: 'unknown_incomplete', cause: 'truncation' });
  });
  test('base data: every expected pair has a complete matching window that contains its file (no pair rests on truncation)', () => {
    const missing = oracle.pairs.filter((p) => {
      const root = p.file.split('/')[0];
      return !p.matching_tokens.some((t) => !oracle.token_scope[`${t}|${root}`].truncated
        && rowsOfCall(callFor(t, root)).some((r) => r.path === p.file));
    });
    assert.deepEqual(missing.map((p) => `${p.query} ${p.file}`), []);
  });
});
