// The production live entry point. It is the only module that starts the real rails-ai-context server, and it has one entry
// point: executeLive(argv). It accepts no gate, no server specification, no key and no path override beyond the arguments.
//
// Order inside executeLive. Each step's result is validated (real-boundary.mjs) before the next step runs. A step that refuses,
// returns a malformed result or throws stops the run there. Nothing is written before the claim:
//   1. parse and validate the arguments, and the paths (no filesystem writes);
//   2. identity: the artifacts are loaded from their covered paths and checked against their pins and the derivation;
//   3. authorization: the freeze record, its chain verified with the pinned key, the run binding, and the regenerated oracle;
//   4. local checks: local commands only, no network;
//   5. single-use claim: durable and lock-released before the server starts (real-ledger.mjs);
//   6. the run directory and the server, which exist only after the claim;
//   7. the planned calls, with the server stopped in every case.
// Only startLiveServer starts a process, and it refuses any token that a claim verified against the pinned key did not issue.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { BASE } from './real-base.mjs';
import { liveServerEnv } from './real-environment.mjs';
import { localChecks } from './real-local-checks.mjs';
import { authorizeLiveRun, artifactPinProblems, S0_ROOT } from './real-gate.mjs';
import { consumeAuthorization, isPinnedClaim } from './real-ledger.mjs';
import { newRunStatus, runPlanOverTransport, stopWith } from './real-execution.mjs';
import { startStdioServer } from './real-stdio.mjs';
import { identityProblems } from './real-plan.mjs';
import { isRunId } from './real-approval.mjs';
import { AUTHORIZATION_PUBLIC_KEY_PEM } from './real-pins.mjs';
import {
  checkArtifacts, checkClaim, checkGate, checkLocalShape, checkParse, checkPathList, failedChecks, refusal, runStep,
} from './real-boundary.mjs';

const REPO_ROOT = resolve(S0_ROOT, '../..');
const RAW_BASE = resolve(S0_ROOT, 'captures', 'raw');
const KNOWN_FLAGS = new Set(['--run', '--run-id', '--raw', '--ledger']);

// Is child the same path as parent, or inside it?
const isWithin = (child, parent) => {
  const rel = relative(resolve(parent), resolve(child));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};

function flagValue(argv, flag) {
  const index = argv.indexOf(flag);
  if (index < 0) return undefined;
  const value = argv[index + 1];
  return typeof value === 'string' && !value.startsWith('--') ? value : null;
}

// Pure argument parsing. Every problem is reported; nothing is guessed, defaulted or resolved against a fallback path.
export function parseLiveArgs(argv) {
  const errors = [];
  if (!Array.isArray(argv)) return { ok: false, errors: ['arguments must be a list'], options: null };
  for (const token of argv) {
    if (typeof token === 'string' && token.startsWith('--') && !KNOWN_FLAGS.has(token)) errors.push(`unknown argument ${token}`);
  }
  if (!argv.includes('--run')) errors.push('--run is required; --run alone does not authorise execution');
  const runId = flagValue(argv, '--run-id');
  if (runId === undefined) errors.push('--run-id is required');
  else if (runId === null || !isRunId(runId)) errors.push('--run-id is missing or malformed');
  const rawDir = flagValue(argv, '--raw');
  if (rawDir === undefined) errors.push('--raw is required');
  else if (rawDir === null || !isAbsolute(rawDir)) errors.push('--raw must be an absolute path');
  const ledgerDir = flagValue(argv, '--ledger');
  if (ledgerDir === undefined) errors.push('--ledger is required');
  else if (ledgerDir === null || !isAbsolute(ledgerDir)) errors.push('--ledger must be an absolute path');
  const options = errors.length ? null : { run: true, runId, rawDir, ledgerDir };
  return { ok: errors.length === 0, errors, options };
}

// Path checks, with no filesystem writes. A run directory is new and lies under captures/raw; the ledger lies outside the
// repository, so no ledger file can ever be committed by accident.
export function validateLivePaths({ rawDir, ledgerDir }) {
  const problems = [];
  if (!isAbsolute(rawDir) || !isWithin(rawDir, RAW_BASE) || resolve(rawDir) === RAW_BASE) {
    problems.push('the run directory must be a new directory under spikes/s0/captures/raw/');
  } else if (existsSync(rawDir)) {
    problems.push('the run directory already exists; a run never overwrites an earlier run');
  } else if (!existsSync(dirname(rawDir))) {
    problems.push('the parent of the run directory does not exist');
  }
  if (!isAbsolute(ledgerDir)) problems.push('the ledger directory must be an absolute path');
  else if (isWithin(ledgerDir, REPO_ROOT)) problems.push('the ledger directory must be outside the repository');
  return problems;
}

// The artifacts the run uses, loaded from their covered paths and checked against the pins and the derivation.
export function loadVerifiedArtifacts({ root = S0_ROOT } = {}) {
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

// The only process start in the production path. It refuses any token that is not a claim verified against the pinned key.
export function startLiveServer(token, { rawDir }) {
  if (!isPinnedClaim(token)) throw new Error('refused: no consumed authorization; the server is not started');
  return startStdioServer({
    command: BASE.gem,
    args: ['serve', `--app-path=${BASE.checkout}`],
    cwd: BASE.checkout,
    env: liveServerEnv(),
    stderrPath: join(rawDir, 'server-stderr.log'),
  });
}

// The entry point. Returns a run status. Every refusal returns before any artefact or process, except the claim, which is
// durable and final. The authorization is never restored after it is consumed.
export async function executeLive(argv) {
  const parsed = runStep('arguments', () => parseLiveArgs(argv), checkParse);
  if (parsed.stop) return refusal(parsed.stop, parsed.problems);
  if (!parsed.value.ok) return refusal('arguments', parsed.value.errors);
  const { runId, rawDir, ledgerDir } = parsed.value.options;
  const paths = runStep('arguments', () => validateLivePaths({ rawDir, ledgerDir }), checkPathList);
  if (paths.stop) return refusal(paths.stop, paths.problems);
  const artifacts = runStep('identity_refused', () => loadVerifiedArtifacts({ root: S0_ROOT }), checkArtifacts);
  if (artifacts.stop) return refusal(artifacts.stop, artifacts.problems);
  if (artifacts.value.problems.length) return refusal('identity_refused', artifacts.value.problems);
  const gate = runStep('gate_refused', () => authorizeLiveRun({ root: S0_ROOT, runId }), (result) => checkGate(result, runId));
  if (gate.stop) return refusal(gate.stop, gate.problems);
  if (gate.value.problems.length) return refusal('gate_refused', gate.value.problems);
  const local = runStep('preflight_failed', () => localChecks(), checkLocalShape);
  if (local.stop) return refusal(local.stop, local.problems);
  const failed = failedChecks(local.value);
  if (failed.length) return refusal('preflight_failed', failed.map((name) => `local check failed: ${name}`));
  const claim = runStep('authorization_refused', () => consumeAuthorization({
    ledgerDir, runId, authorization: gate.value.authorization, approvals: gate.value.approvals, publicKeyPem: AUTHORIZATION_PUBLIC_KEY_PEM,
  }), checkClaim);
  if (claim.stop) return refusal(claim.stop, claim.problems);
  if (!claim.value.ok) return refusal('authorization_refused', claim.value.problems);
  return runClaimed({ claim: claim.value, rawDir, local: local.value, groundTruth: artifacts.value.groundTruth });
}

// From here on the authorization is consumed. No failure restores it.
async function runClaimed({ claim, rawDir, local, groundTruth }) {
  const status = newRunStatus(groundTruth);
  let server = null;
  try {
    mkdirSync(rawDir);
    writeFileSync(join(rawDir, 'local-checks.json'), `${JSON.stringify(local, null, 2)}\n`);
    server = startLiveServer(claim.token, { rawDir });
    await runPlanOverTransport({ server, groundTruth, rawDir, status, bootWaitMs: BASE.boot_wait_ms, callTimeoutMs: BASE.call_timeout_ms });
  } catch (err) {
    stopWith(status, 'run_error', err.message);
  } finally {
    if (server) await server.stop();
    if (existsSync(rawDir)) writeFileSync(join(rawDir, 'run-status.json'), `${JSON.stringify(status, null, 2)}\n`);
  }
  return status;
}
