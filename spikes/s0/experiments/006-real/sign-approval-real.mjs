#!/usr/bin/env node
// Signs one transition of the E-REAL freeze record. It is run by the human owner of the signing key, outside this
// environment. The private key is read from a file the owner controls; it is never stored in the repository.
//   node sign-approval-real.mjs --freeze <freeze-real.json> --stage <STATE> --key <private.pem> --by <name> --reference <ref>
// A transition that skips a state is refused. A record whose coverage no longer matches the files on disk is refused.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { approveFreeze } from './real-approval.mjs';
import { coverageProblems, S0_ROOT } from './real-gate.mjs';

export function signTransition({ freeze, stage, privateKeyPem, approved_by, approval_reference, root = S0_ROOT }) {
  const problems = coverageProblems({ freeze, root });
  if (problems.length) throw new Error(`coverage: ${problems.join('; ')}`);
  return approveFreeze(freeze, { stage, privateKeyPem, approved_by, approval_reference });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const opt = (name) => {
    const i = process.argv.indexOf(`--${name}`);
    if (i < 0 || !process.argv[i + 1]) throw new Error(`missing --${name}`);
    return process.argv[i + 1];
  };
  try {
    const path = resolve(opt('freeze'));
    const signed = signTransition({
      freeze: JSON.parse(readFileSync(path, 'utf8')),
      stage: opt('stage'),
      privateKeyPem: readFileSync(resolve(opt('key')), 'utf8'),
      approved_by: opt('by'),
      approval_reference: opt('reference'),
    });
    writeFileSync(path, `${JSON.stringify(signed, null, 2)}\n`);
    console.log(JSON.stringify({ status: signed.status, approvals: signed.approvals.length }, null, 2));
  } catch (err) {
    console.error(`refused: ${err.message}`);
    process.exitCode = 2;
  }
}
