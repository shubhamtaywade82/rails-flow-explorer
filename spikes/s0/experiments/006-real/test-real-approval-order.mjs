// Approval-chain stage order: the canonical sequence, and every site that verifies it. Run: node --test test-real-approval-order.mjs
// Keys are generated in memory by getTestAuthority() and never written. Records are built from the covered artifacts, read only.
// No network is used and no file is written.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { chainProblems, freezeProblems, REQUIRED_COVERED, S0_ROOT } from './real-gate.mjs';
import { planSignedTransition } from './sign-approval-real.mjs';
import { authorisedRecord, getTestAuthority } from './real-fixtures.mjs';

const RUN = 'TEST-RUN-0001';
const authority = () => getTestAuthority();

// The canonical sequence (approval-register §H, protocol §2): the approvals are exactly the signed stages reached, in this order.
const pub = () => authority().publicKey;
const verifies = (freeze) => chainProblems({ freeze, publicKeyPem: pub() });
const reordered = (freeze, order) => ({ ...freeze, approvals: order.map((i) => freeze.approvals[i]) });
const REORDERINGS = [[0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const refusedWithoutAuthorization = (result) => {
  assert.ok(result.problems.length > 0, 'the chain verified');
  assert.equal(result.authorization, null, 'a refused chain yielded an authorization');
};

describe('stage order: the canonical chain is the only accepted order', () => {
  test('the canonical order is accepted at every reachable state, with no problems', () => {
    for (const upTo of ['APPROVED_FOR_FREEZE', 'FROZEN', 'AUTHORIZED_FOR_EXECUTION']) {
      const result = verifies(authorisedRecord(S0_ROOT, REQUIRED_COVERED, upTo, RUN));
      assert.deepEqual(result.problems, [], upTo);
      assert.equal(result.effective, upTo);
    }
  });
  test('every reordering, and a reordering one stage short, is refused with no authorization', () => {
    for (const order of REORDERINGS) refusedWithoutAuthorization(verifies(reordered(authorisedRecord(S0_ROOT), order)));
    refusedWithoutAuthorization(verifies(reordered(authorisedRecord(S0_ROOT, REQUIRED_COVERED, 'FROZEN'), [1, 0])));
  });
});

describe('stage order: missing, duplicated and extra stages', () => {
  test('a missing stage, whichever it is, is refused with no authorization', () => {
    const [approved, frozen, execution] = authorisedRecord(S0_ROOT).approvals;
    for (const approvals of [[approved, execution], [frozen, execution]]) {
      refusedWithoutAuthorization(verifies({ ...authorisedRecord(S0_ROOT), approvals }));
    }
  });
  test('a duplicated stage is refused, with no authorization', () => {
    const [approved, frozen, execution] = authorisedRecord(S0_ROOT).approvals;
    const result = verifies({ ...authorisedRecord(S0_ROOT), approvals: [approved, approved, frozen, execution] });
    assert.ok(result.problems.some((p) => p.includes('duplicated')));
    assert.equal(result.authorization, null);
  });
  test('an extra entry with a stage outside the sequence is refused, with no authorization', () => {
    const record = authorisedRecord(S0_ROOT);
    refusedWithoutAuthorization(verifies({ ...record, approvals: [...record.approvals, { ...record.approvals[0], stage: 'CANDIDATE_NOT_APPROVED' }] }));
  });
});

describe('stage order: every verification site refuses a refused chain', () => {
  test('a declared status that disagrees with the verified chain yields no authorization', () => {
    const result = verifies({ ...authorisedRecord(S0_ROOT), status: 'FROZEN' });
    assert.ok(result.problems.some((p) => p.includes('declared status')));
    assert.equal(result.authorization, null);
  });
  test('the signer refuses to sign the next stage on a reordered chain', () => {
    const freeze = reordered(authorisedRecord(S0_ROOT, REQUIRED_COVERED, 'FROZEN'), [1, 0]);
    const signing = { freeze, stage: 'AUTHORIZED_FOR_EXECUTION', runId: RUN, privateKeyPem: authority().privateKey };
    assert.throws(() => planSignedTransition({ ...signing, approved_by: 'TEST AUTHORITY', approval_reference: 'order fixture', root: S0_ROOT, publicKeyPem: pub() }), /chain:/);
  });
  test('the gate refuses a reordered chain for scoring and for execution alike', () => {
    const record = reordered(authorisedRecord(S0_ROOT), [1, 0, 2]);
    assert.ok(freezeProblems({ freeze: record, root: S0_ROOT, publicKeyPem: pub(), requiredState: 'FROZEN' }).length > 0);
    assert.ok(freezeProblems({ freeze: record, root: S0_ROOT, publicKeyPem: pub(), requiredState: 'AUTHORIZED_FOR_EXECUTION', runId: RUN }).length > 0);
  });
});
