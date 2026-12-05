// E-REAL execution gate tests. Run: node --test test-real-gate.mjs
// The gate must refuse a live run without AUTHORIZED_FOR_EXECUTION, a scoring without FROZEN, and any stale, altered or deleted
// artifact, any approval that does not verify or is not bound, any skipped or broken chain, and any ground truth or oracle that
// does not regenerate. The signing key is generated in memory for these tests; nothing is authorised.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import {
  buildFreezeRecord, freezeProblems, checkFreezeGate, groundTruthRegenerationProblems, oracleRegenerationProblems,
  REQUIRED_COVERED, S0_ROOT, FREEZE_PATH, MANIFEST_REL,
} from './real-gate.mjs';
import { signTransition } from './sign-approval-real.mjs';
import { runReal } from './run-real.mjs';
import { groundTruth, matrix, oracle, CHECKOUT, BASE, haveCheckout, TEST_AUTHORITY, authorisedRecord } from './real-fixtures.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRATCH = resolve(HERE, '../../captures/raw/006-real-gate-tests');
const FREEZE_PRESENT = existsSync(FREEZE_PATH);
const OTHER = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const KEY = TEST_AUTHORITY.publicKey;

// A copy of every required artifact at the same relative paths, so a test can alter one without touching the repository.
function stage(name) {
  const root = join(SCRATCH, name);
  rmSync(root, { recursive: true, force: true });
  for (const rel of REQUIRED_COVERED) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    cpSync(join(S0_ROOT, rel), join(root, rel));
  }
  return root;
}

describe('the freeze check, by state', () => {
  const root = stage('base');

  test('a fully authorised record over unchanged artifacts passes for execution with the test key', () => {
    assert.deepEqual(freezeProblems({ freeze: authorisedRecord(root), root, publicKeyPem: KEY }), []);
  });
  test('a candidate is refused for execution: its state is CANDIDATE_NOT_APPROVED', () => {
    const f = buildFreezeRecord({ root, paths: REQUIRED_COVERED });
    assert.ok(freezeProblems({ freeze: f, root, publicKeyPem: KEY }).includes('freeze is CANDIDATE_NOT_APPROVED; AUTHORIZED_FOR_EXECUTION is required'));
  });
  test('a fully authorised record is refused by the default gate while no key is pinned', () => {
    assert.ok(freezeProblems({ freeze: authorisedRecord(root), root }).some((p) => p.includes('no authorization key is pinned')));
  });
  test('an approval checked against another key is refused', () => {
    assert.ok(freezeProblems({ freeze: authorisedRecord(root), root, publicKeyPem: OTHER.publicKey }).some((p) => p.includes('does not verify')));
  });
  test('an approval whose signature has been edited is refused', () => {
    const f = authorisedRecord(root);
    f.approvals[1].approved_by = 'someone else';
    assert.ok(freezeProblems({ freeze: f, root, publicKeyPem: KEY }).some((p) => p.includes('does not verify')));
  });
  test('an edited covered_digest is refused', () => {
    const f = authorisedRecord(root);
    f.covered_digest = '0'.repeat(64);
    assert.ok(freezeProblems({ freeze: f, root, publicKeyPem: KEY }).some((p) => p.includes('does not match its covered hashes')));
  });
  test('a covered artifact changed after authorisation is refused', () => {
    const f = authorisedRecord(root);
    const altered = stage('altered');
    appendFileSync(join(altered, 'experiments/006-real/score-real.mjs'), '\n// a changed byte\n');
    assert.ok(freezeProblems({ freeze: f, root: altered, publicKeyPem: KEY }).includes('artifact changed since the freeze: experiments/006-real/score-real.mjs'));
  });
  test('a covered artifact deleted after authorisation is refused', () => {
    const f = authorisedRecord(root);
    const gone = stage('deleted');
    rmSync(join(gone, 'experiments/006-real/run-real.mjs'));
    assert.ok(freezeProblems({ freeze: f, root: gone, publicKeyPem: KEY }).includes('covered artifact missing: experiments/006-real/run-real.mjs'));
  });
  test('a record that omits a required artifact is refused', () => {
    const paths = REQUIRED_COVERED.filter((p) => !p.endsWith('real-gate.mjs'));
    assert.ok(freezeProblems({ freeze: authorisedRecord(root, paths), root, publicKeyPem: KEY }).includes('freeze does not cover experiments/006-real/real-gate.mjs'));
  });
  test('a missing freeze record refuses the gate', () => {
    assert.deepEqual(checkFreezeGate({ freezePath: join(SCRATCH, 'absent-freeze.json'), root }), ['freeze record missing: no approved freeze exists']);
  });
  test('an unreadable freeze record refuses the gate', () => {
    const p = join(SCRATCH, 'unreadable-freeze.json');
    mkdirSync(SCRATCH, { recursive: true });
    writeFileSync(p, 'not json');
    assert.deepEqual(checkFreezeGate({ freezePath: p, root }), ['freeze record is not valid JSON']);
  });
  test('this repository has no freeze record, so the live gate refuses',
    { skip: FREEZE_PRESENT ? 'freeze-real.json exists; the live gate is evaluated by the CLI, not here' : false }, () => {
      assert.ok(checkFreezeGate().some((p) => p.includes('freeze record missing')));
    });
});

describe('the signing tool moves one state at a time', () => {
  const root = stage('signing');
  const candidate = () => buildFreezeRecord({ root, paths: REQUIRED_COVERED });
  const args = { privateKeyPem: TEST_AUTHORITY.privateKey, approved_by: 'TEST AUTHORITY', approval_reference: 'test fixture, not an approval' };

  test('signing the next stage is accepted; skipping a stage is refused', () => {
    const one = signTransition({ freeze: candidate(), stage: 'APPROVED_FOR_FREEZE', root, ...args });
    assert.equal(one.status, 'APPROVED_FOR_FREEZE');
    assert.throws(() => signTransition({ freeze: candidate(), stage: 'FROZEN', root, ...args }), /cannot move/);
  });
  test('signing refuses when the coverage no longer matches the files on disk', () => {
    const f = candidate();
    const altered = stage('signing-altered');
    appendFileSync(join(altered, 'experiments/006-real/real-plan.mjs'), '\n// changed\n');
    assert.throws(() => signTransition({ freeze: f, stage: 'APPROVED_FOR_FREEZE', root: altered, ...args }), /coverage: .*changed since the freeze/);
  });
});

describe('regeneration of the ground truth and the oracle', () => {
  test('the committed ground truth regenerates byte for byte from the manifest', () => {
    assert.deepEqual(groundTruthRegenerationProblems(), []);
  });
  test('an altered manifest is refused: the manifest pin and the regeneration both fail', () => {
    const root = stage('manifest-altered');
    const manifest = join(root, MANIFEST_REL);
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('      - app/services/brokers/registry.rb', '      - app/services/brokers/registry_v2.rb'));
    const problems = groundTruthRegenerationProblems({ root });
    assert.ok(problems.includes('manifest does not hash to its pin'));
    assert.ok(problems.some((p) => p.includes('does not regenerate byte for byte')));
  });
  test('the oracle regenerates byte for byte from the base checkout',
    { skip: haveCheckout ? false : `base checkout not found at ${CHECKOUT}` }, () => {
      assert.deepEqual(oracleRegenerationProblems({ checkout: CHECKOUT, base: BASE, workDir: join(SCRATCH, 'oracle') }), []);
    });
});

describe('the CLIs refuse without an authorised freeze', () => {
  test('--run is required: exit 3 and nothing is created', () => {
    const dir = join(SCRATCH, 'cli-no-run');
    rmSync(dir, { recursive: true, force: true });
    const r = spawnSync(process.execPath, [join(HERE, 'run-real.mjs'), '--raw', dir], { encoding: 'utf8' });
    assert.equal(r.status, 3);
    assert.equal(existsSync(dir), false);
  });
  test('--run without an authorised freeze: exit 4, gate_refused, no local checks, no server start, zero calls',
    { skip: FREEZE_PRESENT ? 'freeze-real.json exists; this test would start a live run, so it is not run' : false }, () => {
      const dir = join(SCRATCH, 'cli-run-no-freeze');
      rmSync(dir, { recursive: true, force: true });
      const r = spawnSync(process.execPath, [join(HERE, 'run-real.mjs'), '--run', '--raw', dir], { encoding: 'utf8', timeout: 300000 });
      assert.equal(r.status, 4, r.stderr);
      const status = JSON.parse(readFileSync(join(dir, 'run-status.json'), 'utf8'));
      assert.equal(status.stop, 'gate_refused');
      assert.equal(status.calls_made, 0);
      assert.equal(existsSync(join(dir, 'local-checks.json')), false);
      assert.equal(existsSync(join(dir, 'server-stderr.log')), false);
    });
  test('scoring a raw directory without a frozen record gives INCONCLUSIVE with a boundary problem',
    { skip: FREEZE_PRESENT ? 'freeze-real.json exists; not evaluated here' : false }, () => {
      const raw = resolve(HERE, '../../captures/raw/006-real-e2e/conforming');
      if (!existsSync(join(raw, 'run-status.json'))) return;
      const out = join(SCRATCH, 'evidence-no-freeze.json');
      mkdirSync(SCRATCH, { recursive: true });
      spawnSync(process.execPath, [join(HERE, 'run-score-real.mjs'), '--raw', raw, '--out', out], { encoding: 'utf8' });
      const e = JSON.parse(readFileSync(out, 'utf8'));
      assert.equal(e.verdict, 'INCONCLUSIVE');
      assert.equal(e.reason, 'boundary_check_failed');
      assert.ok(e.boundary.problems.some((p) => p.includes('freeze record missing')));
    });
});

describe('the runner, with the real gate function, refuses every unauthorised freeze', () => {
  const RUN_DIR = join(SCRATCH, 'gate-runner');
  const marker = (name) => join(RUN_DIR, `${name}.marker`);
  // The server command writes a marker when it starts. A refusal must leave no marker; the control proves the marker works.
  const spec = (name) => ({
    command: process.execPath,
    args: ['-e', "require('fs').writeFileSync(process.env.MARK, 'spawned')"],
    cwd: HERE,
    env: { ...process.env, MARK: marker(name) },
  });
  const writeFreeze = (name, record) => {
    mkdirSync(RUN_DIR, { recursive: true });
    const p = join(RUN_DIR, `${name}-freeze.json`);
    writeFileSync(p, `${JSON.stringify(record, null, 2)}\n`);
    return p;
  };
  const runWith = (name, freezePath, root) => {
    mkdirSync(RUN_DIR, { recursive: true });
    rmSync(marker(name), { force: true });
    return runReal({
      rawDir: join(RUN_DIR, name), groundTruth, matrix, oracle,
      gate: () => checkFreezeGate({ freezePath, root, publicKeyPem: KEY }),
      localChecks: () => true, serverSpec: spec(name), bootWaitMs: 1500, callTimeoutMs: 1000,
    });
  };

  test('a missing freeze record: gate_refused, no server start', async () => {
    const s = await runWith('missing', join(RUN_DIR, 'absent-freeze.json'), S0_ROOT);
    assert.equal(s.stop, 'gate_refused');
    assert.equal(s.calls_made, 0);
    assert.equal(existsSync(marker('missing')), false);
  });
  test('an unapproved candidate: gate_refused, no server start', async () => {
    const root = stage('runner-candidate');
    const freeze = writeFreeze('candidate', buildFreezeRecord({ root, paths: REQUIRED_COVERED }));
    const s = await runWith('candidate', freeze, root);
    assert.equal(s.stop, 'gate_refused');
    assert.match(s.stop_detail, /CANDIDATE_NOT_APPROVED/);
    assert.equal(existsSync(marker('candidate')), false);
  });
  test('an authorised freeze with an artifact altered afterwards: gate_refused, no server start', async () => {
    const root = stage('runner-altered');
    const freeze = writeFreeze('altered', authorisedRecord(root));
    appendFileSync(join(root, 'experiments/006-real/run-real.mjs'), '\n// altered after authorisation\n');
    const s = await runWith('altered', freeze, root);
    assert.equal(s.stop, 'gate_refused');
    assert.match(s.stop_detail, /changed since the freeze: experiments\/006-real\/run-real\.mjs/);
    assert.equal(existsSync(marker('altered')), false);
  });
  test('an authorised freeze signed by another key: gate_refused, no server start', async () => {
    const root = stage('runner-wrong-key');
    const freeze = writeFreeze('wrong-key', authorisedRecord(root));
    const s = await runReal({
      rawDir: join(RUN_DIR, 'wrong-key'), groundTruth, matrix, oracle,
      gate: () => checkFreezeGate({ freezePath: freeze, root, publicKeyPem: OTHER.publicKey }),
      localChecks: () => true, serverSpec: spec('wrong-key'), bootWaitMs: 1500, callTimeoutMs: 1000,
    });
    assert.equal(s.stop, 'gate_refused');
    assert.equal(existsSync(marker('wrong-key')), false);
  });
  test('control: an authorised, bound freeze over unchanged artifacts passes the gate and the server command starts', async () => {
    const root = stage('runner-valid');
    const freeze = writeFreeze('valid', authorisedRecord(root));
    const s = await runWith('valid', freeze, root);
    assert.notEqual(s.stop, 'gate_refused');
    assert.equal(existsSync(marker('valid')), true);
  });
});
