// E-REAL execution gate. A live run, and the scoring of a raw run, is refused unless every check below passes.
// --run alone never authorises execution.
//   1. An approved freeze record exists (freeze-real.json). Its approval is bound to covered_digest, the hash of its covered
//      artifacts, and every covered artifact still matches its recorded sha256 on disk.
//   2. Every artifact the protocol requires is covered.
//   3. The ground-truth file regenerates byte for byte from the approved manifest, and both match their pins.
//   4. The oracle regenerates byte for byte from the base checkout at the pinned SHA.
// Approval is a human act. The gate binds that approval to exact artifact hashes. It cannot verify who approved.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveGroundTruth } from './extract-real-ground-truth.mjs';
import { MANIFEST_SHA256, GROUND_TRUTH_FILE_SHA256 } from './real-pins.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const S0_ROOT = resolve(HERE, '../..');            // spikes/s0: every covered path is relative to this root
export const FREEZE_PATH = join(HERE, 'freeze-real.json');
export const FREEZE_SCHEMA = 'real-freeze-v1';
export const MANIFEST_REL = 'ground-truth/expected-results.yml';
export const WORK_REL = 'captures/raw/006-real-gate';

const P = 'experiments/006-real/';
export const REQUIRED_COVERED = [
  `${P}protocol.md`, `${P}approval-register.md`, `${P}scoring-design.md`, `${P}thresholds-real-proposed.md`,
  `${P}ground-truth-real-spec.md`, `${P}real-ground-truth.json`, `${P}call-matrix-real.json`, `${P}real-oracle-base.json`,
  `${P}real-prediction-base.json`, `${P}base-preflight-summary.json`, `${P}rg-parity-base-effective-ignore.json`,
  `${P}real-pins.mjs`, `${P}real-plan.mjs`, `${P}real-grammar.mjs`, `${P}real-lib.mjs`, `${P}score-real.mjs`,
  `${P}real-gate.mjs`, `${P}run-real.mjs`, `${P}real-stdio.mjs`, `${P}run-score-real.mjs`,
  `${P}extract-real-ground-truth.mjs`, `${P}make-call-matrix-real.mjs`, `${P}oracle-real.mjs`, `${P}predict-real.mjs`,
  `${P}preflight-real-base.mjs`, `${P}rg-parity-real.mjs`, `${P}make-freeze-real.mjs`,
  `${P}test-real.mjs`, `${P}test-real-review-c.mjs`, `${P}test-real-review-d.mjs`, `${P}test-real-gate.mjs`,
  `${P}test-real-e2e.mjs`, `${P}real-fixtures.mjs`, `${P}fake-real-server.mjs`,
  'experiments/004-lexical/lib-lexical.mjs', 'experiments/005-scope-v2/runner-logic-v221.mjs', 'experiments/005-scope-v2/lib-scope.mjs',
  MANIFEST_REL,
];

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// Digest of the covered map: sorted paths and hashes. An approval is bound to this value.
export const coveredDigest = (covered) => sha256(JSON.stringify(Object.fromEntries(Object.keys(covered).sort().map((k) => [k, covered[k]]))));

// A freeze record over the given paths, hashed from disk. The approval, when given, is bound to the covered digest.
export function buildFreezeRecord({ root, paths, status, approval = null }) {
  const covered = Object.fromEntries([...paths].sort().map((p) => [p, sha256(readFileSync(join(root, p)))]));
  const digest = coveredDigest(covered);
  return {
    schema: FREEZE_SCHEMA,
    status,
    covered,
    covered_digest: digest,
    approval: approval ? { approved_by: approval.approved_by, approval_reference: approval.approval_reference, covered_digest: digest } : null,
  };
}

// Problems with a parsed freeze record: its status, its approval binding, its coverage, and every covered file on disk.
export function freezeProblems({ freeze, root }) {
  const problems = [];
  const covered = freeze.covered ?? {};
  const digest = coveredDigest(covered);
  if (freeze.schema !== FREEZE_SCHEMA) problems.push('unknown freeze schema');
  if (freeze.status !== 'APPROVED') problems.push(`freeze status is ${freeze.status}, not APPROVED`);
  if (freeze.covered_digest !== digest) problems.push('freeze covered_digest does not match its covered hashes');
  const approval = freeze.approval;
  if (!approval || !approval.approved_by || !approval.approval_reference) problems.push('approval record is incomplete');
  else if (approval.covered_digest !== digest) problems.push('approval is not bound to the covered artifact hashes');
  for (const req of REQUIRED_COVERED) if (!(req in covered)) problems.push(`freeze does not cover ${req}`);
  for (const [rel, hash] of Object.entries(covered)) {
    const file = join(root, rel);
    if (!existsSync(file)) problems.push(`covered artifact missing: ${rel}`);
    else if (sha256(readFileSync(file)) !== hash) problems.push(`artifact changed since the freeze: ${rel}`);
  }
  return problems;
}

// The freeze check on disk. A missing or unreadable freeze record refuses.
export function checkFreezeGate({ freezePath = FREEZE_PATH, root = S0_ROOT } = {}) {
  if (!existsSync(freezePath)) return ['freeze record missing: no approved freeze exists'];
  let freeze;
  try {
    freeze = JSON.parse(readFileSync(freezePath, 'utf8'));
  } catch {
    return ['freeze record is not valid JSON'];
  }
  return freezeProblems({ freeze, root });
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

// Everything a live run needs before the first server start. The caller supplies the base checkout and its SHA.
export function liveGateProblems({ freezePath = FREEZE_PATH, root = S0_ROOT, checkout, base }) {
  return [
    ...checkFreezeGate({ freezePath, root }),
    ...groundTruthRegenerationProblems({ root }),
    ...oracleRegenerationProblems({ root, checkout, base }),
  ];
}
