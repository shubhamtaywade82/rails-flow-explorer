// The scoring core. It loads every artifact from its covered path, checks the raw and pinned identities, and checks the freeze
// for the FROZEN state. A verdict is trusted only when every check passes, and the verifying key is the pinned key (isPinnedKey).
// Otherwise the verdict is INCONCLUSIVE with trusted false, and any numbers are marked as untrusted diagnostics.
//
// Trust boundary, stated precisely. evaluateRawDir takes a verifying key as a parameter, so JavaScript cannot stop a caller
// from importing it and passing any key. The runtime rule is what makes that safe: a non-pinned key always adds an authorization
// problem, so no call with a test key or a fabricated freeze result can return trusted: true. Production code calls it only
// through run-score-real.mjs, which passes the pinned key.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scoreRealRun } from './score-real.mjs';
import { tierOfProbe } from '../005-scope-v2/runner-logic-v221.mjs';
import { identityProblems } from './real-plan.mjs';
import { artifactPinProblems, freezeProblems, isPinnedKey, S0_ROOT, SCORING_STATE } from './real-gate.mjs';
import { CALL_COUNT } from './real-pins.mjs';

const RECORD_FILE = /^(\d{3})-(.+)\.json$/;
const CODE_FILES = ['score-real.mjs', 'real-plan.mjs', 'real-grammar.mjs', 'real-pins.mjs', 'real-gate.mjs', 'real-approval.mjs', 'real-canon.mjs', 'real-score-core.mjs'];
const HERE = dirname(fileURLToPath(import.meta.url));
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

// Records in seq order, in the scorer's shape. A record whose file name disagrees with its content is reported, not repaired.
export function loadRawDir(rawDir) {
  const names = readdirSync(rawDir).filter((file) => RECORD_FILE.test(file)).sort();
  const fileNameMismatches = [];
  const records = names.map((file) => {
    const [, seq, name] = file.match(RECORD_FILE);
    const rec = JSON.parse(readFileSync(join(rawDir, file), 'utf8'));
    if (rec.seq !== seq || rec.name !== name) fileNameMismatches.push(file);
    return { seq: rec.seq, name: rec.name, arguments: rec.arguments, response: rec.error ? { error: { message: rec.error } } : rec.response };
  });
  const statusPath = join(rawDir, 'run-status.json');
  const runStatus = existsSync(statusPath)
    ? JSON.parse(readFileSync(statusPath, 'utf8'))
    : { calls_planned: CALL_COUNT, calls_made: records.length, stop: 'run_status_missing', stop_arm: null };
  const probePath = join(rawDir, 'preflight-runtime-info.json');
  const served = existsSync(probePath) && tierOfProbe(JSON.parse(readFileSync(probePath, 'utf8')).response) === 'served';
  return { records, runStatus, preflight: { served }, fileNameMismatches };
}

// The three artifacts, loaded from covered paths, with their pins and the identity checks. Never throws.
export function loadScoringArtifacts(root = S0_ROOT) {
  const problems = artifactPinProblems({ root });
  let matrix = null;
  let groundTruth = null;
  let oracle = null;
  try {
    const read = (name) => JSON.parse(readFileSync(join(root, 'experiments', '006-real', name), 'utf8'));
    matrix = read('call-matrix-real.json');
    groundTruth = read('real-ground-truth.json');
    oracle = read('real-oracle-base.json');
  } catch (err) {
    problems.push(`artifact unreadable: ${err.code ?? err.message}`);
  }
  if (!problems.length) problems.push(...identityProblems({ matrix, groundTruth, oracle }));
  return { problems, matrix, groundTruth, oracle };
}

// Every reason the authorization does not hold. A non-pinned key is always one of them.
function authorizationProblems({ freezeLoad, root, publicKeyPem }) {
  const pin = isPinnedKey(publicKeyPem) ? [] : ['the verifying key is not the pinned authorization key; nothing scored here is trusted'];
  if (!freezeLoad || typeof freezeLoad !== 'object' || typeof freezeLoad.ok !== 'boolean') return [...pin, 'freeze load result is malformed'];
  if (!freezeLoad.ok) return [...pin, ...(Array.isArray(freezeLoad.problems) ? freezeLoad.problems : ['freeze load problems are malformed'])];
  return [...pin, ...freezeProblems({ freeze: freezeLoad.freeze, root, publicKeyPem, requiredState: SCORING_STATE })];
}

// The evidence fields common to every verdict. The status names how far the record got: not authorised; authorised but a
// check failed; or authorised with no failed check.
function commonEvidence({ authorizationIssues, boundary, raw }) {
  let status = 'AUTHORISED_FOR_SCORING';
  if (authorizationIssues.length) status = 'NOT_AUTHORISED';
  else if (boundary.length) status = 'BOUNDARY_FAILED';
  return {
    schema: 'real-evidence-v2',
    status,
    boundary: { problems: boundary, file_name_mismatches: raw.fileNameMismatches },
    run_status: {
      calls_planned: raw.runStatus.calls_planned, calls_made: raw.runStatus.calls_made, stop: raw.runStatus.stop,
      stop_arm: raw.runStatus.stop_arm, stop_detail: raw.runStatus.stop_detail ?? null, searches_recorded: raw.records.length,
    },
    code_sha256: Object.fromEntries(CODE_FILES.map((file) => [file, sha256(readFileSync(join(HERE, file)))])),
  };
}

// The untrusted verdict: INCONCLUSIVE, with the diagnostics, including the diagnostic verdict, marked untrusted.
function untrustedEvidence({ common, authorizationIssues, diagnostic }) {
  return {
    ...common,
    verdict: 'INCONCLUSIVE',
    reason: authorizationIssues.length ? 'authorization_required' : 'boundary_check_failed',
    trusted: false,
    failed_invariants: diagnostic ? diagnostic.failed_invariants : [],
    diagnostics: diagnostic
      ? { untrusted: true, verdict: diagnostic.verdict, recall: diagnostic.recall, query_coverage: diagnostic.query_coverage, counts: diagnostic.counts }
      : null,
  };
}

// Scores a raw directory. freezeLoad is { ok: true, freeze } or { ok: false, problems }. publicKeyPem is the verifying key.
// trusted is true only when the key is the pinned key and every check passes.
export function evaluateRawDir({ rawDir, root = S0_ROOT, freezeLoad, publicKeyPem }) {
  const artifacts = loadScoringArtifacts(root);
  const authorizationIssues = authorizationProblems({ freezeLoad, root, publicKeyPem });
  const raw = loadRawDir(rawDir);
  const boundary = [
    ...artifacts.problems,
    ...authorizationIssues,
    ...raw.fileNameMismatches.map((file) => `record file name disagrees with its content: ${file}`),
  ];
  const diagnostic = artifacts.problems.length ? null : scoreRealRun({
    matrix: artifacts.matrix, groundTruth: artifacts.groundTruth, oracle: artifacts.oracle,
    records: raw.records, runStatus: raw.runStatus, preflight: raw.preflight,
  });
  const common = commonEvidence({ authorizationIssues, boundary, raw });
  if (boundary.length) return untrustedEvidence({ common, authorizationIssues, diagnostic });
  return { ...common, ...diagnostic, trusted: true };
}
