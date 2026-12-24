#!/usr/bin/env node
// E-REAL base preflight, LOCAL ONLY. It runs the local checks of the base checkout and the pinned toolchain, and writes the result.
// It never starts a server, never makes a tier probe, never calls a search tool, and never makes a network request.
//
// The live path does not use this file. It runs the same local checks (real-local-checks.mjs) inside executeLive, after the
// authorization is verified and before the single-use claim. The earlier served-tier preflight was run once, under the
// authorisation of the review; its record is base-preflight-summary.json, and it is not repeated or re-run by this file.
// The gem archive hash check is network-dependent and lives in networkChecks (real-local-checks.mjs), which nothing here calls.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BASE } from './real-base.mjs';
import { localChecks } from './real-local-checks.mjs';
import { checkLocalShape, failedChecks } from './real-boundary.mjs';

export { BASE, localChecks };

// The record for a set of local check results. Pure. A malformed result is a failure, never a pass, and its checks are not
// copied into the record.
export function preflightRecord(checks) {
  const malformed = checkLocalShape(checks).length > 0;
  const failed = malformed ? ['malformed local check result'] : failedChecks(checks);
  return {
    schema: 'real-base-preflight-local-v2',
    base_sha: BASE.sha,
    server_started: false,
    search_calls_made: 0,
    network_used: false,
    checks: malformed ? null : checks,
    failed,
    result: failed.length ? 'preflight_failed' : 'local_passed',
  };
}

// Runs the local checks and writes one record into a new evidence directory. Local commands only.
export function preflightLocal({ evidenceDir }) {
  mkdirSync(evidenceDir, { recursive: true });
  const record = preflightRecord(localChecks());
  writeFileSync(join(evidenceDir, 'preflight-local-summary.json'), `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' });
  return record;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const index = process.argv.indexOf('--evidence');
  const evidence = index < 0 ? null : process.argv[index + 1];
  if (!evidence || !isAbsolute(evidence)) {
    console.error('refused: --evidence must be an absolute path to a new directory');
    process.exitCode = 2;
  } else {
    const record = preflightLocal({ evidenceDir: evidence });
    console.log(JSON.stringify({ result: record.result, failed: record.failed, server_started: false, search_calls_made: 0 }, null, 2));
    process.exitCode = record.result === 'local_passed' ? 0 : 2;
  }
}
