#!/usr/bin/env node
// Writes the candidate freeze record over every required artifact, hashed from disk. A candidate is not an approval, and this
// file never writes freeze-real.json.
//
// Importing this module writes nothing and creates nothing. It requires Node.js 24.3.0 or later, checked by version in
// node-floor.mjs before any candidate work. The candidate is written only when import.meta.main reports that this file is
// the process entry point. See the end of the file.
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
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFreezeRecord, REQUIRED_COVERED, S0_ROOT } from './real-gate.mjs';
import { assertSupportedRuntime } from './node-floor.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CANDIDATE = join(HERE, 'freeze-candidate-real.json');

// Builds the candidate and writes it. It is called only from the entry-point branch below.
function writeCandidate() {
  const record = buildFreezeRecord({ root: S0_ROOT, paths: REQUIRED_COVERED, status: 'CANDIDATE_NOT_APPROVED' });
  writeFileSync(CANDIDATE, `${JSON.stringify(record, null, 2)}\n`);
  console.log(JSON.stringify({ candidate: 'freeze-candidate-real.json', covered: Object.keys(record.covered).length, covered_digest: record.covered_digest }, null, 2));
}

// The version gate runs first, so an unsupported runtime fails on import and on direct execution before any filesystem
// access. It is a version comparison, not a feature check, and it matches the minimum declared in package.json.
assertSupportedRuntime();

// import.meta.main is the only entry-point authority. It is true for a direct run (absolute, relative or symlinked path,
// and under tsx). It is false for an import from another module, for node -e (even with this path as an argument), for
// --import, and for stdin.
if (typeof import.meta.main !== 'boolean') {
  throw new Error('make-freeze-real.mjs cannot determine its entry point: import.meta.main is not a boolean. Nothing was written.');
}
if (import.meta.main === true) {
  writeCandidate();
}
