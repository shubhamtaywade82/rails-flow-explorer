#!/usr/bin/env node
// Writes the candidate freeze record over every required artifact, hashed from disk. It is not an approval.
//   node make-freeze-real.mjs            -> freeze-candidate-real.json (status CANDIDATE_NOT_APPROVED; the gate refuses it)
// Approval is a human act. The approver copies covered_digest from the candidate into an approval block, sets status
// APPROVED, and saves the result as freeze-real.json. The gate then checks the binding and every hash. Nothing here
// creates freeze-real.json, and no live run is authorised by this file.
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFreezeRecord, REQUIRED_COVERED, S0_ROOT } from './real-gate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CANDIDATE = join(HERE, 'freeze-candidate-real.json');
const record = buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED, status: 'CANDIDATE_NOT_APPROVED' });
writeFileSync(CANDIDATE, `${JSON.stringify(record, null, 2)}\n`);
console.log(JSON.stringify({ candidate: 'freeze-candidate-real.json', covered: Object.keys(record.covered).length, covered_digest: record.covered_digest }, null, 2));
