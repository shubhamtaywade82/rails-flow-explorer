#!/usr/bin/env node
// Signs one transition of the freeze record. It is run by the human owner of the signing key, outside this environment.
//
// Before it extends a chain, planSignedTransition verifies all of the following:
//   1. the record is an object, and its covered hashes match the files on disk;
//   2. every existing approval verifies against the verifying key, each is bound to the covered digest, and each stage appears
//      once, in order;
//   3. the declared status equals the state the verified chain reaches (a status field alone never advances a chain);
//   4. the requested stage is exactly the next permitted transition;
//   5. the run identifier is present for the execution stage and absent otherwise.
// Duplicate, skipped, reordered and replayed transitions are refused by these checks.
//
// The production CLI refuses to sign while AUTHORIZATION_PUBLIC_KEY_PEM is null, before it reads any key file.
//   node sign-approval-real.mjs --freeze <freeze-real.json> --stage <STATE> --by <name> --reference <ref> --key <private.pem> [--run-id <id>]
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { approveFreeze, EXECUTION_STAGE, isRunId, isSignedStage, rank, STATES } from './real-approval.mjs';
import { chainProblems, coverageProblems, S0_ROOT } from './real-gate.mjs';
import { AUTHORIZATION_PUBLIC_KEY_PEM } from './real-pins.mjs';

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Returns the freeze record extended by one signed transition. Throws on any refusal. Never writes a file.
export function planSignedTransition({ freeze, stage, runId = null, privateKeyPem, approved_by, approval_reference, root = S0_ROOT, publicKeyPem }) {
  if (typeof publicKeyPem !== 'string' || publicKeyPem === '') throw new Error('no verifying key: the existing chain cannot be verified, so nothing is signed');
  if (!isPlainObject(freeze)) throw new Error('freeze record is not an object');
  if (!isSignedStage(stage)) throw new Error(`not a signed stage: ${JSON.stringify(stage)}`);
  const coverage = coverageProblems({ freeze, root });
  if (coverage.length) throw new Error(`coverage: ${coverage.join('; ')}`);
  const chain = chainProblems({ freeze, publicKeyPem });
  if (chain.problems.length) throw new Error(`chain: ${chain.problems.join('; ')}`);
  const next = STATES[rank(chain.effective) + 1];
  if (stage !== next) throw new Error(`the next permitted transition is ${next ?? 'none'}, not ${stage}`);
  if (stage === EXECUTION_STAGE && !isRunId(runId)) throw new Error('the execution stage needs a valid run identifier');
  if (stage !== EXECUTION_STAGE && runId !== null) throw new Error('only the execution stage takes a run identifier');
  if (freeze.approvals.some((approval) => approval.stage === stage)) throw new Error(`${stage} is already approved`);
  return approveFreeze(freeze, { stage, privateKeyPem, approved_by, approval_reference, run_id: runId });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const value = (flag) => {
    const index = process.argv.indexOf(flag);
    const v = index < 0 ? undefined : process.argv[index + 1];
    return typeof v === 'string' && !v.startsWith('--') ? v : null;
  };
  try {
    if (!AUTHORIZATION_PUBLIC_KEY_PEM) {
      throw new Error('the production signer refuses to sign: no authorization key is pinned in this revision');
    }
    const freezePath = value('--freeze');
    const keyPath = value('--key');
    if (!freezePath || !isAbsolute(freezePath)) throw new Error('--freeze must be an absolute path');
    if (!keyPath || !isAbsolute(keyPath)) throw new Error('--key must be an absolute path');
    const signed = planSignedTransition({
      freeze: JSON.parse(readFileSync(freezePath, 'utf8')),
      stage: value('--stage'),
      runId: value('--run-id'),
      privateKeyPem: readFileSync(keyPath, 'utf8'),
      approved_by: value('--by'),
      approval_reference: value('--reference'),
      publicKeyPem: AUTHORIZATION_PUBLIC_KEY_PEM,
    });
    const temp = `${freezePath}.tmp`;
    writeFileSync(temp, `${JSON.stringify(signed, null, 2)}\n`, { flag: 'wx' });
    renameSync(temp, freezePath);
    console.log(JSON.stringify({ status: signed.status, approvals: signed.approvals.length }, null, 2));
  } catch (err) {
    console.error(`refused: ${err.message}`);
    process.exitCode = 2;
  }
}
