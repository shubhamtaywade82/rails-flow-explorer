#!/usr/bin/env node
// E-REAL scorer CLI. Reads a raw directory, checks the boundary, scores with score-real.mjs and writes structured evidence.
// The boundary: the manifest on disk against its pin; every record's file name against its content; the ground-truth file
// against its byte pin; and the freeze gate (real-gate.mjs). Any boundary failure makes the verdict INCONCLUSIVE, whatever the
// counts. No response text is written.
// Usage: node run-score-real.mjs --raw <dir> --out <evidence.json> [--manifest <expected-results.yml>]
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { scoreRealRun } from './score-real.mjs';
import { tierOfProbe } from '../005-scope-v2/runner-logic-v221.mjs';
import { MANIFEST_SHA256, GROUND_TRUTH_FILE_SHA256, CALL_COUNT } from './real-pins.mjs';
import { checkFreezeGate, S0_ROOT, MANIFEST_REL } from './real-gate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const RECORD_FILE = /^(\d{3})-(.+)\.json$/;
const DEFAULT_MANIFEST = join(S0_ROOT, MANIFEST_REL);
const CODE_FILES = ['score-real.mjs', 'real-plan.mjs', 'real-grammar.mjs', 'real-pins.mjs', 'real-gate.mjs'];
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

// Records in seq order, in the scorer's shape. A record whose file name disagrees with its content is reported, not repaired.
export function loadRawDir(rawDir) {
  const names = readdirSync(rawDir).filter((f) => RECORD_FILE.test(f)).sort();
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

// Scores a raw directory. Boundary problems (the manifest pin, file names, and extraBoundary from the caller) make the verdict
// INCONCLUSIVE. The scorer's own identity checks run inside scoreRealRun.
export function scoreRawDir({ rawDir, matrix, groundTruth, oracle, manifestPath = DEFAULT_MANIFEST, inputPaths = {}, extraBoundary = [] }) {
  const raw = loadRawDir(rawDir);
  const manifestSha = sha256(readFileSync(manifestPath));
  const boundary = [
    ...(manifestSha === MANIFEST_SHA256 ? [] : ['manifest does not hash to its pin']),
    ...raw.fileNameMismatches.map((f) => `record file name disagrees with its content: ${f}`),
    ...extraBoundary,
  ];
  const scored = scoreRealRun({ matrix, groundTruth, oracle, records: raw.records, runStatus: raw.runStatus, preflight: raw.preflight });
  // A boundary failure overrides the scorer's verdict. It is applied last, so no scorer field can undo it.
  const result = boundary.length === 0
    ? scored
    : { ...scored, verdict: 'INCONCLUSIVE', reason: 'boundary_check_failed', failed_invariants: [...scored.failed_invariants, 'boundary_identity'] };
  return {
    ...result,
    schema: 'real-evidence-v1',
    status: 'NOT_FROZEN',
    boundary: {
      problems: boundary,
      manifest_sha256_on_disk: manifestSha,
      manifest_matches_pin: manifestSha === MANIFEST_SHA256,
      file_name_mismatches: raw.fileNameMismatches,
      inputs_sha256: inputPaths,
    },
    run_status: { calls_planned: raw.runStatus.calls_planned, calls_made: raw.runStatus.calls_made, stop: raw.runStatus.stop, stop_arm: raw.runStatus.stop_arm, stop_detail: raw.runStatus.stop_detail ?? null, searches_recorded: raw.records.length },
    code_sha256: Object.fromEntries(CODE_FILES.map((f) => [f, sha256(readFileSync(join(HERE, f)))])),
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const opt = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    if (i < 0) { if (fallback !== undefined) return fallback; throw new Error(`missing --${name}`); }
    return process.argv[i + 1];
  };
  const matrixPath = join(HERE, 'call-matrix-real.json');
  const truthPath = join(HERE, 'real-ground-truth.json');
  const oraclePath = join(HERE, 'real-oracle-base.json');
  const manifestPath = resolve(opt('manifest', DEFAULT_MANIFEST));
  const truthBytes = readFileSync(truthPath);
  const inputPaths = Object.fromEntries([['matrix', matrixPath], ['ground_truth', truthPath], ['oracle', oraclePath]]
    .map(([k, p]) => [k, sha256(readFileSync(p))]));
  const extraBoundary = [
    ...checkFreezeGate({ requiredState: 'FROZEN' }),
    ...(sha256(truthBytes) === GROUND_TRUTH_FILE_SHA256 ? [] : ['ground-truth file does not hash to its pin']),
  ];
  const evidence = scoreRawDir({
    rawDir: resolve(opt('raw')),
    matrix: JSON.parse(readFileSync(matrixPath, 'utf8')),
    groundTruth: JSON.parse(truthBytes.toString('utf8')),
    oracle: JSON.parse(readFileSync(oraclePath, 'utf8')),
    manifestPath,
    inputPaths,
    extraBoundary,
  });
  writeFileSync(resolve(opt('out')), `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({ verdict: evidence.verdict, reason: evidence.reason, recall: evidence.recall, boundary: evidence.boundary.problems, failed_invariants: evidence.failed_invariants }, null, 2));
}
