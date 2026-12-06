// E-REAL end-to-end test with a fake server. Runs the plan through the test transport and scores the raw directory with the
// in-memory test authority. Test-side only: the fake answers from the base rows and contacts no upstream server. All output goes
// to a temporary directory that this suite creates and removes. Run: node --test test-real-e2e.mjs
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPlanWithTestTransport, scoreWithTestAuthority } from './real-test-seam.mjs';
import { loadRawDir } from './real-score-core.mjs';
import { scoreRawDir } from './run-score-real.mjs';
import { expectedPlan } from './real-plan.mjs';
import { MANIFEST_REL, REQUIRED_COVERED, S0_ROOT } from './real-gate.mjs';
import { authorisedRecord, getTestAuthority, groundTruth, prediction, skip } from './real-fixtures.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FAKE = join(HERE, 'fake-real-server.mjs');
const ROOT_PREFIX = join(tmpdir(), 'rfe-e-real-e2e-tests-');
const plan = expectedPlan(groundTruth);
const ABSENT = join(HERE, 'absent-freeze-e2e-tests.json');   // never created
const publicKey = () => getTestAuthority().publicKey;
let scratch;
let freezeLoad;
let stageCount = 0;

before(() => {
  scratch = mkdtempSync(ROOT_PREFIX);
  // The authorisation is an in-memory test value over the current artifacts. It is never written to disk.
  freezeLoad = { ok: true, freeze: authorisedRecord(S0_ROOT) };
});
after(() => {
  if (scratch && scratch.startsWith(ROOT_PREFIX) && existsSync(scratch)) rmSync(scratch, { recursive: true, force: true });
});

function stageRoot(name) {
  stageCount += 1;
  const root = join(scratch, `root-${stageCount}-${name}`);
  for (const rel of REQUIRED_COVERED) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    cpSync(join(S0_ROOT, rel), join(root, rel));
  }
  return root;
}

async function runFake(name, { mode = 'conforming', target = 0 } = {}) {
  const rawDir = join(scratch, name);
  mkdirSync(rawDir);
  const logPath = join(scratch, `${name}-fake-requests.jsonl`);
  const env = { ...process.env, FAKE_MODE: mode, FAKE_TARGET: String(target), FAKE_LOG: logPath };
  const status = await runPlanWithTestTransport({
    rawDir, groundTruth, serverSpec: { command: process.execPath, args: [FAKE], cwd: HERE, env }, bootWaitMs: 30000, callTimeoutMs: 60000,
  });
  const requests = existsSync(logPath)
    ? readFileSync(logPath, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
    : [];
  return { rawDir, status, requests };
}

// A fresh copy of a raw directory, so a tampered variant never touches the conforming run.
function copyOf(from, name) {
  const to = join(scratch, name);
  cpSync(from, to, { recursive: true });
  return to;
}
const recordFileAt = (dir, seq) => join(dir, readdirSync(dir).find((f) => f.startsWith(`${seq}-`)));
const scoreDir = (rawDir, { root = S0_ROOT, freeze = freezeLoad } = {}) => scoreWithTestAuthority({ rawDir, freezeLoad: freeze, publicKeyPem: publicKey(), root });

describe('scoring authority without any fake run', () => {
  test('an empty raw directory with no freeze is INCONCLUSIVE, untrusted, and NOT_AUTHORISED', () => {
    const rawDir = join(scratch, 'empty-no-freeze');
    mkdirSync(rawDir);
    const out = scoreRawDir({ rawDir, freezePath: ABSENT });
    assert.equal(out.verdict, 'INCONCLUSIVE');
    assert.equal(out.reason, 'authorization_required');
    assert.equal(out.trusted, false);
    assert.equal(out.status, 'NOT_AUTHORISED');
    assert.ok(out.boundary.problems.includes('freeze record missing: no approved freeze exists'));
  });
  test('the production scorer refuses a fully authorised freeze file, because the pinned key is null', () => {
    const rawDir = join(scratch, 'empty-authorised-file');
    mkdirSync(rawDir);
    const freezePath = join(scratch, 'authorised-freeze-e2e.json');
    writeFileSync(freezePath, `${JSON.stringify(authorisedRecord(S0_ROOT), null, 2)}\n`);
    const out = scoreRawDir({ rawDir, freezePath });
    assert.equal(out.trusted, false);
    assert.equal(out.verdict, 'INCONCLUSIVE');
    assert.ok(out.boundary.problems.some((p) => p.includes('no authorization key is pinned')), JSON.stringify(out.boundary.problems));
  });
  test('the test authority scorer refuses a record with no authorisation, without reading the raw records', () => {
    const rawDir = join(scratch, 'empty-unauthorised');
    mkdirSync(rawDir);
    const out = scoreWithTestAuthority({
      rawDir, freezeLoad: { ok: false, problems: ['freeze record missing: no approved freeze exists'] }, publicKeyPem: publicKey(), root: S0_ROOT,
    });
    assert.equal(out.verdict, 'INCONCLUSIVE');
    assert.equal(out.reason, 'authorization_required');
  });
});

describe('E-REAL end-to-end with a fake server: the conforming run', { skip }, () => {
  let conforming;
  before(async () => { conforming = await runFake('conforming'); });

  test('the transport makes the probe, then exactly the 78 planned calls, in order, with the planned arguments', () => {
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
  test('the raw directory holds 78 records in scorer format, with file names matching their content', () => {
    const list = loadRawDir(conforming.rawDir);
    assert.equal(list.records.length, 78);
    assert.equal(list.preflight.served, true);
    assert.deepEqual(list.fileNameMismatches, []);
  });
  test('the raw directory scores GO as a diagnostic, and is never trusted with a test key (the prediction is compared here only)', () => {
    const out = scoreDir(conforming.rawDir);
    assert.equal(out.trusted, false);
    assert.equal(out.verdict, 'INCONCLUSIVE');
    assert.equal(out.diagnostics.verdict, 'GO', JSON.stringify(out.failed_invariants));
    assert.deepEqual(out.boundary.problems, ['the verifying key is not the pinned authorization key; nothing scored here is trusted']);
    assert.equal(out.diagnostics.recall.numerator, prediction.summary.predicted_found_top30);
    assert.equal(out.diagnostics.recall.numerator, 25);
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
    test('a record whose content disagrees with its file name: INCONCLUSIVE, untrusted, with the boundary problem reported', () => {
      const dir = copyOf(conforming.rawDir, 'tamper-filename');
      const file = recordFileAt(dir, '012');
      const rec = JSON.parse(readFileSync(file, 'utf8'));
      writeFileSync(file, `${JSON.stringify({ ...rec, seq: '013' }, null, 2)}\n`);
      const out = scoreDir(dir);
      assert.equal(out.verdict, 'INCONCLUSIVE');
      assert.ok(out.boundary.problems.some((p) => p.startsWith('record file name disagrees')));
      assert.equal(out.trusted, false);
    });
    test('a manifest that does not hash to its pin is reported in the boundary, under a freeze over the altered files, and is untrusted', () => {
      const root = stageRoot('manifest');
      writeFileSync(join(root, MANIFEST_REL), 'not the approved manifest\n');
      const out = scoreDir(conforming.rawDir, { root, freeze: { ok: true, freeze: authorisedRecord(root) } });
      assert.equal(out.verdict, 'INCONCLUSIVE');
      assert.equal(out.trusted, false);
      assert.equal(out.reason, 'authorization_required');
      assert.equal(out.status, 'NOT_AUTHORISED');
      assert.ok(out.boundary.problems.includes('manifest does not hash to its pin'));
      assert.ok(out.boundary.problems.some((p) => p.includes('not the pinned authorization key')));
    });
  });
});

describe('E-REAL end-to-end with a fake server: failure modes of the server', { skip }, () => {
  test('a wrong response identity at call 10: the run completes; INCONCLUSIVE (replies_in_registered_format)', async () => {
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
