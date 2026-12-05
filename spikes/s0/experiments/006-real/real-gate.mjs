// E-REAL execution gate. A live run needs AUTHORIZED_FOR_EXECUTION. Scoring a raw run needs FROZEN or better. --run alone
// never authorises execution. Every check below must pass:
//   1. Coverage: every required artifact is covered, and every covered file still matches its recorded sha256 on disk.
//   2. Approval chain: each state reached has a signed approval (real-approval.mjs) that verifies against the pinned key and is
//      bound to the covered digest. The declared status must equal the state the chain supports, and no stage may be skipped.
//   3. The ground-truth file regenerates byte for byte from the approved manifest, and both match their pins.
//   4. The oracle regenerates byte for byte from the base checkout at the pinned SHA.
// The gate cannot see who holds the signing key. It verifies a signature by the pinned key, which is what ties an approval
// to the owner of that key. While no key is pinned, nothing verifies, so nothing can be authorised.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveGroundTruth } from './extract-real-ground-truth.mjs';
import { stableStringify } from './real-canon.mjs';
import { approvalProblem, rank, STATES } from './real-approval.mjs';
import { MANIFEST_SHA256, GROUND_TRUTH_FILE_SHA256, AUTHORIZATION_PUBLIC_KEY_PEM } from './real-pins.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const S0_ROOT = resolve(HERE, '../..');            // spikes/s0: every covered path is relative to this root
export const FREEZE_PATH = join(HERE, 'freeze-real.json');
export const FREEZE_SCHEMA = 'real-freeze-v2';
export const MANIFEST_REL = 'ground-truth/expected-results.yml';
export const WORK_REL = 'captures/raw/006-real-gate';
export const EXECUTION_STATE = 'AUTHORIZED_FOR_EXECUTION';
export const SCORING_STATE = 'FROZEN';

const P = 'experiments/006-real/';
export const REQUIRED_COVERED = [
  `${P}protocol.md`, `${P}approval-register.md`, `${P}scoring-design.md`, `${P}thresholds-real-proposed.md`,
  `${P}ground-truth-real-spec.md`, `${P}real-ground-truth.json`, `${P}call-matrix-real.json`, `${P}real-oracle-base.json`,
  `${P}real-prediction-base.json`, `${P}base-preflight-summary.json`, `${P}rg-parity-base-effective-ignore.json`,
  `${P}real-pins.mjs`, `${P}real-canon.mjs`, `${P}real-approval.mjs`, `${P}real-plan.mjs`, `${P}real-grammar.mjs`,
  `${P}real-lib.mjs`, `${P}score-real.mjs`, `${P}real-gate.mjs`, `${P}run-real.mjs`, `${P}real-stdio.mjs`,
  `${P}run-score-real.mjs`, `${P}extract-real-ground-truth.mjs`, `${P}make-call-matrix-real.mjs`, `${P}oracle-real.mjs`,
  `${P}predict-real.mjs`, `${P}preflight-real-base.mjs`, `${P}rg-parity-real.mjs`, `${P}make-freeze-real.mjs`,
  `${P}sign-approval-real.mjs`, `${P}test-real.mjs`, `${P}test-real-review-c.mjs`, `${P}test-real-review-d.mjs`,
  `${P}test-real-approval.mjs`, `${P}test-real-gate.mjs`, `${P}test-real-e2e.mjs`, `${P}real-fixtures.mjs`,
  `${P}fake-real-server.mjs`,
  'experiments/004-lexical/lib-lexical.mjs', 'experiments/005-scope-v2/runner-logic-v221.mjs', 'experiments/005-scope-v2/lib-scope.mjs',
  MANIFEST_REL,
];

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// Digest of the covered map: sorted paths and hashes. Every approval is bound to this value.
export const coveredDigest = (covered) => sha256(stableStringify(covered));

// A freeze record over the given paths, hashed from disk. It starts as a candidate with no approvals.
export function buildFreezeRecord({ root, paths, status = 'CANDIDATE_NOT_APPROVED', approvals = [] }) {
  const covered = Object.fromEntries([...paths].sort().map((p) => [p, sha256(readFileSync(join(root, p)))]));
  return { schema: FREEZE_SCHEMA, status, covered, covered_digest: coveredDigest(covered), approvals };
}

// Coverage: the required set, the digest, and every covered file on disk.
export function coverageProblems({ freeze, root }) {
  const problems = [];
  const covered = freeze.covered ?? {};
  if (freeze.covered_digest !== coveredDigest(covered)) problems.push('freeze covered_digest does not match its covered hashes');
  for (const req of REQUIRED_COVERED) if (!(req in covered)) problems.push(`freeze does not cover ${req}`);
  for (const [rel, hash] of Object.entries(covered)) {
    const file = join(root, rel);
    if (!existsSync(file)) problems.push(`covered artifact missing: ${rel}`);
    else if (sha256(readFileSync(file)) !== hash) problems.push(`artifact changed since the freeze: ${rel}`);
  }
  return problems;
}

// The approval chain. Stages must follow the states in order, with no gap. The declared status must equal the state reached.
export function chainProblems({ freeze, publicKeyPem }) {
  const problems = [];
  const approvals = Array.isArray(freeze.approvals) ? freeze.approvals : [];
  let effective = STATES[0];
  for (const state of STATES.slice(1)) {
    const approval = approvals.find((a) => a && a.stage === state);
    if (!approval) break;
    const problem = approvalProblem(approval, publicKeyPem);
    if (problem) { problems.push(`${state}: ${problem}`); break; }
    if (approval.covered_digest !== freeze.covered_digest) { problems.push(`${state}: approval is not bound to the covered hashes`); break; }
    effective = state;
  }
  if (approvals.length !== rank(effective)) problems.push('approval list does not match the approval chain (a stage is missing or out of order)');
  if (freeze.status !== effective) problems.push(`declared status ${freeze.status} does not match the approval chain (${effective})`);
  return { effective, problems };
}

// Everything the gate checks on a parsed freeze record. requiredState is the minimum state the caller needs.
export function freezeProblems({ freeze, root, publicKeyPem = AUTHORIZATION_PUBLIC_KEY_PEM, requiredState = EXECUTION_STATE }) {
  const problems = [];
  if (freeze.schema !== FREEZE_SCHEMA) problems.push('unknown freeze schema');
  problems.push(...coverageProblems({ freeze, root }));
  const { effective, problems: chain } = chainProblems({ freeze, publicKeyPem });
  problems.push(...chain);
  if (rank(effective) < rank(requiredState)) problems.push(`freeze is ${effective}; ${requiredState} is required`);
  return problems;
}

// The gate on disk. A missing or unreadable freeze record refuses.
export function checkFreezeGate({ freezePath = FREEZE_PATH, root = S0_ROOT, publicKeyPem = AUTHORIZATION_PUBLIC_KEY_PEM, requiredState = EXECUTION_STATE } = {}) {
  if (!existsSync(freezePath)) return ['freeze record missing: no approved freeze exists'];
  let freeze;
  try {
    freeze = JSON.parse(readFileSync(freezePath, 'utf8'));
  } catch {
    return ['freeze record is not valid JSON'];
  }
  return freezeProblems({ freeze, root, publicKeyPem, requiredState });
}

// The manifest must match its pin. The ground-truth file must hash to its pin and regenerate byte for byte from the manifest.
export function groundTruthRegenerationProblems({ root = S0_ROOT } = {}) {
  const problems = [];
  const manifest = readFileSync(join(root, MANIFEST_REL));
  if (sha256(manifest) !== MANIFEST_SHA256) problems.push('manifest does not hash to its pin');
  const onDisk = readFileSync(join(root, P, 'real-ground-truth.json'));
  if (sha256(onDisk) !== GROUND_TRUTH_FILE_SHA256) problems.push('ground-truth file does not hash to its pin');
  try {
    const regenerated = `${JSON.stringify(deriveGroundTruth(manifest), null, 2)}\n`;
    if (regenerated !== onDisk.toString('utf8')) problems.push('ground-truth file does not regenerate byte for byte from the manifest');
  } catch (err) {
    problems.push(`ground-truth derivation failed: ${err.message}`);
  }
  return problems;
}

// The oracle must regenerate byte for byte from the base checkout. The regenerated copy goes to a git-ignored work directory.
export function oracleRegenerationProblems({ root = S0_ROOT, checkout, base, workDir = join(root, WORK_REL) }) {
  const dir = join(root, P);
  mkdirSync(workDir, { recursive: true });
  const out = join(workDir, 'oracle-regenerated.json');
  try {
    execFileSync(process.execPath, [join(dir, 'oracle-real.mjs'), checkout, base, join(dir, 'real-ground-truth.json'), join(dir, 'call-matrix-real.json'), out], { stdio: 'ignore' });
  } catch {
    return ['oracle regeneration failed from the base checkout'];
  }
  return readFileSync(out).equals(readFileSync(join(dir, 'real-oracle-base.json'))) ? [] : ['oracle does not regenerate byte for byte from the base checkout'];
}

// Everything a live run needs before the first server start. The live CLI requires AUTHORIZED_FOR_EXECUTION.
export function liveGateProblems({ freezePath = FREEZE_PATH, root = S0_ROOT, checkout, base, publicKeyPem = AUTHORIZATION_PUBLIC_KEY_PEM }) {
  return [
    ...checkFreezeGate({ freezePath, root, publicKeyPem, requiredState: EXECUTION_STATE }),
    ...groundTruthRegenerationProblems({ root }),
    ...oracleRegenerationProblems({ root, checkout, base }),
  ];
}
