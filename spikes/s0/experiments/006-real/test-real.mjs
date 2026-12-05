// E-REAL scorer tests. Run: node --test test-real.mjs
// Synthetic replies are built from the base oracle's visible rows (read with git from the separate base checkout).
// The prediction is read only by the positive-control assertion in this test file, never by the scorer (M18 proves that).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scoreRealRun, pairOutcome, verdictOf } from './score-real.mjs';
import { parseRealReply } from './real-grammar.mjs';
import { rowsAt } from './real-lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHECKOUT = '/home/user/checkouts/expense_pro-6b5d0f7';
const BASE = '6b5d0f762170e61644106ac940ed68b496eb6e68';
const load = (f) => JSON.parse(readFileSync(join(HERE, f), 'utf8'));
const matrix = load('call-matrix-real.json');
const groundTruth = load('real-ground-truth.json');
const oracle = load('real-oracle-base.json');
const prediction = load('real-prediction-base.json');
const runStatus = { calls_planned: 78, calls_made: 78, stop: null, stop_arm: null };
const served = { served: true };
const pad = (n) => String(n).padStart(3, '0');
const clone = (x) => JSON.parse(JSON.stringify(x));
const haveCheckout = existsSync(join(CHECKOUT, '.git'));
const skip = haveCheckout ? false : `base checkout not found at ${CHECKOUT}`;

// Visible rows per call, from the base checkout (the same rows the tool shows; parity is checked by rg-parity-real.mjs).
const rowsByName = new Map();
const rowsOfCall = (c) => {
  if (!rowsByName.has(c.name)) rowsByName.set(c.name, haveCheckout ? rowsAt(CHECKOUT, BASE, c.token, c.arguments.path) : []);
  return rowsByName.get(c.name);
};

// Reply text in the registered form. limit 200 returns the whole window; the header gives the capped count.
function replyFor(call, rows) {
  const { pattern, path } = call.arguments;
  const head = `# Search: \`${pattern}\``;
  if (rows.length === 0) return `${head}\n\nNo results found for '${pattern}' in ${path}.`;
  const n = rows.length;
  const summary = n > 200
    ? `**200+ matches - first 200 lines scanned** in ${path}, showing 200`
    : `**${n === 1 ? '1 match' : `${n} matches`}** in ${path}, showing ${n}`;
  return [head, '', summary, ...rows.slice(0, 200).map((r) => `${r.path}:${r.line}: x`)].join('\n');
}
const recordFor = (call, text, isError = false) => ({
  seq: pad(matrix.calls.indexOf(call) + 1),
  name: call.name,
  arguments: call.arguments,
  response: { result: { content: [{ type: 'text', text }], isError } },
});
function fullRecords(override = {}) {
  return matrix.calls.map((c) => {
    if (override[c.name]) return override[c.name](c);
    return recordFor(c, replyFor(c, rowsOfCall(c)));
  });
}
const score = (records, extra = {}) => scoreRealRun({ matrix, groundTruth, oracle, records, runStatus, preflight: served, ...extra });
const callNamed = (name) => matrix.calls.find((c) => c.name === name);
const rowsForFile = (file) => matrix.calls.filter((c) => rowsOfCall(c).some((r) => r.path === file));

describe('positive control (the base oracle and the frozen ranking)', { skip }, () => {
  test('a conforming run built from the base oracle scores GO with the predicted found count', () => {
    const out = score(fullRecords());
    assert.equal(out.failed_invariants.length, 0, JSON.stringify(out.failed_invariants));
    assert.equal(out.recall.numerator, prediction.summary.predicted_found_top30);
    assert.equal(out.verdict, 'GO');
    assert.equal(out.recall.numerator, 25);
  });
});

describe('mutation tests M1-M20', { skip }, () => {
  test('M1 a dropped entry line makes the header disagree with the entries: INCONCLUSIVE', () => {
    const name = matrix.calls.find((c) => rowsOfCall(c).length >= 2 && rowsOfCall(c).length < 200).name;
    const records = fullRecords({ [name]: (c) => recordFor(c, replyFor(c, rowsOfCall(c)).split('\n').slice(0, -1).join('\n')) });
    const out = score(records);
    assert.equal(out.verdict, 'INCONCLUSIVE');
    assert.ok(out.failed_invariants.includes('replies_in_registered_format'));
  });
  test('M2 a duplicated request: INCONCLUSIVE (record consistency)', () => {
    const records = fullRecords();
    records[7] = { ...records[6], seq: pad(8) };
    const out = score(records);
    assert.equal(out.verdict, 'INCONCLUSIVE');
    assert.ok(out.failed_invariants.includes('record_consistency'));
  });
  test('M3 a missing request: INCONCLUSIVE', () => {
    const records = fullRecords();
    records.splice(10, 1);
    assert.ok(score(records).failed_invariants.includes('record_consistency'));
  });
  test('M4 two calls with swapped arguments: INCONCLUSIVE', () => {
    const records = fullRecords();
    [records[3].arguments, records[4].arguments] = [records[4].arguments, records[3].arguments];
    assert.ok(score(records).failed_invariants.includes('record_consistency'));
  });
  test('M5 a truncated call reported as complete: INCONCLUSIVE (oracle disagreement)', () => {
    const c = matrix.calls.find((x) => oracle.token_scope[`${x.token}|${x.arguments.path}`].truncated);
    const records = fullRecords({ [c.name]: (x) => recordFor(x, replyFor(x, rowsOfCall(x)).replace('**200+ matches - first 200 lines scanned**', '**200 matches**')) });
    const out = score(records);
    assert.equal(out.verdict, 'INCONCLUSIVE');
    assert.ok(out.failed_invariants.includes('oracle_agreement_on_every_call'));
  });
  test('M6 a lib path inside an app reply: INCONCLUSIVE (scope leak)', () => {
    const c = callNamed(matrix.calls.find((x) => rowsOfCall(x).length > 0 && x.arguments.path === 'app').name);
    const records = fullRecords({ [c.name]: (x) => recordFor(x, replyFor(x, [{ path: 'lib/tasks/leak.rb', line: 1 }, ...rowsOfCall(x).slice(1)])) });
    const out = score(records);
    assert.equal(out.verdict, 'INCONCLUSIVE');
    assert.ok(out.failed_invariants.includes('no_scope_leak'));
  });
  test('M7 a test path inside a reply: INCONCLUSIVE', () => {
    const c = callNamed(matrix.calls.find((x) => rowsOfCall(x).length > 0 && x.arguments.path === 'app').name);
    const records = fullRecords({ [c.name]: (x) => recordFor(x, replyFor(x, [{ path: 'app/models/leak_test.rb', line: 1 }, ...rowsOfCall(x).slice(1)])) });
    assert.ok(score(records).failed_invariants.includes('no_test_path_returned'));
  });
  test('M8 a phantom path that does not exist at base: INCONCLUSIVE', () => {
    const c = callNamed(matrix.calls.find((x) => rowsOfCall(x).length > 0 && x.arguments.path === 'app').name);
    const records = fullRecords({ [c.name]: (x) => recordFor(x, replyFor(x, [{ path: 'app/models/ghost_phantom.rb', line: 1 }, ...rowsOfCall(x).slice(1)])) });
    assert.ok(score(records).failed_invariants.includes('no_phantom_path'));
  });
  test('M9 moving a target from position 11 to 9 changes recall at 10 by exactly one pair', () => {
    const at = (pos) => pairOutcome({ M: ['x'], R: [{ token: 'x' }], pos, states: [{ token: 'x', state: 'complete' }] }).outcome;
    assert.equal(at(11), 'found_top30');
    assert.equal(at(9), 'found_top10');
  });
  test('M10 the gate boundary: 25 found is GO, 24 with no incomplete pair is NO_GO, 24 with one incomplete pair is INCONCLUSIVE', () => {
    assert.equal(verdictOf({ F: 25, I: 0, Qf: 5, Qp: 5, failedInvariants: [] }).verdict, 'GO');
    assert.equal(verdictOf({ F: 24, I: 0, Qf: 5, Qp: 5, failedInvariants: [] }).verdict, 'NO_GO');
    assert.equal(verdictOf({ F: 24, I: 1, Qf: 5, Qp: 5, failedInvariants: [] }).verdict, 'INCONCLUSIVE');
  });
  test('M11 a refused matching call: the pairs that depend on it are incomplete, not misses, and no invariant fails', () => {
    const c = callNamed('RA-001-broker-app');
    const records = fullRecords({ [c.name]: (x) => recordFor(x, 'Path not allowed: app', true) });
    const out = score(records);
    assert.deepEqual(out.failed_invariants, []);
    const dependent = out.pairs.filter((p) => p.matching_tokens.includes('broker') && p.file.startsWith('app/'));
    assert.ok(dependent.every((p) => !p.outcome.startsWith('oracle') && p.outcome !== 'not_retrieved_complete'));
  });
  test('M12 a static banner in one reply: INCONCLUSIVE', () => {
    const c = matrix.calls[0];
    const records = fullRecords({ [c.name]: (x) => recordFor(x, '_[STATIC] App boot failed (x)._\n# Search: `' + x.arguments.pattern + '`') });
    assert.ok(score(records).failed_invariants.includes('no_static_tier_reply'));
  });
  test('M13 a header that shows more than the entries: INCONCLUSIVE', () => {
    const c = matrix.calls.find((x) => rowsOfCall(x).length >= 3 && rowsOfCall(x).length < 200);
    const records = fullRecords({ [c.name]: (x) => recordFor(x, replyFor(x, rowsOfCall(x)).replace(/showing (\d+)$/m, (_, n) => `showing ${Number(n) + 1}`)) });
    assert.ok(score(records).failed_invariants.includes('replies_in_registered_format'));
  });
  test('M14 a visible oracle match missing from a complete reply: INCONCLUSIVE (oracle disagreement)', () => {
    const file = 'app/models/broker_credential.rb';
    const c = rowsForFile(file).find((x) => x.arguments.path === 'app' && !oracle.token_scope[`${x.token}|app`].truncated);
    const records = fullRecords({ [c.name]: (x) => recordFor(x, replyFor(x, rowsOfCall(x).filter((r) => r.path !== file))) });
    const out = score(records);
    assert.equal(out.verdict, 'INCONCLUSIVE');
  });
  test('M15 every lib reply refused: no app pair changes into an incomplete or disagreeing state, and no invariant fails', () => {
    const records = fullRecords(Object.fromEntries(matrix.calls.filter((c) => c.arguments.path === 'lib').map((c) => [c.name, (x) => recordFor(x, 'Path not found: lib. Top-level directories: app, lib')])));
    const out = score(records);
    assert.deepEqual(out.failed_invariants, []);
    assert.ok(out.pairs.filter((p) => p.file.startsWith('app/')).every((p) => p.outcome !== 'oracle_disagreement'));
  });
  test('M16 every app reply refused: no pair is a confirmed miss; the verdict is INCONCLUSIVE, not NO_GO', () => {
    const records = fullRecords(Object.fromEntries(matrix.calls.filter((c) => c.arguments.path === 'app').map((c) => [c.name, (x) => recordFor(x, `Path not allowed: app`, true)])));
    const out = score(records);
    assert.equal(out.verdict, 'INCONCLUSIVE');
    assert.equal(out.reason, 'criterion_failure_could_be_rescued_by_incomplete_evidence');
    assert.ok(out.incomplete_pairs >= 25);
    assert.ok(!out.pairs.some((p) => p.outcome === 'not_retrieved_complete'));
  });
  test('M17 a matrix association that drops a query: INCONCLUSIVE', () => {
    const m = clone(matrix);
    m.calls.find((c) => c.name === 'RA-001-broker-app').used_by = ['REAL-01'];
    const out = scoreRealRun({ matrix: m, groundTruth, oracle, records: fullRecords(), runStatus, preflight: served });
    assert.ok(out.failed_invariants.includes('query_token_association'));
  });
  test('M18 the prediction offered as the oracle: rejected (INCONCLUSIVE), never used as an expectation', () => {
    const out = scoreRealRun({ matrix, groundTruth, oracle: prediction, records: fullRecords(), runStatus, preflight: served });
    assert.equal(out.verdict, 'INCONCLUSIVE');
    assert.ok(out.failed_invariants.includes('inputs_are_expectations_of_the_right_kind'));
  });
  test('M19 an unregistered line in a reply: INCONCLUSIVE (fail closed)', () => {
    const c = matrix.calls[5];
    const records = fullRecords({ [c.name]: (x) => recordFor(x, replyFor(x, rowsOfCall(x)).replace('# Search:', '# Search Results:')) });
    assert.ok(score(records).failed_invariants.includes('replies_in_registered_format'));
  });
  test('M20 a refused call for one token: a found pair is never turned into an oracle disagreement', () => {
    const records = fullRecords({ 'RA-001-broker-app': (x) => recordFor(x, 'Path not allowed: app', true) });
    const out = score(records);
    assert.ok(out.pairs.every((p) => p.outcome !== 'oracle_disagreement'));
  });
});

describe('review tests: outcomes, bounds, identity, guards, counting', () => {
  test('query coverage bound: Qf 3 with Qp 3 is NO_GO; Qp 4 is INCONCLUSIVE; Qf 4 passes', () => {
    assert.equal(verdictOf({ F: 25, I: 0, Qf: 3, Qp: 3, failedInvariants: [] }).verdict, 'NO_GO');
    assert.equal(verdictOf({ F: 25, I: 0, Qf: 3, Qp: 4, failedInvariants: [] }).verdict, 'INCONCLUSIVE');
    assert.equal(verdictOf({ F: 25, I: 0, Qf: 4, Qp: 4, failedInvariants: [] }).verdict, 'GO');
  });
  test('precedence: no matching token and not retrieved is no_matching_token; retrieved with no matching token is a disagreement; found wins over incomplete', () => {
    assert.equal(pairOutcome({ M: [], R: [], pos: null, states: [] }).outcome, 'no_matching_token');
    assert.equal(pairOutcome({ M: [], R: [{}], pos: null, states: [] }).outcome, 'oracle_disagreement');
    assert.equal(pairOutcome({ M: ['a'], R: [{}], pos: 5, states: [{ token: 'a', state: 'truncated' }] }).outcome, 'found_top10');
  });
  test('an invariant failure is INCONCLUSIVE whatever the counts', () => {
    assert.equal(verdictOf({ F: 31, I: 0, Qf: 5, Qp: 5, failedInvariants: ['x'] }).verdict, 'INCONCLUSIVE');
  });
  test('header pattern and root label mismatches are identity failures', () => {
    const call = { arguments: { pattern: '[aA]', path: 'app' } };
    assert.equal(parseRealReply('# Search: `[bB]`\n**1 match** in app, showing 1\napp/x.rb:1: a', call, false).status, 'invalid');
    assert.equal(parseRealReply('# Search: `[aA]`\n**1 match** in lib, showing 1\nlib/x.rb:1: a', call, false).status, 'invalid');
  });
  test('refusal text with the wrong error flag is invalid, in both directions', () => {
    const call = { arguments: { pattern: '[aA]', path: 'app' } };
    assert.equal(parseRealReply('# Search: `[aA]`\nPath not found: app. Top-level directories: app', call, true).status, 'invalid');
    assert.equal(parseRealReply('# Search: `[aA]`\nPath not allowed: app', call, false).status, 'invalid');
  });
  test('a visibility guard failure (ignore rule or oversize file) stops the verdict', () => {
    const ignored = { ...oracle, visibility_guards: { ...oracle.visibility_guards, tracked_rb_matched_by_ignore_rules: 1 } };
    const oversize = { ...oracle, visibility_guards: { ...oracle.visibility_guards, rb_files_over_max_file_size: 1 } };
    assert.ok(scoreRealRun({ matrix, groundTruth, oracle: ignored, records: fullRecords(), runStatus, preflight: served }).failed_invariants.includes('oracle_visibility_guards'));
    assert.ok(scoreRealRun({ matrix, groundTruth, oracle: oversize, records: fullRecords(), runStatus, preflight: served }).failed_invariants.includes('oracle_visibility_guards'));
  });
  test('an incomplete pair across several token results is counted once in I', { skip }, () => {
    const records = fullRecords(Object.fromEntries(matrix.calls.filter((c) => c.arguments.path === 'app').map((c) => [c.name, (x) => recordFor(x, 'Path not allowed: app', true)])));
    const out = score(records);
    const multi = out.pairs.filter((p) => p.states.filter((s) => s.state !== 'complete').length >= 2);
    assert.ok(multi.length > 0);
    assert.equal(out.incomplete_pairs, out.pairs.filter((p) => p.outcome === 'unknown_incomplete').length);
  });
});
