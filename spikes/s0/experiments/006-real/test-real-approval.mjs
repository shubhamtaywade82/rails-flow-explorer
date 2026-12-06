// Approval records, states, run binding and the signer. Run: node --test test-real-approval.mjs
// Keys are generated in memory by getTestAuthority() and never written. The production key pin is null, and these tests check it.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  approvalProblem, approveFreeze, signApproval, rank, isState, isRunId, STATES,
} from './real-approval.mjs';
import { chainProblems, freezeProblems, buildFreezeRecord, REQUIRED_COVERED, S0_ROOT } from './real-gate.mjs';
import { planSignedTransition } from './sign-approval-real.mjs';
import { AUTHORIZATION_PUBLIC_KEY_PEM } from './real-pins.mjs';
import { getTestAuthority, authorisedRecord } from './real-fixtures.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const RUN = 'TEST-RUN-0001';
const OTHER_RUN = 'TEST-RUN-0002';
const DIGEST = 'a'.repeat(64);
const OTHER_DIGEST = 'c'.repeat(64);
const authority = () => getTestAuthority();

const approvalFor = (stage, over = {}) => signApproval({
  privateKeyPem: authority().privateKey,
  stage,
  covered_digest: DIGEST,
  approved_by: 'TEST AUTHORITY',
  approval_reference: 'test fixture',
  run_id: stage === 'AUTHORIZED_FOR_EXECUTION' ? RUN : null,
  ...over,
});

describe('signatures bind every field', () => {
  test('the production pin is null, so no approval can verify in this revision', () => {
    assert.equal(AUTHORIZATION_PUBLIC_KEY_PEM, null);
    assert.match(approvalProblem(approvalFor('APPROVED_FOR_FREEZE'), AUTHORIZATION_PUBLIC_KEY_PEM), /no authorization key is pinned/);
  });
  test('a signed approval verifies with its own key', () => {
    assert.equal(approvalProblem(approvalFor('AUTHORIZED_FOR_EXECUTION'), authority().publicKey), null);
  });
  test('a key other than the signer does not verify', () => {
    const other = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
    assert.match(approvalProblem(approvalFor('FROZEN'), other.publicKey), /does not verify/);
  });
  test('changing the approver, the reference, the stage, the digest or the run identifier breaks the signature', () => {
    const a = approvalFor('AUTHORIZED_FOR_EXECUTION');
    const changes = [
      { approved_by: 'someone else' },
      { approval_reference: 'changed' },
      { stage: 'FROZEN', run_id: null },
      { covered_digest: OTHER_DIGEST },
      { run_id: OTHER_RUN },
    ];
    for (const change of changes) {
      assert.match(approvalProblem({ ...a, ...change }, authority().publicKey), /does not verify|not a signed stage|incomplete|no valid run/, JSON.stringify(change));
    }
  });
  test('an unsigned approval, or one with an empty signature, is refused', () => {
    assert.match(approvalProblem({ ...approvalFor('FROZEN'), signature: undefined }, authority().publicKey), /not signed/);
    assert.match(approvalProblem({ ...approvalFor('FROZEN'), signature: '' }, authority().publicKey), /not signed/);
  });
  test('an execution approval without a valid run identifier is refused, and a non-execution approval must not carry one', () => {
    const exec = approvalFor('AUTHORIZED_FOR_EXECUTION');
    assert.match(approvalProblem({ ...exec, run_id: null }, authority().publicKey), /no valid run identifier/);
    assert.match(approvalProblem({ ...exec, run_id: 'bad id' }, authority().publicKey), /no valid run identifier/);
    const frozen = approvalFor('FROZEN');
    assert.match(approvalProblem({ ...frozen, run_id: RUN }, authority().publicKey), /must not carry a run identifier/);
  });
  test('malformed approval records are refused without throwing', () => {
    assert.match(approvalProblem(null, authority().publicKey), /missing or not an object/);
    assert.match(approvalProblem([], authority().publicKey), /missing or not an object/);
    assert.match(approvalProblem({ ...approvalFor('FROZEN'), approved_by: '' }, authority().publicKey), /incomplete or malformed/);
    assert.match(approvalProblem({ ...approvalFor('FROZEN'), covered_digest: 'xyz' }, authority().publicKey), /incomplete or malformed/);
  });
  test('a signing key that is not Ed25519 produces a controlled problem, not an exception', () => {
    const x25519 = generateKeyPairSync('x25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
    assert.equal(approvalProblem(approvalFor('FROZEN'), x25519.publicKey), 'pinned authorization key is not Ed25519');
  });
  test('a malformed public key produces a controlled problem', () => {
    assert.equal(approvalProblem(approvalFor('FROZEN'), 'not a key'), 'pinned authorization key is not a valid public key');
  });
  test('a malformed signature produces a controlled problem', () => {
    assert.equal(approvalProblem({ ...approvalFor('FROZEN'), signature: '!!!not base64!!!' }, authority().publicKey), 'approval signature does not verify');
  });
  test('signing refuses malformed inputs', () => {
    assert.throws(() => signApproval({ privateKeyPem: authority().privateKey, stage: 'CANDIDATE_NOT_APPROVED', covered_digest: DIGEST, approved_by: 'x', approval_reference: 'y' }), /not a signed stage/);
    assert.throws(() => signApproval({ privateKeyPem: authority().privateKey, stage: 'FROZEN', covered_digest: 'short', approved_by: 'x', approval_reference: 'y' }), /digest is malformed/);
    assert.throws(() => signApproval({ privateKeyPem: authority().privateKey, stage: 'AUTHORIZED_FOR_EXECUTION', covered_digest: DIGEST, approved_by: 'x', approval_reference: 'y' }), /run identifier does not match/);
  });
});

describe('states are exact, and no unknown value is compared by rank', () => {
  const invalid = ['AUTHORIZED_FOR_EXECUTON', 'authorized_for_execution', 'FROZE', '', ' FROZEN', null, undefined, 0, 1, ['FROZEN'], {}];
  test('only the four exact names are states', () => {
    assert.deepEqual([...STATES], ['CANDIDATE_NOT_APPROVED', 'APPROVED_FOR_FREEZE', 'FROZEN', 'AUTHORIZED_FOR_EXECUTION']);
    for (const name of STATES) assert.equal(isState(name), true);
    for (const value of invalid) assert.equal(isState(value), false, String(value));
  });
  test('rank throws for every invalid value; it never returns -1 or any other number', () => {
    for (const value of invalid) assert.throws(() => rank(value), /unknown authorization state/, String(value));
  });
  test('a misspelled required state is refused, not treated as satisfied', () => {
    const candidate = buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED });
    for (const value of invalid) {
      const problems = freezeProblems({ freeze: candidate, root: S0_ROOT, publicKeyPem: authority().publicKey, requiredState: value, runId: RUN });
      assert.equal(problems.length, 1, String(value));
      assert.match(problems[0], /not a valid authorization state/);
    }
  });
  test('approveFreeze refuses unknown and misspelled stages and statuses', () => {
    const candidate = buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED });
    assert.throws(() => approveFreeze(candidate, { stage: 'AUTHORIZED_FOR_EXECUTON', privateKeyPem: authority().privateKey, approved_by: 'x', approval_reference: 'y', run_id: RUN }), /cannot move/);
    assert.throws(() => approveFreeze({ ...candidate, status: 'FROZE' }, { stage: 'FROZEN', privateKeyPem: authority().privateKey, approved_by: 'x', approval_reference: 'y' }), /unknown authorization state/);
  });
});

describe('the approval chain', () => {
  test('a full chain, each stage signed by the test authority, reaches AUTHORIZED_FOR_EXECUTION', () => {
    const record = authorisedRecord(S0_ROOT);
    const result = chainProblems({ freeze: record, publicKeyPem: authority().publicKey });
    assert.deepEqual(result.problems, []);
    assert.equal(result.effective, 'AUTHORIZED_FOR_EXECUTION');
    assert.equal(result.authorization.run_id, 'TEST-RUN-0001');
  });
  test('the same chain without a verifying key does not verify, and the effective state is candidate', () => {
    const { effective, problems } = chainProblems({ freeze: authorisedRecord(S0_ROOT), publicKeyPem: null });
    assert.equal(effective, 'CANDIDATE_NOT_APPROVED');
    assert.ok(problems.some((p) => p.includes('no authorization key is pinned')));
  });
  test('a declared status that is ahead of the chain is refused', () => {
    const record = authorisedRecord(S0_ROOT, REQUIRED_COVERED, 'FROZEN');
    record.status = 'AUTHORIZED_FOR_EXECUTION';
    assert.ok(chainProblems({ freeze: record, publicKeyPem: authority().publicKey }).problems.some((p) => p.includes('does not match the approval chain (FROZEN)')));
  });
  test('an approval whose predecessor is missing is refused', () => {
    const record = authorisedRecord(S0_ROOT, REQUIRED_COVERED, 'FROZEN');
    record.approvals = record.approvals.filter((a) => a.stage !== 'APPROVED_FOR_FREEZE');
    const { effective, problems } = chainProblems({ freeze: record, publicKeyPem: authority().publicKey });
    assert.equal(effective, 'CANDIDATE_NOT_APPROVED');
    assert.ok(problems.some((p) => p.includes('does not match the approval chain')));
  });
  test('a duplicated stage is refused', () => {
    const record = authorisedRecord(S0_ROOT, REQUIRED_COVERED, 'FROZEN');
    record.approvals.push(record.approvals[0]);
    assert.ok(chainProblems({ freeze: record, publicKeyPem: authority().publicKey }).problems.some((p) => p.includes('duplicated')));
  });
  test('an approval signed over another covered digest is refused as not bound', () => {
    const record = authorisedRecord(S0_ROOT, REQUIRED_COVERED, 'APPROVED_FOR_FREEZE');
    record.approvals[0] = approvalFor('APPROVED_FOR_FREEZE', { covered_digest: OTHER_DIGEST });
    assert.ok(chainProblems({ freeze: record, publicKeyPem: authority().publicKey }).problems.some((p) => p.includes('not bound to the covered hashes')));
  });
  test('the execution approval must be bound to the requested run identifier', () => {
    const record = authorisedRecord(S0_ROOT);
    assert.deepEqual(freezeProblems({ freeze: record, root: S0_ROOT, publicKeyPem: authority().publicKey, requiredState: 'AUTHORIZED_FOR_EXECUTION', runId: RUN }), []);
    assert.ok(freezeProblems({ freeze: record, root: S0_ROOT, publicKeyPem: authority().publicKey, requiredState: 'AUTHORIZED_FOR_EXECUTION', runId: OTHER_RUN })
      .includes('the authorization is bound to a different run identifier'));
    assert.ok(freezeProblems({ freeze: record, root: S0_ROOT, publicKeyPem: authority().publicKey, requiredState: 'AUTHORIZED_FOR_EXECUTION', runId: null })
      .includes('a valid run identifier is required for execution'));
  });
  test('scoring needs FROZEN; a frozen record does not satisfy execution', () => {
    const frozen = authorisedRecord(S0_ROOT, REQUIRED_COVERED, 'FROZEN');
    assert.deepEqual(freezeProblems({ freeze: frozen, root: S0_ROOT, publicKeyPem: authority().publicKey, requiredState: 'FROZEN' }), []);
    assert.ok(freezeProblems({ freeze: frozen, root: S0_ROOT, publicKeyPem: authority().publicKey, requiredState: 'AUTHORIZED_FOR_EXECUTION', runId: RUN })
      .includes('freeze is FROZEN; AUTHORIZED_FOR_EXECUTION is required'));
  });
});

describe('the signer extends only the verified chain, one permitted transition at a time', () => {
  const key = () => authority().privateKey;
  const candidate = () => buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED });
  const sign = (freeze, stage, extra = {}) => planSignedTransition({
    freeze, stage, runId: stage === 'AUTHORIZED_FOR_EXECUTION' ? RUN : null,
    privateKeyPem: key(), approved_by: 'TEST AUTHORITY', approval_reference: 'test fixture',
    root: S0_ROOT, publicKeyPem: authority().publicKey, ...extra,
  });

  test('a valid history is extended one stage at a time to AUTHORIZED_FOR_EXECUTION', () => {
    let record = sign(candidate(), 'APPROVED_FOR_FREEZE');
    record = sign(record, 'FROZEN');
    record = sign(record, 'AUTHORIZED_FOR_EXECUTION');
    assert.equal(record.status, 'AUTHORIZED_FOR_EXECUTION');
    assert.equal(record.approvals.length, 3);
    assert.deepEqual(freezeProblems({ freeze: record, root: S0_ROOT, publicKeyPem: authority().publicKey, requiredState: 'AUTHORIZED_FOR_EXECUTION', runId: RUN }), []);
  });
  test('a status field edited forward cannot advance the chain', () => {
    const record = sign(candidate(), 'APPROVED_FOR_FREEZE');
    const edited = { ...record, status: 'FROZEN' };
    assert.throws(() => sign(edited, 'AUTHORIZED_FOR_EXECUTION'), /chain: .*does not match the approval chain/);
    assert.throws(() => sign(edited, 'FROZEN'), /chain: .*does not match the approval chain/);
  });
  test('a skipped stage is refused', () => {
    assert.throws(() => sign(candidate(), 'FROZEN'), /the next permitted transition is APPROVED_FOR_FREEZE, not FROZEN/);
  });
  test('a reordered stage is refused', () => {
    const record = sign(candidate(), 'APPROVED_FOR_FREEZE');
    assert.throws(() => sign(record, 'AUTHORIZED_FOR_EXECUTION'), /the next permitted transition is FROZEN/);
  });
  test('a duplicate of a stage already in the chain is refused', () => {
    const record = sign(candidate(), 'APPROVED_FOR_FREEZE');
    const duplicated = { ...record, approvals: [...record.approvals, record.approvals[0]] };
    assert.throws(() => sign(duplicated, 'FROZEN'), /chain: .*does not match the approval chain/);
  });
  test('a replayed approval from another record with the same digest is refused as a duplicate stage', () => {
    const record = sign(candidate(), 'APPROVED_FOR_FREEZE');
    const replayed = { ...record, status: 'APPROVED_FOR_FREEZE' };
    assert.throws(() => sign(replayed, 'APPROVED_FOR_FREEZE'), /the next permitted transition is FROZEN/);
  });
  test('an existing approval that does not verify blocks the next transition', () => {
    const record = sign(candidate(), 'APPROVED_FOR_FREEZE');
    const forged = { ...record, approvals: [{ ...record.approvals[0], approved_by: 'someone else' }] };
    assert.throws(() => sign(forged, 'FROZEN'), /does not verify/);
  });
  test('the execution stage needs a run identifier, and the other stages must not take one', () => {
    const frozen = sign(sign(candidate(), 'APPROVED_FOR_FREEZE'), 'FROZEN');
    assert.throws(() => planSignedTransition({ freeze: frozen, stage: 'AUTHORIZED_FOR_EXECUTION', runId: null, privateKeyPem: key(), approved_by: 'x', approval_reference: 'y', root: S0_ROOT, publicKeyPem: authority().publicKey }), /needs a valid run identifier/);
    assert.throws(() => planSignedTransition({ freeze: candidate(), stage: 'APPROVED_FOR_FREEZE', runId: RUN, privateKeyPem: key(), approved_by: 'x', approval_reference: 'y', root: S0_ROOT, publicKeyPem: authority().publicKey }), /only the execution stage takes a run identifier/);
  });
  test('a chain past FROZEN without a verifying key is refused: the pinned null key blocks every non-initial transition', () => {
    const record = sign(candidate(), 'APPROVED_FOR_FREEZE');
    assert.throws(() => planSignedTransition({ freeze: record, stage: 'FROZEN', privateKeyPem: key(), approved_by: 'x', approval_reference: 'y', root: S0_ROOT, publicKeyPem: null }), /no verifying key/);
  });
  test('the production signer CLI refuses to sign while the pin is null, before it reads any key file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rfe-e-real-signer-'));
    try {
      const r = spawnSync(process.execPath, [join(HERE, 'sign-approval-real.mjs'), '--freeze', join(dir, 'missing.json'), '--stage', 'APPROVED_FOR_FREEZE', '--by', 'x', '--reference', 'y', '--key', join(dir, 'missing.pem')], { encoding: 'utf8' });
      assert.equal(r.status, 2);
      assert.match(r.stderr, /refuses to sign: no authorization key is pinned/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  test('run identifiers follow the syntax rule', () => {
    assert.equal(isRunId(RUN), true);
    for (const bad of ['', 'x', 'has space here', '-leadingdash', 'a'.repeat(129), null, 7]) assert.equal(isRunId(bad), false, String(bad));
  });
});
