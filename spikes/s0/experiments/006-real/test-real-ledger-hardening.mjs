// Round F.4: hostile and malformed direct input to consumeAuthorization. Run: node --test test-real-ledger-hardening.mjs
// Every ledger directory is created under the OS temporary directory and removed by the suite. Keys are in memory. No server
// starts, no network is used, and nothing is written under the repository.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { approveFreeze } from './real-approval.mjs';
import { authorizationDigest, consumeAuthorization, isConsumedToken, readLedger } from './real-ledger.mjs';
import { buildFreezeRecord, REQUIRED_COVERED, S0_ROOT } from './real-gate.mjs';
import { acquireLock, defaultIo, releaseLock } from './real-ledger-lock.mjs';
import { getTestAuthority } from './real-fixtures.mjs';

const RUN = 'RUN-HARDEN-0001';
const ROOT_PREFIX = join(tmpdir(), 'rfe-e-real-ledger-hardening-');
let workRoot;
let good;
let seq = 0;

// A fresh ledger directory for each case. It does not exist yet.
const freshDir = () => join(workRoot, `case-${(seq += 1)}`);
const pem = () => getTestAuthority().publicKey;
const claim = (dir, input = {}) => consumeAuthorization({
  ledgerDir: dir, runId: RUN, authorization: good[2], approvals: good, publicKeyPem: pem(), ...input,
});

// A copy of the object whose named property is an accessor that throws when read.
const withThrowingGetter = (object, name) => Object.defineProperty({ ...object }, name, {
  enumerable: true, get() { throw new Error(`hostile getter for ${name}`); },
});

// A refusal returns no token, gives the stated reasons, and creates no file. A later valid claim of the same authorization still
// succeeds once, so the refusal consumed nothing.
function assertRefusedWithoutConsumption(dir, result, problems) {
  assert.equal(result.ok, false);
  assert.equal(result.token, undefined);
  assert.deepEqual(result.problems, problems);
  assert.equal(existsSync(dir), false, 'the refusal created no file');
  const again = claim(dir);
  assert.equal(again.ok, true, JSON.stringify(again.problems));
  assert.equal(readLedger(dir).entries.length, 1, 'only the later valid claim is recorded');
}

// Malformed input of any shape. Each must be refused with no token and no file, and none may throw. A function, because the
// cases read the approval fixtures, which exist only after the before hook has run.
const malformedCases = () => [
  ['run identifier missing', { runId: undefined }],
  ['run identifier not a string', { runId: 42 }],
  ['run identifier malformed', { runId: 'short' }],
  ['authorization null', { authorization: null }],
  ['authorization a string', { authorization: 'AUTHORIZED_FOR_EXECUTION' }],
  ['authorization an array', { authorization: [] }],
  ['authorization at a non-execution stage', { authorization: { ...good[1] } }],
  ['authorization bound to another run', { authorization: { ...good[2], run_id: 'RUN-OTHER-0001' } }],
  ['authorization with a malformed digest', { authorization: { ...good[2], covered_digest: 'zz' } }],
  ['approval chain missing', { approvals: undefined }],
  ['approval chain an object', { approvals: {} }],
  ['approval chain with a null entry', { approvals: [null, good[1], good[2]] }],
  ['approval chain truncated', { approvals: [good[0], good[1]] }],
  ['approval chain with a duplicate stage', { approvals: [good[0], good[0], good[2]] }],
  ['approval chain with an extra entry', { approvals: [good[0], good[1], good[2], good[2]] }],
  ['no pinned key', { publicKeyPem: null }],
  ['empty key', { publicKeyPem: '' }],
  ['key text that is not a key', { publicKeyPem: 'not a key' }],
  ['key that is a number', { publicKeyPem: 42 }],
  ['key that is an object', { publicKeyPem: {} }],
];

before(() => {
  workRoot = mkdtempSync(ROOT_PREFIX);
  const key = getTestAuthority().privateKey;
  let record = buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED });
  for (const stage of ['APPROVED_FOR_FREEZE', 'FROZEN']) {
    record = approveFreeze(record, { stage, privateKeyPem: key, approved_by: 'TEST AUTHORITY', approval_reference: 'hardening fixture' });
  }
  record = approveFreeze(record, {
    stage: 'AUTHORIZED_FOR_EXECUTION', privateKeyPem: key, approved_by: 'TEST AUTHORITY', approval_reference: 'hardening fixture', run_id: RUN,
  });
  good = record.approvals;
});
after(() => {
  // Only the directory this suite created, and only if its name carries our prefix.
  if (workRoot && workRoot.startsWith(ROOT_PREFIX) && existsSync(workRoot)) rmSync(workRoot, { recursive: true, force: true });
});

describe('accessors are refused, never thrown', () => {
  test('an accessor on an earlier approval is refused before validation reads it', () => {
    const dir = freshDir();
    const approvals = [withThrowingGetter(good[0], 'stage'), good[1], good[2]];
    assertRefusedWithoutConsumption(dir, claim(dir, { approvals }), [
      'input is outside the JSON domain: canonical JSON: accessor property at $[0].stage',
    ]);
  });
  test('an accessor on the authorization is refused', () => {
    const dir = freshDir();
    assertRefusedWithoutConsumption(dir, claim(dir, { authorization: withThrowingGetter(good[2], 'stage') }), [
      'input is outside the JSON domain: canonical JSON: accessor property at $.stage',
    ]);
  });
});

describe('undefined fields and cycles are refused, never thrown', () => {
  test('an undefined field on the authorization is refused, although its signature verifies', () => {
    const dir = freshDir();
    const authorization = { ...good[2], extra: undefined };
    assertRefusedWithoutConsumption(dir, claim(dir, { authorization, approvals: [good[0], good[1], authorization] }), [
      'input is outside the JSON domain: canonical JSON: unsupported type undefined at $.extra',
    ]);
  });
  test('a cyclic authorization is refused', () => {
    const dir = freshDir();
    const authorization = { ...good[2] };
    authorization.self = authorization;
    assertRefusedWithoutConsumption(dir, claim(dir, { authorization, approvals: [good[0], good[1], authorization] }), [
      'input is outside the JSON domain: canonical JSON: cycle at $.self',
    ]);
  });
  test('an undefined field on an earlier approval is refused before the lock is taken', () => {
    const dir = freshDir();
    const approvals = [{ ...good[0], extra: undefined }, good[1], good[2]];
    assertRefusedWithoutConsumption(dir, claim(dir, { approvals }), [
      'input is outside the JSON domain: canonical JSON: unsupported type undefined at $[0].extra',
    ]);
  });
});

describe('the claim time is read once, before any file is touched', () => {
  test('a clock that throws is refused, and no lock is left behind', () => {
    const dir = freshDir();
    assertRefusedWithoutConsumption(dir, claim(dir, { now: () => { throw new Error('clock failed'); } }), ['clock raised: clock failed']);
  });
  test('a clock that returns a non-string is refused before an entry carrying it is written', () => {
    const dir = freshDir();
    assertRefusedWithoutConsumption(dir, claim(dir, { now: () => 42 }), ['clock returned a value that is not a timestamp string']);
  });
  test('a clock that returns an empty string is refused', () => {
    const dir = freshDir();
    assertRefusedWithoutConsumption(dir, claim(dir, { now: () => '  ' }), ['clock returned a value that is not a timestamp string']);
  });
  test('a string clock is recorded verbatim, and the digests are the ones the ledger has always used', () => {
    const dir = freshDir();
    const stamp = '2026-12-05T00:00:00.000Z';
    const result = claim(dir, { now: () => stamp });
    assert.equal(result.ok, true, JSON.stringify(result.problems));
    assert.equal(isConsumedToken(result.token), true);
    const [entry] = readLedger(dir).entries;
    assert.equal(entry.claimed_at, stamp);
    assert.equal(entry.authorization_digest, authorizationDigest(good[2]));
  });
});

describe('malformed input of any shape is a refusal, and it never throws', () => {
  for (const [label, input] of malformedCases()) {
    test(`${label}: refused, with no token and no file`, () => {
      const dir = freshDir();
      const result = claim(dir, input);
      assert.equal(result.ok, false);
      assert.equal(result.token, undefined);
      assert.ok(Array.isArray(result.problems) && result.problems.length > 0);
      assert.equal(existsSync(dir), false);
    });
  }
  // Stage order is canonical (F.5, open issue F4-OI-1). Every order other than APPROVED_FOR_FREEZE, FROZEN, AUTHORIZED_FOR_EXECUTION
  // is refused before any file is created, so the authorization is not consumed.
  test('approval chain reordered: every other order is refused, and nothing is claimed', () => {
    for (const order of [[0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      const dir = freshDir();
      const result = claim(dir, { approvals: order.map((i) => good[i]) });
      assert.equal(result.ok, false, `order ${order.join(',')} was claimed`);
      assert.equal(result.token, undefined);
      assert.equal(existsSync(dir), false, `order ${order.join(',')} created a file`);
    }
  });
});

describe('acquireLock validates its clock before any lock state exists', () => {
  const lockFile = () => join(workRoot, `lock-${(seq += 1)}.lock`);

  test('a clock that throws is refused with no lock file, and a later valid acquisition succeeds', () => {
    const lockPath = lockFile();
    let opened = 0;
    const io = { ...defaultIo, openSync: (...args) => { opened += 1; return defaultIo.openSync(...args); } };
    const refused = acquireLock({ lockPath, now: () => { throw new Error('clock failed'); }, io });
    assert.equal(refused.ok, false);
    assert.deepEqual(refused.problems, ['ledger lock clock raised: clock failed']);
    assert.equal(opened, 0, 'the lock file was opened before the clock was read');
    assert.equal(existsSync(lockPath), false);
    const taken = acquireLock({ lockPath, now: () => '2026-12-05T00:00:00.000Z' });
    assert.equal(taken.ok, true, JSON.stringify(taken.problems));
    assert.equal(taken.owner.created_at, '2026-12-05T00:00:00.000Z');
    assert.equal(releaseLock({ lockPath }).ok, true);
  });

  test('a clock that returns a non-string or a blank value is refused before the lock file is opened', () => {
    for (const bad of [42, null, '   ', {}]) {
      const lockPath = lockFile();
      let opened = 0;
      const io = { ...defaultIo, openSync: (...args) => { opened += 1; return defaultIo.openSync(...args); } };
      const refused = acquireLock({ lockPath, now: () => bad, io });
      assert.equal(refused.ok, false, `clock value ${String(bad)} was accepted`);
      assert.deepEqual(refused.problems, ['ledger lock clock returned a value that is not a timestamp string']);
      assert.equal(opened, 0, `clock value ${String(bad)} reached the lock file`);
      assert.equal(existsSync(lockPath), false);
      assert.equal(acquireLock({ lockPath }).ok, true, `a valid acquisition failed after clock value ${String(bad)}`);
      assert.equal(releaseLock({ lockPath }).ok, true);
    }
  });
});
