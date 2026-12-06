// E-REAL authorization gate. Pure verification functions take an explicit key, so tests can exercise them with an in-memory
// key. The production wrappers (checkFreezeGate, authorizeLiveRun) take no key: they always verify against the pinned key in
// real-pins.mjs. While that pin is null, every signature fails to verify and nothing is authorised.
//
// Coverage. Every required implementation, protocol, test and identity artifact is hashed into covered_digest. The
// approval register is deliberately not covered: it is a non-authoritative audit index (see approval-register.md).
//
// Chain. Each state reached needs one signed approval, bound to the covered digest. For execution the approval is also bound
// to one run identifier. The declared status must equal the state the chain supports. Consumption is separate (real-ledger.mjs).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveGroundTruth } from './extract-real-ground-truth.mjs';
import { stableStringify, canonicalSha256 } from './real-canon.mjs';
import { approvalProblem, EXECUTION_STAGE, isDigest, isRunId, isState, rank, STATES } from './real-approval.mjs';
import { BASE } from './real-base.mjs';
import {
  AUTHORIZATION_PUBLIC_KEY_PEM, GROUND_TRUTH_CANONICAL_SHA256, GROUND_TRUTH_FILE_SHA256, MANIFEST_SHA256,
  ORACLE_CANONICAL_SHA256, ORACLE_FILE_SHA256,
} from './real-pins.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const S0_ROOT = resolve(HERE, '../..');            // spikes/s0: every covered path is relative to this root
export const FREEZE_PATH = join(HERE, 'freeze-real.json');
export const FREEZE_SCHEMA = 'real-freeze-v2';
export const MANIFEST_REL = 'ground-truth/expected-results.yml';
export const EXECUTION_STATE = EXECUTION_STAGE;
export const SCORING_STATE = 'FROZEN';

// The trust predicate. A verifying key can make a result trusted only if it is the pinned key. Nothing else can, whatever module
// calls the function: a test key never yields a trusted result, and a null pin yields none at all.
export const isPinnedKey = (publicKeyPem) => typeof AUTHORIZATION_PUBLIC_KEY_PEM === 'string' && publicKeyPem === AUTHORIZATION_PUBLIC_KEY_PEM;

const P = 'experiments/006-real/';
export const REQUIRED_COVERED = Object.freeze([
  `${P}protocol.md`, `${P}scoring-design.md`, `${P}thresholds-real-proposed.md`, `${P}ground-truth-real-spec.md`,
  `${P}real-ground-truth.json`, `${P}call-matrix-real.json`, `${P}call-matrix-real.md`, `${P}real-oracle-base.json`,
  `${P}real-prediction-base.json`, `${P}planning-prediction-real.md`,
  `${P}base-preflight-summary.json`, `${P}rg-parity-base-effective-ignore.json`, `${P}rg-parity-base-post-boot.json`,
  `${P}real-pins.mjs`, `${P}real-canon.mjs`, `${P}real-base.mjs`, `${P}real-environment.mjs`, `${P}real-local-checks.mjs`,
  `${P}real-approval.mjs`, `${P}real-ledger.mjs`, `${P}real-execution.mjs`, `${P}real-live.mjs`, `${P}real-stdio.mjs`,
  `${P}real-plan.mjs`, `${P}real-grammar.mjs`, `${P}real-lib.mjs`, `${P}real-score-core.mjs`, `${P}score-real.mjs`,
  `${P}real-gate.mjs`, `${P}run-real.mjs`, `${P}run-score-real.mjs`, `${P}sign-approval-real.mjs`, `${P}make-freeze-real.mjs`,
  `${P}extract-real-ground-truth.mjs`, `${P}make-call-matrix-real.mjs`, `${P}oracle-real.mjs`, `${P}predict-real.mjs`,
  `${P}preflight-real-base.mjs`, `${P}rg-parity-real.mjs`,
  `${P}test-real.mjs`, `${P}test-real-review-c.mjs`, `${P}test-real-review-d.mjs`, `${P}test-real-approval.mjs`, `${P}test-real-approval-order.mjs`,
  `${P}test-real-ledger.mjs`, `${P}test-real-live.mjs`, `${P}test-real-canon.mjs`, `${P}test-real-gate.mjs`,
  `${P}test-real-ledger-recovery.mjs`, `${P}test-real-ledger-hardening.mjs`, `${P}test-real-boundary.mjs`, `${P}test-real-integrity.mjs`,
  `${P}test-real-preflight.mjs`,
  `${P}real-ledger-lock.mjs`, `${P}real-boundary.mjs`,
  `${P}test-real-e2e.mjs`, `${P}real-fixtures.mjs`, `${P}fake-real-server.mjs`, `${P}real-test-seam.mjs`,
  'experiments/004-lexical/lib-lexical.mjs', 'experiments/005-scope-v2/runner-logic-v221.mjs', 'experiments/005-scope-v2/lib-scope.mjs',
  MANIFEST_REL,
]);

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Digest of the covered map: sorted paths and their file hashes. Every approval is bound to this value.
export const coveredDigest = (covered) => sha256(Buffer.from(stableStringify(covered)));

// A freeze record over the given paths, hashed from disk. It starts as a candidate with no approvals.
export function buildFreezeRecord({ root, paths, status = 'CANDIDATE_NOT_APPROVED', approvals = [] }) {
  const covered = Object.fromEntries([...paths].sort().map((p) => [p, sha256(readFileSync(join(root, p)))]));
  return { schema: FREEZE_SCHEMA, status, covered, covered_digest: coveredDigest(covered), approvals };
}

// Coverage: the digest, every required artifact, and every covered file on disk.
export function coverageProblems({ freeze, root = S0_ROOT }) {
  const problems = [];
  if (!isPlainObject(freeze.covered)) return ['covered artifact map is missing or malformed'];
  const covered = freeze.covered;
  if (freeze.covered_digest !== coveredDigest(covered)) problems.push('freeze covered_digest does not match its covered hashes');
  for (const required of REQUIRED_COVERED) if (!(required in covered)) problems.push(`freeze does not cover ${required}`);
  for (const [rel, hash] of Object.entries(covered)) {
    if (!isDigest(hash)) { problems.push(`covered hash is malformed: ${rel}`); continue; }
    const file = join(root, rel);
    if (!existsSync(file)) problems.push(`covered artifact missing: ${rel}`);
    else if (sha256(readFileSync(file)) !== hash) problems.push(`artifact changed since the freeze: ${rel}`);
  }
  return problems;
}

// The canonical sequence (approval-register §H, protocol §2). The approvals must be exactly the first rank(effective) signed stages,
// in that order, each once. A missing, duplicated, reordered or extra entry fails this check, whichever stage it concerns.
const inCanonicalOrder = (approvals, effective) => approvals.length === rank(effective)
  && approvals.every((approval, index) => approval !== null && typeof approval === 'object' && approval.stage === STATES[index + 1]);

// The approval chain. Stages must appear once each, in canonical order, with no gap. The declared status must equal the state
// reached. Returns the effective state, the problems, and the verified execution authorization. The authorization is returned only
// when the chain has no problems, so no caller can take an authorization from a chain that was refused.
export function chainProblems({ freeze, publicKeyPem }) {
  const problems = [];
  const approvals = freeze.approvals === undefined ? [] : freeze.approvals;
  if (!Array.isArray(approvals)) return { effective: STATES[0], problems: ['approval list is malformed'], authorization: null };
  let effective = STATES[0];
  let authorization = null;
  for (const state of STATES.slice(1)) {
    const matches = approvals.filter((approval) => approval && approval.stage === state);
    if (matches.length === 0) break;
    if (matches.length > 1) { problems.push(`${state}: approval is duplicated`); break; }
    const problem = approvalProblem(matches[0], publicKeyPem);
    if (problem) { problems.push(`${state}: ${problem}`); break; }
    if (matches[0].covered_digest !== freeze.covered_digest) { problems.push(`${state}: approval is not bound to the covered hashes`); break; }
    effective = state;
    if (state === EXECUTION_STAGE) authorization = matches[0];
  }
  if (!inCanonicalOrder(approvals, effective)) {
    problems.push('approval list does not match the approval chain: the approvals must be the canonical prefix APPROVED_FOR_FREEZE, FROZEN, AUTHORIZED_FOR_EXECUTION, each once and in that order');
  }
  if (freeze.status !== effective) problems.push(`declared status ${JSON.stringify(freeze.status)} does not match the approval chain (${effective})`);
  const trusted = effective === EXECUTION_STAGE && problems.length === 0;
  return { effective, problems, authorization: trusted ? authorization : null };
}

// Everything the gate checks on a parsed freeze record. requiredState must be an exact authorization state; anything else is
// refused, never compared numerically. Execution additionally requires the run identifier to match the authorization.
export function freezeProblems({ freeze, root = S0_ROOT, publicKeyPem, requiredState, runId = null }) {
  if (!isState(requiredState)) return [`required state ${JSON.stringify(requiredState)} is not a valid authorization state`];
  if (!isPlainObject(freeze)) return ['freeze record is not an object'];
  const problems = [];
  if (freeze.schema !== FREEZE_SCHEMA) problems.push('unknown freeze schema');
  problems.push(...coverageProblems({ freeze, root }));
  const chain = chainProblems({ freeze, publicKeyPem });
  problems.push(...chain.problems);
  if (rank(chain.effective) < rank(requiredState)) problems.push(`freeze is ${chain.effective}; ${requiredState} is required`);
  if (requiredState === EXECUTION_STATE) {
    if (!isRunId(runId)) problems.push('a valid run identifier is required for execution');
    else if (chain.authorization && chain.authorization.run_id !== runId) problems.push('the authorization is bound to a different run identifier');
  }
  return problems;
}

// Reads the freeze record. A missing, unreadable or non-object record is a refusal.
export function readFreezeFile(freezePath = FREEZE_PATH) {
  if (!existsSync(freezePath)) return { ok: false, problems: ['freeze record missing: no approved freeze exists'] };
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(freezePath, 'utf8'));
  } catch {
    return { ok: false, problems: ['freeze record is not valid JSON'] };
  }
  if (!isPlainObject(parsed)) return { ok: false, problems: ['freeze record is not an object'] };
  return { ok: true, freeze: parsed };
}

// Production wrapper for the freeze check. Always verifies against the pinned key. requiredState is an exact state name.
export function checkFreezeGate({ freezePath = FREEZE_PATH, root = S0_ROOT, requiredState = EXECUTION_STATE, runId = null } = {}) {
  const loaded = readFreezeFile(freezePath);
  if (!loaded.ok) return loaded.problems;
  return freezeProblems({ freeze: loaded.freeze, root, publicKeyPem: AUTHORIZATION_PUBLIC_KEY_PEM, requiredState, runId });
}

// Pins for the ground truth, the manifest and the oracle. Both the canonical content and the raw bytes are checked, and the
// ground truth must regenerate byte for byte from the manifest. Pure apart from reading the three files.
export function artifactPinProblems({ root = S0_ROOT } = {}) {
  const problems = [];
  let manifest;
  let truthBytes;
  let oracleBytes;
  try {
    manifest = readFileSync(join(root, MANIFEST_REL));
    truthBytes = readFileSync(join(root, P, 'real-ground-truth.json'));
    oracleBytes = readFileSync(join(root, P, 'real-oracle-base.json'));
  } catch (err) {
    return [`pinned artifact unreadable: ${err.code ?? err.message}`];
  }
  if (sha256(manifest) !== MANIFEST_SHA256) problems.push('manifest does not hash to its pin');
  if (sha256(truthBytes) !== GROUND_TRUTH_FILE_SHA256) problems.push('ground-truth file does not hash to its pin');
  if (sha256(oracleBytes) !== ORACLE_FILE_SHA256) problems.push('oracle file does not hash to its pin');
  try {
    const truth = JSON.parse(truthBytes.toString('utf8'));
    if (canonicalSha256(truth) !== GROUND_TRUTH_CANONICAL_SHA256) problems.push('ground-truth content differs from the pinned derivation');
    const regenerated = `${JSON.stringify(deriveGroundTruth(manifest), null, 2)}\n`;
    if (regenerated !== truthBytes.toString('utf8')) problems.push('ground-truth file does not regenerate byte for byte from the manifest');
  } catch (err) {
    problems.push(`ground-truth check failed: ${err.message}`);
  }
  try {
    if (canonicalSha256(JSON.parse(oracleBytes.toString('utf8'))) !== ORACLE_CANONICAL_SHA256) problems.push('oracle content differs from the pinned derivation');
  } catch {
    problems.push('oracle file is not JSON');
  }
  return problems;
}

// The oracle must regenerate byte for byte from the base checkout. The regeneration uses a temporary directory that this
// function creates and removes. It runs only local git commands; it contacts no network and starts no server.
export function oracleRegenerationProblems({ root = S0_ROOT, checkout = BASE.checkout, base = BASE.sha }) {
  const dir = join(root, P);
  let workDir;
  try {
    workDir = mkdtempSync(join(tmpdir(), 'rfe-e-real-oracle-'));
  } catch {
    return ['oracle regeneration workspace is unavailable'];
  }
  try {
    const out = join(workDir, 'oracle-regenerated.json');
    try {
      execFileSync(process.execPath, [join(dir, 'oracle-real.mjs'), checkout, base, join(dir, 'real-ground-truth.json'), join(dir, 'call-matrix-real.json'), out], { stdio: 'ignore' });
    } catch {
      return ['oracle regeneration failed from the base checkout'];
    }
    return readFileSync(out).equals(readFileSync(join(dir, 'real-oracle-base.json'))) ? [] : ['oracle does not regenerate byte for byte from the base checkout'];
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

// The production authorization check for one live run. It returns the verified execution authorization and the approval chain,
// or problems. It never throws. It verifies against the pinned key only, and it does not start a server.
export function authorizeLiveRun({ freezePath = FREEZE_PATH, root = S0_ROOT, runId }) {
  const refused = (problems) => ({ problems, authorization: null, approvals: null });
  if (!isRunId(runId)) return refused(['run identifier is malformed']);
  const loaded = readFreezeFile(freezePath);
  if (!loaded.ok) return refused(loaded.problems);
  const problems = [
    ...freezeProblems({ freeze: loaded.freeze, root, publicKeyPem: AUTHORIZATION_PUBLIC_KEY_PEM, requiredState: EXECUTION_STATE, runId }),
    ...artifactPinProblems({ root }),
  ];
  if (problems.length) return refused(problems);
  const chain = chainProblems({ freeze: loaded.freeze, publicKeyPem: AUTHORIZATION_PUBLIC_KEY_PEM });
  if (!chain.authorization) return refused(['no verified execution authorization']);
  const regeneration = oracleRegenerationProblems({ root });
  if (regeneration.length) return refused(regeneration);
  return { problems: [], authorization: chain.authorization, approvals: loaded.freeze.approvals };
}
