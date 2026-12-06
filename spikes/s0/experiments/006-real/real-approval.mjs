// E-REAL approval records. Pure: no I/O.
// A freeze record moves through four states. Each transition is an Ed25519 signature by the owner of a private key that this
// environment never holds. The verifying key is pinned in real-pins.mjs. While the pin is null, no signature verifies, so no
// transition can authorise anything. See approval-register.md, "Trust root".
//   CANDIDATE_NOT_APPROVED     generated from the artifacts; no approval
//   APPROVED_FOR_FREEZE        signed approval of the covered digest
//   FROZEN                     signed approval that the covered artifacts are frozen
//   AUTHORIZED_FOR_EXECUTION   signed approval for exactly one run identifier, bound to the same covered digest. Single use is
//                              enforced by the consumption ledger (real-ledger.mjs), not by this module.
// An approver string is signed text. A signature proves possession of the pinned key, not the identity of the person.
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { stableStringify } from './real-canon.mjs';

export const STATES = Object.freeze(['CANDIDATE_NOT_APPROVED', 'APPROVED_FOR_FREEZE', 'FROZEN', 'AUTHORIZED_FOR_EXECUTION']);
export const SIGNED_STAGES = Object.freeze(STATES.slice(1));
export const EXECUTION_STAGE = 'AUTHORIZED_FOR_EXECUTION';
export const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/;
const DIGEST_PATTERN = /^[0-9a-f]{64}$/;

// Exact membership only. Any other value, including a number, null, an array, or a near-miss spelling, is not a state.
export const isState = (value) => typeof value === 'string' && STATES.includes(value);
export const isSignedStage = (value) => typeof value === 'string' && SIGNED_STAGES.includes(value);
export const isRunId = (value) => typeof value === 'string' && RUN_ID_PATTERN.test(value);
export const isDigest = (value) => typeof value === 'string' && DIGEST_PATTERN.test(value);

// Rank is defined only for validated states. An unknown value throws; it is never converted to a number.
export function rank(state) {
  if (!isState(state)) throw new TypeError(`unknown authorization state: ${JSON.stringify(state)}`);
  return STATES.indexOf(state);
}

// The signed payload. Every field is covered, so changing the stage, the digest, the approver, the reference or the run
// identifier fails verification. A non-execution approval signs run_id as null.
const payloadOf = ({ stage, covered_digest, approved_by, approval_reference, run_id }) =>
  Buffer.from(stableStringify({
    approval_reference,
    approved_by,
    covered_digest,
    run_id: run_id ?? null,
    stage,
  }));

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;

// Loads a verifying key. Returns { key } or { problem }. Never throws.
function verifyingKey(publicKeyPem) {
  if (!publicKeyPem) return { problem: 'no authorization key is pinned; nothing can be authorised in this revision' };
  try {
    const key = createPublicKey(publicKeyPem);
    if (key.asymmetricKeyType !== 'ed25519') return { problem: 'pinned authorization key is not Ed25519' };
    return { key };
  } catch {
    return { problem: 'pinned authorization key is not a valid public key' };
  }
}

// Returns null when the approval verifies against the key, or a problem string. Never throws.
export function approvalProblem(approval, publicKeyPem) {
  if (!approval || typeof approval !== 'object' || Array.isArray(approval)) return 'approval is missing or not an object';
  if (!isSignedStage(approval.stage)) return `approval stage ${JSON.stringify(approval.stage)} is not a signed stage`;
  if (!isNonEmptyString(approval.approved_by) || !isNonEmptyString(approval.approval_reference) || !isDigest(approval.covered_digest)) {
    return 'approval record is incomplete or malformed';
  }
  if (approval.stage === EXECUTION_STAGE) {
    if (!isRunId(approval.run_id)) return 'execution authorization has no valid run identifier';
  } else if (approval.run_id !== null && approval.run_id !== undefined) {
    return 'a non-execution approval must not carry a run identifier';
  }
  if (!isNonEmptyString(approval.signature)) return 'approval is not signed';
  const loaded = verifyingKey(publicKeyPem);
  if (loaded.problem) return loaded.problem;
  try {
    const ok = verify(null, payloadOf(approval), loaded.key, Buffer.from(approval.signature, 'base64'));
    return ok ? null : 'approval signature does not verify';
  } catch {
    return 'approval signature could not be verified';
  }
}

// Signs one approval. The private key is supplied by the owner (or by a test with an in-memory key). Malformed inputs throw.
export function signApproval({ privateKeyPem, stage, covered_digest, approved_by, approval_reference, run_id = null }) {
  if (!isSignedStage(stage)) throw new TypeError(`not a signed stage: ${JSON.stringify(stage)}`);
  if (!isDigest(covered_digest)) throw new TypeError('covered digest is malformed');
  if (!isNonEmptyString(approved_by) || !isNonEmptyString(approval_reference)) throw new TypeError('approver and reference are required');
  if (stage === EXECUTION_STAGE ? !isRunId(run_id) : run_id !== null) throw new TypeError('run identifier does not match the stage');
  const fields = { stage, covered_digest, approved_by, approval_reference, run_id };
  const signature = sign(null, payloadOf(fields), createPrivateKey(privateKeyPem)).toString('base64');
  return { ...fields, signature };
}

// Applies one signed transition to a freeze record. The record's status must be a valid state, and the requested stage must
// be exactly the next state. Nothing is skipped, repeated or reordered. This does not verify earlier approvals; the signer
// (planSignedTransition in sign-approval-real.mjs) verifies the full chain before it calls this function.
export function approveFreeze(record, { stage, privateKeyPem, approved_by, approval_reference, run_id = null }) {
  if (!record || typeof record !== 'object') throw new TypeError('freeze record is missing');
  if (!isState(record.status)) throw new TypeError(`unknown authorization state: ${JSON.stringify(record.status)}`);
  if (!isSignedStage(stage) || rank(stage) !== rank(record.status) + 1) {
    throw new Error(`cannot move from ${record.status} to ${JSON.stringify(stage)}`);
  }
  if (!Array.isArray(record.approvals ?? [])) throw new TypeError('approvals must be a list');
  const approval = signApproval({ privateKeyPem, stage, covered_digest: record.covered_digest, approved_by, approval_reference, run_id });
  return { ...record, status: stage, approvals: [...(record.approvals ?? []), approval] };
}
