// E-REAL execution gate tests. Run: node --test test-real-gate.mjs
// The gate must refuse a live run and a scoring without an approved freeze; a stale, altered or deleted artifact; an approval
// not bound to the covered hashes; an incomplete approval or coverage; and a ground truth or oracle that does not regenerate.
// These tests make no upstream call. The live CLI is exercised only in the refusal cases.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  buildFreezeRecord, freezeProblems, checkFreezeGate, groundTruthRegenerationProblems, oracleRegenerationProblems,
  REQUIRED_COVERED, S0_ROOT, FREEZE_PATH, MANIFEST_REL,
} from './real-gate.mjs';
import { CHECKOUT, BASE, haveCheckout } from './real-fixtures.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRATCH = resolve(HERE, '../../captures/raw/006-real-gate-tests');
const APPROVAL = { approved_by: 'TEST FIXTURE', approval_reference: 'fixture: not an approval' };
const FREEZE_PRESENT = existsSync(FREEZE_PATH);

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
const approved = (root, paths = REQUIRED_COVERED) => buildFreezeRecord({ root, paths, status: 'APPROVED', approval: APPROVAL });

describe('the freeze check', () => {
  const root = stage('base');

  test('an approved freeze, bound to the covered hashes, over unchanged artifacts passes', () => {
    assert.deepEqual(freezeProblems({ freeze: approved(root), root }), []);
  });
  test('a candidate is refused: its status is not APPROVED', () => {
    const f = buildFreezeRecord({ root, paths: REQUIRED_COVERED, status: 'CANDIDATE_NOT_APPROVED' });
    assert.ok(freezeProblems({ freeze: f, root }).some((p) => p.includes('not APPROVED')));
  });
  test('an approval bound to a different digest is refused', () => {
    const f = approved(root);
    f.approval.covered_digest = '0'.repeat(64);
    assert.ok(freezeProblems({ freeze: f, root }).some((p) => p.includes('not bound')));
  });
  test('an approval without an approver or a reference is refused', () => {
    const f = approved(root);
    f.approval.approved_by = '';
    assert.ok(freezeProblems({ freeze: f, root }).some((p) => p.includes('incomplete')));
  });
  test('an edited covered_digest is refused', () => {
    const f = approved(root);
    f.covered_digest = '0'.repeat(64);
    assert.ok(freezeProblems({ freeze: f, root }).some((p) => p.includes('does not match its covered hashes')));
  });
  test('a covered artifact changed after approval is refused', () => {
    const f = approved(root);
    const altered = stage('altered');
    appendFileSync(join(altered, 'experiments/006-real/score-real.mjs'), '\n// a changed byte\n');
    assert.ok(freezeProblems({ freeze: f, root: altered }).includes('artifact changed since the freeze: experiments/006-real/score-real.mjs'));
  });
  test('a covered artifact deleted after approval is refused', () => {
    const f = approved(root);
    const gone = stage('deleted');
    rmSync(join(gone, 'experiments/006-real/run-real.mjs'));
    assert.ok(freezeProblems({ freeze: f, root: gone }).includes('covered artifact missing: experiments/006-real/run-real.mjs'));
  });
  test('a freeze that omits a required artifact is refused', () => {
    const paths = REQUIRED_COVERED.filter((p) => !p.endsWith('real-gate.mjs'));
    const f = approved(root, paths);
    assert.ok(freezeProblems({ freeze: f, root }).includes('freeze does not cover experiments/006-real/real-gate.mjs'));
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
  test('this repository has no approved freeze, so the live gate refuses',
    { skip: FREEZE_PRESENT ? 'freeze-real.json exists; the live gate is evaluated by the CLI, not here' : false }, () => {
      assert.ok(checkFreezeGate().some((p) => p.includes('freeze record missing')));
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

describe('the CLIs refuse without an approved freeze', () => {
  test('--run is required: exit 3 and nothing is created', () => {
    const dir = join(SCRATCH, 'cli-no-run');
    rmSync(dir, { recursive: true, force: true });
    const r = spawnSync(process.execPath, [join(HERE, 'run-real.mjs'), '--raw', dir], { encoding: 'utf8' });
    assert.equal(r.status, 3);
    assert.equal(existsSync(dir), false);
  });
  test('--run without an approved freeze: exit 4, gate_refused, no local checks, no server start, zero calls',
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
  test('scoring a raw directory without an approved freeze gives INCONCLUSIVE with a boundary problem',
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
