// E-REAL approval and state-transition tests. Run: node --test test-real-approval.mjs
// Signatures are made and checked with keys generated in memory for these tests. No key is pinned in the repository, so the
// pinned-key refusal is tested too. Nothing here authorises anything.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { approvalProblem, approveFreeze, signApproval, rank, STATES } from './real-approval.mjs';
import { buildFreezeRecord, freezeProblems, chainProblems, REQUIRED_COVERED, S0_ROOT } from './real-gate.mjs';
import { stableStringify } from './real-canon.mjs';
import { AUTHORIZATION_PUBLIC_KEY_PEM } from './real-pins.mjs';
import { TEST_AUTHORITY, authorisedRecord } from './real-fixtures.mjs';

const OTHER = generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const DIGEST = 'a'.repeat(64);
const signed = (over = {}) => signApproval({
  privateKeyPem: TEST_AUTHORITY.privateKey, stage: 'APPROVED_FOR_FREEZE', covered_digest: DIGEST,
  approved_by: 'TEST AUTHORITY', approval_reference: 'test fixture', ...over,
});

describe('signatures', () => {
  test('the repository pins no authorisation key, so no approval can verify in this revision', () => {
    assert.equal(AUTHORIZATION_PUBLIC_KEY_PEM, null);
    assert.match(approvalProblem(signed(), AUTHORIZATION_PUBLIC_KEY_PEM), /no authorization key is pinned/);
  });
  test('a signed approval verifies with its own key', () => {
    assert.equal(approvalProblem(signed(), TEST_AUTHORITY.publicKey), null);
  });
  test('an approval checked against another key does not verify', () => {
    assert.match(approvalProblem(signed(), OTHER.publicKey), /does not verify/);
  });
  test('altering the approver, the reference, the stage or the digest breaks the signature', () => {
    const a = signed();
    for (const change of [{ approved_by: 'someone else' }, { approval_reference: 'changed' }, { stage: 'FROZEN' }, { covered_digest: 'b'.repeat(64) }]) {
      assert.match(approvalProblem({ ...a, ...change }, TEST_AUTHORITY.publicKey), /does not verify/, JSON.stringify(change));
    }
  });
  test('an unsigned approval is refused', () => {
    assert.match(approvalProblem({ ...signed(), signature: undefined }, TEST_AUTHORITY.publicKey), /not signed/);
  });
  test('an approval missing its approver, reference or digest is incomplete', () => {
    assert.match(approvalProblem({ ...signed(), approved_by: '' }, TEST_AUTHORITY.publicKey), /incomplete/);
    assert.match(approvalProblem({ ...signed(), covered_digest: undefined }, TEST_AUTHORITY.publicKey), /incomplete/);
  });
  test('a malformed public key is refused', () => {
    assert.match(approvalProblem(signed(), 'not a key'), /not a valid public key/);
  });
  test('a state that is not a signed stage cannot be signed', () => {
    assert.throws(() => signApproval({ privateKeyPem: TEST_AUTHORITY.privateKey, stage: 'CANDIDATE_NOT_APPROVED', covered_digest: DIGEST, approved_by: 'x', approval_reference: 'y' }));
  });
  test('the canonical payload does not depend on key order', () => {
    assert.equal(stableStringify({ b: 1, a: { d: 2, c: [3] } }), stableStringify({ a: { c: [3], d: 2 }, b: 1 }));
    assert.notEqual(stableStringify({ a: [1, 2] }), stableStringify({ a: [2, 1] }));
  });
});

describe('transitions', () => {
  test('the states are ordered and each transition moves exactly one state', () => {
    assert.deepEqual(STATES, ['CANDIDATE_NOT_APPROVED', 'APPROVED_FOR_FREEZE', 'FROZEN', 'AUTHORIZED_FOR_EXECUTION']);
    assert.equal(rank('AUTHORIZED_FOR_EXECUTION'), 3);
    const candidate = buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED });
    const next = approveFreeze(candidate, { stage: 'APPROVED_FOR_FREEZE', privateKeyPem: TEST_AUTHORITY.privateKey, approved_by: 'TEST AUTHORITY', approval_reference: 'test' });
    assert.equal(next.status, 'APPROVED_FOR_FREEZE');
    assert.equal(next.approvals.length, 1);
  });
  test('a transition that skips a state is refused', () => {
    const candidate = buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED });
    assert.throws(() => approveFreeze(candidate, { stage: 'FROZEN', privateKeyPem: TEST_AUTHORITY.privateKey, approved_by: 'x', approval_reference: 'y' }), /cannot move/);
    assert.throws(() => approveFreeze(candidate, { stage: 'AUTHORIZED_FOR_EXECUTION', privateKeyPem: TEST_AUTHORITY.privateKey, approved_by: 'x', approval_reference: 'y' }), /cannot move/);
  });
  test('a full chain, each stage signed by the authority, reaches AUTHORIZED_FOR_EXECUTION', () => {
    const record = authorisedRecord(S0_ROOT);
    assert.equal(record.status, 'AUTHORIZED_FOR_EXECUTION');
    assert.deepEqual(chainProblems({ freeze: record, publicKeyPem: TEST_AUTHORITY.publicKey }).problems, []);
    assert.equal(chainProblems({ freeze: record, publicKeyPem: TEST_AUTHORITY.publicKey }).effective, 'AUTHORIZED_FOR_EXECUTION');
  });
  test('the same chain without a pinned key does not verify', () => {
    const { effective, problems } = chainProblems({ freeze: authorisedRecord(S0_ROOT), publicKeyPem: null });
    assert.equal(effective, 'CANDIDATE_NOT_APPROVED');
    assert.ok(problems.some((p) => p.includes('no authorization key is pinned')));
  });
  test('a status declared as authorised, with the chain stopped at FROZEN, is refused', () => {
    const record = authorisedRecord(S0_ROOT, REQUIRED_COVERED, 'FROZEN');
    record.status = 'AUTHORIZED_FOR_EXECUTION';
    const { problems } = chainProblems({ freeze: record, publicKeyPem: TEST_AUTHORITY.publicKey });
    assert.ok(problems.some((p) => p.includes('declared status AUTHORIZED_FOR_EXECUTION does not match the approval chain (FROZEN)')));
  });
  test('an approval listed out of order, with its predecessor missing, is refused', () => {
    const record = authorisedRecord(S0_ROOT, REQUIRED_COVERED, 'FROZEN');
    record.approvals = record.approvals.filter((a) => a.stage !== 'APPROVED_FOR_FREEZE');
    const { effective, problems } = chainProblems({ freeze: record, publicKeyPem: TEST_AUTHORITY.publicKey });
    assert.equal(effective, 'CANDIDATE_NOT_APPROVED');
    assert.ok(problems.some((p) => p.includes('does not match the approval chain')));
  });
  test('an approval signed over another covered digest is refused as not bound', () => {
    const record = authorisedRecord(S0_ROOT, REQUIRED_COVERED, 'APPROVED_FOR_FREEZE');
    record.approvals[0] = signApproval({ privateKeyPem: TEST_AUTHORITY.privateKey, stage: 'APPROVED_FOR_FREEZE', covered_digest: 'c'.repeat(64), approved_by: 'TEST AUTHORITY', approval_reference: 'test' });
    const { problems } = chainProblems({ freeze: record, publicKeyPem: TEST_AUTHORITY.publicKey });
    assert.ok(problems.some((p) => p.includes('not bound to the covered hashes')));
  });
  test('scoring needs FROZEN; execution needs AUTHORIZED_FOR_EXECUTION', () => {
    const frozen = authorisedRecord(S0_ROOT, REQUIRED_COVERED, 'FROZEN');
    assert.deepEqual(freezeProblems({ freeze: frozen, root: S0_ROOT, publicKeyPem: TEST_AUTHORITY.publicKey, requiredState: 'FROZEN' }), []);
    assert.ok(freezeProblems({ freeze: frozen, root: S0_ROOT, publicKeyPem: TEST_AUTHORITY.publicKey, requiredState: 'AUTHORIZED_FOR_EXECUTION' })
      .includes('freeze is FROZEN; AUTHORIZED_FOR_EXECUTION is required'));
  });
});
