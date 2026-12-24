// Artefact and signature integrity, the lazy test key, and the signer's chain checks. Run: node --test test-real-integrity.mjs
// Temporary directories and in-memory keys only. No live entry point is invoked, no server starts, and no network is used.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { approvalProblem, signApproval } from './real-approval.mjs';
import { artifactPinProblems, buildFreezeRecord, MANIFEST_REL, REQUIRED_COVERED, S0_ROOT } from './real-gate.mjs';
import { canonicalSha256 } from './real-canon.mjs';
import { ORACLE_CANONICAL_SHA256 } from './real-pins.mjs';
import { planSignedTransition } from './sign-approval-real.mjs';
import { getTestAuthority } from './real-fixtures.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT_PREFIX = join(tmpdir(), 'rfe-e-real-integrity-tests-');
const DIGEST = 'a'.repeat(64);
const RUN = 'RUN-INTEGRITY-01';
const ORACLE = 'experiments/006-real/real-oracle-base.json';
const TRUTH = 'experiments/006-real/real-ground-truth.json';
let root;

before(() => {
  root = mkdtempSync(ROOT_PREFIX);
});
after(() => {
  if (root && root.startsWith(ROOT_PREFIX) && existsSync(root)) rmSync(root, { recursive: true, force: true });
});

describe('oracle raw bytes: a byte change with canonical identity unchanged is refused by the file pin', () => {
  // The three pinned artefacts are copied into a temporary root at their covered paths. Nothing in the repository changes.
  const stageOracle = (name, transform) => {
    const dir = join(root, name);
    for (const rel of [MANIFEST_REL, TRUTH, ORACLE]) {
      mkdirSync(join(dir, dirname(rel)), { recursive: true });
      copyFileSync(join(S0_ROOT, rel), join(dir, rel));
    }
    if (transform) writeFileSync(join(dir, ORACLE), transform(readFileSync(join(dir, ORACLE), 'utf8')));
    return dir;
  };

  test('the unaltered artefacts satisfy every pin', () => {
    assert.deepEqual(artifactPinProblems({ root: stageOracle('oracle-clean') }), []);
  });
  test('whitespace inside the oracle changes its bytes but not its canonical content: only the file pin refuses', () => {
    const altered = stageOracle('oracle-whitespace', (text) => text.replace('{', '{\n   '));
    const bytes = readFileSync(join(altered, ORACLE), 'utf8');
    assert.equal(canonicalSha256(JSON.parse(bytes)), ORACLE_CANONICAL_SHA256, 'the canonical identity is unchanged');
    const problems = artifactPinProblems({ root: altered });
    assert.ok(problems.includes('oracle file does not hash to its pin'), JSON.stringify(problems));
    assert.equal(problems.some((problem) => problem.includes('oracle content differs')), false);
  });
  test('a change to the oracle content breaks the canonical pin as well as the file pin', () => {
    const altered = stageOracle('oracle-content', (text) => text.replace(/"base_sha": "[0-9a-f]{40}"/, '"base_sha": "' + '0'.repeat(40) + '"'));
    const problems = artifactPinProblems({ root: altered });
    assert.ok(problems.includes('oracle file does not hash to its pin'), JSON.stringify(problems));
    assert.ok(problems.includes('oracle content differs from the pinned derivation'), JSON.stringify(problems));
  });
});

describe('malformed signature byte strings are problems, never exceptions and never valid', () => {
  const { privateKey, publicKey } = getTestAuthority();
  const valid = signApproval({
    privateKeyPem: privateKey, stage: 'APPROVED_FOR_FREEZE', covered_digest: DIGEST, approved_by: 'test fixture', approval_reference: 'integrity',
  });
  const withSignature = (signature) => ({ ...valid, signature });

  test('the untouched signature verifies, so the variants below are the only change', () => {
    assert.equal(approvalProblem(valid, publicKey), null);
  });
  test('empty, blank, non-string and missing signatures are "not signed"', () => {
    for (const signature of ['', '   ', 42, null, undefined]) {
      assert.match(approvalProblem(withSignature(signature), publicKey), /not signed|incomplete or malformed/, String(signature));
    }
  });
  test('syntactically odd base64, wrong-length and oversized strings are problems and do not throw', () => {
    for (const signature of ['AAAA', '!!!', 'x'.repeat(100000), Buffer.alloc(10).toString('base64'), Buffer.alloc(64, 0xff).toString('base64')]) {
      let problem;
      assert.doesNotThrow(() => { problem = approvalProblem(withSignature(signature), publicKey); });
      assert.equal(typeof problem, 'string', `no problem reported for a ${signature.length}-character signature`);
    }
  });
  test('a real signature with one flipped bit does not verify', () => {
    const bytes = Buffer.from(valid.signature, 'base64');
    bytes[0] ^= 0x01;
    assert.match(approvalProblem(withSignature(bytes.toString('base64')), publicKey), /does not verify/);
  });
});

describe('the test key is generated on first use, never at import', () => {
  test('importing the fixtures generates no key; the first use generates exactly one, and later uses reuse it', () => {
    const child = join(root, 'lazy-key-child.mjs');
    writeFileSync(child, [
      "import crypto from 'node:crypto';",
      "import { syncBuiltinESMExports } from 'node:module';",
      'let calls = 0;',
      'const original = crypto.generateKeyPairSync;',
      'crypto.generateKeyPairSync = (...args) => { calls += 1; return original(...args); };',
      'syncBuiltinESMExports();',
      'const fixtures = await import(process.env.FIXTURES_URL);',
      'const atImport = calls;',
      'fixtures.getTestAuthority();',
      'fixtures.getTestAuthority();',
      'process.stdout.write(JSON.stringify({ atImport, afterUse: calls }));',
    ].join('\n'));
    const run = spawnSync(process.execPath, [child], {
      env: { ...process.env, FIXTURES_URL: pathToFileURL(join(HERE, 'real-fixtures.mjs')).href }, encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(JSON.parse(run.stdout), { atImport: 0, afterUse: 1 });
  });
});

describe('the signer verifies the exact chain before it signs', () => {
  const { privateKey, publicKey } = getTestAuthority();
  const sign = (freeze, stage, extra = {}) => planSignedTransition({
    freeze, stage, privateKeyPem: privateKey, approved_by: 'TEST AUTHORITY', approval_reference: 'integrity test', root: S0_ROOT, publicKeyPem: publicKey, ...extra,
  });
  let candidate;
  let oneApproval;
  before(() => {
    candidate = buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED });
    oneApproval = sign(candidate, 'APPROVED_FOR_FREEZE');
  });

  test('a null verifying key refuses even an empty chain, so nothing is signed', () => {
    assert.throws(() => sign(candidate, 'APPROVED_FOR_FREEZE', { publicKeyPem: null }), /no verifying key/);
  });
  test('an earlier approval whose approver was altered refuses the next transition, and nothing is returned', () => {
    const tampered = { ...oneApproval, approvals: [{ ...oneApproval.approvals[0], approved_by: 'mallory' }] };
    const before = JSON.stringify(tampered);
    assert.throws(() => sign(tampered, 'FROZEN'), /chain:/);
    assert.equal(JSON.stringify(tampered), before, 'the record is not modified');
  });
  test('a declared status ahead of the verified chain is refused', () => {
    assert.throws(() => sign({ ...oneApproval, status: 'FROZEN' }, 'FROZEN'), /declared status/);
  });
  test('an approval with an unknown stage name in the chain is refused', () => {
    const extra = { ...oneApproval, approvals: [...oneApproval.approvals, { ...oneApproval.approvals[0], stage: 'SOMETHING_ELSE' }] };
    assert.throws(() => sign(extra, 'FROZEN'), /chain:/);
  });
  test('a run identifier on a non-execution stage is refused', () => {
    assert.throws(() => sign(candidate, 'APPROVED_FOR_FREEZE', { runId: RUN }), /only the execution stage takes a run identifier/);
  });
  test('a stage that is not the next permitted transition is refused', () => {
    assert.throws(() => sign(candidate, 'FROZEN'), /the next permitted transition is APPROVED_FOR_FREEZE/);
  });
  test('an exact, verified chain extends by exactly one signed approval', () => {
    const next = sign(oneApproval, 'FROZEN');
    assert.equal(next.approvals.length, 2);
    assert.equal(next.status, 'FROZEN');
  });
});
