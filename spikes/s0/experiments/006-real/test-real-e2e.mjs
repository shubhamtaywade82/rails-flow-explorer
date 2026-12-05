// E-REAL end-to-end test with a fake server. Runs the real runner and the raw-directory scorer on the 78-call plan.
// Test-side only: the fake answers from the base oracle's rows and contacts no upstream server. Raw output stays in the
// git-ignored captures directory. Run: node --test test-real-e2e.mjs
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runReal } from './run-real.mjs';
import { scoreRawDir, loadRawDir } from './run-score-real.mjs';
import { expectedPlan } from './real-plan.mjs';
import { buildFreezeRecord, checkFreezeGate, REQUIRED_COVERED, S0_ROOT } from './real-gate.mjs';
import { matrix, groundTruth, oracle, prediction, skip } from './real-fixtures.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../captures/raw/006-real-e2e');
const FAKE = join(HERE, 'fake-real-server.mjs');
const plan = expectedPlan(groundTruth);

// The gate under test is the real freeze check, pointed at a fixture record written from the current artifacts. The fixture
// is labelled as such, lives in the git-ignored captures directory, and is not the real freeze path.
const FIXTURE_FREEZE = join(ROOT, 'fixture-freeze.json');
const fixtureGate = () => checkFreezeGate({ freezePath: FIXTURE_FREEZE, root: S0_ROOT });
function writeFixtureFreeze() {
  mkdirSync(ROOT, { recursive: true });
  const approval = { approved_by: 'TEST FIXTURE', approval_reference: 'fixture: not an approval' };
  writeFileSync(FIXTURE_FREEZE, `${JSON.stringify(buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED, status: 'APPROVED', approval }), null, 2)}\n`);
}

async function runFake(name, { mode = 'conforming', target = 0 } = {}) {
  writeFixtureFreeze();
  const rawDir = join(ROOT, name);
  rmSync(rawDir, { recursive: true, force: true });
  const logPath = join(rawDir, 'fake-requests.jsonl');
  const env = { ...process.env, FAKE_MODE: mode, FAKE_TARGET: String(target), FAKE_LOG: logPath };
  const status = await runReal({
    rawDir, groundTruth, matrix, oracle, gate: fixtureGate, localChecks: () => true, bootWaitMs: 30000, callTimeoutMs: 60000,
    serverSpec: { command: process.execPath, args: [FAKE], cwd: HERE, env },
  });
  const requests = existsSync(logPath) ? readFileSync(logPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { rawDir, status, requests };
}

// A fresh copy of a raw directory, so a tampered variant never touches the conforming run.
function copyOf(from, name) {
  const to = join(ROOT, name);
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
  return to;
}
const recordFileAt = (dir, seq) => join(dir, readdirSync(dir).find((f) => f.startsWith(`${seq}-`)));
const scoreDir = (dir, extra = {}) => scoreRawDir({ rawDir: dir, matrix, groundTruth, oracle, ...extra });

describe('E-REAL end-to-end with a fake server: the conforming run', { skip }, () => {
  let conforming;
  before(async () => { conforming = await runFake('conforming'); });

  test('the runner makes the probe, then exactly the 78 planned calls, in order, with the planned arguments', () => {
    assert.equal(conforming.requests[0].name, 'rails_runtime_info');
    const searches = conforming.requests.slice(1);
    assert.equal(searches.length, 78);
    searches.forEach((req, i) => {
      assert.equal(req.name, 'rails_search_code');
      assert.deepEqual(req.arguments, plan[i].arguments, `planned call ${i + 1}`);
    });
  });
  test('the run status is complete with no stop, and the probe allowed the search calls', () => {
    assert.equal(conforming.status.calls_made, 78);
    assert.equal(conforming.status.stop, null);
    assert.equal(conforming.status.preflight.searchCallsAllowed, true);
  });
  test('the raw directory holds 78 records in scorer format, with the probe recorded separately and file names matching', () => {
    const list = loadRawDir(conforming.rawDir);
    assert.equal(list.records.length, 78);
    assert.equal(list.preflight.served, true);
    assert.deepEqual(list.fileNameMismatches, []);
  });
  test('the raw directory scores GO with the predicted 25 of 31 found pairs (the prediction is compared in this test only)', () => {
    const out = scoreDir(conforming.rawDir);
    assert.equal(out.verdict, 'GO', JSON.stringify(out.failed_invariants));
    assert.equal(out.recall.numerator, prediction.summary.predicted_found_top30);
    assert.equal(out.recall.numerator, 25);
    assert.equal(out.boundary.manifest_matches_pin, true);
  });
  test('the evidence holds no response text', () => {
    assert.ok(!JSON.stringify(scoreDir(conforming.rawDir)).includes('# Search:'));
  });

  describe('tampered raw directories fail closed', () => {
    test('a missing request: INCONCLUSIVE (record_consistency)', () => {
      const dir = copyOf(conforming.rawDir, 'tamper-missing');
      rmSync(recordFileAt(dir, '040'));
      const out = scoreDir(dir);
      assert.equal(out.verdict, 'INCONCLUSIVE');
      assert.ok(out.failed_invariants.includes('record_consistency'));
    });
    test('a duplicated request: INCONCLUSIVE (record_consistency)', () => {
      const dir = copyOf(conforming.rawDir, 'tamper-duplicate');
      const rec = JSON.parse(readFileSync(recordFileAt(dir, '040'), 'utf8'));
      writeFileSync(join(dir, `079-${rec.name}.json`), `${JSON.stringify({ ...rec, seq: '079' })}\n`);
      const out = scoreDir(dir);
      assert.equal(out.verdict, 'INCONCLUSIVE');
      assert.ok(out.failed_invariants.includes('record_consistency'));
    });
    test('a changed argument: INCONCLUSIVE (record_consistency)', () => {
      const dir = copyOf(conforming.rawDir, 'tamper-argument');
      const file = recordFileAt(dir, '012');
      const rec = JSON.parse(readFileSync(file, 'utf8'));
      rec.arguments.limit = 100;
      writeFileSync(file, `${JSON.stringify(rec, null, 2)}\n`);
      const out = scoreDir(dir);
      assert.equal(out.verdict, 'INCONCLUSIVE');
      assert.ok(out.failed_invariants.includes('record_consistency'));
    });
    test('a record whose content disagrees with its file name: INCONCLUSIVE (boundary_check_failed)', () => {
      const dir = copyOf(conforming.rawDir, 'tamper-filename');
      const file = recordFileAt(dir, '012');
      const rec = JSON.parse(readFileSync(file, 'utf8'));
      writeFileSync(file, `${JSON.stringify({ ...rec, seq: '013' }, null, 2)}\n`);
      const out = scoreDir(dir);
      assert.equal(out.verdict, 'INCONCLUSIVE');
      assert.equal(out.reason, 'boundary_check_failed');
    });
    test('a manifest that does not hash to its pin: INCONCLUSIVE (boundary_check_failed)', () => {
      const manifest = join(ROOT, 'tamper-manifest.yml');
      writeFileSync(manifest, 'not the approved manifest\n');
      const out = scoreDir(conforming.rawDir, { manifestPath: manifest });
      assert.equal(out.verdict, 'INCONCLUSIVE');
      assert.equal(out.reason, 'boundary_check_failed');
      assert.equal(out.boundary.manifest_matches_pin, false);
    });
  });
});

describe('E-REAL end-to-end with a fake server: failure modes of the server', { skip }, () => {
  test('a wrong response identity at call 10: the run completes, the scorer is INCONCLUSIVE (replies_in_registered_format)', async () => {
    const r = await runFake('wrong-identity', { mode: 'wrong_identity', target: 10 });
    assert.equal(r.status.stop, null);
    assert.equal(r.status.calls_made, 78);
    const out = scoreDir(r.rawDir);
    assert.equal(out.verdict, 'INCONCLUSIVE');
    assert.ok(out.failed_invariants.includes('replies_in_registered_format'));
  });
  test('an ordinary reply with isError true at call 10: INCONCLUSIVE (replies_in_registered_format)', async () => {
    const r = await runFake('error-flag', { mode: 'error_flag', target: 10 });
    assert.equal(r.status.calls_made, 78);
    assert.ok(scoreDir(r.rawDir).failed_invariants.includes('replies_in_registered_format'));
  });
  test('a transport error at call 20: the run stops with 20 records; INCONCLUSIVE (run_completed_without_stop)', async () => {
    const r = await runFake('transport', { mode: 'transport', target: 20 });
    assert.equal(r.status.stop, 'transport_error');
    assert.equal(r.status.calls_made, 20);
    assert.equal(r.status.stop_arm, plan[19].name);
    const out = scoreDir(r.rawDir);
    assert.equal(out.verdict, 'INCONCLUSIVE');
    assert.ok(out.failed_invariants.includes('run_completed_without_stop'));
    assert.ok(out.failed_invariants.includes('no_transport_failure'));
  });
  test('a static tier probe: no search call is made; INCONCLUSIVE (preflight_served)', async () => {
    const r = await runFake('static-probe', { mode: 'static_probe' });
    assert.equal(r.status.stop, 'static_tier_detected');
    assert.equal(r.status.calls_made, 0);
    assert.equal(r.requests.filter((q) => q.name === 'rails_search_code').length, 0);
    const out = scoreDir(r.rawDir);
    assert.equal(out.verdict, 'INCONCLUSIVE');
    assert.ok(out.failed_invariants.includes('preflight_served'));
  });
  test('a static banner at boot: the run stops before initialize, with no tool call at all', async () => {
    const r = await runFake('static-boot', { mode: 'static_boot' });
    assert.equal(r.status.stop, 'preflight_failed');
    assert.equal(r.status.stop_detail, 'static_tier_at_boot');
    assert.equal(r.requests.length, 0);
  });
});
