// E-REAL approval records. Pure: no I/O.
// A freeze record moves through four states. Each transition is a signed approval (Ed25519) by the human owner of a private
// key. This environment never holds that key. The verifying key is pinned in real-pins.mjs; while it is null, no approval
// verifies and nothing can be authorised.
//   CANDIDATE_NOT_APPROVED   generated from the artifacts; no approval
//   APPROVED_FOR_FREEZE      signed approval of the covered digest
//   FROZEN                   signed approval that the covered artifacts are frozen
//   AUTHORIZED_FOR_EXECUTION signed approval for one execution, bound to the same covered digest
// An editable JSON field or the approval register is not proof of authorisation. Only a verifying signature is.
import { sign, verify, createPrivateKey, createPublicKey } from 'node:crypto';
import { stableStringify } from './real-canon.mjs';

export const STATES = ['CANDIDATE_NOT_APPROVED', 'APPROVED_FOR_FREEZE', 'FROZEN', 'AUTHORIZED_FOR_EXECUTION'];
export const rank = (state) => STATES.indexOf(state);
const SIGNED_STAGES = STATES.slice(1);

// The signed payload. Every field is covered, so a changed approver, reference, stage or digest fails verification.
const payloadOf = ({ stage, covered_digest, approved_by, approval_reference }) =>
  Buffer.from(stableStringify({ approval_reference, approved_by, covered_digest, stage }));

// Returns a problem string, or null when the approval verifies against the pinned key.
export function approvalProblem(approval, publicKeyPem) {
  if (!approval || typeof approval !== 'object') return 'approval is missing';
  if (!SIGNED_STAGES.includes(approval.stage)) return `approval stage ${approval.stage} is not a signed stage`;
  if (!approval.approved_by || !approval.approval_reference || !approval.covered_digest) return 'approval record is incomplete';
  if (!publicKeyPem) return 'no authorization key is pinned; nothing can be authorised in this revision';
  if (!approval.signature) return 'approval is not signed';
  let key;
  try {
    key = createPublicKey(publicKeyPem);
  } catch {
    return 'pinned authorization key is not a valid public key';
  }
  return verify(null, payloadOf(approval), key, Buffer.from(approval.signature, 'base64')) ? null : 'approval signature does not verify';
}

// Signs one approval. Used by the human approver (sign-approval-real.mjs) and by the tests, with keys the test owns.
export function signApproval({ privateKeyPem, stage, covered_digest, approved_by, approval_reference }) {
  if (!SIGNED_STAGES.includes(stage)) throw new Error(`not a signed stage: ${stage}`);
  const fields = { stage, covered_digest, approved_by, approval_reference };
  return { ...fields, signature: sign(null, payloadOf(fields), createPrivateKey(privateKeyPem)).toString('base64') };
}

// Applies one signed transition to a freeze record. The transition must be the next state, and nothing may be skipped.
export function approveFreeze(record, { stage, privateKeyPem, approved_by, approval_reference }) {
  if (rank(stage) !== rank(record.status) + 1) throw new Error(`cannot move from ${record.status} to ${stage}`);
  const approval = signApproval({ privateKeyPem, stage, covered_digest: record.covered_digest, approved_by, approval_reference });
  return { ...record, status: stage, approvals: [...(record.approvals ?? []), approval] };
}
