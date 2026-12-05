// Shared fixtures for the E-REAL scorer tests. Test-side only: the scorer never imports this file.
// Synthetic replies are built from the base oracle's visible rows (read with git from the separate base checkout).
// The prediction is loaded here only so the positive-control assertion can compare it; the scorer never reads it (M18).
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scoreRealRun } from './score-real.mjs';
import { rowsAt } from './real-lib.mjs';
import { generateKeyPairSync } from 'node:crypto';
import { buildFreezeRecord, REQUIRED_COVERED } from './real-gate.mjs';
import { approveFreeze } from './real-approval.mjs';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const CHECKOUT = '/home/user/checkouts/expense_pro-6b5d0f7';
export const BASE = '6b5d0f762170e61644106ac940ed68b496eb6e68';
export const load = (f) => JSON.parse(readFileSync(join(HERE, f), 'utf8'));
export const matrix = load('call-matrix-real.json');
export const groundTruth = load('real-ground-truth.json');
export const oracle = load('real-oracle-base.json');
export const prediction = load('real-prediction-base.json');
export const runStatus = { calls_planned: 78, calls_made: 78, stop: null, stop_arm: null };
export const served = { served: true };
export const pad = (n) => String(n).padStart(3, '0');
export const clone = (x) => JSON.parse(JSON.stringify(x));
export const haveCheckout = existsSync(join(CHECKOUT, '.git'));
export const skip = haveCheckout ? false : `base checkout not found at ${CHECKOUT}`;

// Visible rows per call, from the base checkout (the same rows the tool shows; parity is checked by rg-parity-real.mjs).
const rowsByName = new Map();
export const rowsOfCall = (c) => {
  if (!rowsByName.has(c.name)) rowsByName.set(c.name, haveCheckout ? rowsAt(CHECKOUT, BASE, c.token, c.arguments.path) : []);
  return rowsByName.get(c.name);
};

// Reply text in the registered form. limit 200 returns the whole window; the header gives the capped count.
export function replyFor(call, rows) {
  const { pattern, path } = call.arguments;
  const head = `# Search: \`${pattern}\``;
  if (rows.length === 0) return `${head}\n\nNo results found for '${pattern}' in ${path}.`;
  const n = rows.length;
  const summary = n > 200
    ? `**200+ matches - first 200 lines scanned** in ${path}, showing 200`
    : `**${n === 1 ? '1 match' : `${n} matches`}** in ${path}, showing ${n}`;
  return [head, '', summary, ...rows.slice(0, 200).map((r) => `${r.path}:${r.line}: x`)].join('\n');
}

export const recordFor = (call, text, isError = false) => ({
  seq: pad(matrix.calls.indexOf(call) + 1),
  name: call.name,
  arguments: call.arguments,
  response: { result: { content: [{ type: 'text', text }], isError } },
});

export function fullRecords(override = {}) {
  return matrix.calls.map((c) => {
    if (override[c.name]) return override[c.name](c);
    return recordFor(c, replyFor(c, rowsOfCall(c)));
  });
}

export const score = (records, extra = {}) => scoreRealRun({ matrix, groundTruth, oracle, records, runStatus, preflight: served, ...extra });
export const callNamed = (name) => matrix.calls.find((c) => c.name === name);
export const rowsForFile = (file) => matrix.calls.filter((c) => rowsOfCall(c).some((r) => r.path === file));

// Test-side authority: an Ed25519 key pair generated in memory for the tests only. It is never pinned and its private key is
// never written to disk. A record signed with it is a test fixture, not an approval.
export const TEST_AUTHORITY = generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
// A record taken through the transitions up to and including upTo, each signed by the test authority, over the given root.
export function authorisedRecord(root, paths = REQUIRED_COVERED, upTo = 'AUTHORIZED_FOR_EXECUTION') {
  let record = buildFreezeRecord({ root, paths });
  for (const stage of ['APPROVED_FOR_FREEZE', 'FROZEN', 'AUTHORIZED_FOR_EXECUTION']) {
    record = approveFreeze(record, { stage, privateKeyPem: TEST_AUTHORITY.privateKey, approved_by: 'TEST AUTHORITY', approval_reference: `test fixture, not an approval (${stage})` });
    if (stage === upTo) break;
  }
  return record;
}
