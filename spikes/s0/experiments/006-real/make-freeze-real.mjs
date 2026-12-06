#!/usr/bin/env node
// Writes the candidate freeze record over every required artifact, hashed from disk. A candidate is not an approval, and this
// file never writes freeze-real.json.
//
// Importing this module writes nothing and creates nothing. The candidate is written only when this file is the process
// entry point, that is, when it is run directly. A relative or symlinked path to the file is the same entry point.
//
// The workflow, in order:
//   1. Candidate. node make-freeze-real.mjs writes freeze-candidate-real.json with status CANDIDATE_NOT_APPROVED and no approvals.
//   2. Independent review. A reviewer reads the covered artifacts and their hashes. Recording a decision in approval-register.md
//      is not an approval, and the register is not covered.
//   3. Signed approval transition. The owner of the pinned key runs sign-approval-real.mjs, which verifies the whole existing
//      chain before it appends APPROVED_FOR_FREEZE. No JSON field is edited by hand.
//   4. Freeze transition. The owner signs FROZEN the same way.
//   5. Execution authorization. The owner signs AUTHORIZED_FOR_EXECUTION for one run identifier. That approval is consumed once,
//      by the consumption ledger, when a live run claims it.
// Steps 3 to 5 are not authorised in this revision: no key is pinned, so the signer refuses to sign.
import { realpathSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFreezeRecord, REQUIRED_COVERED, S0_ROOT } from './real-gate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CANDIDATE = join(HERE, 'freeze-candidate-real.json');

// True only when argv1 names this file. Both sides are resolved to real paths, so a relative or symlinked path to the file
// is the same entry point. Another script that imports this file has its own argv[1] and never matches.
function isEntryPoint(argv1, moduleFile) {
  if (typeof argv1 !== 'string' || argv1 === '') return false;
  try {
    return realpathSync(argv1) === realpathSync(moduleFile);
  } catch {
    return false;
  }
}

// Builds the candidate and writes it. It is called only from the entry-point branch below.
function writeCandidate() {
  const record = buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED, status: 'CANDIDATE_NOT_APPROVED' });
  writeFileSync(CANDIDATE, `${JSON.stringify(record, null, 2)}\n`);
  console.log(JSON.stringify({ candidate: 'freeze-candidate-real.json', covered: Object.keys(record.covered).length, covered_digest: record.covered_digest }, null, 2));
}

if (isEntryPoint(process.argv[1], fileURLToPath(import.meta.url))) {
  writeCandidate();
}
