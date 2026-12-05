// E-REAL review round D tests. Run: node --test test-real-review-d.mjs
// Precedence of the disagreement outcomes, the out-of-scope and duplicate gates, ground-truth content identity, and the
// runner's refusal before any server start.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scoreRealRun, pairOutcome, candidateList, candidateInvariants, duplicatePathsAfterCollapse, verdictOf } from './score-real.mjs';
import { groundTruthProblems } from './real-plan.mjs';
import { runReal } from './run-real.mjs';
import {
  matrix, groundTruth, oracle, runStatus, served, clone, skip, rowsOfCall, replyFor, recordFor, fullRecords, score,
} from './real-fixtures.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRATCH = resolve(HERE, '../../captures/raw/006-real-review-d');
const FILE = 'app/services/brokers/registry.rb';   // REAL-01: broker truncated; adapter and exchange complete and present.
const callFor = (token, root) => matrix.calls.find((c) => c.token === token && c.arguments.path === root);
const pairOf = (out, file = FILE, query = 'REAL-01') => out.pairs.find((p) => p.file === file && p.query === query);

describe('precedence: a complete window that omits the file is never masked by a sibling', () => {
  test('a sibling retrieval at position 5 does not mask a complete omission', () => {
    const p = pairOutcome({ M: ['a', 'b'], R: [{ token: 'b' }], pos: 5, states: [{ token: 'a', state: 'complete' }, { token: 'b', state: 'complete' }] });
    assert.equal(p.outcome, 'oracle_disagreement');
  });
  test('a sibling retrieval outside the top 30 does not mask a complete omission', () => {
    const p = pairOutcome({ M: ['a', 'b'], R: [{ token: 'b' }], pos: null, states: [{ token: 'a', state: 'complete' }, { token: 'b', state: 'complete' }] });
    assert.equal(p.outcome, 'oracle_disagreement');
  });
  test('a retrieval from a non-matching token is a disagreement, whatever the position', () => {
    const p = pairOutcome({ M: ['a'], R: [{ token: 'z' }], pos: 3, states: [{ token: 'a', state: 'complete' }] });
    assert.equal(p.outcome, 'oracle_disagreement');
  });
  test('a truncated sibling does not turn a returned file into a disagreement', () => {
    const p = pairOutcome({ M: ['a', 'b'], R: [{ token: 'b' }], pos: 5, states: [{ token: 'a', state: 'truncated' }, { token: 'b', state: 'complete' }] });
    assert.equal(p.outcome, 'found_top10');
  });
  test('a complete retrieval outside the top 30 is still a ranking outcome when no matching window is complete-and-omitting', () => {
    const p = pairOutcome({ M: ['a', 'b'], R: [{ token: 'a' }], pos: null, states: [{ token: 'a', state: 'complete' }, { token: 'b', state: 'refused' }] });
    assert.equal(p.outcome, 'retrieved_outside_top30');
  });
  test('base data: adapter omits the file and exchange returns it, so the pair is INCONCLUSIVE, not found', { skip }, () => {
    const omit = (x) => recordFor(x, replyFor(x, rowsOfCall(x).filter((r) => r.path !== FILE)));
    const out = score(fullRecords({ [callFor('adapter', 'app').name]: omit }));
    assert.equal(pairOf(out).outcome, 'oracle_disagreement');
    assert.equal(out.verdict, 'INCONCLUSIVE');
  });
});

describe('out-of-scope and duplicate candidates', { skip }, () => {
  test('the conforming run has no out-of-scope candidates, and collapsed duplicates are counted without failing', () => {
    const out = score(fullRecords());
    assert.equal(out.verdict, 'GO');
    assert.equal(out.counts.out_of_scope_excluded, 0);
    assert.equal(out.invariants.no_out_of_scope_candidates, true);
    assert.equal(out.invariants.no_duplicate_path_after_collapse, true);
    // One file can match a token on several lines. Those rows collapse by path; the count is reported, never a failure.
    assert.ok(out.counts.duplicate_rows_collapsed > 0);
    assert.equal(out.counts.duplicate_paths_after_collapse, 0);
  });
});

describe('ground-truth content identity', () => {
  test('the pinned ground truth has no problems', () => {
    assert.deepEqual(groundTruthProblems(groundTruth), []);
  });
  test('swapping one expected file for another keeps every count and fails the content pin, in the scorer too', { skip }, () => {
    const gt = clone(groundTruth);
    const reg3 = gt.queries.find((q) => q.id === 'REAL-03');
    reg3.expected_implementations[reg3.expected_implementations.indexOf('app/models/broker_credential.rb')] = FILE;
    const problems = groundTruthProblems(gt);
    assert.ok(problems.some((p) => p.includes('content differs from the pinned derivation')), JSON.stringify(problems));
    assert.ok(!problems.some((p) => p.includes('pairs') || p.includes('unique') || p.includes('duplicate')), 'the counts still agree');
    const out = scoreRealRun({ matrix, groundTruth: gt, oracle, records: fullRecords(), runStatus, preflight: served });
    assert.equal(out.verdict, 'INCONCLUSIVE');
    assert.ok(out.failed_invariants.includes('ground_truth_identity'));
  });
});

describe('the runner refuses before any server start', () => {
  const marker = (name) => join(SCRATCH, `${name}.marker`);
  // The server command writes a marker when it starts. A refusal must leave no marker. A control run proves the marker works.
  const spec = (name) => ({
    command: process.execPath,
    args: ['-e', "require('fs').writeFileSync(process.env.MARK, 'spawned')"],
    cwd: HERE,
    env: { ...process.env, MARK: marker(name) },
  });
  const run = (name, extra) => {
    mkdirSync(SCRATCH, { recursive: true });
    rmSync(marker(name), { force: true });
    return runReal({ rawDir: join(SCRATCH, name), groundTruth, matrix, oracle, serverSpec: spec(name), bootWaitMs: 1500, callTimeoutMs: 1000, ...extra });
  };
  const passGate = () => [];
  const passLocal = () => true;

  test('a base SHA that is wrong in the matrix: identity_refused, no server start, zero calls', async () => {
    const m = clone(matrix);
    m.base_sha = '0'.repeat(40);
    const s = await run('identity', { matrix: m, gate: passGate, localChecks: passLocal });
    assert.equal(s.stop, 'identity_refused');
    assert.equal(s.calls_made, 0);
    assert.equal(existsSync(marker('identity')), false);
  });
  test('a wrong oracle base SHA: identity_refused, no server start', async () => {
    const o = clone(oracle);
    o.base_sha = '0'.repeat(40);
    const s = await run('oracle-identity', { oracle: o, gate: passGate, localChecks: passLocal });
    assert.equal(s.stop, 'identity_refused');
    assert.equal(existsSync(marker('oracle-identity')), false);
  });
  test('a gate with problems: gate_refused, no server start', async () => {
    const s = await run('gate', { gate: () => ['freeze record missing'], localChecks: passLocal });
    assert.equal(s.stop, 'gate_refused');
    assert.equal(s.calls_made, 0);
    assert.equal(existsSync(marker('gate')), false);
  });
  test('no gate supplied: the default refuses', async () => {
    const s = await run('no-gate', { localChecks: passLocal });
    assert.equal(s.stop, 'gate_refused');
    assert.equal(existsSync(marker('no-gate')), false);
  });
  test('local checks fail: preflight_failed, no server start', async () => {
    const s = await run('local', { gate: passGate, localChecks: () => false });
    assert.equal(s.stop, 'preflight_failed');
    assert.equal(existsSync(marker('local')), false);
  });
  test('control: with a passing gate and local checks the server command does start', async () => {
    const s = await run('control', { gate: passGate, localChecks: passLocal });
    assert.equal(existsSync(marker('control')), true);
    assert.notEqual(s.stop, 'gate_refused');
  });
});


describe('candidate-stage boundary: duplicates and out-of-scope, with constructed candidates', () => {
  const calls = (app, lib) => [
    { call: { token: 't', arguments: { path: 'app' } }, entries: app },
    { call: { token: 't', arguments: { path: 'lib' } }, entries: lib },
  ];
  const fresh = () => ({ scopeLeaks: 0, testLeaks: 0, phantoms: 0, outOfScope: 0, duplicateRows: 0 });
  const known = new Set(['app/a.rb', 'app/b.rb', 'lib/c.rb', 'app/notes.txt']);
  const failedOf = (inv) => Object.entries(inv).filter(([, ok]) => !ok).map(([k]) => k);

  test('repeated matching lines of one file collapse to one candidate; the repeats are counted as rows, not failures', () => {
    const tally = fresh();
    const list = candidateList('t', calls([{ path: 'app/a.rb', line: 1 }, { path: 'app/a.rb', line: 9 }, { path: 'app/b.rb', line: 2 }], []), known, tally);
    assert.deepEqual(list.map((h) => h.path), ['app/a.rb', 'app/b.rb']);
    assert.equal(tally.duplicateRows, 1);
    assert.deepEqual(candidateInvariants({ tally, queryLists: [list] }) , {
      no_scope_leak: true, no_test_path_returned: true, no_phantom_path: true,
      no_out_of_scope_candidates: true, no_duplicate_path_after_collapse: true,
    });
  });
  test('a duplicate path that survives collapse fails the invariant, and the verdict is INCONCLUSIVE', () => {
    const tally = fresh();
    const surviving = [{ path: 'app/a.rb' }, { path: 'app/a.rb' }];
    const inv = candidateInvariants({ tally, queryLists: [surviving] });
    assert.equal(inv.no_duplicate_path_after_collapse, false);
    assert.deepEqual(duplicatePathsAfterCollapse(surviving), ['app/a.rb']);
    assert.equal(verdictOf({ F: 31, I: 0, Qf: 5, Qp: 5, failedInvariants: failedOf(inv) }).verdict, 'INCONCLUSIVE');
  });
  test('a duplicate path in a selected top list fails the invariant too', () => {
    const tally = fresh();
    const inv = candidateInvariants({ tally, queryLists: [[{ path: 'app/a.rb' }], [{ path: 'app/b.rb' }, { path: 'app/b.rb' }]] });
    assert.deepEqual(failedOf(inv), ['no_duplicate_path_after_collapse']);
  });
  test('an out-of-scope row is excluded from the candidates and fails its guard, with the verdict INCONCLUSIVE', () => {
    // Constructed. The tool\'s rb filter and the root check mean no parsed reply can carry this row; the guard is tested directly.
    const tally = fresh();
    const list = candidateList('t', calls([{ path: 'app/notes.txt', line: 3 }, { path: 'app/a.rb', line: 1 }], []), known, tally);
    assert.deepEqual(list.map((h) => h.path), ['app/a.rb']);
    assert.equal(tally.outOfScope, 1);
    const inv = candidateInvariants({ tally, queryLists: [list] });
    assert.equal(inv.no_out_of_scope_candidates, false);
    assert.equal(verdictOf({ F: 31, I: 0, Qf: 5, Qp: 5, failedInvariants: failedOf(inv) }).verdict, 'INCONCLUSIVE');
  });
});
